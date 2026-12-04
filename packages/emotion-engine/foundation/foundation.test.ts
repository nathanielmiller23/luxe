/**
 * Guards the frozen 0.1.0 foundation, the comparison baseline for every later slice (R7).
 *
 * 1. The four source files are byte-identical to the copy taken from 83a009d.
 * 2. Their outputs over every fixture equal the committed baseline, so the baseline can't be
 *    rewritten without a fixture change.
 * 3. Each §2 probe still shows the observed wrong behavior. A reviewer can reproduce it.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import baseline from "../baseline/foundation-outputs.json";
import { buildOutputs, canonicalStringify } from "../scripts/lib/canonical.mjs";
import { allItems, probe } from "../test/fixtures";
import { predicate } from "../test/predicates";
import frozen from "./v0.1.0/FROZEN.json";
import { analyze, TYPELEX_VERSION } from "./v0.1.0/index";

const DIR = join(__dirname, "v0.1.0");
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

describe("frozen foundation v0.1.0", () => {
  it("is byte-identical to the copy taken from 83a009d", () => {
    expect(frozen.sourceCommit).toBe("83a009db905f236475d8cd712cbe73672e33f7f3");
    for (const [file, digest] of Object.entries(frozen.sha256)) {
      expect({ file, digest: sha(readFileSync(join(DIR, file))) }).toEqual({ file, digest });
    }
    expect(TYPELEX_VERSION).toBe("0.1.0-foundation");
  });

  it("reproduces the committed baseline outputs exactly", () => {
    expect(baseline.itemCount).toBe(allItems.length);
    const outputs = buildOutputs(analyze, allItems, { tagDefects: true });
    expect(sha(canonicalStringify(outputs))).toBe(baseline.outputsSha256);
    expect(canonicalStringify(outputs)).toBe(canonicalStringify(baseline.outputs));
  });
});

describe("§2 observed foundation behavior (the defects V1 must fix)", () => {
  const observed = (id: string) => {
    const p = probe(id);
    return { p, r: analyze(p.text) };
  };

  it("labels an operational statement as sadness", () => {
    const { p, r } = observed("probe.operational-broken");
    expect([r.emotion, r.confidence]).toEqual([p.observed.emotion, p.observed.confidence]);
  });

  it("turns negated sadness into joy", () => {
    const { p, r } = observed("probe.negated-sad");
    expect([r.emotion, r.confidence]).toEqual([p.observed.emotion, p.observed.confidence]);
  });

  it("misses the contraction in “wasn’t”", () => {
    const { p, r } = observed("probe.contraction-wasnt");
    expect([r.emotion, r.confidence]).toEqual([p.observed.emotion, p.observed.confidence]);
  });

  it("attributes a quoted speaker’s fury to the author", () => {
    const { p, r } = observed("probe.reported-fury");
    expect([r.emotion, r.confidence]).toEqual([p.observed.emotion, p.observed.confidence]);
  });

  it("adds an earlier clause’s exclamation (+0.25) to later sadness", () => {
    const { r } = observed("probe.cross-clause-exclamation");
    expect(r.evidence.find((e) => e.rule === "punctuation")).toMatchObject({ token: "!", emotion: "sadness", delta: 0.25 });
    expect(r.scores.sadness).toBe(3.25);
  });

  it("breaks a 3–3 sadness/joy tie by fixed enum order", () => {
    const { r } = observed("probe.contrast-tie");
    expect([r.scores.sadness, r.scores.joy, r.emotion]).toEqual([3, 3, "sadness"]);
  });

  it("reports +2.25 neutral evidence while neutral's score is zero", () => {
    const { r } = observed("probe.suppression-reconcile");
    // Tokens: "not" (0), "angry" (1).
    expect(r.evidence).toEqual([{ token: "angry", emotion: "neutral", delta: 2.25, rule: "negation", tokenIndex: 1 }]);
    expect(r.scores.neutral).toBe(0);
  });

  it("reads a bare greeting as joy, and a standalone 😂 with no evidence", () => {
    expect(observed("probe.greeting").r.emotion).toBe("joy");
    const laughter = observed("probe.standalone-laughter-emoji").r;
    expect([laughter.emotion, laughter.evidence.length]).toEqual(["neutral", 0]);
  });

  it("adds an `undefined` score key with a non-finite value for “constructor”", () => {
    const { r } = observed("probe.prototype-key");
    expect(Object.keys(r.scores)).toContain("undefined");
    expect(Number.isNaN((r.scores as Record<string, number>)["undefined"])).toBe(true);
    expect(Number.isNaN(r.evidence[0]!.delta)).toBe(true);
    // JSON.stringify silently writes these as null, which is what the directive observed.
    expect(JSON.stringify(r.scores)).toContain('"undefined":null');
  });

  it("violates every machine-gated V1 predicate (so each it.fails in test/ is meaningful)", () => {
    for (const id of [
      "probe.operational-broken",
      "probe.negated-sad",
      "probe.contraction-wasnt",
      "probe.reported-fury",
      "probe.cross-clause-exclamation",
      "probe.contrast-tie",
      "probe.suppression-reconcile",
      "probe.greeting",
      "probe.prototype-key",
    ]) {
      const p = probe(id);
      expect({ id, violations: predicate(p.predicate as string)(analyze(p.text)).length > 0 }).toEqual({ id, violations: true });
    }
  });
});
