/**
 * Slice 1 safety: own-key lookups, seven finite scores, input limit, protected content,
 * identity, stable evidence IDs, and the engine's import boundary (R1, R2, R3, R6).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonicalStringify } from "../scripts/lib/canonical.mjs";
import { analyze, ANALYSIS_INPUT_LIMIT, EMOTIONS, TYPELEX_VERSION } from "./index";

function assertWellFormed(text: string) {
  const r = analyze(text);
  expect(Object.keys(r.scores).sort()).toEqual([...EMOTIONS].sort());
  for (const v of Object.values(r.scores)) expect(Number.isFinite(v)).toBe(true);
  for (const e of r.evidence) {
    expect(Number.isFinite(e.delta)).toBe(true);
    expect(EMOTIONS).toContain(e.emotion);
  }
  expect(Number.isFinite(r.rendering.intensity)).toBe(true);
  // Strict canonicalization throws on NaN, undefined in arrays, or non-plain objects.
  expect(() => canonicalStringify(JSON.parse(JSON.stringify(r)))).not.toThrow();
  expect(() => canonicalStringify(r)).not.toThrow();
  return r;
}

describe("own-key lookups (§2 'constructor')", () => {
  for (const key of ["constructor", "valueOf", "toString", "hasOwnProperty", "__proto__", "isPrototypeOf", "__defineGetter__", "prototype"]) {
    it(`"${key}" produces no evidence and seven finite scores`, () => {
      const r = assertWellFormed(`${key} ${key.toUpperCase()}`);
      expect(r.evidence).toEqual([]);
    });
  }

  it("holds for arbitrary strings", () => {
    fc.assert(fc.property(fc.string({ maxLength: 200 }), (s) => void assertWellFormed(s)), { numRuns: 1500 });
  });
});

describe("input limit", () => {
  it(`analyzes ${ANALYSIS_INPUT_LIMIT} units fully`, () => {
    const s = "I am happy. ".repeat(400).slice(0, ANALYSIS_INPUT_LIMIT);
    const r = assertWellFormed(s);
    expect(s.length).toBe(ANALYSIS_INPUT_LIMIT);
    expect(r.tokens.length).toBeGreaterThan(0);
    expect(r.decision?.kind).not.toBe("abstained");
  });

  it(`returns an explicit input_limit abstention at ${ANALYSIS_INPUT_LIMIT + 1} units`, () => {
    const r = assertWellFormed("x".repeat(ANALYSIS_INPUT_LIMIT + 1));
    expect(r.decision).toEqual({ kind: "abstained", reason: "input_limit" });
    expect([r.emotion, r.tokens.length, r.evidence.length]).toEqual(["neutral", 0, 0]);
    expect(r.summary).toContain("4000");
  });

  it("refuses a huge string fast, without tokenizing it", () => {
    const huge = "love ".repeat(2_000_000); // 10M units
    const t0 = performance.now();
    const r = analyze(huge);
    const ms = performance.now() - t0;
    expect(r.decision).toEqual({ kind: "abstained", reason: "input_limit" });
    expect(ms).toBeLessThan(5);
  });
});

describe("protected content is excluded, with a reason", () => {
  it("records exclusions instead of evidence", () => {
    const r = assertWellFormed("grep for `love` in https://x.io/sad");
    expect(r.evidence).toEqual([]);
    expect(r.decision).toEqual({ kind: "abstained", reason: "protected_content" });
    expect(r.exclusions?.map((x) => [x.token, x.reason])).toEqual([
      ["love", "protected:code"],
      ["sad", "protected:url"],
    ]);
    const s = "grep for `love` in https://x.io/sad";
    for (const x of r.exclusions ?? []) expect(s.slice(x.span.start, x.span.end)).toBe(x.token);
  });

  it("keeps an author line eligible after a quoted-reply line", () => {
    const r = assertWellFormed("> I'm furious\nI'm scared");
    expect(r.emotion).toBe("fear");
    expect(r.exclusions?.map((x) => x.reason)).toEqual(["protected:quoted_reply"]);
  });

  it("does not let a protected modifier or negator affect an eligible anchor", () => {
    expect(analyze("`not` happy").emotion).toBe("joy");
    expect(analyze("`not` happy").evidence[0]?.rule).toBe("lexicon");
    expect(analyze("#very happy").evidence[0]?.rule).toBe("lexicon");
  });
});

describe("decision, identity, and evidence IDs", () => {
  it("names why a neutral result is neutral", () => {
    expect(analyze("").decision).toEqual({ kind: "abstained", reason: "empty" });
    expect(analyze("   ").decision).toEqual({ kind: "abstained", reason: "empty" });
    expect(analyze("run deploy").decision).toEqual({ kind: "abstained", reason: "ordinary" });
    expect(analyze("not angry").decision).toEqual({ kind: "abstained", reason: "negated" });
    expect(analyze("I am happy").decision).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
  });

  it("emits the versioned identity in a fixed shape", () => {
    const id = analyze("hi").identity!;
    expect(Object.keys(id)).toEqual(["engineVersion", "pack", "localeProfile", "decisionPolicy"]);
    expect(id.engineVersion).toBe(TYPELEX_VERSION);
    expect(id.pack.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("points exactly at the second occurrence of a repeated cue (directive §8 “ﬁ love love”)", () => {
    // Directive fixture: no subject and an unknown word ("ﬁ") before the cue, so since 0.3.0
    // both are excluded as not self-attributed. The exclusions still carry exact spans.
    const s = "ﬁ love love";
    const xs = analyze(s).exclusions!;
    expect(xs.map((x) => [x.span.start, x.span.end, x.reason])).toEqual([
      [2, 6, "not_self_attributed"],
      [7, 11, "not_self_attributed"],
    ]);
    expect(s.slice(xs[1]!.span.start, xs[1]!.span.end)).toBe("love");
  });

  it("gives each evidence line a stable ID tied to its rule, clause, and original span", () => {
    const s = "I love ﬁ love";
    const r = analyze(s);
    expect(r.evidence.map((e) => e.id)).toEqual([
      "en.affection.love:0:2:6:0",
      "en.affection.love:0:9:13:0",
      // The second instance in one clause counts at half (§5.4.2), as an explicit event.
      "core.repetition:0:9:13:0",
    ]);
    const second = r.evidence[1]!;
    expect(s.slice(second.span!.start, second.span!.end)).toBe("love");
    expect(r.tokens[second.tokenIndex!]!.start).toBe(9);
    expect(r.scores.affection).toBe(4.5); // 300 + 300 − 150, in points
  });

  it("is byte-identical on repeated calls and contains no clocks or random values", () => {
    const s = "I’m so happy! 🎉 see https://x.io";
    expect(canonicalStringify(analyze(s))).toBe(canonicalStringify(analyze(s)));
  });
});

describe("import boundary (R6)", () => {
  const SRC = __dirname;
  const REPO = join(__dirname, "../../..");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      if (n === "node_modules" || n === "dist" || n === ".harness") return [];
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mts|js|mjs)$/.test(n) ? [p] : [];
    });
  const imports = (file: string) => [...readFileSync(file, "utf8").matchAll(/(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2]!);

  it("engine source imports only its own relative modules", () => {
    for (const f of files(SRC).filter((f) => !f.endsWith(".test.ts") && !f.endsWith("/rules/en.ts"))) {
      for (const spec of imports(f)) expect({ file: relative(SRC, f), spec, relative: spec.startsWith("./") || spec.startsWith("../") }).toMatchObject({ relative: true });
      expect(readFileSync(f, "utf8")).not.toMatch(/\b(window|document|localStorage|indexedDB|fetch|XMLHttpRequest|WebSocket|navigator|process\.|require\()/);
    }
  });

  it("no Durable Object or wire package imports Typelex", () => {
    for (const pkg of ["apps/worker", "packages/protocol"]) {
      for (const f of files(join(REPO, pkg))) {
        for (const spec of imports(f)) {
          expect({ file: relative(REPO, f), spec, typelex: /@luxe\/typelex|emotion-engine/.test(spec) }).toMatchObject({ typelex: false });
        }
      }
    }
  });
});
