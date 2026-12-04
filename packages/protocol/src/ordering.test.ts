import { describe, expect, it } from "vitest";
import { appendMessage, createRoomLog, messagesSince, rebuildLog, trimLog } from "./ordering";

function idGenerator(prefix: string) {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

describe("appendMessage", () => {
  it("assigns sequential sequence numbers starting at 1", () => {
    let log = createRoomLog();
    const makeId = idGenerator("msg");

    const first = appendMessage(log, { authorClientId: "a", idempotencyId: "i1", text: "hi", now: 1, makeId });
    log = first.log;
    expect(first.message.sequence).toBe(1);
    expect(first.isNew).toBe(true);

    const second = appendMessage(log, { authorClientId: "a", idempotencyId: "i2", text: "there", now: 2, makeId });
    expect(second.message.sequence).toBe(2);
    expect(second.isNew).toBe(true);
  });

  it("never assigns two sequence numbers to the same (author, idempotencyId) pair", () => {
    let log = createRoomLog();
    const makeId = idGenerator("msg");

    const first = appendMessage(log, { authorClientId: "a", idempotencyId: "same", text: "hi", now: 1, makeId });
    log = first.log;

    const retry = appendMessage(log, { authorClientId: "a", idempotencyId: "same", text: "hi", now: 5, makeId });
    expect(retry.isNew).toBe(false);
    expect(retry.message.sequence).toBe(first.message.sequence);
    expect(retry.message.id).toBe(first.message.id);
    expect(retry.log.sequence).toBe(log.sequence);
    expect(retry.log.messages).toHaveLength(1);
  });

  it("treats the same idempotencyId from different authors as distinct messages", () => {
    let log = createRoomLog();
    const makeId = idGenerator("msg");

    const fromA = appendMessage(log, { authorClientId: "a", idempotencyId: "shared", text: "hi", now: 1, makeId });
    log = fromA.log;
    const fromB = appendMessage(log, { authorClientId: "b", idempotencyId: "shared", text: "hi", now: 2, makeId });

    expect(fromB.isNew).toBe(true);
    expect(fromB.message.sequence).toBe(2);
  });

  it("does not mutate the input log (pure)", () => {
    const log = createRoomLog();
    const makeId = idGenerator("msg");
    appendMessage(log, { authorClientId: "a", idempotencyId: "i1", text: "hi", now: 1, makeId });

    expect(log.sequence).toBe(0);
    expect(log.messages).toHaveLength(0);
  });
});

describe("messagesSince", () => {
  it("returns an empty slice for an empty log", () => {
    expect(messagesSince(createRoomLog(), 0)).toEqual([]);
  });

  it("returns only messages strictly after lastSeenSequence, in order, with no gaps or duplicates", () => {
    let log = createRoomLog();
    const makeId = idGenerator("msg");
    for (let i = 0; i < 5; i++) {
      log = appendMessage(log, { authorClientId: "a", idempotencyId: `i${i}`, text: `m${i}`, now: i, makeId }).log;
    }

    const resumed = messagesSince(log, 2);
    expect(resumed.map((m) => m.sequence)).toEqual([3, 4, 5]);
  });

  it("returns the full log when resuming from sequence 0", () => {
    let log = createRoomLog();
    const makeId = idGenerator("msg");
    log = appendMessage(log, { authorClientId: "a", idempotencyId: "i1", text: "m1", now: 1, makeId }).log;
    log = appendMessage(log, { authorClientId: "a", idempotencyId: "i2", text: "m2", now: 2, makeId }).log;

    expect(messagesSince(log, 0).map((m) => m.sequence)).toEqual([1, 2]);
  });

  it("returns an empty slice when already caught up", () => {
    let log = createRoomLog();
    const makeId = idGenerator("msg");
    log = appendMessage(log, { authorClientId: "a", idempotencyId: "i1", text: "m1", now: 1, makeId }).log;

    expect(messagesSince(log, log.sequence)).toEqual([]);
  });
});

describe("trimLog and rebuildLog", () => {
  const build = (n: number) => {
    let log = createRoomLog();
    let id = 0;
    for (let i = 1; i <= n; i++) log = appendMessage(log, { authorClientId: "a", idempotencyId: `i${i}`, text: `m${i}`, now: i, makeId: () => `id-${++id}` }).log;
    return log;
  };

  it("keeps the newest messages and drops the idempotency records of the removed ones", () => {
    const { log, removed } = trimLog(build(5), 3);
    expect(log.messages.map((m) => m.sequence)).toEqual([3, 4, 5]);
    expect(removed.map((m) => m.sequence)).toEqual([1, 2]);
    expect([...log.idempotencySeen.values()].sort()).toEqual([3, 4, 5]);
    expect(log.sequence).toBe(5);
  });

  it("returns the same log when within the bound, and sequences keep increasing after a trim", () => {
    const full = build(3);
    expect(trimLog(full, 3).log).toBe(full);
    const trimmed = trimLog(build(5), 2).log;
    const next = appendMessage(trimmed, { authorClientId: "a", idempotencyId: "new", text: "x", now: 9, makeId: () => "z" });
    expect(next.message.sequence).toBe(6);
  });

  it("a retained duplicate is still rejected after a trim", () => {
    const trimmed = trimLog(build(5), 2).log;
    const again = appendMessage(trimmed, { authorClientId: "a", idempotencyId: "i5", text: "m5", now: 9, makeId: () => "z" });
    expect(again.isNew).toBe(false);
    expect(again.message.sequence).toBe(5);
  });

  it("rebuildLog derives the idempotency index from the retained messages", () => {
    const log = trimLog(build(5), 3).log;
    const rebuilt = rebuildLog(log.sequence, log.messages);
    expect(rebuilt).toEqual(log);
    expect(rebuildLog(7, []).sequence).toBe(7);
  });
});
