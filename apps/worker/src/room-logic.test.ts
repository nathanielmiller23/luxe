import { createRoomLog, MAX_FRAME_BYTES, MAX_JOIN_HISTORY, PROTOCOL_VERSION, type RoomLog } from "@luxe/protocol";
import { describe, expect, it } from "vitest";
import { createSessionState, handleRawMessage, type HandleMessageDeps } from "./room-logic";

const ROOM_ID = "velvet-lobby";

function deps(overrides: Partial<HandleMessageDeps> = {}): HandleMessageDeps {
  let idCounter = 0;
  return {
    now: 1_000,
    roomId: ROOM_ID,
    verifyToken: async (token) => token === "good-token",
    makeMessageId: () => `msg-${++idCounter}`,
    ...overrides,
  };
}

async function join(log: RoomLog, clientId = "client-a", token = "good-token") {
  const session = createSessionState(0);
  return handleRawMessage(
    log,
    session,
    JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token, clientId }),
    deps(),
  );
}

describe("handleRawMessage — join/resume", () => {
  it("authorizes a session with a valid token and sends joined with the current sequence", async () => {
    const result = await join(createRoomLog());
    expect(result.session.authorized).toBe(true);
    expect(result.session.clientId).toBe("client-a");
    expect(result.toSender).toEqual([{ type: "joined", roomId: ROOM_ID, sequence: 0, role: "participant" }]);
    expect(result.logChanged).toBe(false);
  });

  it("rejects an invalid token with unauthorized, leaving the session unauthorized", async () => {
    const result = await join(createRoomLog(), "client-a", "bad-token");
    expect(result.session.authorized).toBe(false);
    expect(result.toSender).toEqual([{ type: "error", code: "unauthorized", message: expect.any(String) }]);
  });

  it("rejects a join for a different room than the token's roomId claim", async () => {
    const session = createSessionState(0);
    const result = await handleRawMessage(
      createRoomLog(),
      session,
      JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: "other-room", token: "good-token", clientId: "client-a" }),
      deps({ roomId: ROOM_ID }),
    );
    expect(result.session.authorized).toBe(false);
    expect(result.toSender[0]).toMatchObject({ type: "error", code: "unauthorized" });
  });

  it("rejects a mismatched protocol version without touching authorization", async () => {
    const session = createSessionState(0);
    const result = await handleRawMessage(
      createRoomLog(),
      session,
      JSON.stringify({ type: "join", protocolVersion: "999", roomId: ROOM_ID, token: "good-token", clientId: "client-a" }),
      deps(),
    );
    expect(result.session.authorized).toBe(false);
    expect(result.toSender[0]).toMatchObject({ type: "error", code: "protocol_mismatch" });
  });

  it("replays exactly the missed messages on resume, in order", async () => {
    let log = createRoomLog();
    const session0 = createSessionState(0);
    const d = deps();

    const r1 = await handleRawMessage(log, session0, JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: "good-token", clientId: "client-a" }), d);
    log = r1.log;
    let session = r1.session;

    for (const text of ["one", "two", "three"]) {
      const r = await handleRawMessage(
        log,
        session,
        JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: `idem-${text}`, text }),
        d,
      );
      log = r.log;
      session = r.session;
    }

    const resumed = await handleRawMessage(
      log,
      createSessionState(0),
      JSON.stringify({ type: "resume", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: "good-token", clientId: "client-b", lastSeenSequence: 1 }),
      d,
    );

    expect(resumed.toSender[0]).toMatchObject({ type: "joined", roomId: ROOM_ID, sequence: 3 });
    expect(resumed.toSender.slice(1).map((f) => (f as { sequence: number }).sequence)).toEqual([2, 3]);
  });

  it("replays the room's recent history after joined on a fresh join, in order", async () => {
    let log = createRoomLog();
    const d = deps();
    const a = await handleRawMessage(log, createSessionState(0), JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: "good-token", clientId: "client-a" }), d);
    let session = a.session;
    for (const text of ["one", "two"]) {
      const r = await handleRawMessage(log, session, JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: `idem-${text}`, text }), d);
      log = r.log;
      session = r.session;
    }
    const fresh = await join(log, "client-b");
    expect(fresh.toSender.map((f) => f.type)).toEqual(["joined", "message", "message"]);
    expect(fresh.toSender[0]).toMatchObject({ type: "joined", sequence: 2 });
    expect(fresh.toSender.slice(1).map((f) => (f as { text: string }).text)).toEqual(["one", "two"]);
  });

  it("caps join history at MAX_JOIN_HISTORY, keeping the most recent messages", async () => {
    let log = createRoomLog();
    const d = deps({ now: 0 });
    let session = (await join(log)).session;
    const total = MAX_JOIN_HISTORY + 5;
    for (let i = 1; i <= total; i++) {
      // A fresh token bucket per send keeps the rate limit out of this test.
      const r = await handleRawMessage(log, { ...session, bucket: createSessionState(0).bucket }, JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: `i${i}`, text: `m${i}` }), d);
      log = r.log;
      session = r.session;
    }
    const fresh = await join(log, "client-b");
    const replayed = fresh.toSender.slice(1).map((f) => (f as { sequence: number }).sequence);
    expect(replayed.length).toBe(MAX_JOIN_HISTORY);
    expect(replayed[0]).toBe(total - MAX_JOIN_HISTORY + 1);
    expect(replayed.at(-1)).toBe(total);
  });
});

describe("handleRawMessage — send", () => {
  it("rejects send before join with unauthorized", async () => {
    const session = createSessionState(0);
    const result = await handleRawMessage(
      createRoomLog(),
      session,
      JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "idem-1", text: "hi" }),
      deps(),
    );
    expect(result.toSender).toEqual([{ type: "error", code: "unauthorized", message: expect.any(String), idempotencyId: "idem-1" }]);
    expect(result.logChanged).toBe(false);
  });

  it("acks the sender and broadcasts a new message to others", async () => {
    const joined = await join(createRoomLog());
    const result = await handleRawMessage(
      joined.log,
      joined.session,
      JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "idem-1", text: "hello" }),
      deps(),
    );
    expect(result.toSender).toEqual([{ type: "ack", idempotencyId: "idem-1", sequence: 1 }]);
    expect(result.toBroadcast).toHaveLength(1);
    expect(result.toBroadcast[0]).toMatchObject({ type: "message", sequence: 1, text: "hello" });
    expect(result.logChanged).toBe(true);
  });

  it("acks a retried idempotencyId without re-broadcasting", async () => {
    const joined = await join(createRoomLog());
    const d = deps();
    const frame = JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "idem-1", text: "hello" });

    const first = await handleRawMessage(joined.log, joined.session, frame, d);
    const retry = await handleRawMessage(first.log, first.session, frame, d);

    expect(retry.toSender).toEqual([{ type: "ack", idempotencyId: "idem-1", sequence: 1 }]);
    expect(retry.toBroadcast).toHaveLength(0);
    expect(retry.logChanged).toBe(false);
  });

  it("rejects a burst exceeding the rate limit without crashing", async () => {
    const joined = await join(createRoomLog());
    let log = joined.log;
    let session = joined.session;
    const d = deps();

    let sawRateLimited = false;
    for (let i = 0; i < 50; i++) {
      const result = await handleRawMessage(
        log,
        session,
        JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: `idem-${i}`, text: `m${i}` }),
        d,
      );
      log = result.log;
      session = result.session;
      if (result.toSender.some((f) => f.type === "error" && f.code === "rate_limited")) {
        sawRateLimited = true;
        break;
      }
    }
    expect(sawRateLimited).toBe(true);
  });
});

describe("handleRawMessage — malformed input", () => {
  it("rejects a frame larger than MAX_FRAME_BYTES as too_large", async () => {
    const session = createSessionState(0);
    const oversized = "x".repeat(MAX_FRAME_BYTES + 1);
    const result = await handleRawMessage(createRoomLog(), session, oversized, deps());
    expect(result.toSender).toEqual([{ type: "error", code: "too_large", message: expect.any(String) }]);
  });

  it("rejects non-JSON input as invalid_frame without crashing", async () => {
    const session = createSessionState(0);
    const result = await handleRawMessage(createRoomLog(), session, "{not json", deps());
    expect(result.toSender).toEqual([{ type: "error", code: "invalid_frame", message: expect.any(String) }]);
  });

  it("rejects a schema-invalid frame as invalid_frame without crashing", async () => {
    const session = createSessionState(0);
    const result = await handleRawMessage(createRoomLog(), session, JSON.stringify({ type: "send" }), deps());
    expect(result.toSender).toEqual([{ type: "error", code: "invalid_frame", message: expect.any(String) }]);
  });

  it("responds to ping with pong", async () => {
    const session = createSessionState(0);
    const result = await handleRawMessage(createRoomLog(), session, JSON.stringify({ type: "ping" }), deps());
    expect(result.toSender).toEqual([{ type: "pong" }]);
  });
});

describe("handleRawMessage — hardening", () => {
  async function joined(log: RoomLog = createRoomLog()) {
    return (await join(log)).session;
  }
  const sendRaw = (idempotencyId: string, text = "hi", protocolVersion: string = PROTOCOL_VERSION) => JSON.stringify({ type: "send", protocolVersion, idempotencyId, text });

  it("rejects a send with the wrong protocol version, naming the send", async () => {
    const r = await handleRawMessage(createRoomLog(), await joined(), sendRaw("x", "hi", "999"), deps());
    expect(r.toSender).toEqual([{ type: "error", code: "protocol_mismatch", message: expect.any(String), idempotencyId: "x" }]);
    expect(r.logChanged).toBe(false);
  });

  it("a rate-limit rejection names the rejected send so the client can retry it", async () => {
    const session = { ...(await joined()), bucket: { tokens: 0, lastRefillAt: 1_000 } };
    const r = await handleRawMessage(createRoomLog(), session, sendRaw("late"), deps({ now: 1_000 }));
    expect(r.toSender).toEqual([{ type: "error", code: "rate_limited", message: expect.any(String), idempotencyId: "late" }]);
  });

  it("applies the room-wide limit after the sender's own limit", async () => {
    let calls = 0;
    const r = await handleRawMessage(createRoomLog(), await joined(), sendRaw("a"), deps({ allowRoomSend: () => (calls++, false) }));
    expect(calls).toBe(1);
    expect(r.toSender[0]).toMatchObject({ type: "error", code: "rate_limited", idempotencyId: "a" });
    expect(r.logChanged).toBe(false);
  });

  it("acks a retry of a recorded send without spending rate budget or room budget", async () => {
    const d = deps();
    const first = await handleRawMessage(createRoomLog(), await joined(), sendRaw("same"), d);
    const empty = { ...first.session, bucket: { tokens: 0, lastRefillAt: 1_000 } };
    const retry = await handleRawMessage(first.log, empty, sendRaw("same"), deps({ allowRoomSend: () => false }));
    expect(retry.toSender).toEqual([{ type: "ack", idempotencyId: "same", sequence: 1 }]);
    expect(retry.toBroadcast).toEqual([]);
  });

  it("trims the log to the history bound and reports what to delete", async () => {
    let log = createRoomLog();
    let session = await joined();
    let removed: number[] = [];
    for (let i = 1; i <= MAX_JOIN_HISTORY + 3; i++) {
      const r = await handleRawMessage(log, { ...session, bucket: createSessionState(0).bucket }, sendRaw(`i${i}`, `m${i}`), deps({ maxHistory: MAX_JOIN_HISTORY }));
      log = r.log;
      session = r.session;
      removed = [...removed, ...(r.removedSequences ?? [])];
    }
    expect(log.messages.length).toBe(MAX_JOIN_HISTORY);
    expect(log.messages[0]!.sequence).toBe(4);
    expect(removed).toEqual([1, 2, 3]);
    expect(log.sequence).toBe(MAX_JOIN_HISTORY + 3);
  });
});

describe("handleRawMessage — display names, presence, typing", () => {
  const joinAs = (clientId: string, displayName?: string) =>
    handleRawMessage(createRoomLog(), createSessionState(0), JSON.stringify({ type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: "good-token", clientId, ...(displayName ? { displayName } : {}) }), deps());
  const typing = (session: Awaited<ReturnType<typeof joinAs>>["session"], active: boolean, now: number) =>
    handleRawMessage(createRoomLog(), session, JSON.stringify({ type: "typing", active }), deps({ now }));

  it("a join records the display name, or a default, and flags presence", async () => {
    const named = await joinAs("abcd1234", "Mika Sato");
    expect(named.session.displayName).toBe("Mika Sato");
    expect(named.presenceChanged).toBe(true);
    expect((await joinAs("abcd1234")).session.displayName).toBe("Guest ABCD");
  });

  it("a failed join does not flag presence", async () => {
    const r = await join(createRoomLog(), "c", "bad-token");
    expect(r.presenceChanged).toBeFalsy();
  });

  it("relays typing to others only, with the sender's name", async () => {
    const { session } = await joinAs("c1", "Mika");
    const r = await typing(session, true, 1_000);
    expect(r.toSender).toEqual([]);
    expect(r.toBroadcast).toEqual([]);
    expect(r.toOthers).toEqual([{ type: "typing", clientId: "c1", displayName: "Mika", active: true }]);
  });

  it("throttles an unchanged typing value to one relay per 2 seconds, but relays a change at once", async () => {
    const first = await typing((await joinAs("c1", "Mika")).session, true, 1_000);
    expect((await typing(first.session, true, 2_500)).toOthers ?? []).toEqual([]);
    expect((await typing(first.session, true, 3_000)).toOthers).toHaveLength(1);
    expect((await typing(first.session, false, 1_100)).toOthers).toEqual([{ type: "typing", clientId: "c1", displayName: "Mika", active: false }]);
  });

  it("ignores typing before join", async () => {
    const r = await typing(createSessionState(0), true, 1_000);
    expect(r.toOthers ?? []).toEqual([]);
    expect(r.toSender).toEqual([]);
  });

  it("stamps messages with the author's name, and sending ends typing for the others", async () => {
    const typed = await typing((await joinAs("c1", "Mika")).session, true, 1_000);
    const r = await handleRawMessage(createRoomLog(), typed.session, JSON.stringify({ type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "s1", text: "hi" }), deps());
    expect(r.toBroadcast[0]).toMatchObject({ type: "message", authorName: "Mika", text: "hi" });
    expect(r.toOthers).toEqual([{ type: "typing", clientId: "c1", displayName: "Mika", active: false }]);
    expect(r.log.messages[0]!.authorName).toBe("Mika");
  });
});
