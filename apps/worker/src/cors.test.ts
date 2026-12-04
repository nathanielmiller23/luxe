import { describe, expect, it } from "vitest";
import { decideOrigin, parseAllowedOrigins, preflightResponse, withCors } from "./cors";
import worker, { type Env } from "./index";

const req = (method: string, path: string, headers: Record<string, string> = {}) => new Request(`https://w.example${path}`, { method, headers });
const ALLOWED = "http://localhost:3000, https://luxe.example/";

/** Records what reaches the room's Durable Object. Token requests get a fake token back. */
const forwarded: Request[] = [];
function env(overrides: Partial<Env> = {}): Env {
  const stub = {
    fetch: async (r: Request) => {
      forwarded.push(r);
      if (new URL(r.url).pathname.endsWith("/token")) {
        const { clientId } = (await r.json()) as { clientId: string };
        return Response.json({ roomId: "01", clientId, token: "t" });
      }
      return new Response("upgraded", { status: 200 });
    },
  };
  const directory = { fetch: async (r: Request) => (forwarded.push(r), Response.json({ rooms: [] })) };
  return {
    ROOM: { idFromName: () => "id", get: () => stub } as unknown as DurableObjectNamespace,
    DIRECTORY: { idFromName: () => "dir", get: () => directory } as unknown as DurableObjectNamespace,
    JOIN_TOKEN_SECRET: "test-secret-long-enough",
    ALLOWED_ORIGINS: ALLOWED,
    ...overrides,
  };
}

describe("cors policy", () => {
  it("parses exact origins, trimming spaces and trailing slashes", () => {
    expect([...parseAllowedOrigins(ALLOWED)]).toEqual(["http://localhost:3000", "https://luxe.example"]);
    expect(parseAllowedOrigins(undefined).size).toBe(0);
    expect(parseAllowedOrigins(" , ").size).toBe(0);
  });

  it("classifies a request by its Origin header", () => {
    const allowed = parseAllowedOrigins(ALLOWED);
    expect(decideOrigin(req("POST", "/"), allowed)).toEqual({ kind: "no-origin" });
    expect(decideOrigin(req("POST", "/", { Origin: "https://luxe.example" }), allowed)).toEqual({ kind: "allowed", origin: "https://luxe.example" });
    // Exact match only: no prefix, suffix, or scheme tricks.
    for (const o of ["https://luxe.example.evil.test", "http://luxe.example", "https://evil.test", "null"]) {
      expect(decideOrigin(req("POST", "/", { Origin: o }), allowed).kind).toBe("refused");
    }
  });

  it("answers an allowed preflight with the narrow method and header set", () => {
    const r = preflightResponse({ kind: "allowed", origin: "https://luxe.example" });
    expect(r.status).toBe(204);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("https://luxe.example");
    expect(r.headers.get("Access-Control-Allow-Methods")).toBe("POST");
    expect(r.headers.get("Access-Control-Allow-Headers")).toBe("content-type");
    expect(r.headers.get("Vary")).toBe("Origin");
    expect(preflightResponse({ kind: "refused", origin: "https://evil.test" }).status).toBe(403);
  });

  it("adds headers only for an allowed origin", () => {
    expect(withCors(new Response("x"), { kind: "no-origin" }).headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(withCors(new Response("x"), { kind: "allowed", origin: "http://localhost:3000" }).headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:3000");
  });
});

describe("worker fetch handler", () => {
  it("serves a token to an allowed origin with CORS headers", async () => {
    const r = await worker.fetch(new Request("https://w.example/rooms/01/token", { method: "POST", headers: { Origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ clientId: "c1" }) }), env());
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:3000");
    // "c1" comes without the client key this server issues, so a fresh identity is issued instead.
    const body = (await r.json()) as { clientId: string; clientKey: string };
    expect(body).toMatchObject({ roomId: "01", token: expect.any(String), clientKey: expect.any(String) });
    expect(body.clientId).not.toBe("c1");
  });

  it("answers the token preflight, and refuses other origins", async () => {
    expect((await worker.fetch(req("OPTIONS", "/rooms/01/token", { Origin: "http://localhost:3000" }), env())).status).toBe(204);
    expect((await worker.fetch(req("OPTIONS", "/rooms/01/token", { Origin: "https://evil.test" }), env())).status).toBe(403);
    expect((await worker.fetch(req("POST", "/rooms/01/token", { Origin: "https://evil.test" }), env())).status).toBe(403);
  });

  it("refuses every cross-origin browser request when ALLOWED_ORIGINS is unset (secure default)", async () => {
    const e = env({ ALLOWED_ORIGINS: undefined });
    expect((await worker.fetch(req("OPTIONS", "/rooms/01/token", { Origin: "http://localhost:3000" }), e)).status).toBe(403);
    expect((await worker.fetch(req("POST", "/rooms/01/token", { Origin: "http://localhost:3000" }), e)).status).toBe(403);
  });

  it("serves requests without an Origin header (non-browser clients) without CORS headers", async () => {
    const r = await worker.fetch(new Request("https://w.example/rooms/01/token", { method: "POST" }), env({ ALLOWED_ORIGINS: undefined }));
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("refuses a WebSocket upgrade from a foreign origin, and forwards allowed or origin-less ones", async () => {
    const ws = (origin?: string) => req("GET", "/rooms/01/connect", { Upgrade: "websocket", ...(origin ? { Origin: origin } : {}) });
    expect((await worker.fetch(ws("https://evil.test"), env())).status).toBe(403);
    expect(await (await worker.fetch(ws("http://localhost:3000"), env())).text()).toBe("upgraded");
    expect(await (await worker.fetch(ws(), env())).text()).toBe("upgraded");
  });
});

describe("worker fetch handler: input validation (trust boundary)", () => {
  const post = (path: string, body?: string, headers: Record<string, string> = {}) =>
    new Request(`https://w.example${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body }) });

  it("rejects room ids that need escaping or are too long, before reaching the room", async () => {
    forwarded.length = 0;
    for (const id of ["a%20b", "a%2Fb", "%C3%BC", "a.b", "x".repeat(65)]) {
      expect((await worker.fetch(post(`/rooms/${id}/token`, "{}"), env())).status).toBe(400);
      expect((await worker.fetch(req("GET", `/rooms/${id}/connect`, { Upgrade: "websocket" }), env())).status).toBe(400);
    }
    expect(forwarded).toHaveLength(0);
  });

  it("rejects an invalid clientId instead of replacing it, and issues one when none is given", async () => {
    for (const body of ['{"clientId":"a b"}', '{"clientId":123}', `{"clientId":"${"c".repeat(65)}"}`, "not json"]) {
      expect((await worker.fetch(post("/rooms/01/token", body), env())).status).toBe(400);
    }
    const issued = (await (await worker.fetch(post("/rooms/01/token", "{}"), env())).json()) as { clientId: string };
    expect(issued.clientId).toMatch(/^[0-9a-f-]{36}$/);
    const none = (await (await worker.fetch(post("/rooms/01/token"), env())).json()) as { clientId: string };
    expect(none.clientId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses an oversized body, declared or actual", async () => {
    expect((await worker.fetch(post("/rooms/01/token", "{}", { "content-length": "5000" }), env())).status).toBe(413);
    expect((await worker.fetch(post("/rooms/01/token", JSON.stringify({ clientId: "a", pad: "x".repeat(2000) })), env())).status).toBe(413);
  });

  it("fails closed when JOIN_TOKEN_SECRET is missing or too short", async () => {
    for (const secret of ["", "short"]) {
      expect((await worker.fetch(post("/rooms/01/token", "{}"), env({ JOIN_TOKEN_SECRET: secret }))).status).toBe(503);
      expect((await worker.fetch(req("GET", "/rooms/01/connect", { Upgrade: "websocket" }), env({ JOIN_TOKEN_SECRET: secret }))).status).toBe(503);
    }
  });

  it("forwards the caller's IP to the room for per-IP issuance limits", async () => {
    forwarded.length = 0;
    await worker.fetch(post("/rooms/01/token", '{"clientId":"c1"}', { "CF-Connecting-IP": "203.0.113.7" }), env());
    expect(forwarded[0]!.headers.get("CF-Connecting-IP")).toBe("203.0.113.7");
  });

  it("only POST and OPTIONS reach the token route", async () => {
    expect((await worker.fetch(req("GET", "/rooms/01/token"), env())).status).toBe(405);
  });
});
