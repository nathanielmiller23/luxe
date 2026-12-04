/**
 * Honestly-scoped, room-level join tokens. This is NOT an account or
 * password system — see docs/design/THREAT_MODEL.md for exactly what it
 * does and doesn't protect against. Uses the Web Crypto API, which is
 * available both in the Workers runtime and in plain Node, so this file
 * (and its tests) run without any Cloudflare-specific dependency.
 */

export interface JoinTokenPayload {
  readonly roomId: string;
  readonly clientId: string;
  readonly issuedAt: number;
  /** Set when a room key was presented at issuance. Absent means participant. */
  readonly role?: "owner" | "moderator";
  /** For a moderator token: the moderator key it came from, so revoking the key revokes it. */
  readonly keyId?: string;
}

const DEFAULT_MAX_TOKEN_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours
const CLOCK_SKEW_TOLERANCE_MS = 60 * 1000; // 1 minute

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function issueJoinToken(secret: string, payload: JoinTokenPayload): Promise<string> {
  const key = await importHmacKey(secret);
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const signatureBytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, payloadBytes));
  return `${bytesToBase64Url(payloadBytes)}.${bytesToBase64Url(signatureBytes)}`;
}

export interface VerifyJoinTokenOptions {
  readonly now?: number;
  readonly maxAgeMs?: number;
}

/**
 * Verifies the token's signature and that its claims match the room and
 * client being joined. Also rejects tokens older than `maxAgeMs`. Early
 * revocation (a changed password, a revoked moderator key) is the room's
 * job: it compares the returned claims with its config.
 */
export async function verifyJoinToken(
  secret: string,
  token: string,
  expected: { roomId: string; clientId: string },
  options: VerifyJoinTokenOptions = {},
): Promise<boolean> {
  return (await readJoinToken(secret, token, expected, options)) !== null;
}

/** Like `verifyJoinToken`, but returns the verified claims, or null. */
export async function readJoinToken(
  secret: string,
  token: string,
  expected: { roomId: string; clientId: string },
  options: VerifyJoinTokenOptions = {},
): Promise<JoinTokenPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadPart, signaturePart] = parts;
  if (!payloadPart || !signaturePart) return null;

  let payloadBytes: Uint8Array;
  let signatureBytes: Uint8Array;
  try {
    payloadBytes = base64UrlToBytes(payloadPart);
    signatureBytes = base64UrlToBytes(signaturePart);
  } catch {
    return null;
  }

  let payload: JoinTokenPayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as JoinTokenPayload;
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null) return null;

  if (payload.roomId !== expected.roomId || payload.clientId !== expected.clientId) {
    return null;
  }

  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_TOKEN_AGE_MS;
  if (typeof payload.issuedAt !== "number") return null;
  if (payload.issuedAt > now + CLOCK_SKEW_TOLERANCE_MS) return null; // issued in the future
  if (now - payload.issuedAt > maxAgeMs) return null; // expired
  if (payload.role !== undefined && payload.role !== "owner" && payload.role !== "moderator") return null;

  const key = await importHmacKey(secret);
  return (await crypto.subtle.verify("HMAC", key, signatureBytes, payloadBytes)) ? payload : null;
}

// --- Client identity ------------------------------------------------------------------------
// A clientId is public: it appears in presence, typing, and message frames. To stop anyone from
// requesting a token in someone else's name, the server issues each clientId with a client key,
// HMAC(secret, "luxe-client-key:v1:" + clientId). A token request must present both. The key
// stays in the browser that was issued it. Rotating JOIN_TOKEN_SECRET issues everyone new ids.

const CLIENT_KEY_CONTEXT = "luxe-client-key:v1:";

export async function issueClientKey(secret: string, clientId: string): Promise<string> {
  const key = await importHmacKey(secret);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(CLIENT_KEY_CONTEXT + clientId))));
}

export async function verifyClientKey(secret: string, clientId: string, clientKey: string): Promise<boolean> {
  let signature: Uint8Array;
  try {
    signature = base64UrlToBytes(clientKey);
  } catch {
    return false;
  }
  if (signature.length !== 32) return false;
  const key = await importHmacKey(secret);
  return crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(CLIENT_KEY_CONTEXT + clientId));
}

// --- Room keys ------------------------------------------------------------------------------
// Owner and moderator keys are 32 random bytes, so a fast hash is enough to store them: there is
// nothing to brute-force. Only the hash is stored.

export function newRoomKey(prefix: "o" | "m"): string {
  return `${prefix}_${bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))}`;
}

export async function hashRoomKey(key: string): Promise<string> {
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));
}

/** Constant-time comparison of two equal-length strings (hash outputs). */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
