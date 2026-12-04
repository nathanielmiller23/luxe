import { describe, expect, it } from "vitest";
import { analyze, tokenize } from "./analyze";

describe("tokenize", () => {
  it("assigns character offsets that round-trip through slice", () => {
    const input = "I really love the restraint in this direction.";
    const tokens = tokenize(input);
    for (const token of tokens) {
      expect(input.slice(token.start, token.end).toLocaleLowerCase("en-US")).toBe(
        token.value.toLocaleLowerCase("en-US"),
      );
    }
  });

  it("finds the correct offset for a repeated word", () => {
    const input = "love means love";
    const tokens = tokenize(input);
    const loves = tokens.filter((token) => token.normalized === "love");
    expect(loves).toHaveLength(2);
    expect(loves[0]!.start).toBe(0);
    expect(loves[1]!.start).toBe(input.lastIndexOf("love"));
  });

  describe("Unicode offset correctness", () => {
    // Regression coverage for a real bug: an earlier version normalized the whole input
    // string with NFKC before matching, then returned offsets against that normalized string.
    // NFKC can change string length (ligatures expand, fullwidth forms collapse), so those
    // offsets did not reliably index into the *original* string that EvidenceExcerpt highlights.
    // These tests assert offsets against the untouched original string in each case.

    it("keeps correct offsets around a ligature character (length-changing under NFKC)", () => {
      // "ﬁ" (U+FB01, LATIN SMALL LIGATURE FI) normalizes to the two codepoints "fi".
      const input = "ﬁ love";
      const tokens = tokenize(input);
      expect(tokens.map((t) => t.value)).toEqual(["ﬁ", "love"]);
      const love = tokens.find((t) => t.normalized === "love")!;
      // "ﬁ" is 1 UTF-16 code unit, then a space: "love" must start at index 2 in the ORIGINAL
      // string, not index 3 (where it would start if offsets were computed against "fi love").
      expect(love.start).toBe(input.indexOf("love"));
      expect(input.slice(love.start, love.end)).toBe("love");
    });

    it("keeps correct offsets around a fullwidth form (length-preserving under NFKC)", () => {
      // Fullwidth Latin "Ｈｅｌｌｏ" normalizes to ASCII "Hello" — same length, different bytes.
      const input = "Ｈｅｌｌｏ love";
      const tokens = tokenize(input);
      const love = tokens.find((t) => t.normalized === "love")!;
      expect(input.slice(love.start, love.end)).toBe("love");
    });

    it("normalizes a ligature token for lexicon-style matching without touching its offsets", () => {
      const input = "ﬁ";
      const tokens = tokenize(input);
      expect(tokens[0]!.value).toBe("ﬁ");
      expect(tokens[0]!.normalized).toBe("fi");
      expect(tokens[0]!.start).toBe(0);
      expect(tokens[0]!.end).toBe(1);
    });

    it("keeps correct offsets with a combining-mark sequence", () => {
      // "e" + U+0301 (COMBINING ACUTE ACCENT) is canonically equivalent to precomposed "é" but
      // is two UTF-16 code units in the original string.
      const input = "cafe\u0301 love";
      const tokens = tokenize(input);
      const cafe = tokens[0]!;
      expect(input.slice(cafe.start, cafe.end)).toBe("cafe\u0301");
      const love = tokens.find((t) => t.normalized === "love")!;
      expect(input.slice(love.start, love.end)).toBe("love");
    });

    it("keeps correct offsets around emoji", () => {
      const input = "I love this 😀 today";
      const tokens = tokenize(input);
      for (const token of tokens) {
        expect(input.slice(token.start, token.end)).toBe(token.value);
      }
    });
  });
});

describe("analyze", () => {
  it("is deterministic for identical input", () => {
    const input = "I really love the restraint in this direction.";
    const a = analyze(input);
    const b = analyze(input);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("links lexicon evidence back to its source token via tokenIndex", () => {
    const input = "I really love the restraint in this direction.";
    const result = analyze(input);
    const loveEvidence = result.evidence.find((item) => item.token === "love");
    expect(loveEvidence?.tokenIndex).toBeDefined();
    const token = result.tokens[loveEvidence!.tokenIndex!]!;
    expect(token.normalized).toBe("love");
    expect(input.slice(token.start, token.end)).toBe("love");
  });

  // 0.1.0 left the exclamation bump unlinked (tokenIndex undefined), because it reinforced
  // "the latest evidence" rather than a specific cue. Since 0.3.0 the accent attaches to one
  // anchor in its own clause (R3: modifiers are source-linked), so it points at its "!" token
  // and names that anchor in `related`. The 0.1.0 behavior is still tested in
  // foundation/foundation.legacy.test.ts.
  it("links the exclamation accent to its own “!” token and to the anchor it emphasizes", () => {
    const input = "I love this!!!";
    const result = analyze(input);
    const accent = result.evidence.find((item) => item.rule === "punctuation")!;
    expect(result.tokens[accent.tokenIndex!]!.value).toBe("!!!");
    expect(accent.related).toEqual([{ start: 2, end: 6, role: "anchor" }]);
    expect(input.slice(accent.related![0]!.start, accent.related![0]!.end)).toBe("love");
  });

  it("abstains to neutral when evidence is weak", () => {
    const result = analyze("The deployment window moved to 01:30.");
    expect(result.emotion).toBe("neutral");
  });

  describe("intensifiers and diminishers", () => {
    it("scales a lexicon weight up with an intensifier", () => {
      const plain = analyze("happy");
      const intensified = analyze("very happy");
      expect(intensified.scores.joy).toBeGreaterThan(plain.scores.joy);
    });

    // Since 0.3.0 a diminisher lowers INTENSITY (how emphatic) but not SUPPORT (how defensible).
    // See policy.ts DIMINISHER_AFFECTS_SUPPORT for why. 0.1.0 lowered the score instead.
    it("softens intensity with a diminisher while keeping the reading", () => {
      const plain = analyze("sad");
      const diminished = analyze("slightly sad");
      expect(diminished.scores.sadness).toBe(plain.scores.sadness);
      expect(diminished.rendering.intensity).toBeLessThan(plain.rendering.intensity);
      expect(diminished.emotion).toBe("sadness");
    });
  });

  // 0.1.0 moved a negated cue to an "opposite" label ("not happy" → sadness), which is the §2
  // defect behind "I’m not sad" → joy. Since 0.3.0 negation SUPPRESSES the cue: the ledger
  // records +base then −base, and the reading is withheld with reason `negated`. "Not sad"
  // never becomes joy automatically (directive §5.3). The 0.1.0 expectations still live in
  // foundation/foundation.legacy.test.ts.
  describe("negation", () => {
    it("suppresses a negated cue instead of moving it to an opposite label", () => {
      const negated = analyze("not very happy");
      expect(negated.decision).toEqual({ kind: "abstained", reason: "negated" });
      expect([negated.emotion, negated.scores.joy, negated.scores.sadness]).toEqual(["neutral", 0, 0]);
      expect(negated.evidence.map((e) => [e.token, e.rule, e.delta])).toEqual([
        ["happy", "lexicon", 2],
        ["not", "negation", -2],
      ]);
    });

    it("recognizes a negator two words back", () => {
      const result = analyze("I am not really happy");
      expect(result.decision).toEqual({ kind: "abstained", reason: "negated" });
    });

    // 0.1.0 negated once. Directive §5.3: ambiguous double negatives abstain, and there's no
    // global parity flipping.
    it("abstains as ambiguous on a doubled negator", () => {
      const result = analyze("not never happy");
      expect(result.decision).toEqual({ kind: "abstained", reason: "ambiguous" });
      expect(result.exclusions?.[0]?.reason).toBe("ambiguous_negation");
    });
  });

  // 0.1.0 broke a 3–3 tie with a fixed enum order (anger first). Since 0.3.0 the fixed order
  // is for display only. Two well-supported independent cues within the mixed margin are
  // `mixed` (directive §5.4.4).
  describe("tie-breaking", () => {
    it("reports equal, independent cues as mixed instead of picking one by fixed order", () => {
      const result = analyze("angry sad");
      expect(result.scores.anger).toBe(result.scores.sadness);
      expect(result.decision).toEqual({ kind: "mixed", candidates: ["sadness", "anger"] });
      expect(result.emotion).toBe("neutral");
    });
  });

  describe("edge-case input", () => {
    it("abstains on empty input without throwing", () => {
      const result = analyze("");
      expect(result.emotion).toBe("neutral");
      expect(result.evidence).toHaveLength(0);
      expect(result.tokens).toHaveLength(0);
    });

    it("abstains on punctuation-only input", () => {
      const result = analyze("!!!");
      expect(result.emotion).toBe("neutral");
      expect(result.evidence).toHaveLength(0);
    });

    it("remains deterministic and does not throw on a long repeated input", () => {
      const input = "love ".repeat(200).trim();
      const a = analyze(input);
      const b = analyze(input);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.tokens).toHaveLength(200);
    });
  });
});
