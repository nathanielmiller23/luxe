/**
 * The original 20 foundation tests (src/analyze.test.ts at 83a009d), run against the FROZEN
 * copy. Some lock V0 behaviors V1 deliberately changes, such as the opposite-label negation
 * transfer and anger-first tie order. Those stay true *of the foundation* after src/ changes,
 * and this file is where they live then. Only the import path differs from the original.
 */
import { describe, expect, it } from "vitest";
import { analyze, tokenize } from "./v0.1.0/analyze";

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

  it("leaves tokenIndex undefined for the synthetic exclamation bump", () => {
    const result = analyze("I love this!!!");
    const punctuationEvidence = result.evidence.find((item) => item.rule === "punctuation");
    expect(punctuationEvidence?.tokenIndex).toBeUndefined();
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

    it("scales a lexicon weight down with a diminisher", () => {
      const plain = analyze("sad");
      const diminished = analyze("slightly sad");
      expect(diminished.scores.sadness).toBeLessThan(plain.scores.sadness);
      // Still strong enough to clear the neutral abstention threshold.
      expect(diminished.emotion).toBe("sadness");
    });
  });

  describe("negation", () => {
    it("redirects a negated emotion to its mapped opposite, scaled by the negation factor", () => {
      const result = analyze("very happy");
      const negated = analyze("not very happy");
      expect(negated.emotion).toBe("sadness");
      expect(negated.scores.joy).toBe(0);
      expect(negated.scores.sadness).toBeCloseTo(result.scores.joy * 0.75, 2);
    });

    it("recognizes a negator two words back", () => {
      const result = analyze("I am not really happy");
      expect(result.emotion).toBe("sadness");
    });

    it(
      "applies single negation for a doubled negator (double-negation cancellation is " +
        "out of scope for this engine version — see docs/ROADMAP.md Iteration 2)",
      () => {
        const result = analyze("not never happy");
        // Current, documented behavior: both "not" and "never" are detected as negators within
        // range, which negates once; this does not cancel back to the original emotion.
        expect(result.emotion).toBe("sadness");
      },
    );
  });

  describe("tie-breaking", () => {
    it("breaks an equal-score tie using the documented emotion priority order", () => {
      // "angry" (anger, weight 3) and "sad" (sadness, weight 3) produce an exact tie;
      // TIE_BREAK_ORDER places anger before sadness.
      const result = analyze("angry sad");
      expect(result.scores.anger).toBe(result.scores.sadness);
      expect(result.emotion).toBe("anger");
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
