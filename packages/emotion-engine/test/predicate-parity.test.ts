/** The eval script's boolean predicates must agree with the test suite's predicates. */
import { describe, expect, it } from "vitest";
import { analyze as foundationAnalyze } from "../foundation/v0.1.0/index";
import { evalPredicate } from "../scripts/lib/predicates.mjs";
import { analyze as candidateAnalyze } from "../src/index";
import { allItems, probes } from "./fixtures";
import { predicate } from "./predicates";

describe("eval predicates ≡ test predicates", () => {
  for (const [name, analyze] of [
    ["foundation", foundationAnalyze],
    ["candidate", candidateAnalyze],
  ] as const) {
    it(`agree on every gated probe predicate across every fixture (${name})`, () => {
      for (const p of probes) {
        if (p.predicate === null) continue;
        for (const item of allItems) {
          const r = analyze(item.text);
          expect({ probe: p.id, item: item.id, holds: evalPredicate(p.predicate, r) }).toEqual({
            probe: p.id,
            item: item.id,
            holds: predicate(p.predicate)(r).length === 0,
          });
        }
      }
    });
  }
});
