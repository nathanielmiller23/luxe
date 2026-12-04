/**
 * Rooms end to end through the Worker handler, with real room and directory Durable Objects
 * over fake storage: the directory, room creation, private-room passwords, the password lockout,
 * and the rule that rooms must exist.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import { CREATE_PER_IP_LIMIT } from "./directory";
import { PASSWORD_FAILURE_LIMIT, RoomDurableObject } from "./room";
import { fakeWorkerEnv, TEST_SECRET } from "./test-helpers";
import { parseCreateRoom } from "./validate";

vi.mock("./passwords", async (original) => {
  // Real PBKDF2, at a low iteration count, so the suite stays fast.
  const real = await original<typeof import("./passwords")>();
  return { ...real, hashPassword: (password: string) => real.hashPassword(password, 1000) };
});

const call = (env: ReturnType<typeof fakeWorkerEnv>, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`https://w.example${path}`, {
      method,
      headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.9", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env,
  );

describe("rooms through the Worker", () => {
  let env: ReturnType<typeof fakeWorkerEnv>;
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    env = fakeWorkerEnv();
  });
  afterEach(() => vi.useRealTimers());

  it("lists the default public rooms on a fresh deployment", async () => {
    const r = await call(env, "GET", "/rooms");
    const { rooms } = (await r.json()) as { rooms: { roomId: string; private: boolean }[] };
    expect(rooms.map((x) => x.roomId)).toEqual(["01", "02", "04"]);
    expect(rooms.every((x) => !x.private)).toBe(true);
  });

  it("creates a public room: listed newest first, joinable without a password", async () => {
    const a = (await (await call(env, "POST", "/rooms", { name: "Design review", visibility: "public" })).json()) as { roomId: string };
    vi.advanceTimersByTime(1000);
    const b = (await (await call(env, "POST", "/rooms", { name: "Launch", description: "Friday", visibility: "public" }, { "CF-Connecting-IP": "198.51.100.4" })).json()) as { roomId: string };
    expect(a.roomId).toMatch(/^[a-z2-7]{10}$/);
    const { rooms } = (await (await call(env, "GET", "/rooms")).json()) as { rooms: { roomId: string; name: string }[] };
    expect(rooms.map((x) => x.name)).toEqual(["Velvet Lobby", "Northbound", "After Hours", "Launch", "Design review"]);
    const token = await call(env, "POST", `/rooms/${b.roomId}/token`, { clientId: "c1" });
    expect(token.status).toBe(200);
    expect(await token.json()).toMatchObject({ roomId: b.roomId, clientId: expect.any(String), clientKey: expect.any(String), token: expect.any(String), expiresAt: Date.now() + 12 * 3600_000, role: "participant" });
  });

  it("creates a private room: unlisted, its summary needs the code, its token needs the password", async () => {
    const created = await call(env, "POST", "/rooms", { name: "Board", visibility: "private", password: "correct horse" });
    expect(created.status).toBe(201);
    const { roomId } = (await created.json()) as { roomId: string };
    const { rooms } = (await (await call(env, "GET", "/rooms")).json()) as { rooms: { roomId: string }[] };
    expect(rooms.some((x) => x.roomId === roomId)).toBe(false);

    expect(await (await call(env, "GET", `/rooms/${roomId}`)).json()).toEqual({ roomId, name: "Board", description: "", private: true });

    const none = await call(env, "POST", `/rooms/${roomId}/token`, { clientId: "c1" });
    expect([none.status, ((await none.json()) as { error: string }).error]).toEqual([401, "password_required"]);
    const wrong = await call(env, "POST", `/rooms/${roomId}/token`, { clientId: "c1", password: "wrong horse" });
    expect([wrong.status, ((await wrong.json()) as { error: string }).error]).toEqual([401, "password_rejected"]);
    const right = await call(env, "POST", `/rooms/${roomId}/token`, { clientId: "c1", password: "correct horse" });
    expect(right.status).toBe(200);
  });

  it("never stores or returns the password in plain text", async () => {
    const { roomId } = (await (await call(env, "POST", "/rooms", { name: "Board", visibility: "private", password: "plain-text-secret" })).json()) as { roomId: string };
    const stored = JSON.stringify([...env.ROOM.instances.get(roomId)!.state.storage.data]);
    expect(stored).not.toContain("plain-text-secret");
    expect(stored).toContain("pbkdf2-sha256");
    const info = await (await call(env, "GET", `/rooms/${roomId}`)).text();
    expect(info).not.toContain("pbkdf2");
  });

  it("locks out an IP after repeated wrong passwords, without blocking other IPs or the right password elsewhere", async () => {
    const { roomId } = (await (await call(env, "POST", "/rooms", { name: "Board", visibility: "private", password: "correct horse" })).json()) as { roomId: string };
    const attempt = (password: string, ip = "203.0.113.50") => call(env, "POST", `/rooms/${roomId}/token`, { clientId: "c1", password }, { "CF-Connecting-IP": ip });
    for (let i = 0; i < PASSWORD_FAILURE_LIMIT.capacity; i++) expect((await attempt(`guess-${i}-x`)).status).toBe(401);
    const locked = await attempt("correct horse");
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { error: string }).error).toBe("rate_limited");
    expect((await attempt("correct horse", "203.0.113.51")).status).toBe(200);
    vi.advanceTimersByTime(1 / PASSWORD_FAILURE_LIMIT.refillPerMs);
    expect((await attempt("correct horse")).status).toBe(200);
  });

  it("only rooms that exist issue tokens", async () => {
    const r = await call(env, "POST", "/rooms/abcdefghij/token", { clientId: "c1" });
    expect(r.status).toBe(404);
    expect((await call(env, "GET", "/rooms/abcdefghij")).status).toBe(404);
    expect((await call(env, "POST", "/rooms/01/token", { clientId: "c1" })).status).toBe(200);
  });

  it("rate limits room creation per IP", async () => {
    for (let i = 0; i < CREATE_PER_IP_LIMIT.capacity; i++) expect((await call(env, "POST", "/rooms", { name: `R${i}`, visibility: "public" })).status).toBe(201);
    expect((await call(env, "POST", "/rooms", { name: "One too many", visibility: "public" })).status).toBe(429);
    expect((await call(env, "POST", "/rooms", { name: "Other IP", visibility: "public" }, { "CF-Connecting-IP": "192.0.2.1" })).status).toBe(201);
  });

  it("rejects invalid room input with 400 before creating anything", async () => {
    for (const body of [
      { visibility: "public" },
      { name: "", visibility: "public" },
      { name: "x".repeat(49), visibility: "public" },
      { name: "Ok", visibility: "secret" },
      { name: "Ok", visibility: "private" },
      { name: "Ok", visibility: "private", password: "short" },
      { name: "Ok", visibility: "public", password: "no-password-on-public" },
      { name: "Ok", description: "d".repeat(141), visibility: "public" },
      { name: "line\nbreak", visibility: "public" },
    ]) {
      expect({ body, status: (await call(env, "POST", "/rooms", body)).status }).toEqual({ body, status: 400 });
    }
    expect(env.ROOM.instances.size).toBe(0);
  });

  it("answers the directory preflight with GET and POST", async () => {
    const r = await worker.fetch(new Request("https://w.example/rooms", { method: "OPTIONS", headers: { Origin: "http://localhost:3000" } }), env);
    expect(r.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST");
  });
});

describe("room owners, keys, and client identity through the Worker", () => {
  let env: ReturnType<typeof fakeWorkerEnv>;
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    env = fakeWorkerEnv();
  });
  afterEach(() => vi.useRealTimers());

  const create = async (body: Record<string, unknown>) => (await (await call(env, "POST", "/rooms", body)).json()) as { roomId: string; ownerKey: string };
  const tokenBody = async (roomId: string, body: Record<string, unknown>) => {
    const r = await call(env, "POST", `/rooms/${roomId}/token`, body);
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };

  it("returns the owner key to the creator once, and stores and lists only its hash", async () => {
    const { roomId, ownerKey } = await create({ name: "Design review", visibility: "public" });
    expect(ownerKey).toMatch(/^o_[A-Za-z0-9_-]{43}$/);
    const listed = JSON.stringify(await (await call(env, "GET", "/rooms")).json());
    expect(listed).toContain(roomId);
    expect(listed).not.toContain(ownerKey);
    expect(JSON.stringify(await (await call(env, "GET", `/rooms/${roomId}`)).json())).not.toContain(ownerKey);
    const roomData = JSON.stringify([...env.ROOM.instances.get(roomId)!.state.storage.data]);
    expect(roomData).toContain("ownerKeyHash");
    expect(roomData).not.toContain(ownerKey);
    expect(JSON.stringify([...env.DIRECTORY.instances.get("directory")!.state.storage.data])).not.toContain(ownerKey);
  });

  it("the owner key admits its holder as owner, without the private room's password", async () => {
    const { roomId, ownerKey } = await create({ name: "Board", visibility: "private", password: "correct horse" });
    expect(await tokenBody(roomId, { roomKey: ownerKey })).toMatchObject({ status: 200, body: { role: "owner", token: expect.any(String) } });
    expect(await tokenBody(roomId, { roomKey: `o_${"A".repeat(43)}` })).toMatchObject({ status: 403, body: { error: "key_rejected" } });
    expect((await tokenBody(roomId, { roomKey: "not a key" })).status).toBe(400);
  });

  it("wrong room keys share the wrong-password lockout", async () => {
    const { roomId, ownerKey } = await create({ name: "Board", visibility: "private", password: "correct horse" });
    for (let i = 0; i < PASSWORD_FAILURE_LIMIT.capacity; i++) await tokenBody(roomId, { roomKey: `o_${String(i).padStart(43, "B")}` });
    expect(await tokenBody(roomId, { roomKey: ownerKey })).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });

  it("keeps a clientId only with the client key it was issued with", async () => {
    const first = await tokenBody("01", {});
    const { clientId, clientKey } = first.body as { clientId: string; clientKey: string };
    expect(clientKey).toEqual(expect.any(String));
    const again = await tokenBody("01", { clientId, clientKey });
    expect(again.body.clientId).toBe(clientId);
    expect(again.body.clientKey).toBeUndefined();
    const forged = await tokenBody("01", { clientId, clientKey: `${clientKey.slice(0, -2)}AA` });
    expect(forged.body.clientId).not.toBe(clientId);
    const borrowed = await tokenBody("01", { clientId });
    expect(borrowed.body.clientId).not.toBe(clientId);
  });

  it("refuses a banned client and, while locked, anyone new without a room key", async () => {
    const { roomId, ownerKey } = await create({ name: "Design review", visibility: "public" });
    const blake = (await tokenBody(roomId, {})).body as { clientId: string; clientKey: string };
    // Change the stored config the way moderation would, then load the room again from storage.
    const entry = env.ROOM.instances.get(roomId)!;
    const config = entry.state.storage.data.get("config") as Record<string, unknown>;
    const reload = (next: Record<string, unknown>) => {
      entry.state.storage.data.set("config", next);
      env.ROOM.instances.set(roomId, { state: entry.state, obj: new RoomDurableObject(entry.state, { JOIN_TOKEN_SECRET: TEST_SECRET }) });
    };

    reload({ ...config, bans: [{ clientId: blake.clientId, displayName: "Blake", at: 0 }] });
    expect(await tokenBody(roomId, blake)).toMatchObject({ status: 403, body: { error: "banned" } });
    expect((await tokenBody(roomId, {})).status).toBe(200); // someone else

    reload({ ...config, lockedAt: Date.now() });
    expect(await tokenBody(roomId, {})).toMatchObject({ status: 403, body: { error: "locked" } });
    expect(await tokenBody(roomId, { roomKey: ownerKey })).toMatchObject({ status: 200, body: { role: "owner" } });
  });
});

describe("parseCreateRoom", () => {
  it("trims names and descriptions and drops a password from nothing", () => {
    expect(parseCreateRoom({ name: "  Launch  ", description: "  Friday ", visibility: "public" })).toEqual({ ok: true, value: { name: "Launch", description: "Friday", visibility: "public" } });
  });
});
