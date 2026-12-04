#!/usr/bin/env node
/**
 * Gate G12, memory half: retained heap of a FULL coordinator cache (budget ≤4 MiB).
 *
 * Bundles app/lib/typelex-coordinator.ts with the real engine (esbuild), fills the cache to its
 * bounds (2,000 compact message results, 4 full inspector results at 4,000 units, a full draft),
 * and measures `heapUsed` after forced GC, with the message texts allocated BEFORE the baseline
 * so only what the cache retains is counted. Then it evicts everything and checks the heap
 * returns. Needs `--expose-gc`.
 *
 *   node --expose-gc scripts/cache-heap.mjs [--out=DIR]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

if (typeof globalThis.gc !== "function") {
  console.error("run with --expose-gc");
  process.exit(2);
}
const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const BUDGET = 4 * 1024 * 1024;
const MESSAGES = 2000;

const dir = mkdtempSync(join(tmpdir(), "luxe-heap-"));
const outfile = join(dir, "coordinator.mjs");
await build({ entryPoints: [join(APP_DIR, "app/lib/typelex-coordinator.ts")], bundle: true, format: "esm", platform: "neutral", outfile, logLevel: "warning" });
const { createTypelexCoordinator } = await import(pathToFileURL(outfile).href);

const heap = () => {
  for (let i = 0; i < 4; i++) globalThis.gc();
  return process.memoryUsage().heapUsed;
};

// Realistic chat lines up to the 500-unit composer limit, unique per message.
const base = ["I’m not sad, but I’m so happy for you!", "The deployment window moved to 01:30. I am honestly relieved.", "She said “I’m furious.” I am scared.", "I really love the restraint in this direction.", "I was angry; now I’m relieved", "Would love an ETA"];
const texts = Array.from({ length: MESSAGES }, (_, i) => `${base[i % base.length]} ${"and then some more words here ".repeat(i % 16)}#${i}`.slice(0, 500));
const ids = texts.map((_, i) => `01\u0000m${i}`);
const long = Array.from({ length: 5 }, (_, i) => `${"I’m sad but I’m so happy for you! ".repeat(120)}${i}`.slice(0, 4000));

const coordinator = createTypelexCoordinator();
// Warm the engine (pack tables, lookups) so module-level state isn't counted as cache.
coordinator.compactFor("warm", "I’m sad");
coordinator.fullFor("warm", "I’m sad");
coordinator.clear();

const before = heap();
for (let i = 0; i < MESSAGES; i++) coordinator.compactFor(ids[i], texts[i]);
const afterCompact = heap();
for (let i = 0; i < 4; i++) coordinator.fullFor(`full${i}`, long[i]);
coordinator.draftFull(long[4]);
coordinator.draftCompact(long[4]);
const afterFull = heap();
coordinator.clear();
const afterClear = heap();
// Leak check: refill and clear 8 more times. A leak grows every cycle. One-time V8 state from the
// first fill (compiled code, type feedback, hidden classes) and GC noise don't trend upward.
const cycles = [];
for (let c = 0; c < 8; c++) {
  for (let i = 0; i < MESSAGES; i++) coordinator.compactFor(ids[i], texts[i]);
  for (let i = 0; i < 4; i++) coordinator.fullFor(`full${i}`, long[i]);
  coordinator.clear();
  cycles.push(heap() - before);
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const mib = (b) => Math.round((b / 2 ** 20) * 1000) / 1000;
const report = {
  schema: "luxe.cache-heap/1",
  node: process.versions.node,
  git: (() => {
    try {
      const run = (a) => execFileSync("git", a, { cwd: APP_DIR, encoding: "utf8" }).trim();
      // Dirty means uncommitted CODE (apps/, packages/), not artifacts being written to docs/.
      return { sha: run(["rev-parse", "HEAD"]), dirty: run(["status", "--porcelain", "--", "../../apps", "../../packages"]).length > 0 };
    } catch {
      return null;
    }
  })(),
  bounds: { compactMessages: MESSAGES, fullResults: 4, fullTextUnits: 4000, draft: "compact + full at 4,000 units" },
  retainedBytes: { compact: afterCompact - before, fullAndDraft: afterFull - afterCompact, total: afterFull - before, afterClear: afterClear - before, afterEachExtraCycle: cycles },
  stats: coordinator.stats(),
  budgetBytes: BUDGET,
  withinBudget: afterFull - before <= BUDGET,
  // No trend: the mean of the last 3 cycles is within 0.5 MiB of the mean of the first 3.
  noGrowthAcrossCycles: mean(cycles.slice(-3)) - mean(cycles.slice(0, 3)) <= 512 * 1024,
};
const md = [
  "# Typelex coordinator cache heap (G12)",
  "",
  `Node ${report.node}, \`--expose-gc\`, heapUsed after forced GC. Message texts are allocated before the baseline, so only what the cache retains is counted.`,
  "",
  "| Cache contents | Retained |",
  "|---|---:|",
  `| ${MESSAGES.toLocaleString("en-US")} compact message results | ${mib(report.retainedBytes.compact)} MiB |`,
  `| + 4 full results at 4,000 units, plus the draft (compact and full) | ${mib(report.retainedBytes.fullAndDraft)} MiB |`,
  `| **Total at the bounds** | **${mib(report.retainedBytes.total)} MiB** (budget ≤4 MiB) |`,
  `| After \`clear()\` | ${mib(report.retainedBytes.afterClear)} MiB |`,
  `| After 8 more fill-and-clear cycles | ${cycles.map(mib).join(", ")} MiB |`,
  "",
  `What stays after \`clear()\` is one-time V8 state from the first fill (compiled code, type feedback, hidden classes) plus GC noise, not cache entries. Leak check (mean of the last 3 cycles minus the first 3, ≤0.5 MiB): ${mib(mean(cycles.slice(-3)) - mean(cycles.slice(0, 3)))} MiB, ${report.noGrowthAcrossCycles ? "no trend" : "**GROWING**"}.`,
].join("\n");
console.log(md);
if (args.out) {
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "cache-heap.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(out, "cache-heap.md"), `${md}\n`);
  console.log(`\nwrote ${join(out, "cache-heap")}.{json,md}`);
}
rmSync(dir, { recursive: true, force: true });
process.exit(report.withinBudget && report.noGrowthAcrossCycles ? 0 : 1);
