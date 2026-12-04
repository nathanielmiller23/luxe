/** Input validation for the Worker's HTTP routes (the trust boundary). */
import { ID_PATTERN, MAX_CLIENT_ID_LENGTH, MAX_ROOM_ID_LENGTH } from "@luxe/protocol";

/** The token request body is `{"clientId": "..."}`. Anything much larger isn't one. */
export const MAX_TOKEN_BODY_BYTES = 1024;
/** A secret shorter than this is treated as missing: tokens signed with it would be guessable. */
export const MIN_SECRET_LENGTH = 16;

export function validRoomId(id: string): boolean {
  return id.length >= 1 && id.length <= MAX_ROOM_ID_LENGTH && ID_PATTERN.test(id);
}

export function validClientId(id: string): boolean {
  return id.length >= 1 && id.length <= MAX_CLIENT_ID_LENGTH && ID_PATTERN.test(id);
}

import { MAX_ROOM_DESCRIPTION_LENGTH, MAX_ROOM_NAME_LENGTH, MAX_ROOM_PASSWORD_LENGTH, MIN_ROOM_PASSWORD_LENGTH } from "@luxe/protocol";

/** No control characters, line or paragraph separators, or bidi overrides in room text. */
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

export type CreateRoomBody = { name: string; description: string; visibility: "public" | "private"; password?: string };

/** Validates a `POST /rooms` body. Returns the cleaned input, or a message saying what's wrong. */
export function parseCreateRoom(body: unknown): { ok: true; value: CreateRoomBody } | { ok: false; message: string } {
  if (typeof body !== "object" || body === null) return { ok: false, message: "Body must be a JSON object." };
  const b = body as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > MAX_ROOM_NAME_LENGTH || UNSAFE_TEXT.test(name)) {
    return { ok: false, message: `Name must be 1–${MAX_ROOM_NAME_LENGTH} visible characters.` };
  }
  const description = b.description === undefined ? "" : typeof b.description === "string" ? b.description.trim() : null;
  if (description === null || description.length > MAX_ROOM_DESCRIPTION_LENGTH || UNSAFE_TEXT.test(description)) {
    return { ok: false, message: `Description must be at most ${MAX_ROOM_DESCRIPTION_LENGTH} visible characters.` };
  }
  if (b.visibility !== "public" && b.visibility !== "private") return { ok: false, message: 'Visibility must be "public" or "private".' };
  if (b.visibility === "public") {
    if (b.password !== undefined) return { ok: false, message: "A public room has no password." };
    return { ok: true, value: { name, description, visibility: "public" } };
  }
  const password = b.password;
  if (typeof password !== "string" || password.length < MIN_ROOM_PASSWORD_LENGTH || password.length > MAX_ROOM_PASSWORD_LENGTH) {
    return { ok: false, message: `Password must be ${MIN_ROOM_PASSWORD_LENGTH}–${MAX_ROOM_PASSWORD_LENGTH} characters.` };
  }
  return { ok: true, value: { name, description, visibility: "private", password } };
}
