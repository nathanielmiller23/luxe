import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalStringify } from "../scripts/lib/canonical.mjs";
import { analyze } from "./analyze";
import { compilePack, LEXICAL_CLASSES, PackError, type LexicalClass, type PackEntrySource, type PackSource } from "./pack";
import { EN_PACK, EN_PACK_DIGEST } from "./rules/en.compiled";
import { EN_PACK_SOURCE } from "./rules/en";

const noClasses = Object.fromEntries(LEXICAL_CLASSES.map((c) => [c, []])) as unknown as Record<LexicalClass, string[]>;
const base = (entries: PackEntrySource[], classes: Partial<Record<LexicalClass, string[]>> = {}): PackSource => ({
  id: "en.test",
  version: "0",
  locale: "en",
  entries,
  classes: { ...noClasses, ...classes },
});
const anchor = (over: Partial<PackEntrySource> = {}): PackEntrySource => ({
  id: "en.joy.happy",
  type: "anchor",
  pattern: ["happy"],
  signal: "joy",
  strength: 200,
  intensity: 40,
  provenance: "test",
  ...over,
});
function problems(source: PackSource): string {
  try {
    compilePack(source);
    return "";
  } catch (e) {
    if (e instanceof PackError) return e.problems.join("\n");
    throw e;
  }
}

describe("compiled English pack", () => {
  it("is up to date with its source and digest (reproducible compile)", () => {
    const tables = compilePack(EN_PACK_SOURCE);
    expect(tables).toEqual(EN_PACK);
    expect(`sha256:${createHash("sha256").update(canonicalStringify(tables)).digest("hex")}`).toBe(EN_PACK_DIGEST);
    expect(compilePack(EN_PACK_SOURCE)).toEqual(tables);
  });

  it("drops the foundation defects (§2) and the unmapped admiration word", () => {
    const tokens = new Set(EN_PACK.anchors.map((a) => a[0]));
    for (const gone of ["hello", "broken", "beautiful"]) expect(tokens.has(gone)).toBe(false);
  });

  it("curates all six families, each with words, phrases or emoji, and counterexamples (Slice 3 exit)", () => {
    for (const signal of ["joy", "affection", "sadness", "anger", "fear", "surprise"] as const) {
      const entries = EN_PACK_SOURCE.entries.filter((e) => e.type === "anchor" && e.signal === signal);
      const fires = entries.flatMap((e) => e.examples?.fires ?? []);
      const withholds = entries.flatMap((e) => e.examples?.withholds ?? []);
      expect({ signal, words: entries.length >= 6, fires: fires.length >= 3, withholds: withholds.length >= 3 }).toEqual({ signal, words: true, fires: true, withholds: true });
    }
    const core = EN_PACK.anchors.filter((a) => /^[\p{L}']+$/u.test(a[0])).length;
    // Roadmap target was 40–60 curated core lexical entries (phrases, emoji, modifiers counted
    // separately). 0.4.0-dev.3 widened coverage at the owner's request (laughter, swearing, opinion
    // words, measured on GoEmotions train); the ceiling keeps further growth a deliberate decision.
    expect(core).toBeGreaterThanOrEqual(40);
    expect(core).toBeLessThanOrEqual(140);
  });

  // `fires`: the entry yields an eligible anchor AND the decision asserts its signal.
  // `withholds`: it doesn't (a negated, excluded, masked, or too-weak-to-assert cue).
  // That makes each entry's hard negatives executable, not just documentation.
  describe("entry examples", () => {
    for (const entry of EN_PACK_SOURCE.entries) {
      if (entry.type !== "anchor" || !entry.examples) continue;
      const eligibleFor = (text: string) => {
        const r = analyze(text);
        const d = r.decision!;
        const asserted = d.kind === "expressed" ? [d.primary, ...d.secondary] : d.kind === "mixed" ? d.candidates : [];
        return r.trace!.anchors.some((a) => a.ruleId === entry.id && a.status === "eligible") && asserted.includes(entry.signal!);
      };
      for (const text of entry.examples.fires ?? []) {
        it(`${entry.id} fires on ${JSON.stringify(text)}`, () => expect(eligibleFor(text)).toBe(true));
      }
      for (const text of entry.examples.withholds ?? []) {
        it(`${entry.id} withholds on ${JSON.stringify(text)}`, () => expect(eligibleFor(text)).toBe(false));
      }
    }
  });
});

describe("compilePack rejects", () => {
  it("duplicate ids and malformed ids", () => {
    expect(problems(base([anchor(), anchor({ pattern: ["glad"] })]))).toContain('entry "en.joy.happy": duplicate id');
    expect(problems(base([anchor({ id: "Happy" })]))).toContain("malformed id");
  });

  it("unknown types and signals", () => {
    expect(problems(base([anchor({ type: "booster" as never })]))).toContain("unknown type");
    expect(problems(base([anchor({ signal: "disgust" as never })]))).toContain("known signal");
    expect(problems(base([anchor({ signal: "neutral" as never })]))).toContain("known signal");
  });

  it("empty patterns and over-long phrases", () => {
    expect(problems(base([anchor({ pattern: [] })]))).toContain("empty pattern");
    expect(problems(base([anchor({ pattern: [""] })]))).toContain("empty token");
    expect(problems(base([anchor({ pattern: ["a", "b", "c", "d", "e", "f", "g"] })]))).toContain("max 6");
  });

  it("tokens that are not normalized or not a single scanner token (they could never match)", () => {
    expect(problems(base([anchor({ pattern: ["Happy"] })]))).toContain("not normalized");
    expect(problems(base([anchor({ pattern: ["ﬁne"] })]))).toContain("not normalized");
    expect(problems(base([anchor({ pattern: ["i’m"] })]))).toContain("not normalized");
    expect(problems(base([anchor({ pattern: ["happy!"] })]))).toContain("not a single scanner token");
    expect(problems(base([anchor({ pattern: ["so happy"] })]))).toContain("not a single scanner token");
  });

  it("collisions after normalization, including an anchor and a modifier on one token", () => {
    expect(problems(base([anchor(), anchor({ id: "en.joy.happy2" })]))).toContain("collides with en.joy.happy");
    expect(problems(base([anchor({ id: "en.joy.so", pattern: ["so"] }), { id: "en.mod.so", type: "intensifier", pattern: ["so"], strength: 125, provenance: "t" }]))).toContain("collides");
  });

  it("anchor support and intensity outside the §5.4 classes, and wrong-direction modifiers", () => {
    expect(problems(base([anchor({ strength: 250 })]))).toContain("one of 100/200/300");
    expect(problems(base([anchor({ strength: Number.NaN })]))).toContain("one of 100/200/300");
    expect(problems(base([anchor({ intensity: 50 })]))).toContain("one of 20/40/65");
    expect(problems(base([anchor({ intensity: undefined })]))).toContain("one of 20/40/65");
    expect(problems(base([{ id: "en.mod.very", type: "intensifier", pattern: ["very"], strength: 90, provenance: "t" }]))).toContain("must exceed 100");
    expect(problems(base([{ id: "en.mod.bit", type: "diminisher", pattern: ["bit"], strength: 120, provenance: "t" }]))).toContain("below 100");
    expect(problems(base([{ id: "en.mod.bit", type: "diminisher", pattern: ["bit"], strength: 2.5, provenance: "t" }]))).toContain("integer in [1, 400]");
  });

  it("phrases on non-anchor entries, signals on modifiers or masks, missing provenance, bad priority", () => {
    expect(problems(base([{ id: "en.mod.so_very", type: "intensifier", pattern: ["so", "very"], strength: 150, provenance: "t" }]))).toContain("only anchors and masks may be phrases");
    expect(problems(base([{ id: "en.mask.x", type: "mask", pattern: ["would", "love"], signal: "joy", provenance: "t" }]))).toContain("masks carry no signal");
    expect(problems(base([anchor({ id: "en.joy.a_b", pattern: ["a", "b"], priority: 12 })]))).toContain("priority must be an integer in [0, 9]");
    expect(problems(base([anchor({ priority: 1 })]))).toContain("priority applies to phrases only");
    expect(problems(base([{ id: "en.neg.not", type: "negator", pattern: ["not"], signal: "joy", provenance: "t" }]))).toContain("only anchors carry a signal");
    expect(problems(base([anchor({ provenance: "" })]))).toContain("missing provenance");
  });

  it("lexical classes: missing or unknown classes, anchors inside a class, and a word in two attribution classes", () => {
    const { firstPerson: _omit, ...missing } = noClasses;
    expect(problems({ ...base([anchor()]), classes: missing as never })).toContain("class firstPerson: missing");
    expect(problems({ ...base([anchor()]), classes: { ...noClasses, mystery: ["x"] } as never })).toContain("class mystery: unknown");
    expect(problems(base([anchor()], { prefix: ["happy"] }))).toContain('"happy" is also an anchor');
    expect(problems(base([anchor()], { firstPerson: ["we"], thirdPerson: ["we"] }))).toContain('"we" is already in firstPerson');
    expect(problems(base([anchor()], { firstPerson: ["I"] }))).toContain("not normalized");
    // prefix may overlap freely: it only allows words, it doesn't decide attribution.
    expect(problems(base([anchor()], { prefix: ["what"], wh: ["what"] }))).toBe("");
  });

  it("produces stable code-unit order regardless of source order", () => {
    const a = compilePack(base([anchor({ id: "en.joy.zest", pattern: ["zest"] }), anchor()], { prefix: ["so", "a"] }));
    const b = compilePack(base([anchor(), anchor({ id: "en.joy.zest", pattern: ["zest"] })], { prefix: ["a", "so"] }));
    expect(a.anchors.map((x) => x[0])).toEqual(["happy", "zest"]);
    expect(a.classes.prefix).toEqual(["a", "so"]);
    expect(a).toEqual(b);
  });
});
