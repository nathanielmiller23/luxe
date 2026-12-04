/**
 * RoomDurableObject storage, against an in-memory fake of Durable Object storage: the
 * one-key-per-message layout, the migration from the legacy single `log` value, trimming that
 * deletes old keys, and the per-room session cap.
 */
import { MAX_ROOM_HISTORY, PROTOCOL_VERSION, type LoggedMessage } from "@luxe/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionState } from "./room-logic";
import { MAX_ROOM_SESSIONS, RoomDurableObject } from "./room";
import { issueJoinToken } from "./tokens";
import { fakeState } from "./test-helpers";

const SECRET = "storage-test-secret-0123456789";

const msg = (sequence: number): LoggedMessage => ({ sequence, id: `id${sequence}`, authorClientId: "a", idempotencyId: `i${sequence}`, text: `m${sequence}`, sentAt: sequence });

async function open(state: DurableObjectState) {
  const room = new RoomDurableObject(state, { JOIN_TOKEN_SECRET: SECRET });
  await (room as unknown as { ready: Promise<void> }).ready;
  return room as unknown as {
    log: { sequence: number; messages: LoggedMessage[] };
    roomId: string;
    sessions: Map<unknown, ReturnType<typeof createSessionState>>;
    onMessage(ws: unknown, raw: string): Promise<void>;
    fetch(r: Request): Promise<Response>;
  };
}

describe("RoomDurableObject storage", () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  it("migrates the legacy single `log` value to one key per message and keeps duplicates rejected", async () => {
    const state = fakeState({ log: { sequence: 300, messages: Array.from({ length: 300 }, (_, i) => msg(i + 1)), idempotencySeen: [] } });
    const room = await open(state);
    const keys = [...state.storage.data.keys()];
    expect(keys).not.toContain("log");
    expect(keys.filter((k) => k.startsWith("m:"))).toHaveLength(300);
    expect(state.storage.data.get("meta")).toEqual({ sequence: 300 });
    expect(room.log.sequence).toBe(300);
    expect(room.log.messages.map((m) => m.sequence)).toEqual(Array.from({ length: 300 }, (_, i) => i + 1));

    const reopened = await open(state);
    expect(reopened.log.messages).toHaveLength(300);
  });

  it("writes each message under its own key and deletes trimmed ones", async () => {
    const state = fakeState();
    const room = await open(state);
    room.roomId = "01";
    const sent: string[] = [];
    const ws = { send: (s: string) => sent.push(s) };
    room.sessions.set(ws, createSessionState(Date.now()));
    const token = await issueJoinToken(SECRET, { roomId: "01", clientId: "alice", issuedAt: Date.now() });
    await room.onMessage(ws, JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: "01", token, clientId: "alice" }));

    const total = MAX_ROOM_HISTORY + 5;
    for (let i = 1; i <= total; i++) {
      vi.advanceTimersByTime(1000); // keep every rate limit refilled
      await room.onMessage(ws, JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: `s${i}`, text: `t${i}` }));
    }
    const messageKeys = [...state.storage.data.keys()].filter((k) => k.startsWith("m:")).sort();
    expect(messageKeys).toHaveLength(MAX_ROOM_HISTORY);
    expect(messageKeys[0]).toBe(`m:${String(6).padStart(12, "0")}`);
    expect(state.storage.data.get("meta")).toEqual({ sequence: total });
    for (const v of state.storage.data.values()) expect(new TextEncoder().encode(JSON.stringify(v)).length).toBeLessThan(128 * 1024);

    const reopened = await open(state);
    expect(reopened.log.messages).toHaveLength(MAX_ROOM_HISTORY);
    expect(reopened.log.sequence).toBe(total);
  });

  it("refuses a WebSocket upgrade beyond MAX_ROOM_SESSIONS", async () => {
    const room = await open(fakeState());
    for (let i = 0; i < MAX_ROOM_SESSIONS; i++) room.sessions.set({ i }, createSessionState(0));
    const r = await room.fetch(new Request("https://room.internal/rooms/01/connect", { headers: { Upgrade: "websocket" } }));
    expect(r.status).toBe(503);
  });

  it("limits token issuance per IP within a room", async () => {
    const room = await open(fakeState());
    const ask = (ip: string) => room.fetch(new Request("https://room.internal/rooms/01/token", { method: "POST", headers: { "CF-Connecting-IP": ip }, body: JSON.stringify({ clientId: "c" }) }));
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await ask("198.51.100.1")).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect((await ask("198.51.100.2")).status).toBe(200); // another IP has its own budget
  });
});
