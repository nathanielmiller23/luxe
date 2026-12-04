/**
 * The actual behavior of a chat room, factored out of `RoomDurableObject`
 * so it can be unit tested in plain vitest without Miniflare or any
 * Cloudflare-specific type. `room.ts` is the thin adapter that wires this
 * to real WebSockets and Durable Object storage (per design.md §2: "RoomDurableObject
 * responsibilities, deliberately thin").
 */
import {
  appendMessage,
  createTokenBucket,
  MAX_FRAME_BYTES,
  MAX_JOIN_HISTORY,
  MAX_ROOM_HISTORY,
  messagesSince,
  parseClientFrame,
  PROTOCOL_VERSION,
  trimLog,
  tryConsume,
  type ErrorCode,
  type ErrorFrame,
  type LoggedMessage,
  type MessageFrame,
  type ModerateFrame,
  type Role,
  type RoomLog,
  type ServerFrame,
  type TokenBucket,
} from "@luxe/protocol";

export interface SessionState {
  readonly clientId: string | null;
  readonly authorized: boolean;
  readonly bucket: TokenBucket;
  /** Set on join or resume. Unverified, like `clientId`. */
  readonly displayName?: string;
  /** The last typing state relayed for this session, and when (for the 2-second throttle). */
  readonly typing?: { readonly active: boolean; readonly at: number };
  /** Set on join or resume, from the verified token. Absent means participant. */
  readonly role?: Role;
  /** For a moderator: the moderator key the token came from. */
  readonly keyId?: string;
}

/** The verified claims of a join token. */
export interface TokenClaims {
  readonly clientId: string;
  readonly issuedAt: number;
  readonly role?: "owner" | "moderator";
  readonly keyId?: string;
}

export type Admission = { readonly ok: true; readonly role: Role; readonly keyId?: string } | { readonly ok: false; readonly reason: "banned" | "stale" };

export function createSessionState(now: number): SessionState {
  return { clientId: null, authorized: false, bucket: createTokenBucket(now) };
}

/** A typing relay with the same value is dropped if the last one was this recent. */
export const TYPING_THROTTLE_MS = 2000;

/** The name shown for a client that didn't send one: "Guest" plus the first 4 id characters. */
export function defaultDisplayName(clientId: string): string {
  return `Guest ${clientId.slice(0, 4).toUpperCase()}`;
}

export interface HandleMessageDeps {
  readonly now: number;
  readonly roomId: string;
  /** The token's verified claims, or null. `true` (tests) means a participant token issued now. */
  readonly verifyToken: (token: string, roomId: string, clientId: string) => Promise<boolean | TokenClaims | null>;
  /** Who the claims admit under the room's current config. Omitted: everyone is a participant. */
  readonly admit?: (claims: TokenClaims) => Admission;
  readonly makeMessageId: () => string;
  /**
   * Room-wide send limit, checked after the sender's own limit. Consumes one unit when it
   * returns true. Omitted means no room-wide limit (unit tests of other behavior).
   */
  readonly allowRoomSend?: () => boolean;
  /** Messages a room retains (default MAX_ROOM_HISTORY). */
  readonly maxHistory?: number;
}

export interface HandleMessageResult {
  readonly log: RoomLog;
  readonly session: SessionState;
  /** Frames to send back to the sender only, in order. */
  readonly toSender: readonly ServerFrame[];
  /**
   * Frames to send to every authorized session in the room, INCLUDING the sender, after
   * `toSender`. The sender's copy arrives the same way everyone else's does, so every
   * participant renders the same ordered transcript.
   */
  readonly toBroadcast: readonly ServerFrame[];
  /** Frames to send to every other authorized session (not the sender). */
  readonly toOthers?: readonly ServerFrame[];
  /** The set of participants or a name may have changed: the caller re-sends presence. */
  readonly presenceChanged?: boolean;
  /** Whether `log` changed and must be persisted by the caller. */
  readonly logChanged: boolean;
  /** Sequences trimmed from the log by this frame, which the caller deletes from storage. */
  readonly removedSequences?: readonly number[];
  /** Close this session after sending `toSender` (a banned client tried to join). */
  readonly close?: boolean;
  /** Set by an accepted `resume`: the client may hold copies of messages deleted since. */
  readonly resumed?: boolean;
  /** An authorized `moderate` frame for the caller to carry out (it needs storage and sockets). */
  readonly moderate?: ModerateFrame;
}

function errorFrame(code: ErrorCode, message: string, idempotencyId?: string): ErrorFrame {
  return idempotencyId === undefined ? { type: "error", code, message } : { type: "error", code, message, idempotencyId };
}

function toMessageFrame(message: LoggedMessage): MessageFrame {
  return {
    type: "message",
    sequence: message.sequence,
    id: message.id,
    authorClientId: message.authorClientId,
    text: message.text,
    sentAt: message.sentAt,
    ...(message.authorName === undefined ? {} : { authorName: message.authorName }),
  };
}

function unchanged(log: RoomLog, session: SessionState, toSender: readonly ServerFrame[]): HandleMessageResult {
  return { log, session, toSender, toBroadcast: [], logChanged: false };
}

/**
 * Handles one raw inbound WebSocket message end to end: byte-size check,
 * JSON parse, schema validation, then per-frame-type behavior. Never
 * throws — any failure becomes a typed `error` frame to the sender, so
 * the caller can always safely persist `result.log` and keep the
 * connection open (R5's "reject without crashing" requirement).
 */
export async function handleRawMessage(
  log: RoomLog,
  session: SessionState,
  raw: string,
  deps: HandleMessageDeps,
): Promise<HandleMessageResult> {
  const byteLength = new TextEncoder().encode(raw).length;
  if (byteLength > MAX_FRAME_BYTES) {
    return unchanged(log, session, [errorFrame("too_large", "Frame exceeds the maximum allowed size.")]);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return unchanged(log, session, [errorFrame("invalid_frame", "Frame is not valid JSON.")]);
  }

  const parsed = parseClientFrame(json);
  if (!parsed.success) {
    return unchanged(log, session, [errorFrame("invalid_frame", parsed.error)]);
  }
  const frame = parsed.data;

  switch (frame.type) {
    case "ping": {
      return unchanged(log, session, [{ type: "pong" }]);
    }

    case "typing": {
      if (!session.authorized || !session.clientId) return unchanged(log, session, []);
      const last = session.typing;
      if (last && last.active === frame.active && deps.now - last.at < TYPING_THROTTLE_MS) return unchanged(log, session, []);
      const nextSession: SessionState = { ...session, typing: { active: frame.active, at: deps.now } };
      const relay: ServerFrame = { type: "typing", clientId: session.clientId, displayName: session.displayName ?? defaultDisplayName(session.clientId), active: frame.active };
      return { log, session: nextSession, toSender: [], toBroadcast: [], toOthers: [relay], logChanged: false };
    }

    case "join":
    case "resume": {
      if (frame.protocolVersion !== PROTOCOL_VERSION) {
        return unchanged(log, session, [
          errorFrame("protocol_mismatch", `Server protocol version is ${PROTOCOL_VERSION}.`),
        ]);
      }
      if (frame.roomId !== deps.roomId) {
        return unchanged(log, session, [errorFrame("unauthorized", "Token is not valid for this room.")]);
      }
      const verified = await deps.verifyToken(frame.token, frame.roomId, frame.clientId);
      if (!verified) {
        return unchanged(log, session, [errorFrame("unauthorized", "Join token is missing, expired, or invalid.")]);
      }
      const claims: TokenClaims = verified === true ? { clientId: frame.clientId, issuedAt: deps.now } : verified;
      const admission = deps.admit ? deps.admit(claims) : ({ ok: true, role: "participant" } as const);
      if (!admission.ok) {
        if (admission.reason === "banned") return { ...unchanged(log, session, [{ type: "removed", reason: "banned" }]), close: true };
        return unchanged(log, session, [errorFrame("unauthorized", "This room pass is out of date: the room's password changed.")]);
      }

      const { role: _previousRole, keyId: _previousKey, ...base } = session;
      const nextSession: SessionState = {
        ...base,
        clientId: frame.clientId,
        authorized: true,
        displayName: frame.displayName ?? defaultDisplayName(frame.clientId),
        ...(admission.role === "participant" ? {} : { role: admission.role }),
        ...(admission.keyId ? { keyId: admission.keyId } : {}),
      };
      const toSender: ServerFrame[] = [{ type: "joined", roomId: deps.roomId, sequence: log.sequence, role: admission.role }];
      // resume: exactly what the client missed. join: the room's recent history, so a new
      // browser or a reload doesn't start with an empty room.
      const replay = frame.type === "resume" ? messagesSince(log, frame.lastSeenSequence) : log.messages.slice(-MAX_JOIN_HISTORY);
      for (const message of replay) toSender.push(toMessageFrame(message));
      return { log, session: nextSession, toSender, toBroadcast: [], logChanged: false, presenceChanged: true, ...(frame.type === "resume" ? { resumed: true } : {}) };
    }

    case "moderate": {
      if (!session.authorized || !session.clientId) {
        return unchanged(log, session, [errorFrame("unauthorized", "Join before moderating.")]);
      }
      return { ...unchanged(log, session, []), moderate: frame };
    }

    case "send": {
      if (frame.protocolVersion !== PROTOCOL_VERSION) {
        return unchanged(log, session, [errorFrame("protocol_mismatch", `Server protocol version is ${PROTOCOL_VERSION}.`, frame.idempotencyId)]);
      }
      if (!session.authorized || !session.clientId) {
        return unchanged(log, session, [errorFrame("unauthorized", "Join before sending messages.", frame.idempotencyId)]);
      }

      // A retry of an already-recorded send is acknowledged without spending rate budget:
      // it adds nothing to the room.
      const existingSequence = log.idempotencySeen.get(`${session.clientId}:${frame.idempotencyId}`);
      if (existingSequence !== undefined) {
        return unchanged(log, session, [{ type: "ack", idempotencyId: frame.idempotencyId, sequence: existingSequence }]);
      }

      const rate = tryConsume(session.bucket, deps.now);
      const sessionAfterRate: SessionState = { ...session, bucket: rate.bucket };
      if (!rate.allowed) {
        return unchanged(log, sessionAfterRate, [errorFrame("rate_limited", "Too many messages, slow down.", frame.idempotencyId)]);
      }
      if (deps.allowRoomSend && !deps.allowRoomSend()) {
        return unchanged(log, sessionAfterRate, [errorFrame("rate_limited", "This room is busy. Try again shortly.", frame.idempotencyId)]);
      }

      const appended = appendMessage(log, {
        authorClientId: session.clientId,
        idempotencyId: frame.idempotencyId,
        text: frame.text,
        now: deps.now,
        makeId: deps.makeMessageId,
        ...(session.displayName === undefined ? {} : { authorName: session.displayName }),
      });

      const ack: ServerFrame = { type: "ack", idempotencyId: frame.idempotencyId, sequence: appended.message.sequence };
      const toBroadcast = appended.isNew ? [toMessageFrame(appended.message)] : [];
      const trimmed = trimLog(appended.log, Math.max(MAX_JOIN_HISTORY, deps.maxHistory ?? MAX_ROOM_HISTORY));

      // Sending ends typing for everyone else.
      const stoppedTyping = session.typing?.active ? [{ type: "typing", clientId: session.clientId, displayName: session.displayName ?? defaultDisplayName(session.clientId), active: false } satisfies ServerFrame] : [];
      return {
        log: trimmed.log,
        session: { ...sessionAfterRate, typing: stoppedTyping.length ? { active: false, at: deps.now } : session.typing },
        toOthers: stoppedTyping,
        toSender: [ack],
        toBroadcast,
        logChanged: appended.isNew,
        removedSequences: trimmed.removed.map((m) => m.sequence),
      };
    }
  }
}
