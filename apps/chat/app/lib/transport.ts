/**
 * The abstraction `LuxeChatDemo` reads and writes through, so it does not change when a real
 * server-backed transport becomes reachable — only the chosen implementation changes, and
 * only based on whether a gateway URL is actually configured (R6). Per R2, this file imports
 * `packages/protocol` only for its frame *types* (compile-time only, erased from the bundle) —
 * the one exception is `PROTOCOL_VERSION`, a plain string constant, imported as a value so the
 * client can never silently drift from the wire version the server expects.
 */
import { PROTOCOL_VERSION, type AdminFrame, type ClientFrame, type ModerateFrame, type ModerationAction, type Role, type ServerFrame } from "@luxe/protocol";
import { createDefaultRoomRepository, type RoomRepository, type StoredMessage } from "./room-repository";

export interface TransportMessage {
  readonly id: string;
  readonly authorLabel: string;
  readonly authorHandle: string;
  readonly text: string;
  readonly sentAt: number;
  readonly currentUser: boolean;
  /** Networked transport only: the room's sequence number and the author's client id (for moderation). */
  readonly sequence?: number;
  readonly authorClientId?: string;
}

/**
 * Whether this browser may be in the room (networked transport only):
 * - `granted`: joined, or able to join;
 * - `password_required`: a private room, and no password has been given;
 * - `password_rejected`: the last password was wrong;
 * - `not_found`: no room has this code;
 * - `rate_limited`: too many attempts (too many wrong passwords, or join requests). The
 *   transport retries with backoff.
 */
export type RoomAccess =
  | "granted"
  | "password_required"
  | "password_rejected"
  | "not_found"
  | "rate_limited"
  /** A moderator banned this browser from the room. */
  | "banned"
  /** The room is locked, and this browser wasn't in it before. */
  | "locked"
  /** A moderator removed this browser. It may join again (`retryAccess`). */
  | "removed"
  /** The room key just entered was wrong or revoked. */
  | "key_rejected"
  /** The owner changed the password: the new one is needed. */
  | "password_changed";

/** Access states that wait on the user, or on nothing: no automatic reconnect. */
export const HALTED_ACCESS: ReadonlySet<RoomAccess> = new Set(["password_required", "password_rejected", "not_found", "banned", "locked", "removed", "key_rejected", "password_changed"]);

/** Room management state for owners and moderators, as the server last sent it. */
export type RoomAdminState = Omit<AdminFrame, "type">;

/** The outcome of this browser's last moderation request, in words. */
export interface ModerationOutcome {
  readonly action: ModerationAction;
  readonly ok: boolean;
  readonly message: string;
  /** A moderator key the owner just created, shown once. */
  readonly key?: string;
  readonly at: number;
}

/** A moderation request: a `moderate` frame without its type. */
export type ModerationRequest = Omit<ModerateFrame, "type">;

export interface RoomParticipant {
  readonly clientId: string;
  readonly displayName: string;
  /** Present for owners and moderators. */
  readonly role?: Role;
}

/** A message this browser sent that the room hasn't shown yet: waiting for a connection, or on its way. */
export interface PendingMessage {
  /** The send's idempotencyId. */
  readonly id: string;
  readonly text: string;
  readonly queuedAt: number;
}

export interface RoomSnapshot {
  readonly messages: readonly TransportMessage[];
  readonly draft: string;
  /** Networked transport only: this browser's sends not yet in `messages`, oldest first. */
  readonly pending?: readonly PendingMessage[];
  /** Networked transport only. Undefined until the first join attempt resolves. */
  readonly access?: RoomAccess;
  /** Networked transport only: everyone in the room, this browser included. */
  readonly participants?: readonly RoomParticipant[];
  /** Networked transport only: the others currently typing. */
  readonly typing?: readonly RoomParticipant[];
  /** Networked transport only: this browser's role in the room, once joined. */
  readonly role?: Role;
  /** Owners and moderators only. */
  readonly admin?: RoomAdminState;
  readonly moderationResult?: ModerationOutcome;
  /** The owner or moderator key this browser holds for the room, if any. */
  readonly heldKey?: string;
  /**
   * Networked transport only: true once the room's history has arrived at least once, so an empty
   * `messages` means "no messages yet" and not "still loading".
   */
  readonly historyLoaded?: boolean;
}

const EMPTY_SNAPSHOT: RoomSnapshot = { messages: [], draft: "" };

export type TransportStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface Transport {
  readonly status: TransportStatus;
  /**
   * The room's current snapshot. Pure and cheap: it returns the SAME object until the room
   * changes, which `useSyncExternalStore` requires (a new object per call re-renders forever).
   * It never opens a connection; call `activate` for that.
   */
  getSnapshot(roomId: string): RoomSnapshot;
  /** Makes `roomId` the active room: a networked transport connects to it. Call from an effect, never during render. */
  activate(roomId: string): void;
  /** Supplies a private room's password and retries joining. It's held only until a token arrives. */
  setRoomPassword(roomId: string, password: string): void;
  /** Reports whether this user is typing in `roomId`. The transport throttles what it sends. */
  setTyping(roomId: string, active: boolean): void;
  /** Changes the name others see. A networked transport rejoins to announce it. */
  setDisplayName(name: string): void;
  setDraft(roomId: string, value: string): void;
  /**
   * Sends `text` and clears the draft. A networked transport queues it (shown in `pending`)
   * while the active room is disconnected and sends the queue in order once it's back.
   */
  sendMessage(roomId: string, text: string): void;
  /** Called on every change to any room's snapshot. */
  subscribe(listener: () => void): () => void;
  /** Called whenever `status` changes. No-op for a transport whose status never changes. */
  subscribeStatus(listener: (status: TransportStatus) => void): () => void;
  /** Releases any held connections/timers. Safe to call more than once. */
  dispose(): void;
  /** Networked: this browser's current client id (it can change once, on the first token). */
  readonly clientId?: string;
  /** Holds an owner or moderator key for `roomId` and rejoins with it. */
  setRoomKey(roomId: string, key: string): void;
  /** Sends a moderation request. The outcome arrives as `moderationResult`. */
  moderate(roomId: string, request: ModerationRequest): void;
  /** Tries again after `removed` or `locked`, or any halted state that may have changed. */
  retryAccess(roomId: string): void;
  /**
   * Networked: fetches the pass for a public room the user is about to open (pointer over its
   * row, or focus), so opening it skips that round trip. Never connects and never changes a
   * snapshot. Don't call it for private rooms.
   */
  prepare?(roomId: string): void;
}

const LOCAL_IDENTITY = { label: "Ren Ito", handle: "ren.noir" } as const;

/**
 * Wraps a `RoomRepository`. Synchronous and deterministic — this is today's demo behavior,
 * now backed by real persistence instead of a `useState` that resets on reload (R3).
 */
export function createLocalTransport(repository: RoomRepository = createDefaultRoomRepository()): Transport {
  const listeners = new Set<() => void>();
  const cache = new Map<string, RoomSnapshot>();

  function notify(): void {
    for (const listener of listeners) listener();
  }

  function hydrate(roomId: string): RoomSnapshot {
    const cached = cache.get(roomId);
    if (cached) return cached;
    const messages = repository.loadMessages(roomId).map(toTransportMessage);
    const draft = repository.loadDraft(roomId);
    const snapshot: RoomSnapshot = { messages, draft };
    cache.set(roomId, snapshot);
    return snapshot;
  }

  return {
    status: "connected",

    getSnapshot(roomId) {
      return hydrate(roomId);
    },

    activate() {
      // Nothing to connect to: the local transport is always available.
    },

    setRoomPassword() {
      // Local rooms have no passwords.
    },

    setTyping() {
      // Nobody else is here to see it.
    },

    setDisplayName() {
      // The local demo has a fixed identity.
    },

    setRoomKey() {
      // Local rooms have no owners.
    },

    moderate() {
      // Local rooms aren't moderated.
    },

    retryAccess() {
      // Always available.
    },

    setDraft(roomId, value) {
      repository.saveDraft(roomId, value);
      const current = hydrate(roomId);
      cache.set(roomId, { ...current, draft: value });
      notify();
    },

    sendMessage(roomId, text) {
      const trimmed = text.trim();
      if (!trimmed) return;
      const stored: StoredMessage = {
        id: crypto.randomUUID(),
        authorLabel: LOCAL_IDENTITY.label,
        authorHandle: LOCAL_IDENTITY.handle,
        text: trimmed,
        sentAt: Date.now(),
        currentUser: true,
      };
      repository.appendMessage(roomId, stored);
      repository.saveDraft(roomId, "");
      const current = hydrate(roomId);
      cache.set(roomId, { messages: [...current.messages, toTransportMessage(stored)], draft: "" });
      notify();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    subscribeStatus() {
      // Status never changes for a local transport — there is nothing to notify.
      return () => {};
    },

    dispose() {
      listeners.clear();
    },
  };
}

function toTransportMessage(message: StoredMessage): TransportMessage {
  return {
    id: message.id,
    authorLabel: message.authorLabel,
    authorHandle: message.authorHandle,
    text: message.text,
    sentAt: message.sentAt,
    currentUser: message.currentUser,
  };
}

// ---------------------------------------------------------------------------
// WebSocketTransport
// ---------------------------------------------------------------------------

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: "open" | "message" | "close" | "error", listener: (event: unknown) => void): void;
}

export interface WebSocketTransportOptions {
  /** e.g. "https://luxe-chat-worker.example.workers.dev" — no trailing slash. */
  readonly gatewayHttpUrl: string;
  readonly clientId: string;
  /** The key the server issued with `clientId`. Without it the server issues a new identity. */
  readonly clientKey?: string;
  /** Called when the server issues this browser a (new) identity, to persist it. */
  readonly onIdentity?: (identity: { clientId: string; clientKey: string }) => void;
  readonly authorLabel: string;
  readonly authorHandle: string;
  /** Injectable for tests; defaults to the browser's global `WebSocket`. */
  readonly createWebSocket?: (url: string) => WebSocketLike;
  /** Injectable for tests; defaults to the global `fetch`. */
  readonly fetchImpl?: typeof fetch;
  /** First retry delay after a connection drops. Consecutive failures back off up to `maxReconnectDelayMs`. */
  readonly reconnectDelayMs?: number;
  readonly maxReconnectDelayMs?: number;
  /** How often an open connection sends `ping`. */
  readonly heartbeatIntervalMs?: number;
  /** A connection that receives nothing for this long after a `ping` is treated as dead. */
  readonly heartbeatTimeoutMs?: number;
  /** Delay before retrying a send the server rate-limited. */
  readonly rateLimitRetryMs?: number;
  /** Injectable for tests; defaults to `Math.random`. Used for reconnect jitter. */
  readonly random?: () => number;
  /** The name others see. Defaults to the server's "Guest XXXX". */
  readonly displayName?: string;
  /** Where room passes (join tokens) are kept across reloads. Defaults to `sessionStorage`. `null` keeps them in memory only. */
  readonly passStore?: PassStore | null;
  /** Where unsent messages are kept across reloads. Defaults to `sessionStorage`. `null` keeps them in memory only. */
  readonly outboxStore?: PassStore | null;
  /** Where owner and moderator keys are kept. Defaults to `localStorage`. `null` keeps them in memory only. */
  readonly keyStore?: PassStore | null;
  /** A remote typist is shown for this long after their last "typing" signal. */
  readonly typingExpiryMs?: number;
  /** While typing, "typing: true" is re-sent at most this often. */
  readonly typingRefreshMs?: number;
  /** "typing: false" is sent after this long without a keystroke. */
  readonly typingIdleMs?: number;
  /** After `joined`, how long to wait for the rest of the history before showing what arrived. */
  readonly historySettleMs?: number;
}

export interface PassStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** sessionStorage key for room passes: `{ [roomId]: { token, expiresAt, clientId } }`. */
export const ROOM_PASSES_KEY = "luxe-chat:room-passes:v1";
/** A cached pass is used only if it has at least this long left. */
const PASS_MARGIN_MS = 60_000;

/**
 * sessionStorage key for unsent messages: `{ clientId, rooms: { [roomId]: PendingMessage[] } }`.
 * sessionStorage, like room passes: it survives a reload and ends with the tab, so unsent text
 * from a private room isn't left in the browser.
 */
export const OUTBOX_KEY = "luxe-chat:outbox:v1";
/** Past this many unsent messages in a room, a send keeps the text in the draft instead. */
export const MAX_OUTBOX_PER_ROOM = 50;
const OUTBOX_ID = /^[A-Za-z0-9-]{1,128}$/;

function isPendingMessage(value: unknown): value is PendingMessage {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === "string" && OUTBOX_ID.test(v.id) && typeof v.text === "string" && v.text.trim().length > 0 && typeof v.queuedAt === "number";
}

interface RoomPass {
  readonly token: string;
  readonly expiresAt: number;
  readonly clientId: string;
}

/** localStorage key for owner and moderator keys: `{ [roomId]: key }`. */
export const ROOM_KEYS_KEY = "luxe-chat:room-keys:v1";
export const ROOM_KEY_PATTERN = /^[om]_[A-Za-z0-9_-]{43}$/;

function defaultKeyStore(): PassStore | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function defaultPassStore(): PassStore | null {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** What a token request can conclude, besides a token. */
type TokenOutcome = { kind: "token"; token: string } | { kind: "blocked"; access: Exclude<RoomAccess, "granted" | "rate_limited"> } | { kind: "retry"; access?: "rate_limited" };

function toWsUrl(httpUrl: string, path: string): string {
  return `${httpUrl.replace(/^http/, "ws")}${path}`;
}

/**
 * Connects to one room at a time (whichever room id was most recently requested), talking to
 * `apps/worker` over the wire protocol defined in `packages/protocol`. Handles join, resume
 * (so a reconnect doesn't lose or duplicate messages), and ping/pong, and reports its real
 * connection state rather than assuming one (R6's truthful-status rule).
 */
export function createWebSocketTransport(options: WebSocketTransportOptions): Transport {
  const createWebSocket = options.createWebSocket ?? ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
  const fetchImpl = options.fetchImpl ?? fetch;
  const reconnectDelayMs = options.reconnectDelayMs ?? 2000;
  const maxReconnectDelayMs = options.maxReconnectDelayMs ?? 30_000;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000;
  const heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 10_000;
  const rateLimitRetryMs = options.rateLimitRetryMs ?? 1000;
  const random = options.random ?? Math.random;
  const typingExpiryMs = options.typingExpiryMs ?? 6000;
  const typingRefreshMs = options.typingRefreshMs ?? 3000;
  const typingIdleMs = options.typingIdleMs ?? 5000;
  const historySettleMs = options.historySettleMs ?? 400;
  const passStore = options.passStore === undefined ? defaultPassStore() : options.passStore;
  const outboxStore = options.outboxStore === undefined ? defaultPassStore() : options.outboxStore;
  const keyStore = options.keyStore === undefined ? defaultKeyStore() : options.keyStore;
  // The server may replace an unproven id with a new one on the first token.
  let clientId = options.clientId;
  let clientKey = options.clientKey;
  let displayName = options.displayName;

  const listeners = new Set<() => void>();
  const statusListeners = new Set<(status: TransportStatus) => void>();
  const rooms = new Map<string, RoomSnapshot>();
  const drafts = new Map<string, string>();

  let status: TransportStatus = "disconnected";
  let activeRoomId: string | null = null;
  let socket: WebSocketLike | null = null;
  // Keyed per room (not a single shared value) so reconnecting to the *same* room resumes from
  // where it left off, while switching to a *different* room starts that room fresh. Both of
  // these broke under a single shared variable reset on every connect() call.
  const lastSeenSequenceByRoom = new Map<string, number>();
  const everJoinedRooms = new Set<string>();
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  // Consecutive failed attempts since the last successful join, for backoff.
  let failures = 0;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
  // The outbox: this browser's sends that the room hasn't shown yet, per room, oldest first.
  // Messages written while disconnected wait here. Connected, they go one at a time: the next is
  // sent when the previous one is acknowledged, so a rate limit or a reconnect can't reorder
  // them. The server's dedup (author + idempotencyId) makes every re-send safe. An entry stays
  // until its message arrives (`acked` holds the sequence the server gave it), so it never
  // disappears from the transcript between the ack and the broadcast.
  interface OutboxEntry extends PendingMessage {
    acked?: number;
  }
  const outbox = new Map<string, OutboxEntry[]>(Object.entries(readOutbox()));
  // The send currently on the wire, waiting for its ack or error.
  let awaiting: { roomId: string; id: string; ws: WebSocketLike } | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  // Private-room passwords, held only until a token arrives.
  const passwords = new Map<string, string>();
  // Remote typists per room, each with its expiry timer.
  const typists = new Map<string, Map<string, { name: string; timer: ReturnType<typeof setTimeout> }>>();
  // What this browser last told the server about its own typing.
  let typingSent: { roomId: string; active: boolean; at: number } | null = null;
  let typingIdleTimer: ReturnType<typeof setTimeout> | null = null;
  // The history replay in progress: `joined` says which sequence the room is at, and the messages
  // up to it follow as separate frames. They're published together, in one update, when the last
  // one arrives. The timer ends the wait if it never does (the newest messages were deleted).
  let replay: { roomId: string; target: number; timer: ReturnType<typeof setTimeout> } | null = null;
  // Rooms with a pass request from `prepare` in flight.
  const preparing = new Set<string>();

  function readPasses(): Record<string, RoomPass> {
    try {
      const raw = passStore?.getItem(ROOM_PASSES_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, RoomPass>) : {};
    } catch {
      return {};
    }
  }
  function writePasses(passes: Record<string, RoomPass>): void {
    try {
      passStore?.setItem(ROOM_PASSES_KEY, JSON.stringify(passes));
    } catch {
      // Best effort: without storage the pass lasts for this page only.
    }
  }
  const memoryPasses = new Map<string, RoomPass>();
  function cachedPass(roomId: string): RoomPass | undefined {
    const pass = memoryPasses.get(roomId) ?? readPasses()[roomId];
    if (!pass || pass.clientId !== clientId || typeof pass.token !== "string" || !(pass.expiresAt - Date.now() > PASS_MARGIN_MS)) return undefined;
    return pass;
  }
  function savePass(roomId: string, pass: RoomPass): void {
    memoryPasses.set(roomId, pass);
    const now = Date.now();
    const kept = Object.fromEntries(Object.entries(readPasses()).filter(([, p]) => p && p.expiresAt > now));
    writePasses({ ...kept, [roomId]: pass });
  }
  function forgetPass(roomId: string): void {
    memoryPasses.delete(roomId);
    const passes = readPasses();
    if (roomId in passes) {
      delete passes[roomId];
      writePasses(passes);
    }
  }

  function readOutbox(): Record<string, OutboxEntry[]> {
    try {
      const raw = outboxStore?.getItem(OUTBOX_KEY);
      const parsed = (raw ? JSON.parse(raw) : null) as { clientId?: unknown; rooms?: unknown } | null;
      if (!parsed || parsed.clientId !== clientId || typeof parsed.rooms !== "object" || parsed.rooms === null) return {};
      const rooms: Record<string, OutboxEntry[]> = {};
      for (const [roomId, list] of Object.entries(parsed.rooms as Record<string, unknown>)) {
        if (!Array.isArray(list)) continue;
        const valid = list.filter(isPendingMessage).slice(0, MAX_OUTBOX_PER_ROOM);
        if (valid.length) rooms[roomId] = valid.map(({ id, text, queuedAt }) => ({ id, text, queuedAt }));
      }
      return rooms;
    } catch {
      return {};
    }
  }
  function writeOutbox(): void {
    const rooms: Record<string, PendingMessage[]> = {};
    for (const [roomId, list] of outbox) if (list.length) rooms[roomId] = list.map(({ id, text, queuedAt }) => ({ id, text, queuedAt }));
    try {
      if (Object.keys(rooms).length) outboxStore?.setItem(OUTBOX_KEY, JSON.stringify({ clientId: clientId, rooms }));
      else outboxStore?.removeItem?.(OUTBOX_KEY);
    } catch {
      // Best effort: without storage the queue lasts for this page only.
    }
  }
  function outboxFor(roomId: string): OutboxEntry[] {
    let list = outbox.get(roomId);
    if (!list) outbox.set(roomId, (list = []));
    return list;
  }
  /** Copies the room's outbox into its snapshot (a new array, so React sees the change). */
  function publishPending(roomId: string): void {
    updateRoom(roomId, { pending: outboxFor(roomId).map(({ id, text, queuedAt }) => ({ id, text, queuedAt })) });
  }
  /** Drops acknowledged entries whose message has arrived. Returns whether any were dropped. */
  function settleOutbox(roomId: string): boolean {
    const seen = lastSeenSequenceByRoom.get(roomId) ?? 0;
    const list = outboxFor(roomId);
    const kept = list.filter((e) => e.acked === undefined || e.acked > seen);
    if (kept.length === list.length) return false;
    outbox.set(roomId, kept);
    writeOutbox();
    publishPending(roomId);
    return true;
  }
  /** Sends the oldest unacknowledged entry, unless one is already on the wire. */
  function pump(roomId: string): void {
    if (awaiting || !socket || status !== "connected" || activeRoomId !== roomId) return;
    const next = outboxFor(roomId).find((e) => e.acked === undefined);
    if (!next) return;
    awaiting = { roomId, id: next.id, ws: socket };
    sendFrame(roomId, next.id, next.text);
  }
  function clearAwaiting(): void {
    awaiting = null;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  }

  function readKeys(): Record<string, string> {
    try {
      const parsed: unknown = JSON.parse(keyStore?.getItem(ROOM_KEYS_KEY) ?? "{}");
      if (typeof parsed !== "object" || parsed === null) return {};
      return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string" && ROOM_KEY_PATTERN.test(v))) as Record<string, string>;
    } catch {
      return {};
    }
  }
  const memoryKeys = new Map<string, string>(Object.entries(readKeys()));
  function writeKeys(): void {
    try {
      keyStore?.setItem(ROOM_KEYS_KEY, JSON.stringify(Object.fromEntries(memoryKeys)));
    } catch {
      // Best effort: the key lasts for this page only.
    }
  }
  // Keys the user just entered: a rejection is reported. A stored key that stops working
  // (revoked) is dropped quietly, and the browser joins as a participant.
  const freshKeys = new Set<string>();

  /** Replaces a room's snapshot with a new object carrying `patch`. */
  function updateRoom(roomId: string, patch: Partial<RoomSnapshot>): void {
    rooms.set(roomId, { ...getRoomSnapshot(roomId), ...patch });
  }

  function publishTyping(roomId: string): void {
    const list = [...(typists.get(roomId) ?? new Map())].map(([clientId, t]) => ({ clientId, displayName: t.name }));
    updateRoom(roomId, { typing: list });
    notifyRoom();
  }

  function clearTypists(roomId: string): void {
    for (const t of typists.get(roomId)?.values() ?? []) clearTimeout(t.timer);
    typists.delete(roomId);
    if ((getRoomSnapshot(roomId).typing ?? []).length) publishTyping(roomId);
  }

  function sendTyping(roomId: string, active: boolean): void {
    if (typingIdleTimer) clearTimeout(typingIdleTimer);
    typingIdleTimer = null;
    typingSent = { roomId, active, at: Date.now() };
    if (!socket || status !== "connected" || activeRoomId !== roomId) return;
    socket.send(JSON.stringify({ type: "typing", active } satisfies ClientFrame));
  }

  function stopHeartbeat(): void {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (deadlineTimer) clearTimeout(deadlineTimer);
    heartbeatTimer = null;
    deadlineTimer = null;
  }

  /** Any frame from the server proves the connection is alive. */
  function heardFromServer(): void {
    if (deadlineTimer) clearTimeout(deadlineTimer);
    deadlineTimer = null;
  }

  function startHeartbeat(ws: WebSocketLike): void {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
      if (socket !== ws) return stopHeartbeat();
      try {
        ws.send(JSON.stringify({ type: "ping" } satisfies ClientFrame));
      } catch {
        // Closing below covers a socket that can't send.
      }
      if (!deadlineTimer) {
        deadlineTimer = setTimeout(() => {
          // Silent for too long: drop it. The "close" handler reconnects.
          dropSocket(ws);
        }, heartbeatTimeoutMs);
      }
    }, heartbeatIntervalMs);
  }

  /** Closes the current socket without scheduling a reconnect (the caller connects itself). */
  function dropSocketQuietly(): void {
    const ws = socket;
    if (!ws) return;
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    onSocketClosed(ws, false);
  }

  /** Closes `ws` and runs the same recovery as a server-side close. */
  function dropSocket(ws: WebSocketLike): void {
    if (socket !== ws) return;
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    onSocketClosed(ws);
  }

  function onSocketClosed(ws: WebSocketLike, reconnect = true): void {
    if (disposed || socket !== ws) return;
    socket = null;
    stopHeartbeat();
    clearAwaiting();
    endReplay(false);
    typingSent = null;
    if (activeRoomId) clearTypists(activeRoomId);
    setStatus("disconnected");
    if (reconnect && activeRoomId && !HALTED_ACCESS.has(getRoomSnapshot(activeRoomId).access as RoomAccess)) scheduleReconnect(activeRoomId);
  }

  function sendFrame(roomId: string, idempotencyId: string, text: string): void {
    if (!socket || status !== "connected" || activeRoomId !== roomId) return;
    const frame: ClientFrame = { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId, text };
    socket.send(JSON.stringify(frame));
  }

  /** Ends the history replay, if one is in progress, and publishes what arrived. */
  function endReplay(loaded = true): void {
    if (!replay) return;
    const { roomId, timer } = replay;
    clearTimeout(timer);
    replay = null;
    if (loaded && !getRoomSnapshot(roomId).historyLoaded) updateRoom(roomId, { historyLoaded: true });
    notifyRoom();
  }

  function setStatus(next: TransportStatus): void {
    if (status === next) return;
    status = next;
    for (const listener of statusListeners) listener(status);
  }

  function notifyRoom(): void {
    for (const listener of listeners) listener();
  }

  /** Stable per room: every change replaces the room's entry with a new object, and reads return it as is. */
  function getRoomSnapshot(roomId: string): RoomSnapshot {
    let snapshot = rooms.get(roomId);
    if (!snapshot) {
      const queued = outbox.get(roomId) ?? [];
      const held = memoryKeys.get(roomId);
      snapshot = { messages: [], draft: drafts.get(roomId) ?? "", ...(queued.length ? { pending: queued.map(({ id, text, queuedAt }) => ({ id, text, queuedAt })) } : {}), ...(held ? { heldKey: held } : {}) };
      rooms.set(roomId, snapshot);
    }
    return snapshot;
  }

  function setRoomMessages(roomId: string, messages: readonly TransportMessage[]): void {
    updateRoom(roomId, { messages });
  }

  function setAccess(roomId: string, access: RoomAccess): void {
    if (getRoomSnapshot(roomId).access === access) return;
    updateRoom(roomId, { access });
    notifyRoom();
  }

  /** A cached pass, or a token from the server (with the room's password, if one was given). */
  async function obtainToken(roomId: string): Promise<TokenOutcome> {
    const cached = cachedPass(roomId);
    if (cached) return { kind: "token", token: cached.token };
    const password = passwords.get(roomId);
    const roomKey = memoryKeys.get(roomId);
    let response: Response;
    try {
      response = await fetchImpl(`${options.gatewayHttpUrl}/rooms/${encodeURIComponent(roomId)}/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId, ...(clientKey ? { clientKey } : {}), ...(password === undefined ? {} : { password }), ...(roomKey === undefined ? {} : { roomKey }) }),
      });
    } catch {
      return { kind: "retry" };
    }
    let body: { token?: unknown; expiresAt?: unknown; error?: unknown; clientId?: unknown; clientKey?: unknown } = {};
    try {
      body = (await response.json()) as typeof body;
    } catch {
      // Not JSON: decided by the status alone.
    }
    if (response.ok && typeof body.token === "string") {
      passwords.delete(roomId);
      freshKeys.delete(roomId);
      if (typeof body.clientId === "string" && typeof body.clientKey === "string" && body.clientId !== clientId) {
        // The server issued this browser its identity (first visit, or an unproven id).
        clientId = body.clientId;
        clientKey = body.clientKey;
        options.onIdentity?.({ clientId, clientKey });
      }
      const expiresAt = typeof body.expiresAt === "number" ? body.expiresAt : Date.now() + 11 * 3600_000;
      savePass(roomId, { token: body.token, expiresAt, clientId: clientId });
      return { kind: "token", token: body.token };
    }
    if (response.status === 404) return { kind: "blocked", access: "not_found" };
    if (response.status === 403 && body.error === "key_rejected") {
      memoryKeys.delete(roomId);
      writeKeys();
      updateRoom(roomId, { heldKey: undefined });
      if (freshKeys.delete(roomId)) return { kind: "blocked", access: "key_rejected" };
      return obtainToken(roomId); // a stored key stopped working: join as a participant
    }
    if (response.status === 403 && body.error === "banned") return { kind: "blocked", access: "banned" };
    if (response.status === 403 && body.error === "locked") return { kind: "blocked", access: "locked" };
    if (response.status === 401 && body.error === "password_rejected") {
      passwords.delete(roomId);
      return { kind: "blocked", access: "password_rejected" };
    }
    if (response.status === 401) return { kind: "blocked", access: "password_required" };
    if (response.status === 429) return { kind: "retry", access: "rate_limited" };
    return { kind: "retry" };
  }

  /**
   * `switching`: the user opened a different room. That's a new connection ("connecting"), not
   * the recovery of a dropped one ("reconnecting"), even for a room visited earlier.
   */
  async function connect(roomId: string, switching = false): Promise<void> {
    if (disposed) return;
    activeRoomId = roomId;
    setStatus(everJoinedRooms.has(roomId) && !switching ? "reconnecting" : "connecting");

    const outcome = await obtainToken(roomId);
    if (disposed || activeRoomId !== roomId) return;
    if (outcome.kind === "blocked") {
      // Waiting on the user (a password) or on nothing (no such room): no retry loop.
      setStatus("disconnected");
      setAccess(roomId, outcome.access);
      return;
    }
    if (outcome.kind === "retry") {
      setStatus("disconnected");
      if (outcome.access) setAccess(roomId, outcome.access);
      failures++;
      scheduleReconnect(roomId);
      return;
    }
    const token = outcome.token;
    setAccess(roomId, "granted");

    const ws = createWebSocket(toWsUrl(options.gatewayHttpUrl, `/rooms/${encodeURIComponent(roomId)}/connect`));
    socket = ws;

    ws.addEventListener("open", () => {
      if (disposed || activeRoomId !== roomId) return;
      const joinFrame: ClientFrame = everJoinedRooms.has(roomId)
        ? {
            type: "resume",
            protocolVersion: PROTOCOL_VERSION,
            roomId,
            token,
            clientId: clientId,
            lastSeenSequence: lastSeenSequenceByRoom.get(roomId) ?? 0,
            ...(displayName ? { displayName } : {}),
          }
        : { type: "join", protocolVersion: PROTOCOL_VERSION, roomId, token, clientId: clientId, ...(displayName ? { displayName } : {}) };
      ws.send(JSON.stringify(joinFrame));
    });

    ws.addEventListener("message", (event) => {
      if (disposed || activeRoomId !== roomId) return;
      const data = (event as { data?: unknown }).data;
      if (typeof data !== "string") return;
      let frame: ServerFrame;
      try {
        frame = JSON.parse(data) as ServerFrame;
      } catch {
        return;
      }
      heardFromServer();
      handleServerFrame(roomId, frame, ws);
    });

    ws.addEventListener("close", () => {
      if (disposed || activeRoomId !== roomId) return;
      onSocketClosed(ws);
    });

    ws.addEventListener("error", () => {
      // The subsequent "close" event (dispatched by every standard WebSocket implementation
      // after an error) is what actually drives reconnection — this listener only exists so an
      // unhandled-error isn't thrown in environments that require one.
    });
  }

  function handleServerFrame(roomId: string, frame: ServerFrame, ws: WebSocketLike): void {
    switch (frame.type) {
      case "joined": {
        everJoinedRooms.add(roomId);
        // `joined` doesn't advance the last-seen sequence. Replayed history follows it, and the
        // message handler advances the sequence as each message actually arrives. If the socket
        // drops mid-replay, the next resume asks for exactly what's still missing.
        if (!lastSeenSequenceByRoom.has(roomId)) lastSeenSequenceByRoom.set(roomId, 0);
        failures = 0;
        endReplay(false);
        // History up to `frame.sequence` follows, unless this browser already has it.
        const upToDate = frame.sequence <= (lastSeenSequenceByRoom.get(roomId) ?? 0);
        if (!upToDate) {
          const timer = setTimeout(() => {
            if (replay?.timer === timer) endReplay();
          }, historySettleMs);
          replay = { roomId, target: frame.sequence, timer };
        }
        updateRoom(roomId, {
          role: frame.role ?? "participant",
          ...(frame.role === "owner" || frame.role === "moderator" ? {} : { admin: undefined }),
          ...(upToDate ? { historyLoaded: true } : {}),
        });
        if (upToDate) notifyRoom();
        setStatus("connected");
        startHeartbeat(ws);
        // The outbox goes out in order: anything queued while disconnected, and anything sent
        // but never acknowledged before the drop. The server dedups repeats.
        clearAwaiting();
        pump(roomId);
        return;
      }
      case "message": {
        lastSeenSequenceByRoom.set(roomId, Math.max(lastSeenSequenceByRoom.get(roomId) ?? 0, frame.sequence));
        // Replayed history is published once, when its last message arrives (see `replay`).
        const replaying = replay?.roomId === roomId;
        const replayDone = replaying && frame.sequence >= replay!.target;
        const existing = getRoomSnapshot(roomId).messages;
        if (existing.some((m) => m.id === frame.id)) {
          if (replayDone) endReplay();
          return;
        }
        const own = frame.authorClientId === clientId;
        const message: TransportMessage = {
          id: frame.id,
          authorLabel: own ? (displayName ?? frame.authorName ?? options.authorLabel) : (frame.authorName ?? `Guest ${frame.authorClientId.slice(0, 4).toUpperCase()}`),
          // The client id is an opaque UUID: its first 8 characters are enough to tell people apart.
          authorHandle: frame.authorClientId.slice(0, 8),
          text: frame.text,
          sentAt: frame.sentAt,
          currentUser: frame.authorClientId === clientId,
          sequence: frame.sequence,
          authorClientId: frame.authorClientId,
        };
        setRoomMessages(roomId, [...existing, message]);
        // Replaced in the same update: this browser's own message takes its pending entry's place.
        settleOutbox(roomId);
        if (replayDone) endReplay();
        else if (!replaying) notifyRoom();
        return;
      }
      case "ack": {
        const entry = outboxFor(roomId).find((e) => e.id === frame.idempotencyId);
        if (entry) entry.acked = frame.sequence;
        if (awaiting?.id === frame.idempotencyId) clearAwaiting();
        // A re-send the server already had: its message arrived earlier (history or resume).
        if (settleOutbox(roomId)) notifyRoom();
        pump(roomId);
        return;
      }
      case "error": {
        if (frame.idempotencyId !== undefined) {
          const list = outboxFor(roomId);
          const entry = list.find((e) => e.id === frame.idempotencyId);
          if (!entry) return;
          if (frame.code === "rate_limited") {
            // The same entry again after a pause, with the same idempotencyId, so a retry can
            // never duplicate it, and nothing behind it overtakes it.
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              retryTimer = null;
              if (disposed || awaiting?.id !== entry.id || awaiting.ws !== socket) return;
              sendFrame(roomId, entry.id, entry.text);
            }, rateLimitRetryMs);
          } else {
            // Not retryable (e.g. too large): put the text back rather than lose it silently,
            // then carry on with the rest of the queue.
            outbox.set(roomId, list.filter((e) => e !== entry));
            writeOutbox();
            publishPending(roomId);
            if (!(drafts.get(roomId) ?? "").trim()) {
              drafts.set(roomId, entry.text);
              updateRoom(roomId, { draft: entry.text });
            }
            notifyRoom();
            if (awaiting?.id === entry.id) clearAwaiting();
            pump(roomId);
          }
          return;
        }
        // A rejected join or resume (bad or expired token, version mismatch): reconnecting with
        // a fresh token is the only recovery, with backoff so a persistent fault doesn't spin.
        if (status !== "connected" && (frame.code === "unauthorized" || frame.code === "protocol_mismatch")) {
          if (frame.code === "unauthorized") forgetPass(roomId);
          failures++;
          dropSocket(ws);
        }
        return;
      }
      case "presence": {
        updateRoom(roomId, { participants: frame.participants.map((p) => ({ clientId: p.clientId, displayName: p.displayName })) });
        notifyRoom();
        return;
      }
      case "typing": {
        // Another tab of this same client is still "someone else" to the server; not to the user.
        if (frame.clientId === clientId) return;
        let room = typists.get(roomId);
        if (!room) typists.set(roomId, (room = new Map()));
        const previous = room.get(frame.clientId);
        if (previous) clearTimeout(previous.timer);
        if (frame.active) {
          const timer = setTimeout(() => {
            if (typists.get(roomId)?.get(frame.clientId)?.timer !== timer) return;
            typists.get(roomId)!.delete(frame.clientId);
            publishTyping(roomId);
          }, typingExpiryMs);
          room.set(frame.clientId, { name: frame.displayName, timer });
        } else {
          room.delete(frame.clientId);
        }
        publishTyping(roomId);
        return;
      }
      case "pong":
        return;
      case "role": {
        updateRoom(roomId, { role: frame.role, ...(frame.role === "participant" ? { admin: undefined } : {}) });
        if (frame.role === "participant" && memoryKeys.has(roomId)) {
          // The key was revoked: forget it, so the next pass is a participant's.
          memoryKeys.delete(roomId);
          writeKeys();
          updateRoom(roomId, { heldKey: undefined });
        }
        notifyRoom();
        return;
      }
      case "admin": {
        const { type: _type, ...admin } = frame;
        updateRoom(roomId, { admin });
        notifyRoom();
        return;
      }
      case "moderation_result": {
        updateRoom(roomId, { moderationResult: { action: frame.action, ok: frame.ok, message: frame.message, ...(frame.key ? { key: frame.key } : {}), at: Date.now() } });
        notifyRoom();
        return;
      }
      case "message_deleted": {
        const messages = getRoomSnapshot(roomId).messages;
        if (!messages.some((m) => m.id === frame.id)) return;
        setRoomMessages(roomId, messages.filter((m) => m.id !== frame.id));
        notifyRoom();
        return;
      }
      case "removed": {
        // The server closes the socket next. Don't reconnect: say why instead.
        if (frame.reason === "password_changed") forgetPass(roomId);
        if (frame.reason === "banned") forgetPass(roomId);
        updateRoom(roomId, { participants: [], typing: [] });
        setAccess(roomId, frame.reason === "banned" ? "banned" : frame.reason === "removed" ? "removed" : "password_changed");
        return;
      }
    }
  }

  /**
   * The first retry after a working connection drops waits `reconnectDelayMs`. Each further
   * consecutive failure doubles it, up to `maxReconnectDelayMs`, plus up to 20% random jitter, so
   * clients that dropped together (a server restart) don't all retry at the same instant.
   */
  function reconnectDelay(): number {
    if (failures <= 0) return reconnectDelayMs;
    const base = Math.min(maxReconnectDelayMs, reconnectDelayMs * 2 ** Math.min(failures, 10));
    return Math.min(maxReconnectDelayMs, base + base * 0.2 * random());
  }

  function scheduleReconnect(roomId: string): void {
    if (disposed) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (disposed || activeRoomId !== roomId) return;
      void connect(roomId);
    }, reconnectDelay());
  }

  /**
   * Connects again with new credentials. Only the active room (or the first room) connects now;
   * a room that isn't open yet uses them when `activate` opens it, so the open socket for the
   * current room is never left behind.
   */
  function restart(roomId: string): void {
    failures = 0;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (activeRoomId !== null && activeRoomId !== roomId) return;
    if (socket) dropSocketQuietly();
    void connect(roomId);
  }

  function ensureConnected(roomId: string): void {
    // Any status other than "disconnected" for this room means a connection attempt is
    // already active or in flight — including "reconnecting", which a same-room retry after a
    // dropped connection also passes through. Treating only "connected"/"connecting" as
    // in-flight here previously let a second, redundant connect() race the first.
    if (activeRoomId === roomId && status !== "disconnected") return;
    // A room waiting on its password, or one that doesn't exist, stays put until something changes.
    const access = getRoomSnapshot(roomId).access;
    if (activeRoomId === roomId && access !== undefined && HALTED_ACCESS.has(access)) return;
    const switching = activeRoomId !== null && activeRoomId !== roomId;
    if (switching) clearTypists(activeRoomId!);
    typingSent = null;
    endReplay(false);
    if (socket) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
      socket = null;
    }
    void connect(roomId, switching);
  }

  return {
    get status() {
      return status;
    },

    getSnapshot(roomId) {
      return getRoomSnapshot(roomId);
    },

    activate(roomId) {
      ensureConnected(roomId);
    },

    prepare(roomId) {
      // Only once this browser has its identity: an earlier request would be issued a second one.
      if (disposed || !clientKey || roomId === activeRoomId || preparing.has(roomId)) return;
      if (cachedPass(roomId) || memoryKeys.has(roomId) || passwords.has(roomId)) return;
      const access = rooms.get(roomId)?.access;
      if (access !== undefined && access !== "granted") return;
      preparing.add(roomId);
      // A pass is saved on success. Any other answer is left for `activate` to deal with.
      void obtainToken(roomId).finally(() => preparing.delete(roomId));
    },

    get clientId() {
      return clientId;
    },

    setRoomKey(roomId, key) {
      const trimmed = key.trim();
      if (!ROOM_KEY_PATTERN.test(trimmed)) {
        setAccess(roomId, "key_rejected");
        return;
      }
      memoryKeys.set(roomId, trimmed);
      writeKeys();
      freshKeys.add(roomId);
      updateRoom(roomId, { heldKey: trimmed });
      forgetPass(roomId);
      restart(roomId);
    },

    moderate(roomId, request) {
      if (!socket || status !== "connected" || activeRoomId !== roomId) {
        updateRoom(roomId, { moderationResult: { action: request.action, ok: false, message: "Not connected. Try again once the room is connected.", at: Date.now() } });
        notifyRoom();
        return;
      }
      socket.send(JSON.stringify({ type: "moderate", ...request } satisfies ClientFrame));
    },

    retryAccess(roomId) {
      updateRoom(roomId, { access: undefined });
      notifyRoom();
      restart(roomId);
    },

    setRoomPassword(roomId, password) {
      passwords.set(roomId, password);
      forgetPass(roomId);
      restart(roomId);
    },

    setTyping(roomId, active) {
      if (activeRoomId !== roomId) return;
      const now = Date.now();
      if (active) {
        const fresh = typingSent?.roomId === roomId && typingSent.active && now - typingSent.at < typingRefreshMs;
        if (!fresh) sendTyping(roomId, true);
        if (typingIdleTimer) clearTimeout(typingIdleTimer);
        typingIdleTimer = setTimeout(() => sendTyping(roomId, false), typingIdleMs);
      } else if (typingSent?.roomId === roomId && typingSent.active) {
        sendTyping(roomId, false);
      }
    },

    setDisplayName(name) {
      const trimmed = name.trim();
      if (!trimmed || trimmed === displayName) return;
      displayName = trimmed;
      // Rejoin so the room sees the new name. A resume replays nothing new, so it's cheap.
      if (activeRoomId && socket) {
        const roomId = activeRoomId;
        dropSocketQuietly();
        void connect(roomId);
      }
    },

    setDraft(roomId, value) {
      drafts.set(roomId, value);
      updateRoom(roomId, { draft: value });
      notifyRoom();
    },

    sendMessage(roomId, text) {
      const trimmed = text.trim();
      if (!trimmed) return;
      // A room that won't let this browser in (a password is needed, or it doesn't exist) has
      // no connection to wait for: the text stays in the draft.
      const access = getRoomSnapshot(roomId).access;
      if (access !== undefined && HALTED_ACCESS.has(access) && access !== "removed") return;
      const list = outboxFor(roomId);
      if (list.length >= MAX_OUTBOX_PER_ROOM) return;
      list.push({ id: crypto.randomUUID(), text: trimmed, queuedAt: Date.now() });
      writeOutbox();
      publishPending(roomId);
      pump(roomId);
      // The server ends this user's typing for everyone when the message arrives.
      if (typingIdleTimer) clearTimeout(typingIdleTimer);
      typingIdleTimer = null;
      typingSent = { roomId, active: false, at: Date.now() };
      drafts.set(roomId, "");
      updateRoom(roomId, { draft: "" });
      notifyRoom();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    subscribeStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },

    dispose() {
      disposed = true;
      stopHeartbeat();
      clearAwaiting();
      if (replay) clearTimeout(replay.timer);
      replay = null;
      if (typingIdleTimer) clearTimeout(typingIdleTimer);
      for (const room of typists.values()) for (const t of room.values()) clearTimeout(t.timer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket) {
        try {
          socket.close();
        } catch {
          // Already closed.
        }
      }
      listeners.clear();
      statusListeners.clear();
    },
  };
}

/** `EMPTY_SNAPSHOT` for a room neither transport has ever loaded — exported for test reuse. */
export { EMPTY_SNAPSHOT };

const CLIENT_ID_STORAGE_KEY = "luxe-chat:clientId";

/** A stable per-browser id for `WebSocketTransport`'s `clientId`, persisted across reloads. */
export function getOrCreateClientId(): string {
  if (typeof window === "undefined" || !window.localStorage) return crypto.randomUUID();
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

/** localStorage key for the server-issued identity: `{ clientId, clientKey }`. */
export const CLIENT_IDENTITY_KEY = "luxe-chat:client:v1";

/**
 * This browser's identity for `WebSocketTransport`. The server issues it on the first token
 * request (`onIdentity` → `saveClientIdentity`). Until then, the id is a placeholder the server
 * replaces: an id without its client key proves nothing.
 */
export function loadClientIdentity(): { clientId: string; clientKey?: string } {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage?.getItem(CLIENT_IDENTITY_KEY) : null;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed === "object" && parsed !== null) {
      const { clientId, clientKey } = parsed as Record<string, unknown>;
      if (typeof clientId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(clientId) && typeof clientKey === "string" && clientKey.length <= 64) return { clientId, clientKey };
    }
  } catch {
    // Fall through to a placeholder.
  }
  return { clientId: getOrCreateClientId() };
}

export function saveClientIdentity(identity: { clientId: string; clientKey: string }): void {
  try {
    window.localStorage.setItem(CLIENT_IDENTITY_KEY, JSON.stringify(identity));
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, identity.clientId);
  } catch {
    // Best effort: the server issues a new identity next time.
  }
}

export { LOCAL_IDENTITY };
