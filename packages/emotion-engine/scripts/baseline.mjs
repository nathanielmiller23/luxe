#!/usr/bin/env node
/**
 * Regenerates baseline/foundation-outputs.json from the frozen 0.1.0 foundation.
 *
 *   node scripts/baseline.mjs           write the file
 *   node scripts/baseline.mjs --check   exit 1 if the committed file would change
 *
 * The frozen engine never changes, so its outputs change only if a fixture is added or
 * edited. A fixture change is the one legitimate reason to rerun this. Candidate changes
 * never touch this file.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildOutputs, canonicalStringify } from "./lib/canonical.mjs";
import { loadEngine, loadFixtures, PACKAGE_DIR, sha256, sourceDigest, ENGINES } from "./lib/harness.mjs";

const OUT = join(PACKAGE_DIR, "baseline/foundation-outputs.json");

const engine = await loadEngine("foundation");
const { items, digests } = loadFixtures();
const outputs = buildOutputs(engine.analyze, items, { tagDefects: true });
const outputsCanonical = canonicalStringify(outputs);

const doc = {
  schema: "typelex.baseline/1",
  engineVersion: engine.TYPELEX_VERSION,
  foundationSourceDigest: sourceDigest(ENGINES.foundation.sourceDir).digest,
  fixtures: digests,
  itemCount: items.length,
  outputsSha256: sha256(outputsCanonical),
  note: "Canonical outputs of the frozen foundation. NaN/undefined defects are tagged (__nonfinite__/__undefined__). Regenerate only when fixtures change.",
  outputs,
};
// Pretty-printed for review. `outputsSha256` is over the canonical form of `outputs`.
const text = `${JSON.stringify(doc, null, 1)}\n`;

if (process.argv.includes("--check")) {
  const current = readFileSync(OUT, "utf8");
  if (current !== text) {
    console.error("baseline/foundation-outputs.json is out of date. Fixtures changed? Run: npm run baseline:typelex");
    process.exit(1);
  }
  console.log(`baseline up to date (${items.length} items, sha256 ${doc.outputsSha256.slice(0, 12)}…)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${items.length} items, outputs sha256 ${doc.outputsSha256})`);
}
