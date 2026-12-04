/**
 * Integer reducer, replayable ledger, and decision (directive §5.4).
 *
 * One function, `buildLedger`, turns scoped anchors into ledger events in a fixed order. One
 * function, `reduce`, applies events to a fixed seven-label vector. One function, `decide`,
 * turns that vector plus the anchor records into a typed decision, support band, and intensity.
 * Compact and full modes share all three; full mode just keeps the event list. `replay` rebuilds
 * the result from a full trace without scanning the text again.
 */
import {
  ACCENT_INTENSITY,
  ACCENT_SUPPORT,
  CONTRAST_FOCUS,
  DECISION_POLICY,
  EMPHASIS_INTENSITY,
  DIMINISHER_AFFECTS_SUPPORT,
  HIGH_BAND_MARGIN,
  MIN_ANCHOR_QUALITY,
  MIN_PRIMARY_SUPPORT,
  MIXED_MARGIN,
  PAST_SUPPORT_FACTOR,
  REPETITION_FACTORS,
  roundUnits,
  SCORE_CLAMP,
  STYLE_CAP_PER_ANCHOR,
  STYLE_CAP_PER_CLAUSE,
} from "./policy";
import type { AnchorScope, Structure } from "./scope";
import { SIGNALS, type AbstentionReason, type AnchorRecord, type Confidence, type Decision, type LedgerEvent, type Signal, type Token, type Trace } from "./types";

export type RawScores = Record<Signal, number>;

export function emptyRaw(): RawScores {
  return { joy: 0, affection: 0, sadness: 0, anger: 0, fear: 0, surprise: 0 };
}

export function anchorId(ruleId: string, clause: number, first: Token, last: Token): string {
  return `${ruleId}:${clause}:${first.start}:${last.end}`;
}

const rec = (s: AnchorScope) => ({ tokenIndex: s.tokenIndex, endTokenIndex: s.endToken, clause: s.clause });

export interface Ledger {
  readonly raw: RawScores;
  readonly anchors: AnchorRecord[];
  /** Full mode only. */
  readonly events: LedgerEvent[] | null;
}

/**
 * Builds the ledger. Per anchor, in token order:
 *   anchor(+base) → [negation(−base)]
 *                 | [repetition(−)]
 *                 | [tense(−) → intensifier(+) | diminisher(0) → emphasis(0) → accent(+) → contrast(+)]
 * Then one clamp event per label whose total left [0, 1000].
 */
export function buildLedger(scoped: readonly AnchorScope[], tokens: readonly Token[], structure: Structure, keepEvents: boolean): Ledger {
  const raw = emptyRaw();
  const events: LedgerEvent[] | null = keepEvents ? [] : null;
  const anchors: AnchorRecord[] = [];
  const emit = (e: LedgerEvent) => {
    raw[e.label] += e.delta;
    events?.push(e);
  };

  const repeats = new Map<string, number>(); // clause:ruleId -> count so far
  const clauseStyle = new Map<number, number>();
  const contrastDone = new Set<number>();
  const firstClauseWithAnchor = scoped.find((s) => s.status !== "excluded")?.clause;

  for (const s of scoped) {
    if (s.status === "excluded") continue;
    const t = tokens[s.tokenIndex]!;
    const id = anchorId(s.rule.ruleId, s.clause, t, tokens[s.endToken - 1]!);
    const label = s.rule.signal;
    const base = s.rule.strength;
    const common = { label, anchorId: id, clause: s.clause } as const;
    const where = { tokenIndex: s.tokenIndex, endTokenIndex: s.endToken };

    emit({ ...common, kind: "anchor", delta: base, ruleId: s.rule.ruleId, ...where });

    if (s.status === "negated") {
      const negator = tokens[s.negator]!;
      emit({ ...common, kind: "negation", delta: -base, ruleId: `neg:${negator.normalized}`, tokenIndex: s.negator });
      anchors.push({ id, ruleId: s.rule.ruleId, label, ...rec(s), base, status: "negated", attribution: s.attribution, intensity: 0 });
      continue;
    }

    const repKey = `${s.clause}:${s.rule.ruleId}`;
    const nth = repeats.get(repKey) ?? 0;
    repeats.set(repKey, nth + 1);
    const factor = REPETITION_FACTORS[Math.min(nth, REPETITION_FACTORS.length - 1)]!;
    if (factor < 100) {
      emit({ ...common, kind: "repetition", delta: -roundUnits((base * (100 - factor)) / 100), ruleId: "core.repetition", ...where });
      // A repeat carries no modifiers or emphasis of its own (§5.4.2: one full + one half).
      anchors.push({ id, ruleId: s.rule.ruleId, label, ...rec(s), base, status: "eligible", attribution: s.attribution, intensity: 0 });
      continue;
    }

    let intensity = s.rule.intensity;
    if (s.past) {
      emit({ ...common, kind: "tense", delta: -(base - roundUnits((base * PAST_SUPPORT_FACTOR) / 100)), ruleId: "core.tense.past", tokenIndex: s.past.tokenIndex });
    }
    if (s.degree) {
      const f = s.degree.rule.factor;
      const supportDelta = s.degree.rule.kind === "intensifier" || DIMINISHER_AFFECTS_SUPPORT ? roundUnits((base * f) / 100) - base : 0;
      emit({ ...common, kind: s.degree.rule.kind, delta: supportDelta, ruleId: s.degree.rule.ruleId, tokenIndex: s.degree.tokenIndex });
      intensity = roundUnits((intensity * f) / 100);
    }
    if (s.emphasis) {
      emit({ ...common, kind: "emphasis", delta: 0, ruleId: `core.style.${s.emphasis.kind}`, tokenIndex: s.emphasis.tokenIndex });
      intensity += EMPHASIS_INTENSITY;
    }
    if (s.accent) {
      const used = clauseStyle.get(s.clause) ?? 0;
      const delta = Math.max(0, Math.min(ACCENT_SUPPORT, STYLE_CAP_PER_ANCHOR, STYLE_CAP_PER_CLAUSE - used));
      clauseStyle.set(s.clause, used + delta);
      emit({ ...common, kind: "accent", delta, ruleId: "core.style.exclamation", tokenIndex: s.accent.tokenIndex });
      intensity += ACCENT_INTENSITY[Math.min(s.accent.count, ACCENT_INTENSITY.length) - 1]!;
    }
    const cl = structure.clauses[s.clause]!;
    if (cl.contrastToken !== undefined && !contrastDone.has(s.clause) && firstClauseWithAnchor !== undefined && firstClauseWithAnchor < s.clause) {
      contrastDone.add(s.clause);
      emit({ ...common, kind: "contrast", delta: CONTRAST_FOCUS, ruleId: "core.discourse.contrast", tokenIndex: cl.contrastToken });
    }
    anchors.push({ id, ruleId: s.rule.ruleId, label, ...rec(s), base, status: "eligible", attribution: s.attribution, intensity: Math.min(100, Math.max(0, intensity)), ...(s.past ? { past: true as const } : {}) });
  }

  for (const label of SIGNALS) {
    const clamped = Math.min(SCORE_CLAMP[1], Math.max(SCORE_CLAMP[0], raw[label]));
    if (clamped !== raw[label]) {
      const last = [...anchors].reverse().find((a) => a.label === label)!;
      emit({ kind: "clamp", label, delta: clamped - raw[label], ruleId: "core.clamp", anchorId: last.id, tokenIndex: last.tokenIndex, clause: last.clause });
    }
  }
  return { raw, anchors, events };
}

export function reduce(events: readonly LedgerEvent[]): RawScores {
  const raw = emptyRaw();
  for (const e of events) raw[e.label] += e.delta;
  return raw;
}

export interface Excluded {
  negated: number;
  ambiguous: number;
  attributed: number;
  protected: number;
  descriptive: number;
}

export interface Resolution {
  readonly decision: Decision;
  readonly confidence: Confidence;
  /** 0–100 integer. */
  readonly intensity: number;
}

/**
 * Candidates are labels with raw ≥ MIN_PRIMARY_SUPPORT that also have an eligible anchor of base
 * ≥ MIN_ANCHOR_QUALITY. Two candidates within MIXED_MARGIN give `mixed`. Fixed label order
 * breaks ties only for *display* order. It never picks a winner.
 */
export function decide(raw: RawScores, anchors: readonly AnchorRecord[], excluded: Excluded, blank = false): Resolution {
  if (blank) return { decision: { kind: "abstained", reason: "empty" }, confidence: "low", intensity: 0 };
  const quality = (label: Signal) => anchors.filter((a) => a.label === label && a.status === "eligible" && a.base >= MIN_ANCHOR_QUALITY);
  const candidates = SIGNALS.filter((l) => raw[l] >= MIN_PRIMARY_SUPPORT && quality(l).length > 0).sort((a, b) => raw[b] - raw[a] || SIGNALS.indexOf(a) - SIGNALS.indexOf(b));

  if (candidates.length === 0) return { decision: { kind: "abstained", reason: abstentionReason(anchors, excluded) }, confidence: "low", intensity: 0 };

  const top = candidates[0]!;
  const close = candidates.filter((l) => raw[top] - raw[l] < MIXED_MARGIN);
  if (close.length >= 2) return { decision: { kind: "mixed", candidates: close }, confidence: "low", intensity: 0 };

  const runnerUp = candidates[1];
  const margin = runnerUp === undefined ? Infinity : raw[top] - raw[runnerUp];
  const q = quality(top);
  const present = q.filter((a) => !a.past);
  const strongAnchor = present.some((a) => a.base >= 300 && a.attribution === "self");
  // Weak cues (base < MIN_ANCHOR_QUALITY, e.g. 🎉) may corroborate a present quality anchor, never assert.
  const supporting = anchors.filter((a) => a.label === top && a.status === "eligible" && !a.past);
  const corroborated = present.length >= 1 && new Set(supporting.map((a) => a.ruleId)).size >= 2;
  const confidence: Confidence = (strongAnchor || corroborated) && margin >= HIGH_BAND_MARGIN ? "high" : "medium";
  const intensity = Math.max(0, ...anchors.filter((a) => a.label === top && a.status === "eligible").map((a) => a.intensity));
  return { decision: { kind: "expressed", primary: top, secondary: candidates.slice(1) }, confidence, intensity };
}

function abstentionReason(anchors: readonly AnchorRecord[], ex: Excluded): AbstentionReason {
  if (anchors.some((a) => a.status === "negated") && !anchors.some((a) => a.status === "eligible")) return "negated";
  if (ex.ambiguous > 0) return "ambiguous";
  if (ex.attributed > 0 && !anchors.some((a) => a.status === "eligible")) return "quoted_or_reported";
  if (ex.protected > 0 && anchors.length === 0 && ex.descriptive === 0) return "protected_content";
  if (anchors.some((a) => a.status === "eligible")) return "weak";
  return "ordinary";
}

/** Rebuilds scores and the decision from a full trace alone, without scanning (§5.4). */
export function replay(trace: Trace): { raw: RawScores } & Resolution {
  if (trace.policy !== DECISION_POLICY) throw new Error(`trace policy ${trace.policy} ≠ engine policy ${DECISION_POLICY}`);
  const raw = reduce(trace.events);
  return { raw, ...decide(raw, trace.anchors, trace.excluded, trace.blank) };
}
