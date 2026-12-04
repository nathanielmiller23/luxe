import type { Signal } from "./types";

/**
 * Decision policy `v1/1`: every tunable constant in one place (directive §5.4).
 *
 * FROZEN for blind evaluation (Slice 3). These are still the directive's STARTING parameters:
 * no human-annotated calibration data exists yet, so nothing here has been tuned. They're
 * frozen as-is so a first blind evaluation measures exactly this configuration.
 * `test/policy-freeze.test.ts` fails if any constant changes without a new `DECISION_POLICY`
 * and fingerprint. Tuning on calibration data, when it exists, produces `v1/2`.
 */
export const DECISION_POLICY = "v1/1";

/** A label needs this much raw support to be a candidate. */
export const MIN_PRIMARY_SUPPORT = 150;
/**
 * A label also needs at least one eligible anchor of at least this base class. A weak
 * (100) cue plus styling can't qualify, whatever the final score (§5.4.4).
 */
export const MIN_ANCHOR_QUALITY = 200;
/** Two candidates closer than this give `mixed` instead of a dominant label. */
export const MIXED_MARGIN = 75;
/** A primary this far ahead of the runner-up (or alone) can reach the high support band. */
export const HIGH_BAND_MARGIN = 150;

/** Per-label raw support is clamped into this range, and the clamp is a ledger event. */
export const SCORE_CLAMP: readonly [number, number] = [0, 1000];

/** Degree modifiers: the nearest one within this many word tokens before the anchor. */
export const DEGREE_WINDOW = 2;
/** Negation: up to this many intervening word tokens between negator and anchor (§5.3). */
export const NEGATION_WINDOW = 4;
/**
 * Upper bound on tokens any local scan examines (negation forward, degree backward, accent
 * forward). It keeps every per-anchor scan O(1), so analysis is O(n) in input length.
 */
export const SCAN_TOKEN_CAP = 16;

/** Exclamation accent on support, at most one per anchor. */
export const ACCENT_SUPPORT = 25;
/** Exclamation intensity increments by run length 1, 2, 3+ (§5.4.6). */
export const ACCENT_INTENSITY = [5, 10, 15] as const;
/** Style caps (§5.4.2). The accent is the only style rule so far, so these are never hit. */
export const STYLE_CAP_PER_ANCHOR = 50;
export const STYLE_CAP_PER_CLAUSE = 75;

/** Prominence added to the first eligible anchor of a contrast clause ("…, but I’m happy"). */
export const CONTRAST_FOCUS = 25;

/**
 * Repetition of the same rule within one clause: the first instance counts in full, the second
 * at half, and later ones at zero. Each reduction is a recorded compensating event.
 */
export const REPETITION_FACTORS = [100, 50, 0] as const;

/**
 * DECISION (accepted by the repository owner, 2026-11-30, PR #16): diminishers scale
 * INTENSITY but not SUPPORT. This is a deliberate deviation from §5.4.2's literal ×0.7.
 *
 * §5.4.2 lists a diminisher factor of 70 for support. That would put "I’m slightly happy" at
 * 200 × 0.7 = 140, below MIN_PRIMARY_SUPPORT, so it would abstain. But §8's minimal pair
 * requires "slightly happy" to stay joy, with lower intensity. §1 also separates support (how
 * defensible the reading is) from intensity (how emphatic the expression is). "Slightly"
 * lowers emphasis, not defensibility. Intensifiers still add support, which §5.4's worked
 * trace requires ("so" adds 50).
 */
export const DIMINISHER_AFFECTS_SUPPORT = false;

/** A past-tense self-report keeps this percentage of its support ("I was angry", §5.3 time). */
export const PAST_SUPPORT_FACTOR = 50;

/** Caps or elongation on an eligible cue or its modifier: intensity only, never support. */
export const EMPHASIS_INTENSITY = 5;

/**
 * An explicit irony marker ("/s") excludes these labels' cues in the same message (§5.3
 * incongruity). It never inverts them into another label.
 */
export const IRONIC_SIGNALS: readonly Signal[] = ["joy", "affection"];

/** Display bound for `evidence` lines (§7: 64 visible records with explicit omitted counts). */
export const MAX_EVIDENCE_LINES = 64;

/** Rounds half away from zero, for non-negative integer arithmetic. Defined once. */
export function roundUnits(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}
