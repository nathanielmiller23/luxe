import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_TEXT_LENGTH, MAX_ROOM_ID_LENGTH } from "./limits";
import { isValidDisplayName, parseClientFrame, parseServerFrame } from "./frames";

describe("parseClientFrame", () => {
  it("accepts a valid join frame", () => {
    const result = parseClientFrame({
      type: "join",
      protocolVersion: "1",
      roomId: "velvet-lobby",
      token: "signed-token",
      clientId: "client-a",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a valid send frame", () => {
    const result = parseClientFrame({
      type: "send",
      protocolVersion: "1",
      idempotencyId: "idem-1",
      text: "hello",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a valid resume frame", () => {
    const result = parseClientFrame({
      type: "resume",
      protocolVersion: "1",
      roomId: "velvet-lobby",
      token: "signed-token",
      clientId: "client-a",
      lastSeenSequence: 4,
    });
    expect(result.success).toBe(true);
  });

  it("accepts a valid ping frame", () => {
    const result = parseClientFrame({ type: "ping" });
    expect(result.success).toBe(true);
  });

  it("rejects an unknown frame type", () => {
    const result = parseClientFrame({ type: "shout", text: "hi" });
    expect(result.success).toBe(false);
  });

  it("rejects a join frame missing a required field", () => {
    const result = parseClientFrame({
      type: "join",
      protocolVersion: "1",
      roomId: "velvet-lobby",
      clientId: "client-a",
      // token missing
    });
    expect(result.success).toBe(false);
  });

  it("rejects a send frame with empty text", () => {
    const result = parseClientFrame({
      type: "send",
      protocolVersion: "1",
      idempotencyId: "idem-1",
      text: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a send frame whose text exceeds the length limit", () => {
    const result = parseClientFrame({
      type: "send",
      protocolVersion: "1",
      idempotencyId: "idem-1",
      text: "a".repeat(MAX_MESSAGE_TEXT_LENGTH + 1),
    });
    expect(result.success).toBe(false);
  });

  it("rejects a resume frame with a negative lastSeenSequence", () => {
    const result = parseClientFrame({
      type: "resume",
      protocolVersion: "1",
      roomId: "velvet-lobby",
      token: "signed-token",
      clientId: "client-a",
      lastSeenSequence: -1,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a join frame with an oversized roomId", () => {
    const result = parseClientFrame({
      type: "join",
      protocolVersion: "1",
      roomId: "r".repeat(MAX_ROOM_ID_LENGTH + 1),
      token: "signed-token",
      clientId: "client-a",
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-object input", () => {
    expect(parseClientFrame(null).success).toBe(false);
    expect(parseClientFrame("join").success).toBe(false);
    expect(parseClientFrame(42).success).toBe(false);
  });
});

describe("parseServerFrame", () => {
  it("accepts a valid joined frame", () => {
    const result = parseServerFrame({ type: "joined", roomId: "velvet-lobby", sequence: 0 });
    expect(result.success).toBe(true);
  });

  it("accepts a valid message frame", () => {
    const result = parseServerFrame({
      type: "message",
      sequence: 1,
      id: "msg-1",
      authorClientId: "client-a",
      text: "hello",
      sentAt: 1_700_000_000_000,
    });
    expect(result.success).toBe(true);
  });

  it("accepts a valid ack frame", () => {
    const result = parseServerFrame({ type: "ack", idempotencyId: "idem-1", sequence: 1 });
    expect(result.success).toBe(true);
  });

  it("accepts a valid error frame with a known code", () => {
    const result = parseServerFrame({ type: "error", code: "rate_limited", message: "slow down" });
    expect(result.success).toBe(true);
  });

  it("accepts a valid pong frame", () => {
    const result = parseServerFrame({ type: "pong" });
    expect(result.success).toBe(true);
  });

  it("rejects an error frame with an unknown code", () => {
    const result = parseServerFrame({ type: "error", code: "server_exploded", message: "oops" });
    expect(result.success).toBe(false);
  });

  it("rejects a message frame with a negative sequence", () => {
    const result = parseServerFrame({
      type: "message",
      sequence: -1,
      id: "msg-1",
      authorClientId: "client-a",
      text: "hello",
      sentAt: 1_700_000_000_000,
    });
    expect(result.success).toBe(false);
  });

  it("rejects malformed input", () => {
    expect(parseServerFrame({ type: "joined" }).success).toBe(false);
    expect(parseServerFrame(undefined).success).toBe(false);
  });
});

describe("id pattern and error idempotencyId", () => {
  it("rejects room and client ids with characters that need escaping", () => {
    for (const roomId of ["a b", "a/b", "a%2Fb", "ü", "a.b"]) {
      expect(parseClientFrame({ type: "join", protocolVersion: "1", roomId, token: "t", clientId: "c" }).success).toBe(false);
    }
    expect(parseClientFrame({ type: "join", protocolVersion: "1", roomId: "room_01-a", token: "t", clientId: "3f1c-9a" }).success).toBe(true);
    expect(parseClientFrame({ type: "join", protocolVersion: "1", roomId: "r", token: "t", clientId: "c:d" }).success).toBe(false);
  });

  it("accepts an error frame with or without an idempotencyId", () => {
    expect(parseServerFrame({ type: "error", code: "rate_limited", message: "m", idempotencyId: "x" }).success).toBe(true);
    expect(parseServerFrame({ type: "error", code: "rate_limited", message: "m" }).success).toBe(true);
  });
});

describe("display names, presence, and typing frames", () => {
  const join = (displayName?: unknown) => parseClientFrame({ type: "join", protocolVersion: "1", roomId: "r", token: "t", clientId: "c", ...(displayName === undefined ? {} : { displayName }) });

  it("accepts a join with or without a display name", () => {
    expect(join().success).toBe(true);
    expect(join("Mika Sato").success).toBe(true);
    expect(join("ミカ 🌙").success).toBe(true);
  });

  it("rejects empty, padded, too long, or control-character display names", () => {
    for (const name of ["", " Mika", "Mika ", "x".repeat(33), "a\nb", "a\u0000b", "a\u202eb", "a\u2028b", 5]) expect(join(name).success).toBe(false);
  });

  it("isValidDisplayName agrees with the schema", () => {
    expect(isValidDisplayName("Guest 4F2A")).toBe(true);
    expect(isValidDisplayName("x".repeat(32))).toBe(true);
    expect(isValidDisplayName("tab\there")).toBe(false);
  });

  it("parses typing frames both ways and presence frames", () => {
    expect(parseClientFrame({ type: "typing", active: true }).success).toBe(true);
    expect(parseClientFrame({ type: "typing", active: "yes" }).success).toBe(false);
    expect(parseServerFrame({ type: "typing", clientId: "c", displayName: "Mika", active: false }).success).toBe(true);
    expect(parseServerFrame({ type: "presence", participants: [{ clientId: "c", displayName: "Mika" }] }).success).toBe(true);
    expect(parseServerFrame({ type: "presence", participants: [{ clientId: "c" }] }).success).toBe(false);
  });

  it("a message frame may carry the author's name", () => {
    expect(parseServerFrame({ type: "message", sequence: 1, id: "m", authorClientId: "c", text: "hi", sentAt: 1, authorName: "Mika" }).success).toBe(true);
  });
});
