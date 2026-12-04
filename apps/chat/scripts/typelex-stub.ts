/**
 * An analysis-free stand-in for `@luxe/typelex`, used ONLY by scripts/bundle-delta.mjs to build
 * the comparison app for gate G12 ("≤40 KiB incremental gzip JS"). It exports the same runtime
 * names the app and UI import, with constant results and no engine, pack, or formatter code.
 * Never imported by the real build.
 */
const IDENTITY = { engineVersion: "stub", packId: "stub", packDigest: "", decisionPolicy: "stub", locale: "en" };
const DECISION = { kind: "abstained", reason: "ordinary" } as const;
const RENDERING = { emotion: "neutral", intensity: 0, accent: "", shadow: "", motion: "none" };

export const SIGNALS = ["joy", "affection", "sadness", "anger", "fear", "surprise"] as const;
export const EMOTIONS = ["neutral", ...SIGNALS] as const;
export const TYPELEX_VERSION = "stub";
export const ANALYSIS_INPUT_LIMIT = 4000;

export function analyzeCompact() {
  return { identity: IDENTITY, decision: DECISION, emotion: "neutral", confidence: "low", intensity: 0, rendering: RENDERING };
}
export function analyze() {
  return { ...analyzeCompact(), engineVersion: "stub", scores: {}, tokens: [], evidence: [], exclusions: [], summary: "", identity: IDENTITY };
}
export const toCompact = analyzeCompact;
export const describeDecision = () => "";
export const describeSupport = () => "";
export const describeEvidence = () => "";
export const describeExclusion = () => "";
