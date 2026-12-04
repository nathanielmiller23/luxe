/**
 * The Cloudflare-specific adapter: WebSocket sessions, Durable Object storage, the room's own
 * config (name, visibility, password record), presence, and the room's resource limits. Protocol
 * behavior lives in `room-logic.ts` and is unit-tested there without any Cloudflare dependency.
 *
 * Storage layout (one key per message, so no single value grows without bound):
 *   - `config`          → RoomConfig, written once by `init` (default rooms have none)
 *   - `meta`            → { sequence } (the last assigned sequence)
 *   - `m:<sequence>`    → LoggedMessage, sequence zero-padded so keys sort in order
 *   - `audit`           → AuditEntry[], newest first, at most MAX_AUDIT (moderation actions)
 *   - `deleted`         → { sequence, id }[], the most recent MAX_TOMBSTONES deletions
 * At most MAX_ROOM_HISTORY messages are kept. The legacy single `log` value is migrated on load.
 *
 * Roles: the owner key (returned once by `init`) and moderator keys are stored as SHA-256
 * hashes in `config`. A token request that presents one gets a token carrying the role; the
 * role is checked again against the config on every join, so a revoked key stops working.
 *
 * Internal routes, reachable only through the Worker or the directory (`roomRequest`):
 *   POST /rooms/:id/init     create the room's config (409 if it exists)
 *   GET  /rooms/:id/info     the room's public summary
 *   POST /rooms/:id/token    issue a join token (password checked for private rooms)
 *   GET  /rooms/:id/connect  WebSocket upgrade
 *
 * Rate limits live in memory. They reset if the Durable Object is evicted, which is acceptable
 * for abuse damping but isn't a hard quota.
 */
import type { AdminFrame, AuditEntry, LoggedMessage, ModerateFrame, Participant, Role, RoomLog, ServerFrame, TokenBucket } from "@luxe/protocol";
import { createRoomLog, createTokenBucket, DEFAULT_RATE_LIMIT_CONFIG, rebuildLog, removeMessage, tryConsume } from "@luxe/protocol";
import { BucketMap } from "./buckets";
import { admit, AUDIT_SENT, decideModeration, isManager, MAX_AUDIT, MAX_TOMBSTONES } from "./moderation";
import { hashPassword, verifyPassword } from "./passwords";
import { createSessionState, defaultDisplayName, handleRawMessage, type SessionState } from "./room-logic";
import { defaultRoomConfig, summarize, type RoomConfig, type RoomVisibility } from "./rooms";
import { hashRoomKey, issueJoinToken, newRoomKey, readJoinToken, sameHash } from "./tokens";

export interface Env {
  readonly JOIN_TOKEN_SECRET: string;
}

/** Concurrent sockets per room. Beyond this a WebSocket upgrade gets 503. */
export const MAX_ROOM_SESSIONS = 100;
/** Room-wide sends: bursts of 30, 20 per second sustained, across every participant. */
export const ROOM_SEND_LIMIT = { capacity: 30, refillPerMs: 20 / 1000 } as const;
/** Token issuance per requesting IP, per room: bursts of 20, then one every 3 seconds. */
export const TOKEN_PER_IP_LIMIT = { capacity: 20, refillPerMs: 1 / 3000 } as const;
/** Token issuance per room, all IPs together: bursts of 60, one per second sustained. */
export const TOKEN_PER_ROOM_LIMIT = { capacity: 60, refillPerMs: 1 / 1000 } as const;
/** Failed password attempts per IP, per room: 5, then one more every 3 minutes. */
export const PASSWORD_FAILURE_LIMIT = { capacity: 5, refillPerMs: 1 / 180_000 } as const;
/** How long a join token is valid (matches verifyJoinToken's default maxAgeMs). */
export const TOKEN_LIFETIME_MS = 12 * 60 * 60 * 1000;
/** Remembered per-key buckets (clients, IPs). */
const MAX_TRACKED = 1000;
/** WebSocket close code for a session a moderator ended (removed, banned, password changed). */
export const CLOSE_MODERATED = 4001;

interface Tombstone {
  readonly sequence: number;
  readonly id: string;
}

const messageKey = (sequence: number) => `m:${String(sequence).padStart(12, "0")}`;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers });

interface LegacyStoredRoomLog {
  readonly sequence: number;
  readonly messages: LoggedMessage[];
}

export class RoomDurableObject implements DurableObject {
  private log: RoomLog = createRoomLog();
  private config: RoomConfig | undefined;
  private readonly sessions = new Map<WebSocket, SessionState>();
  private roomId = "";
  private readonly ready: Promise<void>;
  private queue: Promise<void> = Promise.resolve();
  private readonly clientSendBuckets = new BucketMap(MAX_TRACKED, DEFAULT_RATE_LIMIT_CONFIG);
  private roomSendBucket: TokenBucket = createTokenBucket(Date.now(), ROOM_SEND_LIMIT);
  private readonly tokenPerIp = new BucketMap(MAX_TRACKED, TOKEN_PER_IP_LIMIT);
  private tokenPerRoom: TokenBucket = createTokenBucket(Date.now(), TOKEN_PER_ROOM_LIMIT);
  private readonly passwordFailures = new BucketMap(MAX_TRACKED, PASSWORD_FAILURE_LIMIT);
  private audit: AuditEntry[] = [];
  private tombstones: Tombstone[] = [];

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {
    this.ready = this.state.blockConcurrencyWhile(() => this.load());
  }

  private async load(): Promise<void> {
    const legacy = await this.state.storage.get<LegacyStoredRoomLog>("log");
    if (legacy) {
      // Migrate the old single-value log to one key per message (puts take ≤128 entries).
      const messages = legacy.messages;
      for (let i = 0; i < messages.length; i += 100) {
        await this.state.storage.put(Object.fromEntries(messages.slice(i, i + 100).map((m) => [messageKey(m.sequence), m])));
      }
      await this.state.storage.put("meta", { sequence: legacy.sequence });
      await this.state.storage.delete("log");
    }
    this.config = await this.state.storage.get<RoomConfig>("config");
    this.audit = (await this.state.storage.get<AuditEntry[]>("audit")) ?? [];
    this.tombstones = (await this.state.storage.get<Tombstone[]>("deleted")) ?? [];
    const meta = await this.state.storage.get<{ sequence: number }>("meta");
    const stored = await this.state.storage.list<LoggedMessage>({ prefix: "m:" });
    this.log = rebuildLog(meta?.sequence ?? 0, [...stored.values()]);
  }

  /** The room's config: created, or a default room, or undefined if no such room exists. */
  private roomConfig(): RoomConfig | undefined {
    return this.config ?? defaultRoomConfig(this.roomId);
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;

    const url = new URL(request.url);
    const [, roomIdFromPath, action] = url.pathname.split("/").filter(Boolean);
    if (roomIdFromPath) this.roomId = roomIdFromPath;

    if (action === "init") return this.init(request);
    const config = this.roomConfig();
    if (!config) return json({ error: "not_found", message: "No such room." }, 404);
    if (action === "info") return json(summarize(this.roomId, config));
    if (action === "token") return this.issueToken(request, config);

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade request.", { status: 426 });
    }
    if (this.sessions.size >= MAX_ROOM_SESSIONS) {
      return new Response("This room is full.", { status: 503, headers: { "Retry-After": "30" } });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.acceptSession(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  /** Writes the room's config once. Called by the directory with input the Worker validated. */
  private async init(request: Request): Promise<Response> {
    if (this.config || defaultRoomConfig(this.roomId)) return json({ error: "exists" }, 409);
    const body = (await request.json()) as { name: string; description: string; visibility: RoomVisibility; password?: string; createdAt: number };
    // The owner key is returned once, here, and only its hash is kept.
    const ownerKey = newRoomKey("o");
    const config: RoomConfig = {
      name: body.name,
      description: body.description,
      visibility: body.visibility,
      createdAt: body.createdAt,
      ownerKeyHash: await hashRoomKey(ownerKey),
      ...(body.visibility === "private" && body.password ? { password: await hashPassword(body.password) } : {}),
    };
    if (config.visibility === "private" && !config.password) return json({ error: "invalid", message: "A private room needs a password." }, 400);
    await this.state.storage.put("config", config);
    this.config = config;
    return json({ ...summarize(this.roomId, config), ownerKey }, 201);
  }

  /** Which role a room key grants, if any. Owner first, then each moderator key. */
  private async roleForKey(config: RoomConfig, roomKey: string): Promise<{ role: "owner" | "moderator"; keyId?: string } | null> {
    const hash = await hashRoomKey(roomKey);
    if (config.ownerKeyHash && sameHash(hash, config.ownerKeyHash)) return { role: "owner" };
    const moderator = (config.moderatorKeys ?? []).find((k) => sameHash(hash, k.keyHash));
    return moderator ? { role: "moderator", keyId: moderator.keyId } : null;
  }

  /**
   * Issues a join token. Limits run before any password hashing, so a flood of guesses can't
   * buy CPU: per IP and per room issuance, then this IP's failed-attempt budget for the room.
   * A valid room key admits its holder as owner or moderator, past the password, the lock, and
   * the ban list. Without one: a banned client is refused, a locked room admits nobody new, and
   * a private room needs its password.
   */
  private async issueToken(request: Request, config: RoomConfig): Promise<Response> {
    const now = Date.now();
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const room = tryConsume(this.tokenPerRoom, now, TOKEN_PER_ROOM_LIMIT);
    this.tokenPerRoom = room.bucket;
    if (!this.tokenPerIp.consume(ip, now) || !room.allowed) {
      return json({ error: "rate_limited", message: "Too many join requests. Try again shortly." }, 429, { "Retry-After": "5" });
    }
    const { clientId, password, roomKey } = (await request.json()) as { clientId: string; password?: string; roomKey?: string };

    if (roomKey !== undefined) {
      // Wrong keys share the wrong-password budget, so neither can be guessed faster.
      if (!this.passwordFailures.has(ip, now)) {
        return json({ error: "rate_limited", message: "Too many wrong attempts. Try again in a few minutes." }, 429, { "Retry-After": "180" });
      }
      const granted = await this.roleForKey(config, roomKey);
      if (!granted) {
        this.passwordFailures.consume(ip, now);
        return json({ error: "key_rejected", message: "That room key isn't right, or it was revoked." }, 403);
      }
      const token = await issueJoinToken(this.env.JOIN_TOKEN_SECRET, { roomId: this.roomId, clientId, issuedAt: now, ...granted });
      return json({ roomId: this.roomId, clientId, token, expiresAt: now + TOKEN_LIFETIME_MS, role: granted.role });
    }

    if (config.bans?.some((b) => b.clientId === clientId)) {
      return json({ error: "banned", message: "You can't join this room. A moderator banned you." }, 403);
    }
    if (config.lockedAt !== undefined) {
      return json({ error: "locked", message: "This room is locked. Only people who were already in it can come back." }, 403);
    }

    if (config.visibility === "private") {
      if (password === undefined) return json({ error: "password_required", message: "This room needs a password." }, 401);
      if (!this.passwordFailures.has(ip, now)) {
        return json({ error: "rate_limited", message: "Too many wrong passwords. Try again in a few minutes." }, 429, { "Retry-After": "180" });
      }
      if (!config.password || !(await verifyPassword(password, config.password))) {
        this.passwordFailures.consume(ip, now);
        return json({ error: "password_rejected", message: "That password isn't right." }, 401);
      }
    }

    const token = await issueJoinToken(this.env.JOIN_TOKEN_SECRET, { roomId: this.roomId, clientId, issuedAt: now });
    return json({ roomId: this.roomId, clientId, token, expiresAt: now + TOKEN_LIFETIME_MS, role: "participant" });
  }

  private acceptSession(server: WebSocket): void {
    server.accept();
    this.sessions.set(server, createSessionState(Date.now()));

    server.addEventListener("message", (event: MessageEvent) => {
      const raw = typeof event.data === "string" ? event.data : "";
      // Frames from every session are handled strictly one at a time, in arrival order.
      // `handleRawMessage` reads `this.log` and returns the next log, and a join awaits token
      // verification in between. Without this queue, a join finishing after a concurrent send
      // would write back the log from before that send, losing the message and reusing its
      // sequence number.
      this.queue = this.queue.then(() => this.onMessage(server, raw)).catch(() => {});
    });

    const forget = () => this.forget(server);
    server.addEventListener("close", forget);
    server.addEventListener("error", forget);
  }

  /** Drops a session that closed or that the room ended. Safe to call more than once. */
  private forget(server: WebSocket): void {
    const session = this.sessions.get(server);
    if (!this.sessions.delete(server) || !session?.authorized || !session.clientId) return;
    // Someone left: their typing ends now rather than when receivers time it out.
    if (session.typing?.active && !this.clientConnected(session.clientId)) {
      this.sendToOthers(server, [{ type: "typing", clientId: session.clientId, displayName: session.displayName ?? defaultDisplayName(session.clientId), active: false }]);
    }
    this.broadcastPresence();
  }

  /** Tells a session why it's ending, closes it, and updates everyone else. */
  private endSession(ws: WebSocket, reason: "removed" | "banned" | "password_changed"): void {
    this.send(ws, { type: "removed", reason });
    try {
      ws.close(CLOSE_MODERATED, reason);
    } catch {
      // Already closed.
    }
    this.forget(ws);
  }

  private clientConnected(clientId: string): boolean {
    for (const s of this.sessions.values()) if (s.authorized && s.clientId === clientId) return true;
    return false;
  }

  /**
   * One entry per connected client, in join order, with its most recent display name. A client
   * with several tabs shows its highest role (an owner tab and a participant tab: owner).
   */
  private participants(): Participant[] {
    const rank = (r: Role | undefined) => (r === "owner" ? 2 : r === "moderator" ? 1 : 0);
    const byClient = new Map<string, { displayName: string; role?: Role }>();
    for (const s of this.sessions.values()) {
      if (!s.authorized || !s.clientId) continue;
      const previous = byClient.get(s.clientId);
      const role = rank(s.role) >= rank(previous?.role) ? s.role : previous?.role;
      byClient.set(s.clientId, { displayName: s.displayName ?? defaultDisplayName(s.clientId), ...(role ? { role } : {}) });
    }
    return [...byClient].map(([clientId, p]) => ({ clientId, ...p }));
  }

  /** The best known name for a client: connected now, a recent author, or a banned entry. */
  private nameOf(clientId: string): string {
    for (const s of this.sessions.values()) if (s.authorized && s.clientId === clientId && s.displayName) return s.displayName;
    for (let i = this.log.messages.length - 1; i >= 0; i--) {
      const m = this.log.messages[i]!;
      if (m.authorClientId === clientId && m.authorName) return m.authorName;
    }
    return this.roomConfig()?.bans?.find((b) => b.clientId === clientId)?.displayName ?? defaultDisplayName(clientId);
  }

  private adminFrame(role: Role): AdminFrame {
    const config = this.roomConfig();
    return {
      type: "admin",
      locked: config?.lockedAt !== undefined,
      hasPassword: config?.visibility === "private",
      bans: [...(config?.bans ?? [])],
      ...(role === "owner" ? { moderatorKeys: (config?.moderatorKeys ?? []).map((k) => ({ keyId: k.keyId, createdAt: k.createdAt, ...(k.label ? { label: k.label } : {}) })) } : {}),
      audit: this.audit.slice(0, AUDIT_SENT),
    };
  }

  /** Sends the management state to every owner and moderator session. */
  private broadcastAdmin(): void {
    for (const [ws, s] of this.sessions) if (s.authorized && isManager(s.role)) this.send(ws, this.adminFrame(s.role!));
  }

  /** Carries out an authorized `moderate` frame and reports the outcome to whoever sent it. */
  private async moderate(ws: WebSocket, session: SessionState, frame: ModerateFrame): Promise<void> {
    const now = Date.now();
    const config = this.config;
    const reply = (ok: boolean, message: string, key?: string) =>
      this.send(ws, { type: "moderation_result", action: frame.action, ok, message, ...(key ? { key } : {}) });
    if (!config || !session.clientId) return reply(false, "This room has no owner, so it can't be moderated.");

    const decision = decideModeration({
      config,
      log: this.log,
      frame,
      actor: { clientId: session.clientId, displayName: session.displayName ?? defaultDisplayName(session.clientId), role: session.role ?? "participant" },
      now,
      nameOf: (id) => this.nameOf(id),
      connectedParticipant: (id) => [...this.sessions.values()].some((s) => s.authorized && s.clientId === id && !isManager(s.role)),
    });
    if (!decision.ok) return reply(false, decision.message);

    let next = decision.config ?? config;
    let key: string | undefined;
    const effect = decision.effect;
    switch (effect.kind) {
      case "delete": {
        this.log = removeMessage(this.log, effect.sequence).log;
        this.tombstones = [...this.tombstones, { sequence: effect.sequence, id: effect.id }].slice(-MAX_TOMBSTONES);
        await this.state.storage.delete(messageKey(effect.sequence));
        await this.state.storage.put("deleted", this.tombstones);
        const deleted: ServerFrame = { type: "message_deleted", sequence: effect.sequence, id: effect.id };
        for (const [other, s] of this.sessions) if (s.authorized) this.send(other, deleted);
        break;
      }
      case "set_password": {
        next = { ...next, password: await hashPassword(effect.password), accessEpoch: now };
        break;
      }
      case "create_key": {
        key = newRoomKey("m");
        const keyId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
        next = { ...next, moderatorKeys: [...(next.moderatorKeys ?? []), { keyId, keyHash: await hashRoomKey(key), createdAt: now, ...(effect.label ? { label: effect.label } : {}) }] };
        break;
      }
      default:
        break;
    }

    if (next !== config) {
      await this.state.storage.put("config", next);
      this.config = next;
    }
    if (decision.audit) {
      this.audit = [decision.audit, ...this.audit].slice(0, MAX_AUDIT);
      await this.state.storage.put("audit", this.audit);
    }

    // Sessions end after the config is saved, so a reconnect sees the new rules.
    if (effect.kind === "disconnect") {
      for (const [other, s] of [...this.sessions]) if (s.authorized && s.clientId === effect.clientId && !isManager(s.role)) this.endSession(other, effect.reason);
    } else if (effect.kind === "set_password") {
      for (const [other, s] of [...this.sessions]) if (s.authorized && !isManager(s.role)) this.endSession(other, "password_changed");
    } else if (effect.kind === "revoke_key") {
      for (const [other, s] of this.sessions) {
        if (s.keyId !== effect.keyId) continue;
        const { role: _role, keyId: _keyId, ...participant } = s;
        this.sessions.set(other, participant);
        this.send(other, { type: "role", role: "participant" });
      }
      this.broadcastPresence();
    }

    reply(true, decision.message, key);
    this.broadcastAdmin();
    console.log(JSON.stringify({ event: "moderation", roomId: this.roomId, action: frame.action, actorRole: session.role ?? "participant" }));
  }

  private broadcastPresence(): void {
    const frame: ServerFrame = { type: "presence", participants: this.participants() };
    for (const [ws, s] of this.sessions) if (s.authorized) this.send(ws, frame);
  }

  private sendToOthers(sender: WebSocket, frames: readonly ServerFrame[]): void {
    for (const [ws, s] of this.sessions) {
      if (ws === sender || !s.authorized) continue;
      for (const frame of frames) this.send(ws, frame);
    }
  }

  private async onMessage(ws: WebSocket, raw: string): Promise<void> {
    const session = this.sessions.get(ws);
    if (!session) return;

    const now = Date.now();
    const result = await handleRawMessage(this.log, session, raw, {
      now,
      roomId: this.roomId,
      verifyToken: (token, roomId, clientId) => readJoinToken(this.env.JOIN_TOKEN_SECRET, token, { roomId, clientId }),
      admit: (claims) => admit(this.roomConfig(), claims),
      makeMessageId: () => crypto.randomUUID(),
      allowRoomSend: () => {
        const r = tryConsume(this.roomSendBucket, now, ROOM_SEND_LIMIT);
        this.roomSendBucket = r.bucket;
        return r.allowed;
      },
    });

    this.log = result.log;
    let nextSession = result.session;
    if (!session.authorized && nextSession.authorized && nextSession.clientId) {
      // A client that reconnects keeps its remaining send budget instead of a fresh burst.
      const remembered = this.clientSendBuckets.get(nextSession.clientId);
      if (remembered) nextSession = { ...nextSession, bucket: remembered };
    }
    if (nextSession.clientId) this.clientSendBuckets.set(nextSession.clientId, nextSession.bucket);
    // The socket may have closed while this frame waited in the queue. Don't resurrect it.
    const open = this.sessions.has(ws);
    if (open) this.sessions.set(ws, nextSession);

    if (result.logChanged) {
      const appended = this.log.messages.at(-1)!;
      await this.state.storage.put({ [messageKey(appended.sequence)]: appended, meta: { sequence: this.log.sequence } });
      if (result.removedSequences?.length) await this.state.storage.delete(result.removedSequences.map(messageKey));
    }

    for (const frame of result.toSender) this.send(ws, frame);
    if (result.close) {
      try {
        ws.close(CLOSE_MODERATED, "banned");
      } catch {
        // Already closed.
      }
      this.forget(ws);
      return;
    }
    if (open && result.presenceChanged && nextSession.authorized) {
      // A resuming client may still show messages deleted while it was away.
      if (result.resumed) for (const t of this.tombstones) this.send(ws, { type: "message_deleted", sequence: t.sequence, id: t.id });
      if (isManager(nextSession.role)) this.send(ws, this.adminFrame(nextSession.role!));
    }
    if (result.moderate && open) await this.moderate(ws, nextSession, result.moderate);

    // Every authorized session, the sender included: the sender's own copy arrives the same
    // way everyone else's does, so all participants render the same ordered transcript.
    if (result.toBroadcast.length > 0) {
      for (const [otherWs, otherSession] of this.sessions) {
        if (!otherSession.authorized) continue;
        for (const frame of result.toBroadcast) this.send(otherWs, frame);
      }
    }
    if (result.toOthers?.length) this.sendToOthers(ws, result.toOthers);
    if (result.presenceChanged && open) this.broadcastPresence();

    // Structured, text-free logging only (R5) — never the message body or a display name.
    if (result.logChanged || result.presenceChanged) {
      console.log(
        JSON.stringify({
          event: "frame_handled",
          roomId: this.roomId,
          clientId: session.clientId,
          sequence: this.log.sequence,
        }),
      );
    }
  }

  private send(ws: WebSocket, frame: ServerFrame): void {
    try {
      ws.send(JSON.stringify(frame));
    } catch {
      // The socket may have closed between broadcast selection and send; drop silently.
    }
  }
}
