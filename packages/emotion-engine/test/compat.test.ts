/**
 * R8, compatibility and versioned behavior.
 *
 * 1. Behavior snapshot: every fixture's reading must equal the committed
 *    baseline/candidate-snapshot.json. A behavior change fails here until it's regenerated
 *    deliberately and explained in docs/typelex/CHANGELOG.md. (Slice 1 pinned the exact list
 *    of differences from the foundation. Since Slice 2 changes the policy itself, most
 *    fixtures differ from the foundation by design, so the comparison is now against this
 *    engine's own reviewed snapshot. Foundation-vs-candidate diffs are reported by
 *    `eval:typelex`.)
 * 2. Contract: every field existing callers read is present, typed as before, and consistent.
 */
import { describe, expect, it } from "vitest";
import snapshot from "../baseline/candidate-snapshot.json";
import { buildSnapshot } from "../scripts/lib/snapshot.mjs";
import { analyze, EMOTIONS, tokenize } from "../src/index";
import { allItems } from "./fixtures";

describe("behavior snapshot (R8)", () => {
  it("matches the committed, reviewed snapshot for every fixture", () => {
    const current = buildSnapshot(analyze, allItems, analyze("").identity);
    expect(current.identity).toEqual(snapshot.identity);
    for (const item of allItems) {
      expect({ id: item.id, ...(current.items[item.id] as object) }).toEqual({ id: item.id, ...(snapshot.items as Record<string, object>)[item.id] });
    }
    expect(Object.keys(current.items).sort()).toEqual(Object.keys(snapshot.items).sort());
  });
});

describe("legacy contract still holds (R8)", () => {
  it("every legacy field is present and well-typed on every fixture", () => {
    for (const { text } of allItems) {
      const r = analyze(text);
      expect(typeof r.engineVersion).toBe("string");
      expect(EMOTIONS).toContain(r.emotion);
      expect(["low", "medium", "high"]).toContain(r.confidence);
      expect(Object.keys(r.scores).sort()).toEqual([...EMOTIONS].sort());
      expect(r.rendering.emotion).toBe(r.emotion);
      expect(r.rendering.intensity).toBeGreaterThanOrEqual(0);
      expect(r.rendering.intensity).toBeLessThanOrEqual(1);
      expect(typeof r.summary).toBe("string");
      expect(r.tokens).toEqual(tokenize(text));
      for (const e of r.evidence) {
        // Since 0.4.0 an anchor line can cover a phrase, so `token` is the exact source text of
        // `span`, and `tokenIndex` is the phrase's first token.
        expect(text.slice(e.span!.start, e.span!.end)).toBe(e.token);
        if (e.tokenIndex !== undefined) expect(r.tokens[e.tokenIndex]!.start).toBe(e.span!.start);
      }
    }
  });

  it("keeps the rendering metadata mapping for every label (§4 Rendering)", () => {
    const pairs = Object.fromEntries(
      ["I’m happy", "I love you", "I’m sad", "I’m furious", "I’m scared", "I’m shocked", "run deploy"].map((t) => {
        const r = analyze(t).rendering;
        return [r.emotion, `${r.expression}/${r.gesture}`];
      }),
    );
    expect(pairs).toEqual({
      joy: "bright/soft_smile",
      affection: "tender/hand_to_heart",
      sadness: "pensive/averted_gaze",
      anger: "irritated/crossed_arms",
      fear: "uneasy/guarded",
      surprise: "startled/double_take",
      neutral: "serene/composed",
    });
  });

  it("renders mixed and abstained as neutral with zero intensity", () => {
    for (const t of ["I’m sad, but I’m happy for you.", "I’m not sad.", "She said “I’m furious.”"]) {
      const r = analyze(t);
      expect([r.emotion, r.rendering.intensity, r.rendering.expression]).toEqual(["neutral", 0, "serene"]);
    }
  });
});
