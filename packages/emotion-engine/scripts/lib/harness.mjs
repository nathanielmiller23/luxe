/**
 * Shared Node-side harness: bundles the engines, loads fixtures, hashes, and builds the
 * experiment manifest. Used by bench, eval, parity, and baseline scripts. Never shipped.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const REPO_DIR = resolve(PACKAGE_DIR, "../..");
export const HARNESS_DIR = join(PACKAGE_DIR, ".harness");

export const ENGINES = {
  foundation: { entry: join(PACKAGE_DIR, "foundation/v0.1.0/index.ts"), sourceDir: join(PACKAGE_DIR, "foundation/v0.1.0") },
  candidate: { entry: join(PACKAGE_DIR, "src/index.ts"), sourceDir: join(PACKAGE_DIR, "src") },
};

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** Digest of an engine's shipped source files (tests excluded), in sorted path order. */
export function sourceDigest(dir) {
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p);
    }
  };
  walk(dir);
  const h = createHash("sha256");
  for (const f of files) h.update(relative(dir, f)).update("\0").update(readFileSync(f)).update("\0");
  return { digest: h.digest("hex"), files: files.map((f) => relative(dir, f)) };
}

/** Bundles an engine to one ESM file (and optionally an IIFE for browsers). Returns paths. */
export async function bundleEngine(name, { iife = false } = {}) {
  mkdirSync(HARNESS_DIR, { recursive: true });
  const esm = join(HARNESS_DIR, `${name}.mjs`);
  await build({ entryPoints: [ENGINES[name].entry], bundle: true, format: "esm", platform: "neutral", outfile: esm, logLevel: "warning" });
  let browser;
  if (iife) {
    browser = join(HARNESS_DIR, `${name}.iife.js`);
    await build({ entryPoints: [ENGINES[name].entry], bundle: true, format: "iife", globalName: `typelex_${name}`, platform: "browser", outfile: browser, logLevel: "warning" });
  }
  return { esm, browser };
}

export async function loadEngine(name) {
  const { esm } = await bundleEngine(name);
  // Cache-bust so a rebuilt bundle in the same process is re-imported.
  return import(`${pathToFileURL(esm).href}?v=${Date.now()}`);
}

export function loadFixtures() {
  const read = (f) => {
    const raw = readFileSync(join(PACKAGE_DIR, "fixtures", f), "utf8");
    return { raw, data: JSON.parse(raw), digest: sha256(raw) };
  };
  const probes = read("baseline-probes.json");
  const smoke = read("smoke.json");
  const items = [
    ...probes.data.probes.map((p) => ({ id: p.id, text: p.text })),
    ...smoke.data.items.map((s) => ({ id: s.id, text: s.text })),
  ];
  const pairs = read("minimal-pairs.json");
  const textOf = (id) => {
    const found = smoke.data.items.find((s) => s.id === id);
    if (!found) throw new Error(`minimal-pairs.json references unknown smoke item ${id}`);
    return found.text;
  };
  return {
    items,
    probes: probes.data.probes,
    pairs: pairs.data.cases,
    textOf,
    // `digests` covers the inputs of the frozen foundation baseline only, so adding pair
    // expectations never rewrites baseline/foundation-outputs.json.
    digests: { "baseline-probes.json": probes.digest, "smoke.json": smoke.digest },
    pairsDigest: pairs.digest,
  };
}

function git(args) {
  try {
    return execFileSync("git", args, { cwd: REPO_DIR, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

/** The experiment manifest attached to every artifact (R2, §9 "Harness"). */
export function manifest(extra = {}) {
  const status = git(["status", "--porcelain", "--", "packages/emotion-engine"]);
  return {
    schema: "typelex.manifest/1",
    git: { sha: git(["rev-parse", "HEAD"]), dirty: status === null ? null : status.length > 0 },
    engines: {
      foundation: { version: "0.1.0-foundation", sourceDigest: sourceDigest(ENGINES.foundation.sourceDir).digest },
      candidate: { sourceDigest: sourceDigest(ENGINES.candidate.sourceDir).digest },
    },
    fixtures: (({ digests, pairsDigest }) => ({ ...digests, "minimal-pairs.json": pairsDigest }))(loadFixtures()),
    runtime: {
      node: process.versions.node,
      v8: process.versions.v8,
      icu: process.versions.icu,
      unicode: process.versions.unicode,
      platform: platform(),
      osRelease: release(),
      arch: arch(),
      cpu: cpus()[0]?.model ?? "unknown",
      cpuCount: cpus().length,
      totalMemGiB: Math.round((totalmem() / 2 ** 30) * 10) / 10,
    },
    argv: process.argv.slice(2),
    ...extra,
  };
}
