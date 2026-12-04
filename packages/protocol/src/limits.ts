/**
 * Server-enforced limits (R5). These are the actual trust boundary — the
 * client may also apply them for early UX feedback, but the server is the
 * only enforcement point that matters.
 */

/** Maximum size, in bytes, of a single raw frame before it's even parsed as JSON. */
export const MAX_FRAME_BYTES = 8 * 1024;

/** Maximum length, in UTF-16 code units, of a message's `text` field. */
export const MAX_MESSAGE_TEXT_LENGTH = 4000;

/** Maximum length of a room id. */
export const MAX_ROOM_ID_LENGTH = 64;

/** Maximum length of a client id. */
export const MAX_CLIENT_ID_LENGTH = 64;

/**
 * How many of the most recent messages a fresh `join` replays after `joined`, so a new browser
 * or a reload starts with the room's recent history instead of an empty room. `resume` replays
 * exactly what the client missed and is not capped by this.
 */
export const MAX_JOIN_HISTORY = 200;

/**
 * How many messages a room retains. Older messages are deleted from storage, and their
 * idempotency records go with them. A `resume` from before the retained window replays the
 * retained window. Must be ≥ MAX_JOIN_HISTORY.
 */
export const MAX_ROOM_HISTORY = 1000;

/**
 * Room and client ids: letters, digits, `_` and `-` only. They appear in URL paths, storage keys,
 * and logs, so nothing that needs escaping is accepted.
 */
export const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Display names: 1–32 characters after trimming, with no control characters. */
export const MAX_DISPLAY_NAME_LENGTH = 32;
/** Room names and descriptions, as shown in the directory. */
export const MAX_ROOM_NAME_LENGTH = 48;
export const MAX_ROOM_DESCRIPTION_LENGTH = 140;
/** Room passwords. */
export const MIN_ROOM_PASSWORD_LENGTH = 8;
export const MAX_ROOM_PASSWORD_LENGTH = 128;
