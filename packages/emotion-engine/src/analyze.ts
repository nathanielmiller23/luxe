import { describeDecision, summarize } from "./describe";
import { buildLookups } from "./lookup";
import { DECISION_POLICY, MAX_EVIDENCE_LINES } from "./policy";
import { buildLedger, decide, type Excluded, type RawScores } from "./resolve";
import { EN_PACK, EN_PACK_DIGEST } from "./rules/en.compiled";
import { findProtectedSpans, scanTokens } from "./scan";
import { findQuotes, NO_ABLATION, scopeAnchors, segment, type Ablation, type AnchorScope } from "./scope";
import {
  EMOTIONS,
  SIGNALS,
  type CompactResult,
  type Confidence,
  type Decision,
  type Emotion,
  type EmotionEvidence,
  type EmotionResult,
  type EvidenceExclusion,
  type Expression,
  type Gesture,
  type LedgerEvent,
  type RelatedSpan,
  type RenderingInstruction,
  type ResultIdentity,
  type Signal,
  type Token,
  type Trace,
} from "./types";

/**
 * 0.4.0-dev.4: yes/no questions don't express, apology openers are masked across a comma,
 *   swearing is anger only when no other feeling is present, ASCII emoticons are cues, and
 *   past-tense surprise isn't halved. About 40 more cues and masks from GoEmotions.
 * 0.4.0-dev.3: more coverage at some cost in precision. Laughter and swearing assert a reading, opinion
 *   words about a cause count as the author's feeling, and about 90 cues are added from GoEmotions.
 * 0.4.0-dev.2: "relieved" is a joy cue, and a celebratory "Yes!" counts when another joy cue backs it.
 * 0.4.0-dev.1 (Slice 3): six-signal English V1 candidate with phrases and masks, tense,
 * irony markers, emphasis, and a bounded trace. Decision policy `v1/1` is frozen for blind
 * evaluation. See docs/typelex/CHANGELOG.md.
 */
export const TYPELEX_VERSION = "0.4.0-dev.4";

/**
 * The largest input `analyze` will tokenize, in UTF-16 code units. It matches the native message
 * contract (`@luxe/protocol` MAX_MESSAGE_TEXT_LENGTH). Longer input returns an `input_limit`
 * abstention without allocating tokens. Display and send policy are the transport's job, not
 * Typelex's.
 */
export const ANALYSIS_INPUT_LIMIT = 4000;

const LOCALE_PROFILE = "en/nfkc+en-US-lower+apostrophe/1";

const IDENTITY: ResultIdentity = {
  engineVersion: TYPELEX_VERSION,
  pack: { id: EN_PACK.id, digest: EN_PACK_DIGEST },
  localeProfile: LOCALE_PROFILE,
  decisionPolicy: DECISION_POLICY,
};

const PACK = buildLookups(EN_PACK);

const EXPRESSION_BY_EMOTION: Readonly<Record<Emotion, Expression>> = {
  neutral: "serene",
  joy: "bright",
  affection: "tender",
  sadness: "pensive",
  anger: "irritated",
  fear: "uneasy",
  surprise: "startled",
};

const GESTURE_BY_EMOTION: Readonly<Record<Emotion, Gesture>> = {
  neutral: "composed",
  joy: "soft_smile",
  affection: "hand_to_heart",
  sadness: "averted_gaze",
  anger: "crossed_arms",
  fear: "guarded",
  surprise: "double_take",
};

/**
 * Tokenizes the input as given. There's no whole-string normalization before matching, so
 * `start`/`end` always index into the exact original string, which `EvidenceExcerpt` needs to
 * highlight the real source span. (An earlier version normalized the full string with NFKC
 * first. NFKC can change string length, e.g. the ligature "ﬁ" expands to "fi", so those offsets
 * were wrong whenever such a character appeared. See analyze.test.ts "Unicode offset
 * correctness".)
 *
 * `token.value` is the literal original substring. `token.normalized` applies NFKC and
 * case folding per token, after the range is captured. Tokens come from the single-pass
 * scanner (`scan.ts`). Complete emoji sequences are single tokens, curated ASCII emoticons are
 * recognized, and tokens inside URLs, code, mentions, channels, paths, emails, or quoted-reply
 * lines carry `protected`.
 *
 * `tokenize` doesn't apply `ANALYSIS_INPUT_LIMIT`. Callers handling untrusted input of
 * unbounded size should go through `analyze`, which does.
 */
export function tokenize(input: string): readonly Token[] {
  return scanTokens(input, findProtectedSpans(input));
}

function rendering(emotion: Emotion, intensity: number): RenderingInstruction {
  return { emotion, expression: EXPRESSION_BY_EMOTION[emotion], gesture: GESTURE_BY_EMOTION[emotion], intensity };
}

function compatEmotion(decision: Decision): Emotion {
  return decision.kind === "expressed" ? decision.primary : "neutral";
}

/** Legacy points: integer units ÷ 100. Defined once. */
function toPoints(units: number): number {
  return units / 100;
}

function legacyScores(raw: RawScores): Record<Emotion, number> {
  const scores = Object.fromEntries(EMOTIONS.map((e) => [e, 0])) as Record<Emotion, number>;
  for (const l of SIGNALS) scores[l] = toPoints(raw[l]);
  return scores;
}

interface Core {
  readonly input: string;
  readonly tokens: readonly Token[];
  readonly protectedSpans: ReturnType<typeof findProtectedSpans>;
  readonly scoped: readonly AnchorScope[];
  readonly ledger: ReturnType<typeof buildLedger>;
  readonly excluded: Excluded;
  readonly blank: boolean;
  readonly decision: Decision;
  readonly confidence: Confidence;
  readonly intensity: number;
}

function countExcluded(scoped: readonly AnchorScope[]): Excluded {
  const ex: Excluded = { negated: 0, ambiguous: 0, attributed: 0, protected: 0, descriptive: 0 };
  for (const s of scoped) {
    if (s.status === "negated") ex.negated++;
    if (s.status !== "excluded") continue;
    if (s.reason.startsWith("protected:")) ex.protected++;
    else if (s.reason === "ambiguous_negation" || s.reason === "ironic") ex.ambiguous++;
    else if (s.reason === "quoted" || s.reason === "reported" || s.reason === "other_experiencer" || s.reason === "addressee") ex.attributed++;
    else ex.descriptive++;
  }
  return ex;
}

/** The shared pipeline. `keepEvents` is the only difference between compact and full mode. */
function run(input: string, keepEvents: boolean, ablation: Ablation = NO_ABLATION): Core | null {
  if (input.length > ANALYSIS_INPUT_LIMIT) return null;
  const protectedSpans = findProtectedSpans(input);
  const tokens = scanTokens(input, protectedSpans);
  const structure = segment(input, tokens, findQuotes(input, protectedSpans), PACK);
  const { scoped } = scopeAnchors(input, tokens, structure, PACK, protectedSpans, ablation);
  const ledger = buildLedger(scoped, tokens, structure, keepEvents);
  const excluded = countExcluded(scoped);
  const blank = input.trim().length === 0;
  const { decision, confidence, intensity } = decide(ledger.raw, ledger.anchors, excluded, blank);
  return { input, tokens, protectedSpans, scoped, ledger, excluded, blank, decision, confidence, intensity };
}

const LIMIT_DECISION: Decision = { kind: "abstained", reason: "input_limit" };

/**
 * Compact reading for message badges (directive §4). Same resolver as `analyze`. The ledger
 * events are discarded as they're applied.
 */
export function analyzeCompact(input: string): CompactResult {
  const core = run(input, false, NO_ABLATION);
  if (!core) return { identity: IDENTITY, decision: LIMIT_DECISION, emotion: "neutral", confidence: "low", intensity: 0, rendering: rendering("neutral", 0) };
  const emotion = compatEmotion(core.decision);
  const intensity = core.intensity / 100;
  return { identity: IDENTITY, decision: core.decision, emotion, confidence: core.confidence, intensity, rendering: rendering(emotion, intensity) };
}

interface AnchorSpan {
  readonly start: number;
  readonly end: number;
  readonly first: number;
}

function relatedFor(e: LedgerEvent, anchor: AnchorSpan): RelatedSpan[] {
  if (e.kind === "anchor") return [];
  return e.tokenIndex === anchor.first ? [] : [{ start: anchor.start, end: anchor.end, role: "anchor" }];
}

const RULE_BY_KIND: Readonly<Record<LedgerEvent["kind"], EmotionEvidence["rule"]>> = {
  anchor: "lexicon",
  intensifier: "intensifier",
  diminisher: "diminisher",
  negation: "negation",
  accent: "punctuation",
  contrast: "contrast",
  repetition: "repetition",
  clamp: "clamp",
  tense: "tense",
  emphasis: "emphasis",
};

function evidenceFrom(input: string, events: readonly LedgerEvent[], tokens: readonly Token[], scoped: readonly AnchorScope[]): EmotionEvidence[] {
  const anchorById = new Map<string, AnchorSpan>();
  for (const s of scoped) {
    if (s.status === "excluded") continue;
    const first = tokens[s.tokenIndex]!;
    const last = tokens[s.endToken - 1]!;
    anchorById.set(`${s.rule.ruleId}:${s.clause}:${first.start}:${last.end}`, { start: first.start, end: last.end, first: s.tokenIndex });
  }
  const ordinals = new Map<string, number>();
  return events.map((e) => {
    const first = tokens[e.tokenIndex]!;
    const last = tokens[(e.endTokenIndex ?? e.tokenIndex + 1) - 1]!;
    const t = { start: first.start, end: last.end };
    const anchor = anchorById.get(e.anchorId)!;
    const key = `${e.ruleId}:${e.clause}:${t.start}:${t.end}`;
    const ordinal = ordinals.get(key) ?? 0;
    ordinals.set(key, ordinal + 1);
    const related = relatedFor(e, anchor);
    return {
      token: input.slice(t.start, t.end),
      emotion: e.label,
      delta: toPoints(e.delta),
      rule: RULE_BY_KIND[e.kind],
      tokenIndex: e.tokenIndex,
      id: `${key}:${ordinal}`,
      ruleId: e.ruleId,
      span: { start: t.start, end: t.end },
      ...(related.length ? { related } : {}),
    };
  });
}

function exclusionsFrom(input: string, scoped: readonly AnchorScope[], tokens: readonly Token[]): EvidenceExclusion[] {
  const out: EvidenceExclusion[] = [];
  for (const s of scoped) {
    if (s.status !== "excluded") continue;
    const t = { start: tokens[s.tokenIndex]!.start, end: tokens[s.endToken - 1]!.end };
    out.push({
      ruleId: s.rule.ruleId,
      token: input.slice(t.start, t.end),
      tokenIndex: s.tokenIndex,
      span: { start: t.start, end: t.end },
      reason: s.reason,
      ...(s.related.length ? { related: s.related } : {}),
    });
  }
  return out;
}

function limitResult(): EmotionResult {
  return {
    engineVersion: TYPELEX_VERSION,
    emotion: "neutral",
    confidence: "low",
    scores: legacyScores({ joy: 0, affection: 0, sadness: 0, anger: 0, fear: 0, surprise: 0 }),
    rendering: rendering("neutral", 0),
    tokens: [],
    evidence: [],
    summary: summarize(LIMIT_DECISION, "low", {}),
    identity: IDENTITY,
    decision: LIMIT_DECISION,
    protectedSpans: [],
    exclusions: [],
    trace: { policy: DECISION_POLICY, events: [], anchors: [], blank: false, excluded: { negated: 0, ambiguous: 0, attributed: 0, protected: 0, descriptive: 0 } },
  };
}

/** Full result: the compatibility fields, plus decision, exclusions, and the replayable trace. */
/**
 * Keeps at most MAX_EVIDENCE_LINES evidence lines (§7). Lines are kept by anchor, in this
 * order: the decision's own labels first (primary, then the other candidates), then by
 * absolute contribution, then by position. A kept anchor keeps all of its lines, so every
 * shown anchor stays fully explained. The omitted lines are summarized per label, so evidence
 * plus omitted still reconciles exactly to the scores.
 */
function boundEvidence(evidence: EmotionEvidence[], events: readonly LedgerEvent[], decision: Decision): { evidence: EmotionEvidence[]; omitted?: EmotionResult["omitted"] } {
  if (evidence.length <= MAX_EVIDENCE_LINES) return { evidence };
  const asserted: Signal[] = decision.kind === "expressed" ? [decision.primary, ...decision.secondary] : decision.kind === "mixed" ? [...decision.candidates] : [];
  const groups = new Map<string, number[]>();
  events.forEach((e, i) => groups.set(e.anchorId, [...(groups.get(e.anchorId) ?? []), i]));
  const ranked = [...groups.entries()].map(([id, idx]) => {
    const label = events[idx[0]!]!.label;
    const total = idx.reduce((a, i) => a + events[i]!.delta, 0);
    const rank = asserted.indexOf(label);
    return { id, idx, rank: rank === -1 ? asserted.length : rank, weight: Math.abs(total), first: idx[0]! };
  });
  ranked.sort((a, b) => a.rank - b.rank || b.weight - a.weight || a.first - b.first);
  const keep = new Set<number>();
  for (const g of ranked) {
    if (keep.size + g.idx.length > MAX_EVIDENCE_LINES) {
      if (keep.size === 0) g.idx.slice(0, MAX_EVIDENCE_LINES).forEach((i) => keep.add(i));
      break;
    }
    g.idx.forEach((i) => keep.add(i));
  }
  const units: Partial<Record<Signal, number>> = {};
  let count = 0;
  events.forEach((e, i) => {
    if (keep.has(i)) return;
    count++;
    units[e.label] = (units[e.label] ?? 0) + e.delta;
  });
  const byLabel: Partial<Record<Signal, number>> = {};
  for (const l of SIGNALS) if (units[l] !== undefined) byLabel[l] = toPoints(units[l]!);
  return { evidence: evidence.filter((_, i) => keep.has(i)), omitted: { count, byLabel } };
}

export function analyze(input: string): EmotionResult {
  return analyzeWith(input, NO_ABLATION);
}

/**
 * @internal Evaluation only: the same pipeline with mechanisms switched off (directive §8
 * ablations). Results carry `decisionPolicy` suffixed with the ablation, so they can never be
 * mistaken for shipped readings.
 */
export function analyzeExperiment(input: string, ablation: Partial<Ablation>): EmotionResult {
  const a: Ablation = { ...NO_ABLATION, ...ablation };
  const r = analyzeWith(input, a);
  const off = (Object.keys(a) as (keyof Ablation)[]).filter((k) => !a[k]);
  return off.length ? { ...r, identity: { ...r.identity!, decisionPolicy: `${DECISION_POLICY}-ablate:${off.join("+")}` } } : r;
}

function analyzeWith(input: string, ablation: Ablation): EmotionResult {
  const core = run(input, true, ablation);
  if (!core) return limitResult();
  const { tokens, scoped, ledger, decision, confidence } = core;
  const events = ledger.events!;
  const bounded = boundEvidence(evidenceFrom(input, events, tokens, scoped), events, decision);
  const evidence = bounded.evidence;
  const exclusions = exclusionsFrom(input, scoped, tokens);
  const emotion = compatEmotion(decision);
  const intensity = core.intensity / 100;

  // What the summary points at: the strongest eligible anchor of the primary, the negation, or
  // the first exclusion that explains the abstention.
  const primary = decision.kind === "expressed" ? decision.primary : undefined;
  const lead = primary
    ? ledger.anchors.filter((a) => a.label === primary && a.status === "eligible").sort((a, b) => b.intensity - a.intensity || b.base - a.base)[0]
    : undefined;
  const negated = ledger.anchors.find((a) => a.status === "negated");
  const negation = negated ? events.find((e) => e.kind === "negation" && e.anchorId === negated.id) : undefined;
  const reasonFamily =
    decision.kind === "abstained" && decision.reason === "ambiguous"
      ? (x: EvidenceExclusion) => x.reason === "ambiguous_negation"
      : decision.kind === "abstained" && decision.reason === "quoted_or_reported"
        ? (x: EvidenceExclusion) => ["quoted", "reported", "other_experiencer", "addressee"].includes(x.reason)
        : (x: EvidenceExclusion) => !x.reason.startsWith("protected:");
  const text = (a: { tokenIndex: number; endTokenIndex: number }) => input.slice(tokens[a.tokenIndex]!.start, tokens[a.endTokenIndex - 1]!.end);
  const decisive = {
    anchor: lead ? text(lead) : negated ? text(negated) : undefined,
    negator: negation ? tokens[negation.tokenIndex]!.value : undefined,
    excluded: exclusions.find(reasonFamily),
  };

  const trace: Trace = { policy: DECISION_POLICY, events, anchors: ledger.anchors, blank: core.blank, excluded: core.excluded };
  return {
    engineVersion: TYPELEX_VERSION,
    emotion,
    confidence,
    scores: legacyScores(ledger.raw),
    rendering: rendering(emotion, intensity),
    tokens,
    evidence,
    summary: summarize(decision, confidence, decisive),
    identity: IDENTITY,
    decision,
    protectedSpans: core.protectedSpans,
    exclusions,
    trace,
    ...(bounded.omitted ? { omitted: bounded.omitted } : {}),
  };
}

/** Projects a full result onto the compact shape. A test asserts it equals `analyzeCompact`. */
export function toCompact(result: EmotionResult): CompactResult {
  return {
    identity: result.identity!,
    decision: result.decision!,
    emotion: result.emotion,
    confidence: result.confidence,
    intensity: result.rendering.intensity,
    rendering: result.rendering,
  };
}

export { describeDecision };
