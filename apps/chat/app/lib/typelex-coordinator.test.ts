import { analyze, analyzeCompact, toCompact } from "@luxe/typelex";
import { describe, expect, it } from "vitest";
import { createTypelexCoordinator, type AnalysisEngine } from "./typelex-coordinator";

function countingEngine() {
  const calls = { compact: 0, full: 0 };
  const engine: AnalysisEngine = {
    analyzeCompact: (t) => (calls.compact++, analyzeCompact(t)),
    analyze: (t) => (calls.full++, analyze(t)),
  };
  return { engine, calls };
}

const room = (n: number, offset = 0) => Array.from({ length: n }, (_, i) => ({ id: `m${i + offset}`, text: i % 3 === 0 ? "I’m sad" : i % 3 === 1 ? "I love this!" : `ordinary line ${i}` }));

describe("typelex coordinator: one analysis per append (BASELINE.md Slice 4 check)", () => {
  it("one append to a cached 200-message room triggers exactly one new analysis", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine });
    const history = room(200);
    for (const m of history) c.compactFor(m.id, m.text);
    expect(calls).toEqual({ compact: 200, full: 0 });

    // The transport hands over a NEW array on every append; the coordinator keys by message.
    const appended = [...history, { id: "m200", text: "I’m so happy for you!" }];
    for (const m of appended) c.compactFor(m.id, m.text);
    expect(calls).toEqual({ compact: 201, full: 0 });
  });

  it("re-delivered history (resume, dedup, room switch back) costs nothing", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine });
    const a = room(50);
    const b = room(30, 1000);
    for (const m of a) c.compactFor(`01:${m.id}`, m.text);
    for (const m of b) c.compactFor(`02:${m.id}`, m.text);
    for (const m of [...a, ...a.slice(-10)]) c.compactFor(`01:${m.id}`, m.text);
    expect(calls.compact).toBe(80);
  });

  it("a message whose text changed under the same id is analyzed again, never served stale", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine });
    expect(c.compactFor("x", "I’m sad").emotion).toBe("sadness");
    expect(c.compactFor("x", "I’m not sad").decision).toEqual({ kind: "abstained", reason: "negated" });
    expect(calls.compact).toBe(2);
  });

  it("full traces run only on request and are cached separately; compact equals the full projection", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine });
    const compact = c.compactFor("m1", "I’m not sad, but I’m so happy for you!");
    expect(calls.full).toBe(0);
    const full = c.fullFor("m1", "I’m not sad, but I’m so happy for you!");
    c.fullFor("m1", "I’m not sad, but I’m so happy for you!");
    expect(calls).toEqual({ compact: 1, full: 1 });
    expect(toCompact(full)).toEqual(compact);
  });

  it("the draft is memoized on its last text", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine });
    c.draftCompact("I’m sad");
    c.draftCompact("I’m sad");
    c.draftFull("I’m sad");
    c.draftFull("I’m sad");
    c.draftCompact("I’m not sad");
    expect(calls).toEqual({ compact: 2, full: 1 });
  });

  it("the cache is bounded (LRU): the least recently used entry is evicted first", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine, maxMessages: 3, maxFull: 1 });
    for (const id of ["a", "b", "c"]) c.compactFor(id, id);
    c.compactFor("a", "a"); // a is now most recent
    c.compactFor("d", "d"); // evicts b
    expect(c.stats().cachedMessages).toBe(3);
    c.compactFor("a", "a");
    c.compactFor("c", "c");
    expect(calls.compact).toBe(4);
    c.compactFor("b", "b");
    expect(calls.compact).toBe(5);
    expect(c.stats().evictions).toBe(2);
  });

  it("clear() drops every cached result", () => {
    const { engine, calls } = countingEngine();
    const c = createTypelexCoordinator({ engine });
    c.compactFor("a", "I’m sad");
    c.draftCompact("I’m sad");
    c.clear();
    c.compactFor("a", "I’m sad");
    c.draftCompact("I’m sad");
    expect(calls.compact).toBe(4);
  });
});
