/** Presence and typing in RoomDurableObject, with fake sockets over fake storage. */
import { PROTOCOL_VERSION, type ServerFrame } from "@luxe/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomDurableObject } from "./room";
import { fakeState, TEST_SECRET } from "./test-helpers";
import { issueJoinToken } from "./tokens";

class FakeSocket {
  frames: ServerFrame[] = [];
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  accept() {}
  send(data: string) {
    this.frames.push(JSON.parse(data));
  }
  addEventListener(type: string, l: (e: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), l]);
  }
  emit(type: string, e: unknown = {}) {
    for (const l of this.listeners.get(type) ?? []) l(e);
  }
  of<T extends ServerFrame["type"]>(type: T) {
    return this.frames.filter((f) => f.type === type) as Extract<ServerFrame, { type: T }>[];
  }
}

async function setup() {
  const room = new RoomDurableObject(fakeState(), { JOIN_TOKEN_SECRET: TEST_SECRET }) as unknown as {
    ready: Promise<void>;
    roomId: string;
    queue: Promise<void>;
    acceptSession(ws: unknown): void;
  };
  await room.ready;
  room.roomId = "01";
  const settle = async () => {
    for (let i = 0; i < 5; i++) await room.queue;
  };
  const connect = async (clientId: string, displayName?: string) => {
    const ws = new FakeSocket();
    room.acceptSession(ws);
    const token = await issueJoinToken(TEST_SECRET, { roomId: "01", clientId, issuedAt: Date.now() });
    ws.emit("message", { data: JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: "01", token, clientId, ...(displayName ? { displayName } : {}) }) });
    await settle();
    return ws;
  };
  const connectRaw = async (frame: unknown) => {
    const ws = new FakeSocket();
    room.acceptSession(ws);
    ws.emit("message", { data: JSON.stringify(frame) });
    await settle();
    return ws;
  };
  const say = async (ws: FakeSocket, frame: unknown) => {
    ws.emit("message", { data: JSON.stringify(frame) });
    await settle();
  };
  return { connect, connectRaw, say, settle };
}

describe("presence and typing in a room", () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_800_000_000_000 }));
  afterEach(() => vi.useRealTimers());

  it("sends presence to everyone after each join, one entry per client in join order", async () => {
    const { connect } = await setup();
    const a = await connect("alice", "Alice");
    expect(a.of("presence").at(-1)!.participants).toEqual([{ clientId: "alice", displayName: "Alice" }]);
    const b = await connect("bob");
    const expected = [
      { clientId: "alice", displayName: "Alice" },
      { clientId: "bob", displayName: "Guest BOB" },
    ];
    expect(a.of("presence").at(-1)!.participants).toEqual(expected);
    expect(b.of("presence").at(-1)!.participants).toEqual(expected);
    // The joiner's frames arrive in order: joined, history, then presence.
    expect(b.frames.map((f) => f.type)).toEqual(["joined", "presence"]);
  });

  it("counts a client with two tabs once, and keeps it present until its last tab leaves", async () => {
    const { connect, settle } = await setup();
    const a1 = await connect("alice", "Alice");
    const a2 = await connect("alice", "Alice");
    const b = await connect("bob", "Bob");
    expect(b.of("presence").at(-1)!.participants.map((p) => p.clientId)).toEqual(["alice", "bob"]);
    a1.emit("close");
    await settle();
    expect(b.of("presence").at(-1)!.participants.map((p) => p.clientId)).toEqual(["alice", "bob"]);
    a2.emit("close");
    await settle();
    expect(b.of("presence").at(-1)!.participants.map((p) => p.clientId)).toEqual(["bob"]);
  });

  it("a socket that fails to join gets no presence or typing, and isn't counted", async () => {
    const { connect, connectRaw, say } = await setup();
    const a = await connect("alice", "Alice");
    const intruder = await connectRaw({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: "01", token: "forged", clientId: "mallory", displayName: "Mallory" });
    expect(intruder.frames.map((f) => f.type)).toEqual(["error"]);
    await say(a, { type: "typing", active: true });
    await say(intruder, { type: "typing", active: true });
    expect(intruder.frames.map((f) => f.type)).toEqual(["error"]);
    expect(a.of("typing")).toEqual([]);
    expect(a.of("presence").at(-1)!.participants).toEqual([{ clientId: "alice", displayName: "Alice" }]);
  });

  it("relays typing to the others only, and a departing typist stops typing for everyone", async () => {
    const { connect, say, settle } = await setup();
    const a = await connect("alice", "Alice");
    const b = await connect("bob", "Bob");
    await say(a, { type: "typing", active: true });
    expect(b.of("typing")).toEqual([{ type: "typing", clientId: "alice", displayName: "Alice", active: true }]);
    expect(a.of("typing")).toEqual([]);
    a.emit("close");
    await settle();
    expect(b.of("typing").at(-1)).toEqual({ type: "typing", clientId: "alice", displayName: "Alice", active: false });
  });

  it("a message carries its author's name, and ends their typing for the others", async () => {
    const { connect, say } = await setup();
    const a = await connect("alice", "Alice");
    const b = await connect("bob", "Bob");
    await say(a, { type: "typing", active: true });
    await say(a, { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "s1", text: "hello" });
    expect(b.of("message").at(-1)).toMatchObject({ text: "hello", authorName: "Alice", authorClientId: "alice" });
    expect(b.of("typing").at(-1)).toMatchObject({ clientId: "alice", active: false });
  });

  it("a reconnect with a new name updates presence", async () => {
    const { connect } = await setup();
    await connect("alice", "Alice");
    const b = await connect("bob", "Bob");
    await connect("alice", "Alice L.");
    expect(b.of("presence").at(-1)!.participants).toEqual([
      { clientId: "alice", displayName: "Alice L." },
      { clientId: "bob", displayName: "Bob" },
    ]);
  });
});
