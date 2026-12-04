#!/usr/bin/env node
/**
 * eval:typelex (Slice 0): a descriptive comparison of foundation vs candidate over the
 * development fixtures. It makes NO quality claims. None of these fixtures is human-annotated
 * gold, so there is no precision, recall, F1, or coverage figure here. Those need the locked,
 * independently annotated test set (§8, gates G1–G8).
 *
 * What it reports:
 *   - per-probe V1 predicate status (§2) for each engine;
 *   - structural invariants over every item: span round-trip, seven finite scores, evidence
 *     reconciling to scores, and tokenIndex validity (R3, G7-structural, G9);
 *   - the label distribution, and every item where the two engines differ;
 *   - (Slice 3) ablations: the candidate with phrases, attribution, negation scope, styling,
 *     or all four switched off, over the directive minimal pairs and every item.
 *
 *   node scripts/eval.mjs [--out=DIR]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { canonicalStringify, tagFoundationDefects } from "./lib/canonical.mjs";
import { HARNESS_DIR, loadEngine, loadFixtures, manifest, sha256 } from "./lib/harness.mjs";
import { evalPredicate, evaluatePairs, reconciles, sevenFinite } from "./lib/predicates.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const outDir = resolve(args.out ?? HARNESS_DIR);
const EMOTIONS = ["neutral", "joy", "affection", "sadness", "anger", "fear", "surprise"];

function spansRoundTrip(text, r) {
  return r.tokens.every((t) => t.start >= 0 && t.end <= text.length && t.start < t.end && text.slice(t.start, t.end) === t.value);
}

/**
 * `tokenIndex` names a real token. With a `span` (0.2.0+), the span starts at that token and its
 * source text is exactly `token` (a phrase runs past the first token). Without one (the
 * foundation), the token's value is `token`.
 */
function tokenIndexValid(text, r) {
  return r.evidence.every((ev) => {
    if (ev.tokenIndex === undefined) return true;
    const t = Number.isInteger(ev.tokenIndex) ? r.tokens[ev.tokenIndex] : undefined;
    if (!t) return false;
    if (!ev.span) return t.value === ev.token;
    return ev.span.start === t.start && ev.span.end >= t.end && text.slice(ev.span.start, ev.span.end) === ev.token;
  });
}

const { items, probes, pairs: fixturePairs, textOf } = loadFixtures();
const engines = { foundation: await loadEngine("foundation"), candidate: await loadEngine("candidate") };

const report = { manifest: manifest({ tool: "eval:typelex", scope: "development fixtures only; descriptive; no quality claims" }), engines: {}, differences: [] };
const resultsBy = {};

for (const [name, mod] of Object.entries(engines)) {
  const results = items.map((item) => ({ item, r: mod.analyze(item.text) }));
  resultsBy[name] = results;
  const invariant = (fn) => {
    const failing = results.filter(({ item, r }) => !fn(item.text, r)).map(({ item }) => item.id);
    return { pass: results.length - failing.length, fail: failing.length, failing };
  };
  const labels = Object.fromEntries(EMOTIONS.map((e) => [e, 0]));
  for (const { r } of results) labels[r.emotion] = (labels[r.emotion] ?? 0) + 1;
  report.engines[name] = {
    engineVersion: mod.TYPELEX_VERSION,
    items: results.length,
    labelDistribution: labels,
    invariants: {
      spansRoundTrip: invariant(spansRoundTrip),
      sevenFiniteScores: invariant((_, r) => sevenFinite(r)),
      evidenceReconcilesToScores: invariant((_, r) => reconciles(r)),
      tokenIndexValid: invariant((text, r) => tokenIndexValid(text, r)),
    },
    probes: probes.map((p) => ({ id: p.id, predicate: p.predicate, holds: p.predicate === null ? null : evalPredicate(p.predicate, mod.analyze(p.text)) })),
  };
}

/**
 * Only the fields that existed in 0.1.0 and that today's callers read. Additive 0.2.0 fields
 * (identity, decision, spans, IDs) and the version string are excluded, so this diff shows
 * behavior changes rather than schema growth.
 */
function legacyProjection(r) {
  return {
    emotion: r.emotion,
    confidence: r.confidence,
    scores: r.scores,
    rendering: r.rendering,
    summary: r.summary,
    tokens: r.tokens.map((t) => ({ index: t.index, value: t.value, normalized: t.normalized, kind: t.kind, start: t.start, end: t.end })),
    evidence: r.evidence.map((e) => ({ token: e.token, emotion: e.emotion, delta: e.delta, rule: e.rule, tokenIndex: e.tokenIndex })),
  };
}

for (let i = 0; i < items.length; i++) {
  const fa = legacyProjection(resultsBy.foundation[i].r);
  const ca = legacyProjection(resultsBy.candidate[i].r);
  const changed = Object.keys(fa).filter((k) => canonicalStringify(tagFoundationDefects(fa[k])) !== canonicalStringify(tagFoundationDefects(ca[k])));
  if (changed.length) {
    report.differences.push({
      id: items[i].id,
      text: items[i].text,
      changedFields: changed,
      foundation: fa.emotion,
      candidate: ca.emotion,
      candidateDecision: resultsBy.candidate[i].r.decision ?? null,
    });
  }
}
report.identicalOutputs = report.differences.length === 0;

// --- Ablations (§8 "External comparisons and ablations"; Slice 3) ---------------------------
// Each variant switches mechanisms off through `analyzeExperiment`. The shipped engine never
// does. Descriptive only: pair expectations restate the directive, they are not annotations.
const ABLATIONS = {
  full: {},
  "no-phrases": { phrases: false },
  "no-attribution": { attribution: false },
  "no-scope": { scope: false },
  "no-styling": { styling: false },
  "all-off (word pack only)": { phrases: false, attribution: false, scope: false, styling: false },
};
const decisionKey = (d) => (!d ? "—" : d.kind === "expressed" ? `expressed:${d.primary}` : d.kind === "mixed" ? `mixed:${[...d.candidates].sort().join(",")}` : `abstained:${d.reason}`);
const candidate = engines.candidate;
const fullDecisions = items.map((item) => decisionKey(candidate.analyze(item.text).decision));
report.ablations = Object.fromEntries(
  Object.entries(ABLATIONS).map(([name, ablation]) => {
    const run = (text) => candidate.analyzeExperiment(text, ablation);
    const results = items.map((item) => run(item.text));
    const pairs = evaluatePairs(fixturePairs, textOf, run);
    const changed = items.map((item, i) => ({ id: item.id, text: item.text, full: fullDecisions[i], variant: decisionKey(results[i].decision) })).filter((d) => d.full !== d.variant);
    return [
      name,
      {
        ablation,
        decisionPolicy: results[0]?.identity?.decisionPolicy ?? null,
        pairsHeld: pairs.filter((p) => p.holds).length,
        pairsTotal: pairs.length,
        pairs: pairs.map(({ id, holds }) => ({ id, holds })),
        expressedItems: results.filter((r) => r.decision?.kind === "expressed").length,
        decisionsChangedVsFull: changed.length,
        changed,
        reconcileFailures: items.filter((_, i) => !reconciles(results[i])).map((item) => item.id),
      },
    ];
  }),
);
report.knownGaps = fixturePairs.filter((c) => c.knownGap).map((c) => ({ id: c.id, ref: c.ref, knownGap: c.knownGap }));
report.candidateOutputsSha256 = sha256(canonicalStringify(resultsBy.candidate.map(({ item, r }) => ({ id: item.id, result: tagFoundationDefects(r) }))));

mkdirSync(outDir, { recursive: true });
const jsonPath = join(outDir, "eval-fixtures.json");
writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);

const md = [
  `# Typelex fixture evaluation · candidate ${report.engines.candidate.engineVersion}`,
  "",
  `Git ${report.manifest.git.sha?.slice(0, 10)}${report.manifest.git.dirty ? " (dirty)" : ""} · ${items.length} development items (10 §2 probes + smoke set). **Descriptive only:** no item here is human-annotated, so this file makes no accuracy claim.`,
  "",
  "## §2 probe predicates (V1 acceptance)",
  "",
  "| Probe | Predicate | foundation | candidate |",
  "|---|---|---|---|",
  ...probes.map((p, i) => {
    const f = report.engines.foundation.probes[i].holds;
    const c = report.engines.candidate.probes[i].holds;
    const cell = (v) => (v === null ? "not gated" : v ? "holds" : "**violated**");
    return `| ${p.id} | \`${p.predicate ?? "—"}\` | ${cell(f)} | ${cell(c)} |`;
  }),
  "",
  "## Structural invariants (every item)",
  "",
  "| Invariant | foundation fail | candidate fail |",
  "|---|---:|---:|",
  ...Object.keys(report.engines.foundation.invariants).map((k) => {
    const f = report.engines.foundation.invariants[k];
    const c = report.engines.candidate.invariants[k];
    return `| ${k} | ${f.fail}${f.fail ? ` (${f.failing.join(", ")})` : ""} | ${c.fail}${c.fail ? ` (${c.failing.join(", ")})` : ""} |`;
  }),
  "",
  "## Candidate vs foundation (legacy fields only)",
  "",
  report.identicalOutputs
    ? "**Identical on every item.**"
    : [
        `${report.differences.length} of ${items.length} items differ in at least one legacy field. Every difference must appear in docs/typelex/CHANGELOG.md.`,
        "",
        "| Item | Text | Changed fields | foundation → candidate | candidate decision |",
        "|---|---|---|---|---|",
        ...report.differences.map(
          (d) =>
            `| ${d.id} | ${JSON.stringify(d.text).slice(1, -1).replace(/\|/g, "\\|").slice(0, 60)} | ${d.changedFields.join(", ")} | ${d.foundation} → ${d.candidate} | ${d.candidateDecision ? (d.candidateDecision.kind === "abstained" ? `abstained:${d.candidateDecision.reason}` : d.candidateDecision.kind) : "—"} |`,
        ),
      ].join("\n"),
  "",
  "## Ablations over the directive minimal pairs (fixtures/minimal-pairs.json)",
  "",
  `Each variant turns mechanisms off through \`analyzeExperiment\`. ${fixturePairs.length} cases; a case holds when every member meets the expectation its directive section states. **Descriptive only:** these expectations are Kiro's restatement of the directive, not human annotations, so no row is a quality figure.`,
  "",
  "| Variant | Pairs held | Expressed items | Decisions changed vs full | Reconcile failures |",
  "|---|---:|---:|---:|---:|",
  ...Object.entries(report.ablations).map(([name, a]) => `| ${name} | ${a.pairsHeld} / ${a.pairsTotal} | ${a.expressedItems} / ${items.length} | ${a.decisionsChangedVsFull} | ${a.reconcileFailures.length} |`),
  "",
  "| Case | " + Object.keys(report.ablations).join(" | ") + " |",
  "|---|" + Object.keys(report.ablations).map(() => ":-:").join("|") + "|",
  ...fixturePairs.map((c, i) => `| ${c.id}${c.knownGap ? " (known gap)" : ""} | ` + Object.values(report.ablations).map((a) => (a.pairs[i].holds ? "holds" : "**fails**")).join(" | ") + " |"),
  "",
  "### Known gaps",
  "",
  ...(report.knownGaps.length ? report.knownGaps.map((g) => `- **${g.id}** (${g.ref}): ${g.knownGap}`) : ["None declared."]),
];
const mdPath = join(outDir, "eval-fixtures.md");
writeFileSync(mdPath, `${md.join("\n")}\n`);
console.log(md.join("\n"));
console.log(`\nwrote ${jsonPath}\nwrote ${mdPath}`);
