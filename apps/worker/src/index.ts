/**
 * Worker fetch handler. It validates every request at the trust boundary, then forwards it, as a
 * freshly built internal request, to the room directory or to the room's Durable Object (one
 * instance per room, looked up by name). Cross-origin browser access is limited to
 * `ALLOWED_ORIGINS` (see cors.ts).
 *
 *   GET    /rooms               public directory
 *   POST   /rooms               create a room
 *   GET    /rooms/:id           a room's summary, for someone who has its code
 *   POST   /rooms/:id/token     join token: { clientId?, clientKey?, password?, roomKey? }
 *   GET    /rooms/:id/connect   WebSocket upgrade
 */
// Only the default handler and the Durable Object classes may be exported from this module:
// the Workers runtime treats every export of the entry module as an entrypoint.
import { MAX_ROOM_PASSWORD_LENGTH } from "@luxe/protocol";
import { decideOrigin, parseAllowedOrigins, preflightResponse, withCors } from "./cors";
import { roomRequest } from "./rooms";
import { issueClientKey, verifyClientKey } from "./tokens";
import { MAX_TOKEN_BODY_BYTES, MIN_SECRET_LENGTH, parseCreateRoom, validClientId, validRoomId } from "./validate";

export { DirectoryDurableObject } from "./directory";
export { RoomDurableObject } from "./room";

export interface Env {
  readonly ROOM: DurableObjectNamespace;
  readonly DIRECTORY: DurableObjectNamespace;
  readonly JOIN_TOKEN_SECRET: string;
  /** Comma-separated exact origins allowed to call this Worker from a browser. */
  readonly ALLOWED_ORIGINS?: string;
}

const DIRECTORY_ROUTE = /^\/rooms\/?$/;
const ROOM_ROUTE = /^\/rooms\/([^/]+)(?:\/(token|connect))?$/;

const plain = (status: number, text: string, headers: Record<string, string> = {}) => new Response(text, { status, headers });
const problem = (status: number, error: string, message: string) => Response.json({ error, message }, { status });
const clientIp = (request: Request) => request.headers.get("CF-Connecting-IP") ?? "unknown";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = decideOrigin(request, parseAllowedOrigins(env.ALLOWED_ORIGINS));
    const directory = DIRECTORY_ROUTE.test(url.pathname);
    const room = ROOM_ROUTE.exec(url.pathname);
    if (!directory && !room) return plain(404, "Not found.");

    // The path segment is used as is. An id that needs percent-encoding never matches
    // ID_PATTERN, so the id in the URL, the token, and the join frame are always the same string.
    const roomId = room?.[1] as string | undefined;
    const action = (room?.[2] ?? "info") as "info" | "token" | "connect";

    if (request.method === "OPTIONS") {
      if (directory) return preflightResponse(origin, "GET, POST");
      if (action === "token") return preflightResponse(origin, "POST");
      if (action === "info") return preflightResponse(origin, "GET");
      return plain(405, "Method not allowed.");
    }
    if (origin.kind === "refused") return plain(403, "Origin not allowed.");
    // Fail closed rather than sign or verify tokens with a missing or trivial secret.
    if (!env.JOIN_TOKEN_SECRET || env.JOIN_TOKEN_SECRET.length < MIN_SECRET_LENGTH) {
      return withCors(plain(503, "Server is not configured."), origin);
    }

    if (directory) return withCors(await handleDirectory(request, env), origin);
    if (!validRoomId(roomId!)) return withCors(problem(400, "invalid", "Invalid room id."), origin);
    const stub = env.ROOM.get(env.ROOM.idFromName(roomId!));

    if (action === "info") {
      if (request.method !== "GET") return withCors(plain(405, "Method not allowed.", { Allow: "GET, OPTIONS" }), origin);
      return withCors(await stub.fetch(roomRequest(roomId!, "info")), origin);
    }
    if (action === "token") return withCors(await handleTokenRequest(request, stub, roomId!, env.JOIN_TOKEN_SECRET), origin);
    if (request.headers.get("Upgrade") !== "websocket") return plain(426, "Expected a WebSocket upgrade request.");
    return stub.fetch(request);
  },
};

/** Reads a JSON body of at most MAX_TOKEN_BODY_BYTES. `undefined` for an empty body. */
async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_TOKEN_BODY_BYTES) return { ok: false, response: problem(413, "too_large", "Request body too large.") };
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_TOKEN_BODY_BYTES) return { ok: false, response: problem(413, "too_large", "Request body too large.") };
  if (raw.trim() === "") return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, response: problem(400, "invalid", "Body must be JSON.") };
  }
}

async function handleDirectory(request: Request, env: Env): Promise<Response> {
  const stub = env.DIRECTORY.get(env.DIRECTORY.idFromName("directory"));
  if (request.method === "GET") return stub.fetch(new Request("https://directory.internal/list"));
  if (request.method !== "POST") return plain(405, "Method not allowed.", { Allow: "GET, POST, OPTIONS" });
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = parseCreateRoom(body.value);
  if (!parsed.ok) return problem(400, "invalid", parsed.message);
  return stub.fetch(
    new Request("https://directory.internal/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...parsed.value, ip: clientIp(request) }),
    }),
  );
}

/** Room keys are "o_" or "m_" plus 43 base64url characters. */
const ROOM_KEY = /^[om]_[A-Za-z0-9_-]{43}$/;

/**
 * Token requests. Identity first: a clientId is used only with the client key this server issued
 * for it. Without a valid pair (a first visit, or a forged or stale id) the request gets a fresh
 * clientId and key, returned with the token, so nobody can request a token in someone else's name.
 */
async function handleTokenRequest(request: Request, stub: DurableObjectStub, roomId: string, secret: string): Promise<Response> {
  if (request.method !== "POST") return plain(405, "Method not allowed.", { Allow: "POST, OPTIONS" });
  const body = await readJson(request);
  if (!body.ok) return body.response;

  let given: string | undefined;
  let givenKey: string | undefined;
  let password: string | undefined;
  let roomKey: string | undefined;
  const value = body.value;
  if (value !== undefined) {
    if (typeof value !== "object" || value === null) return problem(400, "invalid", "Body must be a JSON object.");
    const v = value as { clientId?: unknown; clientKey?: unknown; password?: unknown; roomKey?: unknown };
    if (v.clientId !== undefined) {
      if (typeof v.clientId !== "string" || !validClientId(v.clientId)) return problem(400, "invalid", "Invalid clientId.");
      given = v.clientId;
    }
    if (v.clientKey !== undefined) {
      if (typeof v.clientKey !== "string" || v.clientKey.length > 64) return problem(400, "invalid", "Invalid clientKey.");
      givenKey = v.clientKey;
    }
    if (v.password !== undefined) {
      if (typeof v.password !== "string" || v.password.length < 1 || v.password.length > MAX_ROOM_PASSWORD_LENGTH) return problem(400, "invalid", "Invalid password.");
      password = v.password;
    }
    if (v.roomKey !== undefined) {
      if (typeof v.roomKey !== "string" || !ROOM_KEY.test(v.roomKey.trim())) return problem(400, "invalid", "That doesn't look like a room key.");
      roomKey = v.roomKey.trim();
    }
  }

  const proven = given !== undefined && givenKey !== undefined && (await verifyClientKey(secret, given, givenKey));
  const clientId = proven ? given! : crypto.randomUUID();
  const response = await stub.fetch(
    roomRequest(roomId, "token", {
      method: "POST",
      headers: { "content-type": "application/json", "CF-Connecting-IP": clientIp(request) },
      body: JSON.stringify({ clientId, ...(password === undefined ? {} : { password }), ...(roomKey === undefined ? {} : { roomKey }) }),
    }),
  );
  if (proven || response.status !== 200) return response;
  const issued = (await response.json()) as Record<string, unknown>;
  return Response.json({ ...issued, clientId, clientKey: await issueClientKey(secret, clientId) });
}

