#!/usr/bin/env node
/**
 * Regenerates baseline/candidate-snapshot.json from the current engine (src/).
 *
 *   node scripts/snapshot.mjs           write
 *   node scripts/snapshot.mjs --check   exit 1 if the committed snapshot is stale
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadEngine, loadFixtures, PACKAGE_DIR } from "./lib/harness.mjs";
import { buildSnapshot } from "./lib/snapshot.mjs";

const OUT = join(PACKAGE_DIR, "baseline/candidate-snapshot.json");
const engine = await loadEngine("candidate");
const { items } = loadFixtures();
const text = `${JSON.stringify(buildSnapshot(engine.analyze, items, engine.analyze("").identity), null, 1)}\n`;

if (process.argv.includes("--check")) {
  if (readFileSync(OUT, "utf8") !== text) {
    console.error("baseline/candidate-snapshot.json is stale. Run: npm run snapshot --workspace @luxe/typelex (and update docs/typelex/CHANGELOG.md)");
    process.exit(1);
  }
  console.log(`snapshot up to date (${items.length} items)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${items.length} items)`);
}
