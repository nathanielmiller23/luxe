import { z } from "zod";
import {
  ID_PATTERN,
  MAX_CLIENT_ID_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_MESSAGE_TEXT_LENGTH,
  MAX_ROOM_ID_LENGTH,
  MAX_ROOM_PASSWORD_LENGTH,
  MIN_ROOM_PASSWORD_LENGTH,
} from "./limits";

const protocolVersion = z.string();
const roomId = z.string().min(1).max(MAX_ROOM_ID_LENGTH).regex(ID_PATTERN);
const clientId = z.string().min(1).max(MAX_CLIENT_ID_LENGTH).regex(ID_PATTERN);
const idempotencyId = z.string().min(1).max(128);
const messageText = z.string().min(1).max(MAX_MESSAGE_TEXT_LENGTH);
const sequence = z.number().int().nonnegative();

/** No C0/C1 control characters, no line or paragraph separators, no bidi overrides. */
const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/** True if `name` is an acceptable display name as given (callers trim first). */
export function isValidDisplayName(name: string): boolean {
  return name.length >= 1 && name.length <= MAX_DISPLAY_NAME_LENGTH && name.trim() === name && !UNSAFE_NAME_CHARS.test(name);
}

const displayName = z.string().refine(isValidDisplayName, "Display name must be 1–32 visible characters, without leading or trailing spaces.");

/**
 * What a session may do in a room. `owner` and `moderator` come from a room key presented when
 * the join token was issued, never from the client's say-so.
 */
export const roleSchema = z.enum(["owner", "moderator", "participant"]);
export type Role = z.infer<typeof roleSchema>;

const keyId = z.string().min(1).max(32).regex(ID_PATTERN);

// ---------------------------------------------------------------------------
// Client -> server
// ---------------------------------------------------------------------------

export const joinFrameSchema = z.object({
  type: z.literal("join"),
  protocolVersion,
  roomId,
  token: z.string().min(1),
  clientId,
  displayName: displayName.optional(),
});
export type JoinFrame = z.infer<typeof joinFrameSchema>;

export const sendFrameSchema = z.object({
  type: z.literal("send"),
  protocolVersion,
  idempotencyId,
  text: messageText,
});
export type SendFrame = z.infer<typeof sendFrameSchema>;

export const resumeFrameSchema = z.object({
  type: z.literal("resume"),
  protocolVersion,
  roomId,
  token: z.string().min(1),
  clientId,
  lastSeenSequence: sequence,
  displayName: displayName.optional(),
});
export type ResumeFrame = z.infer<typeof resumeFrameSchema>;

export const pingFrameSchema = z.object({
  type: z.literal("ping"),
});
export type PingFrame = z.infer<typeof pingFrameSchema>;

/** The sender started (`true`) or stopped (`false`) typing in the room. */
export const typingClientFrameSchema = z.object({
  type: z.literal("typing"),
  active: z.boolean(),
});
export type TypingClientFrame = z.infer<typeof typingClientFrameSchema>;

export const moderationActionSchema = z.enum([
  "delete_message",
  "remove",
  "ban",
  "unban",
  "lock",
  "unlock",
  "set_password",
  "create_moderator_key",
  "revoke_moderator_key",
]);
export type ModerationAction = z.infer<typeof moderationActionSchema>;

/**
 * A privileged action. The server checks the session's role and which fields the action needs:
 * `sequence` (delete_message), `clientId` (remove, ban, unban), `password` (set_password),
 * `label` (create_moderator_key, optional), `keyId` (revoke_moderator_key).
 */
export const moderateFrameSchema = z.object({
  type: z.literal("moderate"),
  action: moderationActionSchema,
  sequence: sequence.optional(),
  clientId: clientId.optional(),
  password: z.string().min(MIN_ROOM_PASSWORD_LENGTH).max(MAX_ROOM_PASSWORD_LENGTH).optional(),
  label: displayName.optional(),
  keyId: keyId.optional(),
});
export type ModerateFrame = z.infer<typeof moderateFrameSchema>;

export const clientFrameSchema = z.discriminatedUnion("type", [
  joinFrameSchema,
  sendFrameSchema,
  resumeFrameSchema,
  pingFrameSchema,
  typingClientFrameSchema,
  moderateFrameSchema,
]);
export type ClientFrame = z.infer<typeof clientFrameSchema>;

// ---------------------------------------------------------------------------
// Server -> client
// ---------------------------------------------------------------------------

export const joinedFrameSchema = z.object({
  type: z.literal("joined"),
  roomId,
  sequence,
  /** This session's role. Absent from servers before roles, which means `participant`. */
  role: roleSchema.optional(),
});
export type JoinedFrame = z.infer<typeof joinedFrameSchema>;

export const messageFrameSchema = z.object({
  type: z.literal("message"),
  sequence,
  id: z.string().min(1),
  authorClientId: clientId,
  text: messageText,
  sentAt: z.number().int().nonnegative(),
  /** The author's display name when they sent it. Absent on messages from before display names. */
  authorName: displayName.optional(),
});
export type MessageFrame = z.infer<typeof messageFrameSchema>;

export const ackFrameSchema = z.object({
  type: z.literal("ack"),
  idempotencyId,
  sequence,
});
export type AckFrame = z.infer<typeof ackFrameSchema>;

export const errorCodeSchema = z.enum([
  "invalid_frame",
  "unauthorized",
  "rate_limited",
  "too_large",
  "protocol_mismatch",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorFrameSchema = z.object({
  type: z.literal("error"),
  code: errorCodeSchema,
  message: z.string(),
  /** Set when the error rejects a specific `send`, so the client can retry or report it. */
  idempotencyId: idempotencyId.optional(),
});
export type ErrorFrame = z.infer<typeof errorFrameSchema>;

export const pongFrameSchema = z.object({
  type: z.literal("pong"),
});
export type PongFrame = z.infer<typeof pongFrameSchema>;

const participant = z.object({ clientId, displayName, role: roleSchema.optional() });
export type Participant = z.infer<typeof participant>;

/** Everyone currently in the room, one entry per client, in join order. */
export const presenceFrameSchema = z.object({
  type: z.literal("presence"),
  participants: z.array(participant).max(1000),
});
export type PresenceFrame = z.infer<typeof presenceFrameSchema>;

/** Another participant started or stopped typing. */
export const typingServerFrameSchema = z.object({
  type: z.literal("typing"),
  clientId,
  displayName,
  active: z.boolean(),
});
export type TypingServerFrame = z.infer<typeof typingServerFrameSchema>;

/** This session's role changed (a moderator key was revoked). */
export const roleFrameSchema = z.object({
  type: z.literal("role"),
  role: roleSchema,
});
export type RoleFrame = z.infer<typeof roleFrameSchema>;

/** A moderator removed a message. Clients drop it from the transcript. */
export const messageDeletedFrameSchema = z.object({
  type: z.literal("message_deleted"),
  sequence,
  id: z.string().min(1),
});
export type MessageDeletedFrame = z.infer<typeof messageDeletedFrameSchema>;

/**
 * Sent just before the server closes this session for good. The client stops reconnecting:
 * - `removed`: a moderator removed it; it may join again;
 * - `banned`: it may not join again;
 * - `password_changed`: the owner changed the password; it needs the new one.
 */
export const removedFrameSchema = z.object({
  type: z.literal("removed"),
  reason: z.enum(["removed", "banned", "password_changed"]),
});
export type RemovedFrame = z.infer<typeof removedFrameSchema>;

export const auditEntrySchema = z.object({
  at: z.number().int().nonnegative(),
  actorName: displayName,
  actorRole: roleSchema,
  action: moderationActionSchema,
  /** The person or message acted on, in words ("Blake", "a message from Blake"). */
  target: z.string().max(80).optional(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const banSchema = z.object({ clientId, displayName, at: z.number().int().nonnegative() });
export type Ban = z.infer<typeof banSchema>;

export const moderatorKeyInfoSchema = z.object({ keyId, label: displayName.optional(), createdAt: z.number().int().nonnegative() });
export type ModeratorKeyInfo = z.infer<typeof moderatorKeyInfoSchema>;

/** Room management state, sent only to owners and moderators: on join and after every change. */
export const adminFrameSchema = z.object({
  type: z.literal("admin"),
  locked: z.boolean(),
  /** Whether the room has a password the owner can change (private rooms). */
  hasPassword: z.boolean(),
  bans: z.array(banSchema).max(500),
  /** Owners only. */
  moderatorKeys: z.array(moderatorKeyInfoSchema).max(20).optional(),
  /** Most recent first. */
  audit: z.array(auditEntrySchema).max(50),
});
export type AdminFrame = z.infer<typeof adminFrameSchema>;

/** The outcome of this session's `moderate` frame, in plain language. */
export const moderationResultFrameSchema = z.object({
  type: z.literal("moderation_result"),
  action: moderationActionSchema,
  ok: z.boolean(),
  message: z.string().max(200),
  /** create_moderator_key only: the new key, shown once. */
  key: z.string().max(128).optional(),
});
export type ModerationResultFrame = z.infer<typeof moderationResultFrameSchema>;

export const serverFrameSchema = z.discriminatedUnion("type", [
  joinedFrameSchema,
  messageFrameSchema,
  ackFrameSchema,
  errorFrameSchema,
  pongFrameSchema,
  presenceFrameSchema,
  typingServerFrameSchema,
  roleFrameSchema,
  messageDeletedFrameSchema,
  removedFrameSchema,
  adminFrameSchema,
  moderationResultFrameSchema,
]);
export type ServerFrame = z.infer<typeof serverFrameSchema>;

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------

export type ParseResult<T> = { success: true; data: T } | { success: false; error: string };

function toParseResult<T>(result: z.ZodSafeParseResult<T>): ParseResult<T> {
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, error: result.error.message };
}

/** Parses an already-decoded JSON value as a client frame. Never throws. */
export function parseClientFrame(value: unknown): ParseResult<ClientFrame> {
  return toParseResult(clientFrameSchema.safeParse(value));
}

/** Parses an already-decoded JSON value as a server frame. Never throws. */
export function parseServerFrame(value: unknown): ParseResult<ServerFrame> {
  return toParseResult(serverFrameSchema.safeParse(value));
}
