/**
 * §2 baseline probes against the CURRENT engine (`src/`).
 *
 * Each probe's V1 acceptance predicate is registered with `it.fails`. Vitest passes an
 * `it.fails` test only while its assertion fails. So:
 *   - today: the foundation defect exists → the assertion fails → the test passes (CI green);
 *   - the moment a slice fixes the defect → the assertion passes → this test FAILS,
 *     forcing the author to promote it to a normal `it(...)` in the same PR.
 * No defect can be fixed or regress silently.
 */
import { describe, expect, it } from "vitest";
import { analyze } from "../src/index";
import { probes } from "./fixtures";
import { predicate } from "./predicates";

/**
 * Probes a slice has fixed, with the slice that fixed each. Moving an ID here turns its
 * `it.fails` into a plain `it`, so the fix is locked in from then on. The JSON fixture itself
 * isn't edited, so its digest in the frozen baseline stays stable.
 */
const FIXED: ReadonlyMap<string, string> = new Map([
  ["probe.prototype-key", "slice 1"],
  ["probe.operational-broken", "slice 2"],
  ["probe.negated-sad", "slice 2"],
  ["probe.contraction-wasnt", "slice 2"],
  ["probe.reported-fury", "slice 2"],
  ["probe.cross-clause-exclamation", "slice 2"],
  ["probe.contrast-tie", "slice 2"],
  ["probe.suppression-reconcile", "slice 2"],
  ["probe.greeting", "slice 2"],
]);

describe("§2 baseline probes · V1 acceptance", () => {
  for (const p of probes) {
    if (p.predicate === null) {
      it.todo(`${p.id}: ${p.v1}`);
      continue;
    }
    const check = predicate(p.predicate);
    const title = `${p.id} · "${p.text}" · ${p.v1}`;
    const body = () => {
      expect(check(analyze(p.text))).toEqual([]);
    };
    const fixedIn = FIXED.get(p.id);
    if (fixedIn) it(`[fixed in ${fixedIn}] ${title}`, body);
    else it.fails(`[pending] ${title}`, body);
  }

  it("lists only real, gated probe IDs as fixed", () => {
    for (const id of FIXED.keys()) expect(probes.find((p) => p.id === id)?.predicate ?? null).not.toBeNull();
  });
});
