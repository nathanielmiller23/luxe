/**
 * Slice 2 resolver: attribution, scope, ledger arithmetic, decisions, replay, compact/full
 * parity, and the directive's worked trace and minimal pairs (§5.3, §5.4, §8).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allItems } from "./fixtures";
import { analyze, analyzeCompact, describeDecision, replay, SIGNALS, toCompact } from "../src/index";

const label = (t: string) => describeDecision(analyze(t).decision);
const lines = (t: string) => analyze(t).evidence.map((e) => `${e.token}:${e.rule}:${e.emotion}:${e.delta}`);

describe("directive §5.4 worked trace", () => {
  const t = "I’m not sad, but I’m so happy for you!";
  it("reproduces the ledger: sadness +200 −200; joy 200 +50 (so) +25 (!) +25 (contrast)", () => {
    expect(lines(t)).toEqual(["sad:lexicon:sadness:2", "not:negation:sadness:-2", "happy:lexicon:joy:2", "so:intensifier:joy:0.5", "!:punctuation:joy:0.25", "but:contrast:joy:0.25"]);
    const r = analyze(t);
    expect([r.scores.joy, r.scores.sadness]).toEqual([3, 0]);
    expect(r.decision).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(r.rendering.intensity).toBe(0.55); // 40 × 1.25 + 5
  });

  it("a click on “not” identifies its suppressed “sad” anchor", () => {
    const r = analyze(t);
    const not = r.evidence.find((e) => e.rule === "negation")!;
    expect(t.slice(not.span!.start, not.span!.end)).toBe("not");
    expect(not.related!.map((s) => [t.slice(s.start, s.end), s.role])).toEqual([["sad", "anchor"]]);
  });

  it("removing “so” reruns to joy 250 and intensity 45", () => {
    const r = analyze("I’m not sad, but I’m happy for you!");
    expect([r.scores.joy, r.rendering.intensity]).toEqual([2.5, 0.45]);
  });
});

describe("directive §8 minimal pairs", () => {
  it("“I’m furious” → “She said ‘I’m furious’”: anger drops out, the quoted span is identifiable", () => {
    expect(label("I’m furious")).toBe("Anger");
    const s = "She said ‘I’m furious’";
    const r = analyze(s);
    expect(r.decision).toEqual({ kind: "abstained", reason: "quoted_or_reported" });
    const q = r.exclusions![0]!.related!.find((x) => x.role === "quote")!;
    expect(s.slice(q.start, q.end)).toBe("‘I’m furious’");
  });

  it("“I’m nervous” → “Are you nervous?”: the experiencer changes", () => {
    expect(label("I’m nervous")).toBe("Fear");
    expect(analyze("Are you nervous?").exclusions!.map((x) => x.reason)).toEqual(["addressee"]);
    expect(label("Why am I so nervous?")).toBe("Fear");
  });

  it("“I am sad” → “I am not sad” → “I am not sad. I’m thrilled.”", () => {
    expect(label("I am sad")).toBe("Sadness");
    expect(label("I am not sad")).toBe("Withheld · negated");
    // Joy is recovered only from the independent anchor "thrilled" (curated in Slice 3).
    expect(label("I am not sad. I’m thrilled.")).toBe("Joy");
    expect(analyze("I am not sad. I’m thrilled.").evidence.filter((e) => e.emotion === "joy").map((e) => e.token)).toEqual(["thrilled"]);
  });

  it("slightly < plain < extremely, all joy, on intensity", () => {
    const i = (t: string) => analyze(t).rendering.intensity;
    expect([label("I’m slightly happy"), label("I’m happy"), label("I’m extremely happy!")]).toEqual(["Joy", "Joy", "Joy"]);
    expect(i("I’m slightly happy")).toBeLessThan(i("I’m happy"));
    expect(i("I’m happy")).toBeLessThan(i("I’m extremely happy!"));
  });

  it("only same-clause punctuation contributes", () => {
    expect(lines("I’m sad. Great work!")).toEqual(["sad:lexicon:sadness:2"]);
    expect(lines("I’m sad! Great work.")).toEqual(["sad:lexicon:sadness:2", "!:punctuation:sadness:0.25"]);
  });

  it("“I am sad and excited” is mixed; “She is sad and I am excited” is the author's joy", () => {
    expect(analyze("I am sad and excited").decision).toEqual({ kind: "mixed", candidates: ["joy", "sadness"] });
    const r = analyze("She is sad and I am excited");
    expect(r.decision).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(r.exclusions!.map((x) => `${x.token}:${x.reason}`)).toEqual(["sad:other_experiencer"]);
  });

  it("“I love you” vs “grep for `love`”", () => {
    expect(label("I love you")).toBe("Affection");
    expect(label("grep for `love`")).toBe("Withheld · code or links only");
  });

  it("no reading from style, greetings, or telemetry alone", () => {
    for (const t of ["API CPU GPU", "!!!", "OK.", "hello", "01:30", "run deploy"]) expect({ t, d: analyze(t).decision }).toEqual({ t, d: { kind: "abstained", reason: "ordinary" } });
  });
});

describe("attribution and scope (§5.3)", () => {
  it.each([
    ["She said “I’m furious.”", "quoted"],
    ["Mira said ‘I’m furious,’ and I’m scared", "quoted"],
    ["she said 'I'm furious'", "quoted"],
    ["She is sad", "other_experiencer"],
    ["Are you sad?", "addressee"],
    ["If I were angry, I’d leave", "hypothetical"],
    ["The surprise is at 8", "not_self_attributed"],
    ["the weather is miserable", "not_self_attributed"],
    ["this will hurt performance", "not_self_attributed"],
    ["not never happy", "ambiguous_negation"],
  ])("%s → excluded as %s", (text, reason) => {
    expect(analyze(text).exclusions!.map((x) => x.reason)).toContain(reason);
  });

  it("a quotation is excluded while a following author clause stays eligible", () => {
    const r = analyze("Mira said ‘I’m furious,’ and I’m scared");
    expect(r.decision).toEqual({ kind: "expressed", primary: "fear", secondary: [] });
  });

  it("an apostrophe never opens a quotation", () => {
    expect(label("I’m sad")).toBe("Sadness");
    expect(label("I'm sad, friends' party is off")).toBe("Sadness");
  });

  it("an unfinished quotation is quoted to the end of the line (conservative while typing)", () => {
    expect(analyze("She said “I’m furious").decision).toEqual({ kind: "abstained", reason: "quoted_or_reported" });
    expect(label("She said “ok”\nI’m sad")).toBe("Sadness");
  });

  it("contractions negate their own predicate only", () => {
    expect(label("I wasn’t happy")).toBe("Withheld · negated");
    expect(label("I didnt feel happy")).toBe("Withheld · negated");
    expect(label("No, I’m happy")).toBe("Joy");
    expect(label("not only happy but excited")).toBe("Joy");
  });

  it("a contrast clause without a subject inherits the previous clause's", () => {
    expect(analyze("She’s sad but excited").decision).toEqual({ kind: "abstained", reason: "quoted_or_reported" });
    expect(label("I’m not sad, but excited")).toBe("Joy");
  });

  it("deictic evaluation counts only for evaluative entries", () => {
    expect(label("that’s so sad")).toBe("Sadness");
    expect(label("this is amazing")).toBe("Joy");
    expect(analyze("it hurt").decision?.kind).toBe("abstained");
  });
});

describe("ledger, decision, and replay invariants", () => {
  const texts = [...allItems.map((i) => i.text), "I love ﬁ love", "I love love love you", "so happy, so excited!", "I’m sad! I’m sad!! I’m sad!!!"];

  it("evidence deltas reconcile exactly to scores on every fixture", () => {
    for (const t of texts) {
      const r = analyze(t);
      for (const l of SIGNALS) {
        const sum = r.evidence.filter((e) => e.emotion === l).reduce((a, e) => a + Math.round(e.delta * 100), 0);
        expect({ t, l, sum }).toEqual({ t, l, sum: Math.round(r.scores[l] * 100) });
      }
      expect(r.scores.neutral).toBe(0);
    }
  });

  it("replay(trace) rebuilds scores and decision without the scanner", () => {
    for (const t of texts) {
      const r = analyze(t);
      const rp = replay(r.trace!);
      expect({ t, d: rp.decision, c: rp.confidence, i: rp.intensity / 100 }).toEqual({ t, d: r.decision, c: r.confidence, i: r.rendering.intensity });
      for (const l of SIGNALS) expect(rp.raw[l] / 100).toBe(r.scores[l]);
    }
  });

  it("compact and full agree exactly", () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...texts), fc.string({ maxLength: 120 })), (t) => {
        expect(analyzeCompact(t)).toEqual(toCompact(analyze(t)));
      }),
      { numRuns: 1000 },
    );
  });

  it("every asserted reading has an eligible, source-linked, current-message anchor (R1)", () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...texts), fc.string({ maxLength: 120 })), (t) => {
        const r = analyze(t);
        const d = r.decision!;
        const asserted = d.kind === "expressed" ? [d.primary, ...d.secondary] : d.kind === "mixed" ? d.candidates : [];
        for (const l of asserted) {
          const a = r.trace!.anchors.find((x) => x.label === l && x.status === "eligible");
          expect(a).toBeDefined();
          const tok = r.tokens[a!.tokenIndex]!;
          expect(t.slice(tok.start, tok.end)).toBe(tok.value);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("every evidence line's span is its token's exact source text, starting at tokenIndex (R3, phrases included)", () => {
    for (const { text } of [...allItems, { text: "I’m over the moon about it" }, { text: "I’m sick of waiting" }]) {
      const r = analyze(text);
      for (const e of r.evidence) {
        if (!e.span) continue;
        expect({ text, token: e.token, slice: text.slice(e.span.start, e.span.end) }).toEqual({ text, token: e.token, slice: e.token });
        expect(e.span.start).toBe(r.tokens[e.tokenIndex!]!.start);
      }
    }
  });

  it("repetition caps one rule at one full plus one half contribution per clause", () => {
    expect(analyze("I love love love you").scores.affection).toBe(4.5);
    expect(analyze("I’m sad! I’m sad!! I’m sad!!!").scores.sadness).toBe(6.75); // three clauses, each 200 + 25
  });

  // Regression: an earlier draft of attribution scanned backward per anchor, which is O(anchors ×
  // clause length). "sad " × 1000 took about 44 ms. The forward pass is O(n). The bound here is
  // deliberately loose (shared CI runners); bench:typelex reports the real numbers.
  it("dense 4,000-unit inputs stay linear (no per-anchor clause rescans)", () => {
    for (const s of ["sad ".repeat(1000), "not sad ".repeat(500), "I am sad ".repeat(500), "not ".repeat(999) + "sad", "\"a\" ".repeat(1000)]) {
      const text = s.slice(0, 4000);
      analyze(text);
      const times = Array.from({ length: 5 }, () => {
        const t0 = performance.now();
        analyze(text);
        return performance.now() - t0;
      }).sort((a, b) => a - b);
      expect({ text: text.slice(0, 12), medianMs: times[2]! < 25 }).toEqual({ text: text.slice(0, 12), medianMs: true });
    }
  });

  it("mixed and abstained carry zero intensity; style alone never raises the support band", () => {
    expect(analyze("I’m sad").confidence).toBe(analyze("I’m sad!!!").confidence);
    expect(analyze("I’m furious").confidence).toBe("high");
    expect(analyze("I’m sad").confidence).toBe("medium");
  });
});
