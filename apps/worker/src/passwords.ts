/**
 * Room password hashing: PBKDF2-HMAC-SHA256 through WebCrypto.
 *
 * 100,000 iterations is the most the Workers runtime allows. That's below OWASP's current
 * 600,000 for PBKDF2-SHA256, so the room rate limits failed attempts *before* hashing (room.ts).
 * The record names its algorithm and iteration count, so it can be upgraded later without
 * invalidating existing rooms.
 */

export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BITS = 256;

export interface PasswordRecord {
  readonly alg: "pbkdf2-sha256";
  readonly iterations: number;
  /** base64 */
  readonly salt: string;
  /** base64 */
  readonly hash: string;
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, KEY_BITS);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<PasswordRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return { alg: "pbkdf2-sha256", iterations, salt: toB64(salt), hash: toB64(await derive(password, salt, iterations)) };
}

/** Compares every byte, so the time taken doesn't reveal how much of the hash matched. */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function verifyPassword(password: string, record: PasswordRecord): Promise<boolean> {
  if (record.alg !== "pbkdf2-sha256") return false;
  const expected = fromB64(record.hash);
  const actual = await derive(password, fromB64(record.salt), record.iterations);
  return constantTimeEqual(actual, expected);
}
