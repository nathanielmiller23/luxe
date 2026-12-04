#!/usr/bin/env node
/**
 * bench:typelex: pure-engine latency (R4, G10). Follows directive §2/§9:
 *
 *   warm:  five short English/emoji phrase patterns, rotated, repeated, and sliced to each
 *          target length (UTF-16 units). `warmup` untimed calls, then `iterations` timed
 *          sequential calls per length. Output is consumed, there's no cache, and each call is
 *          timed with performance.now(). Timer overhead is calibrated and reported, not
 *          subtracted.
 *   cold:  `coldRuns` fresh Node processes. Each one times dynamic import of the bundled engine
 *          plus the first analyze(). Node bootstrap is excluded and reported separately.
 *
 * The phrase patterns are this script's own. The directive didn't publish its patterns, so
 * its §2 table and these results agree in scale only.
 *
 *   node scripts/bench.mjs [--engine=foundation|candidate|both] [--quick] [--out=DIR]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { bundleEngine, HARNESS_DIR, manifest, sha256 } from "./lib/harness.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const quick = Boolean(args.quick);
const engines = args.engine === "both" || !args.engine ? ["foundation", "candidate"] : [String(args.engine)];
const outDir = resolve(String(args.out ?? HARNESS_DIR));

const CONFIG = {
  lengths: [120, 500, 4000],
  warmup: quick ? 200 : 1200,
  iterations: quick ? 1000 : 5000,
  coldRuns: quick ? 5 : 30,
};

// Five short phrase patterns: plain prose, a lexicon hit with an intensifier, negation,
// emoji with an exclamation, and an operational line with no cues.
const PATTERNS = [
  "The deployment window moved to 01:30 and the queue is clear. ",
  "I really love how calm this room feels tonight! ",
  "I am not happy about the access change, honestly. ",
  "yay 🎉 we shipped it 😂 wow!! ",
  "Run the migration, then restart the worker on node 3. ",
];

export function corpusFor(length, rotation) {
  let s = "";
  let i = rotation;
  while (s.length < length) s += PATTERNS[i++ % PATTERNS.length];
  return s.slice(0, length);
}

function percentile(sorted, p) {
  // Nearest-rank.
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

function summarize(samples) {
  const sorted = Float64Array.from(samples).sort();
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const r = (v) => Math.round(v * 1e4) / 1e4;
  return { n: samples.length, p50: r(percentile(sorted, 50)), p95: r(percentile(sorted, 95)), p99: r(percentile(sorted, 99)), max: r(sorted[sorted.length - 1]), mean: r(mean) };
}

function timerOverhead() {
  const samples = [];
  for (let i = 0; i < 20000; i++) {
    const t0 = performance.now();
    samples.push(performance.now() - t0);
  }
  return summarize(samples);
}

/**
 * Times `fn` over `inputsFor(length)` for each length. `consume` reads part of every result,
 * so calls can't be elided.
 */
async function warm(fn, consume, lengths = CONFIG.lengths, inputsFor = (length) => PATTERNS.map((_, rot) => corpusFor(length, rot))) {
  const out = {};
  let sink = 0;
  for (const length of lengths) {
    const inputs = inputsFor(length);
    for (let i = 0; i < CONFIG.warmup; i++) sink += consume(fn(inputs[i % inputs.length]));
    const samples = new Array(CONFIG.iterations);
    for (let i = 0; i < CONFIG.iterations; i++) {
      const input = inputs[i % inputs.length];
      const t0 = performance.now();
      const result = fn(input);
      samples[i] = performance.now() - t0;
      sink += consume(result);
    }
    out[length] = { ...summarize(samples), corpusSha256: sha256(inputs.join("\u0000")) };
  }
  if (sink === -1) console.log(sink); // keep `sink` observable so calls aren't elided
  return out;
}

const consumeFull = (r) => r.tokens.length + r.evidence.length;
const consumeCompact = (r) => r.intensity + r.decision.kind.length;
/** Dense worst case: every token is a cue in one clause (repetition compensation, bounded trace). */
const DENSE = () => ["sad ".repeat(1000)];

function cold(bundlePath) {
  const child = `
    const { performance } = await import("node:perf_hooks");
    const boot = performance.now();
    const t0 = performance.now();
    const m = await import(${JSON.stringify(pathToFileURL(bundlePath).href)});
    const t1 = performance.now();
    const r = m.analyze("I really love how calm this room feels tonight!");
    const t2 = performance.now();
    if (!r.engineVersion) process.exit(2);
    console.log(JSON.stringify({ bootMs: boot, importMs: t1 - t0, firstAnalyzeMs: t2 - t1, totalMs: t2 - t0 }));`;
  const runs = [];
  for (let i = 0; i < CONFIG.coldRuns; i++) {
    runs.push(JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", child], { encoding: "utf8" })));
  }
  return {
    runs: runs.length,
    importPlusFirstResultMs: summarize(runs.map((r) => r.totalMs)),
    importMs: summarize(runs.map((r) => r.importMs)),
    firstAnalyzeMs: summarize(runs.map((r) => r.firstAnalyzeMs)),
    nodeBootstrapMs: summarize(runs.map((r) => r.bootMs)),
  };
}

const report = { manifest: manifest({ tool: "bench:typelex", config: CONFIG, patterns: PATTERNS, timing: "performance.now() per call, nearest-rank percentiles, milliseconds" }), timerOverheadMs: timerOverhead(), engines: {} };

for (const name of engines) {
  const { esm } = await bundleEngine(name);
  const mod = await import(`${pathToFileURL(esm).href}?bench=${Date.now()}`);
  report.engines[name] = {
    engineVersion: mod.TYPELEX_VERSION,
    warmFullAnalyzeMs: await warm(mod.analyze, consumeFull),
    // Since 0.3.0: the compact path message badges use (directive §9 budgets 120/500 compact).
    ...(typeof mod.analyzeCompact === "function" ? { warmCompactMs: await warm(mod.analyzeCompact, consumeCompact) } : {}),
    denseFullMs: await warm(mod.analyze, consumeFull, [4000], DENSE),
    cold: cold(esm),
  };
}

mkdirSync(outDir, { recursive: true });
const stamp = `${new Date().toISOString().slice(0, 10)}-node${process.versions.node}${quick ? "-quick" : ""}`;
const jsonPath = join(outDir, `bench-${stamp}.json`);
writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);

const rt = report.manifest.runtime;
const lines = [
  `# Typelex engine benchmark · ${stamp}`,
  "",
  `Git ${report.manifest.git.sha?.slice(0, 10)}${report.manifest.git.dirty ? " (dirty)" : ""} · Node ${rt.node} · V8 ${rt.v8} · ICU ${rt.icu} · Unicode ${rt.unicode} · ${rt.platform} ${rt.arch} · ${rt.cpu} ×${rt.cpuCount}`,
  `Warm-up ${CONFIG.warmup}, ${CONFIG.iterations} timed calls per length, full \`analyze\` (inspector arrays allocated), no cache. Timer overhead p50 ${report.timerOverheadMs.p50} ms.`,
  "",
  "| Engine | Length (UTF-16) | p50 ms | p95 ms | p99 ms | max ms |",
  "|---|---:|---:|---:|---:|---:|",
];
for (const [name, r] of Object.entries(report.engines)) {
  for (const [len, s] of Object.entries(r.warmFullAnalyzeMs)) lines.push(`| ${name} (${r.engineVersion}) | ${len} | ${s.p50} | ${s.p95} | ${s.p99} | ${s.max} |`);
}
lines.push("", "Compact path (`analyzeCompact`, what message badges use) and the dense worst case (4,000 units of `sad `, full `analyze`):", "", "| Engine | Path | Length (UTF-16) | p50 ms | p95 ms | p99 ms | max ms |", "|---|---|---:|---:|---:|---:|---:|");
for (const [name, r] of Object.entries(report.engines)) {
  for (const [len, s] of Object.entries(r.warmCompactMs ?? {})) lines.push(`| ${name} | compact | ${len} | ${s.p50} | ${s.p95} | ${s.p99} | ${s.max} |`);
  for (const [len, s] of Object.entries(r.denseFullMs)) lines.push(`| ${name} | dense full | ${len} | ${s.p50} | ${s.p95} | ${s.p99} | ${s.max} |`);
}
lines.push("", `Cold start (${CONFIG.coldRuns} fresh processes, dynamic import + first \`analyze\`, Node bootstrap excluded):`, "", "| Engine | p50 ms | p95 ms | p99 ms |", "|---|---:|---:|---:|");
for (const [name, r] of Object.entries(report.engines)) {
  const c = r.cold.importPlusFirstResultMs;
  lines.push(`| ${name} | ${c.p50} | ${c.p95} | ${c.p99} |`);
}
lines.push("", "One process, one machine, so these numbers show scale only. They are not a device claim. Mobile and browser input-to-paint are measured separately (G11).");
const mdPath = join(outDir, `bench-${stamp}.md`);
writeFileSync(mdPath, `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
console.log(`\nwrote ${jsonPath}\nwrote ${mdPath}`);
