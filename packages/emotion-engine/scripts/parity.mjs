#!/usr/bin/env node
/**
 * parity:typelex: R2 / G9. Runs both engines over every fixture in Node and in browser engines
 * (Playwright Chromium, WebKit, Firefox), builds canonical bytes *inside each runtime*, and
 * compares SHA-256 digests. Any mismatch exits 1.
 *
 *   node scripts/parity.mjs [--require=chromium,webkit,firefox] [--out=DIR] [--expect=FILE]
 *
 * Without --require, a browser that can't launch is reported as `unavailable` and skipped.
 * With it, a missing browser fails the run (CI uses this). Every runtime's foundation digest
 * must also equal the committed `baseline/foundation-outputs.json` digest, which gives
 * cross-job parity across Node majors without sharing artifacts.
 *
 * Foundation outputs contain NaN/undefined on some inputs (§2 "constructor"). These are tagged
 * so the defect itself is compared across runtimes. The candidate must canonicalize STRICTLY
 * (since Slice 1). If it can't, `candidateStrict` is false and the run fails.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { buildOutputs, canonicalStringify } from "./lib/canonical.mjs";
import { ENGINES, HARNESS_DIR, loadEngine, loadFixtures, manifest, PACKAGE_DIR, sha256 } from "./lib/harness.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const required = new Set((args.require ?? "").split(",").filter(Boolean));
const outDir = resolve(args.out ?? HARNESS_DIR);
const BROWSERS = ["chromium", "webkit", "firefox"];

const { items } = loadFixtures();

/** Run in any runtime: returns canonical bytes for both engines. */
function runAll(engines, canonical, items) {
  const out = {};
  for (const [name, analyze] of Object.entries(engines)) {
    const tagged = canonical.canonicalStringify(canonical.buildOutputs(analyze, items, { tagDefects: true }));
    let strict = null;
    let strictError = null;
    try {
      strict = canonical.canonicalStringify(canonical.buildOutputs(analyze, items, { tagDefects: false }));
    } catch (e) {
      strictError = String(e && e.message);
    }
    out[name] = { tagged, strict, strictError };
  }
  return out;
}

function digests(raw) {
  const out = {};
  for (const [name, r] of Object.entries(raw)) {
    out[name] = { tagged: sha256(r.tagged), strict: r.strict === null ? null : sha256(r.strict), strictError: r.strictError };
  }
  return out;
}

// --- Node ---
const nodeEngines = {
  foundation: (await loadEngine("foundation")).analyze,
  candidate: (await loadEngine("candidate")).analyze,
};
const runtimes = { [`node-${process.versions.node}`]: { status: "ok", icu: process.versions.icu, digests: digests(runAll(nodeEngines, { buildOutputs, canonicalStringify }, items)) } };

// --- Browsers: one IIFE bundle containing both engines and the canonicalizer ---
mkdirSync(HARNESS_DIR, { recursive: true });
const entry = join(HARNESS_DIR, "parity-entry.mjs");
writeFileSync(
  entry,
  [
    `import * as canonical from ${JSON.stringify(join(PACKAGE_DIR, "scripts/lib/canonical.mjs"))};`,
    `import { analyze as foundation } from ${JSON.stringify(ENGINES.foundation.entry)};`,
    `import { analyze as candidate } from ${JSON.stringify(ENGINES.candidate.entry)};`,
    `export const runAll = ${runAll.toString()};`,
    `export function run(items) { return runAll({ foundation, candidate }, canonical, items); }`,
  ].join("\n"),
);
const bundled = await build({ entryPoints: [entry], bundle: true, format: "iife", globalName: "typelexParity", platform: "browser", write: false, logLevel: "warning" });
const script = bundled.outputFiles[0].text;

let playwright = null;
try {
  playwright = await import("playwright");
} catch (e) {
  for (const b of BROWSERS) runtimes[b] = { status: "unavailable", reason: `playwright not importable: ${e.message}` };
}
if (playwright) {
  for (const name of BROWSERS) {
    let browser;
    try {
      browser = await playwright[name].launch();
    } catch (e) {
      const lines = e.message.split("\n").map((l) => l.replace(/[╔║╚═╗╝]/g, "").trim()).filter(Boolean);
      runtimes[name] = { status: "unavailable", reason: lines.find((l) => /missing|not found|executable|error/i.test(l)) ?? lines[0] ?? "launch failed" };
      continue;
    }
    try {
      const page = await browser.newPage();
      await page.addScriptTag({ content: script });
      const raw = await page.evaluate((list) => globalThis.typelexParity.run(list), items);
      runtimes[`${name}-${browser.version()}`] = { status: "ok", digests: digests(raw) };
      delete runtimes[name];
    } finally {
      await browser.close();
    }
  }
}

// --- Compare ---
const ok = Object.entries(runtimes).filter(([, r]) => r.status === "ok");
const mismatches = [];
for (const engine of ["foundation", "candidate"]) {
  for (const form of ["tagged", "strict"]) {
    const values = new Map(ok.map(([rt, r]) => [rt, r.digests[engine][form]]));
    if (new Set(values.values()).size > 1) mismatches.push({ engine, form, values: Object.fromEntries(values) });
  }
}
// Cross-job anchor: the committed baseline digest was produced on one runtime. Every runtime,
// in every CI job and on every Node major, must reproduce it for the frozen foundation.
const committed = JSON.parse(readFileSync(join(PACKAGE_DIR, "baseline/foundation-outputs.json"), "utf8")).outputsSha256;
const baselineMismatch = ok.filter(([, r]) => r.digests.foundation.tagged !== committed).map(([rt, r]) => ({ runtime: rt, digest: r.digests.foundation.tagged, committed }));
const expectMismatch = baselineMismatch.length ? baselineMismatch : null;
const missingRequired = [...required].filter((b) => !ok.some(([rt]) => rt.startsWith(`${b}-`)));

const report = {
  manifest: manifest({ tool: "parity:typelex", items: items.length }),
  committedFoundationDigest: committed,
  runtimes,
  mismatches,
  baselineMismatch: expectMismatch,
  missingRequired,
  candidateStrict: ok.every(([, r]) => r.digests.candidate.strictError === null),
};
// Since Slice 1, the candidate must canonicalize strictly: no NaN, no undefined in arrays.
report.pass = mismatches.length === 0 && expectMismatch === null && missingRequired.length === 0 && report.candidateStrict;
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `parity-node${process.versions.node}.json`);
writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);

for (const [rt, r] of Object.entries(runtimes)) {
  if (r.status !== "ok") console.log(`${rt.padEnd(24)} unavailable: ${r.reason}`);
  else console.log(`${rt.padEnd(24)} foundation ${r.digests.foundation.tagged.slice(0, 16)}  candidate ${r.digests.candidate.tagged.slice(0, 16)}${r.digests.candidate.strictError ? "  (candidate not strictly canonical: " + r.digests.candidate.strictError + ")" : ""}`);
}
console.log(report.pass ? `\nPARITY OK across ${ok.length} runtime(s), ${items.length} items` : `\nPARITY FAILED ${JSON.stringify({ mismatches, baselineMismatch: expectMismatch, missingRequired, candidateStrict: report.candidateStrict }, null, 2)}`);
console.log(`wrote ${file}`);
process.exit(report.pass ? 0 : 1);
