/**
 * Boolean V1 predicates for the §2 probes, in plain JS so scripts need no TypeScript runner.
 * test/predicates.ts holds the same checks with violation messages, and
 * test/predicate-parity.test.ts asserts the two agree on every probe for both engines.
 */
const EMOTIONS = ["neutral", "joy", "affection", "sadness", "anger", "fear", "surprise"];

export const PREDICATES = {
  notEmotion: (e) => (r) => r.emotion !== e,
  emotion: (e) => (r) => r.emotion === e,
  neitherEmotion: (list) => (r) => !list.split(",").includes(r.emotion),
  punctuationNotAttachedTo: (e) => (r) => !r.evidence.some((ev) => ev.rule === "punctuation" && ev.emotion === e),
  retainsBothNotByEnumOrder: (list) => (r) => {
    const [a, b] = list.split(",");
    return [a, b].every((e) => r.evidence.some((ev) => ev.emotion === e && ev.delta > 0)) && r.emotion !== a;
  },
  evidenceReconcilesToScores: () => (r) => reconciles(r),
  sevenFiniteScores: () => (r) => sevenFinite(r),
};

export function evalPredicate(spec, result) {
  const i = spec.indexOf(":");
  const name = i === -1 ? spec : spec.slice(0, i);
  return PREDICATES[name](i === -1 ? "" : spec.slice(i + 1))(result);
}

export function sevenFinite(r) {
  const keys = Object.keys(r.scores);
  return (
    keys.length === 7 &&
    EMOTIONS.every((e) => keys.includes(e)) &&
    Object.values(r.scores).every(Number.isFinite) &&
    r.evidence.every((ev) => Number.isFinite(ev.delta) && EMOTIONS.includes(ev.emotion))
  );
}

export function reconciles(r) {
  return EMOTIONS.every((e) => {
    const total = r.evidence.filter((ev) => ev.emotion === e).reduce((a, ev) => a + ev.delta, 0);
    return Math.abs(total - (r.scores[e] ?? 0)) <= 1e-9;
  });
}


/** Does a result meet one minimal-pairs `expect` string (fixtures/minimal-pairs.json grammar)? */
export function meetsExpectation(spec, r) {
  const [kind, arg = ""] = spec.split(/:(.*)/s);
  const d = r.decision;
  if (kind === "not") return r.emotion !== arg;
  if (!d || d.kind !== kind) return false;
  if (kind === "expressed") return d.primary === arg;
  if (kind === "abstained") return arg === "" || d.reason === arg;
  if (kind === "mixed") return [...d.candidates].sort().join(",") === arg.split(",").sort().join(",");
  return false;
}

/** Checks one member's `exact` block: support and intensity in integer units (value × 100). */
export function meetsExact(exact, r) {
  if (!exact) return true;
  const units = (v) => Math.round(v * 100);
  const support = Object.entries(exact.support ?? {}).every(([l, u]) => units(r.scores[l] ?? 0) === u);
  return support && (exact.intensity === undefined || units(r.rendering.intensity) === exact.intensity);
}

/**
 * Evaluates every minimal-pairs case with `analyze` (any engine or ablation variant). A case
 * holds when every member meets its expectation and exact values, and the relation holds.
 */
export function evaluatePairs(cases, textOf, analyze) {
  return cases.map((c) => {
    const results = Object.fromEntries(c.members.map((m) => [m.item, analyze(textOf(m.item))]));
    const members = c.members.map((m) => ({ item: m.item, expect: m.expect, holds: meetsExpectation(m.expect, results[m.item]) && meetsExact(m.exact, results[m.item]) }));
    const relation = c.relation ? results[c.relation.lower].rendering[c.relation.on] < results[c.relation.higher].rendering[c.relation.on] : null;
    return { id: c.id, holds: members.every((m) => m.holds) && relation !== false, members, relation, knownGap: c.knownGap ?? null };
  });
}
