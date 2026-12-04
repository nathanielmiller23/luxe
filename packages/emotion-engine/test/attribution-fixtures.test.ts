/**
 * Gate G5, fixture half: "0 author misattributions on the named blocking fixtures".
 *
 * A misattribution asserts a label that only someone else carries: a cue excluded as quoted,
 * reported, about another person, about the addressee, or inside a quoted reply, with no
 * eligible author anchor of that label. Every fixture with such a cue is checked, and the set
 * must stay non-trivial. The challenge-set half of G5 needs human labels (not evaluated).
 */
import { describe, expect, it } from "vitest";
import { analyze, type Signal } from "../src/index";
import { allItems } from "./fixtures";

const OTHERS = new Set(["quoted", "reported", "other_experiencer", "addressee", "protected:quoted_reply"]);

describe("G5: no author misattribution on the attribution fixtures", () => {
  const cases = allItems
    .map(({ id, text }) => ({ id, text, r: analyze(text) }))
    .filter(({ r }) => (r.exclusions ?? []).some((x) => OTHERS.has(x.reason)));

  it("the attribution set covers quotation, reported speech, another person, the addressee, and a quoted reply", () => {
    const reasons = new Set(cases.flatMap(({ r }) => r.exclusions!.map((x) => x.reason)));
    for (const reason of ["quoted", "other_experiencer", "addressee", "protected:quoted_reply"]) expect(reasons.has(reason as never)).toBe(true);
    expect(cases.length).toBeGreaterThanOrEqual(12);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s asserts no label that only someone else carries", (_, { text, r }) => {
    const d = r.decision!;
    const asserted: Signal[] = d.kind === "expressed" ? [d.primary, ...d.secondary] : d.kind === "mixed" ? [...d.candidates] : [];
    const othersOnly = r
      .exclusions!.filter((x) => OTHERS.has(x.reason))
      .map((x) => x.ruleId.split(".")[1] as Signal)
      .filter((l) => !r.trace!.anchors.some((a) => a.label === l && a.status === "eligible"));
    expect({ text, misattributed: asserted.filter((l) => othersOnly.includes(l)) }).toEqual({ text, misattributed: [] });
  });
});
