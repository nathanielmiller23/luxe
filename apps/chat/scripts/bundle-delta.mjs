#!/usr/bin/env node
/**
 * Gate G12, bundle half: how much client JavaScript Typelex adds to the chat app.
 *
 * Builds the production app twice into separate directories (the normal `.next` is not
 * touched): once as shipped, and once with `@luxe/typelex` aliased to an analysis-free stub
 * (scripts/typelex-stub.ts). It reports the gzip (level 9) total of every client chunk in each
 * build and the difference. The budget is ≤40 KiB incremental gzip JS.
 *
 *   node scripts/bundle-delta.mjs [--out=DIR]
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const BUDGET = 40 * 1024;
const nextBin = createRequire(join(APP_DIR, "package.json")).resolve("next/dist/bin/next");

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}

function build(variant) {
  const distDir = `.next-bundle/${variant}`;
  rmSync(join(APP_DIR, distDir), { recursive: true, force: true });
  const r = spawnSync(process.execPath, [nextBin, "build"], {
    cwd: APP_DIR,
    encoding: "utf8",
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", LUXE_BUNDLE_DIST_DIR: distDir, LUXE_TYPELEX_STUB: variant === "stub" ? "1" : "" },
  });
  if (r.status !== 0) throw new Error(`next build (${variant}) failed\n${r.stdout}\n${r.stderr}`);
  const chunks = files(join(APP_DIR, distDir, "static/chunks"));
  let raw = 0;
  let gzip = 0;
  for (const f of chunks) {
    const b = readFileSync(f);
    raw += b.length;
    gzip += gzipSync(b, { level: 9 }).length;
  }
  return { chunks: chunks.length, raw, gzip };
}

// `next build` rewrites next-env.d.ts to point at its distDir. Restore the committed file.
const NEXT_ENV = join(APP_DIR, "next-env.d.ts");
const nextEnv = readFileSync(NEXT_ENV, "utf8");
let shipped;
let stub;
try {
  shipped = build("shipped");
  stub = build("stub");
} finally {
  writeFileSync(NEXT_ENV, nextEnv);
}
const delta = { raw: shipped.raw - stub.raw, gzip: shipped.gzip - stub.gzip };
const git = (a) => {
  try {
    return execFileSync("git", a, { cwd: APP_DIR, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};
const report = {
  schema: "luxe.bundle-delta/1",
  git: { sha: git(["rev-parse", "HEAD"]), dirty: (git(["status", "--porcelain", "--", "../../apps", "../../packages"]) ?? "").length > 0 },
  method: "next build (Turbopack, production) twice; sum of gzip -9 over every .js under static/chunks; stub = @luxe/typelex aliased to scripts/typelex-stub.ts",
  shipped,
  stub,
  delta,
  budgetGzip: BUDGET,
  withinBudget: delta.gzip <= BUDGET,
};
const md = [
  "# Typelex bundle delta (G12)",
  "",
  `Git ${report.git.sha?.slice(0, 10)}${report.git.dirty ? " (dirty)" : ""}. ${report.method}.`,
  "",
  "| Build | Client chunks | Raw bytes | Gzip bytes |",
  "|---|---:|---:|---:|",
  `| shipped | ${shipped.chunks} | ${shipped.raw.toLocaleString("en-US")} | ${shipped.gzip.toLocaleString("en-US")} |`,
  `| analysis-free stub | ${stub.chunks} | ${stub.raw.toLocaleString("en-US")} | ${stub.gzip.toLocaleString("en-US")} |`,
  `| **Typelex increment** | | **${delta.raw.toLocaleString("en-US")}** | **${delta.gzip.toLocaleString("en-US")}** (budget ≤${BUDGET.toLocaleString("en-US")}) |`,
].join("\n");
console.log(md);
if (args.out) {
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "bundle-delta.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(out, "bundle-delta.md"), `${md}\n`);
  console.log(`\nwrote ${join(out, "bundle-delta")}.{json,md}`);
}
if (!process.env.LUXE_BUNDLE_KEEP) rmSync(join(APP_DIR, ".next-bundle"), { recursive: true, force: true });
process.exit(report.withinBudget ? 0 : 1);
