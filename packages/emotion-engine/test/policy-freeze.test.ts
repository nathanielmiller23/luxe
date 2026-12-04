import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as policy from "../src/policy";

/**
 * Freeze guard for the decision policy (Slice 3, directive §10). The fingerprint covers every
 * exported constant in `src/policy.ts`. Changing any value, or adding/removing a constant,
 * fails this test until DECISION_POLICY is bumped and the pinned fingerprint updated together.
 * Decision *logic* changes are caught separately by the behavior snapshot (test/compat.test.ts).
 */
const PINNED: Record<string, string> = {
  "v1/1": "2e0a7cd8ebce38f6d32524c4bae6a640edfa322858d2b9dd79175750fda71a4f",
};

function fingerprint(): string {
  const constants = Object.entries(policy)
    .filter(([, v]) => typeof v !== "function")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(constants)).digest("hex");
}

describe("decision policy freeze", () => {
  it("the constants match the fingerprint pinned for this DECISION_POLICY", () => {
    expect(PINNED[policy.DECISION_POLICY], `no fingerprint pinned for ${policy.DECISION_POLICY}`).toBeDefined();
    expect(fingerprint()).toBe(PINNED[policy.DECISION_POLICY]);
  });
});
