/**
 * The behavior snapshot (R8): one compact, reviewable record per fixture for the CURRENT
 * engine. It's committed to baseline/candidate-snapshot.json. Every behavior change then shows
 * up as a diff to that file and has to be regenerated on purpose (`npm run snapshot`) along
 * with a CHANGELOG entry. Pure ECMAScript; used by the script and by the test.
 */
export function snapshotRecord(result) {
  const d = result.decision;
  return {
    decision: d.kind === "expressed" ? `expressed:${d.primary}${d.secondary.length ? `+${d.secondary.join(",")}` : ""}` : d.kind === "mixed" ? `mixed:${d.candidates.join(",")}` : `abstained:${d.reason}`,
    emotion: result.emotion,
    support: result.confidence,
    intensity: Math.round(result.rendering.intensity * 100),
    scores: Object.fromEntries(Object.entries(result.scores).filter(([, v]) => v !== 0)),
    evidence: result.evidence.map((e) => `${e.token}|${e.rule}|${e.emotion}|${e.delta}`),
    exclusions: (result.exclusions ?? []).map((x) => `${x.token}|${x.reason}`),
  };
}

export function buildSnapshot(analyze, items, identity) {
  return {
    schema: "typelex.snapshot/1",
    identity,
    note: "Behavior snapshot of the current engine over all fixtures. Regenerate deliberately with `npm run snapshot --workspace @luxe/typelex`, and record the change in docs/typelex/CHANGELOG.md.",
    items: Object.fromEntries(items.map((item) => [item.id, { text: item.text, ...snapshotRecord(analyze(item.text)) }])),
  };
}
