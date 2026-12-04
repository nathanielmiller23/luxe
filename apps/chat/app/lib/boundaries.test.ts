/**
 * Import-graph check for directive R6: native frames, IRC lines, gateway APIs, storage of room
 * history, and logs carry no Typelex output. Structurally, that means none of those modules can
 * reach the engine or the app's Typelex modules. A runtime check of the send frame lives in
 * transport.test.ts, and the network-blocked browser run is e2e/typelex-controls.e2e.mjs.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../../..");

/** Anything that names the engine package or the app's Typelex modules. */
const FORBIDDEN = /from\s+["'](?:@luxe\/typelex(?:\/[^"']*)?|[^"']*typelex-(?:coordinator|preferences|view)(?:\.ts)?)["']|import\(\s*["']@luxe\/typelex/;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx|mts|mjs|js)$/.test(name) && !/\.test\.|\.d\.ts$/.test(name)) out.push(path);
  }
  return out;
}

const BOUNDARY_FILES = [
  ...["transport.ts", "room-repository.ts", "seed.ts"].map((f) => join(HERE, f)),
  ...sources(join(REPO, "packages/protocol/src")),
  ...sources(join(REPO, "apps/worker/src")),
];

describe("R6 import boundaries", () => {
  it("covers the expected modules", () => {
    expect(BOUNDARY_FILES.length).toBeGreaterThan(15);
  });

  it.each(BOUNDARY_FILES.map((f) => [relative(REPO, f), f] as const))("%s imports no Typelex module", (_, file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(FORBIDDEN);
  });

  it("the pattern catches the import forms it must catch", () => {
    for (const s of [
      'import { analyze } from "@luxe/typelex";',
      "import type { Signal } from '@luxe/typelex';",
      'export * from "@luxe/typelex/src/index";',
      'import { createTypelexCoordinator } from "./typelex-coordinator";',
      'import { overrideKey } from "./lib/typelex-preferences.ts";',
      'const m = await import("@luxe/typelex");',
    ])
      expect(s).toMatch(FORBIDDEN);
    expect('import { createRoom } from "./room-logic";').not.toMatch(FORBIDDEN);
  });

  it("only the coordinator calls the engine's analysis functions in the app", () => {
    const app = sources(join(REPO, "apps/chat/app")).filter((f) => !f.endsWith("typelex-coordinator.ts"));
    const callers = app.filter((f) => /\b(?:analyze|analyzeCompact|analyzeExperiment)\b\s*[,}]/.test(readFileSync(f, "utf8").match(/import[^;]*from\s+["']@luxe\/typelex["']/g)?.join("\n") ?? ""));
    expect(callers.map((f) => relative(REPO, f))).toEqual([]);
  });
});
