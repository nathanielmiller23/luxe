export const EMOTIONS = [
  "neutral",
  "joy",
  "affection",
  "sadness",
  "anger",
  "fear",
  "surprise",
] as const;

export type Emotion = (typeof EMOTIONS)[number];

/** The six scored, non-neutral categories, in fixed display order. */
export type Signal = Exclude<Emotion, "neutral">;
export const SIGNALS: readonly Signal[] = ["joy", "affection", "sadness", "anger", "fear", "surprise"];

/**
 * Historically called "confidence". It's a **support band**: how well the engine can defend its
 * reading. It is not a probability, and product copy must not present it as a percentage.
 * Copy: high → "strong evidence", medium → "moderate evidence", low → "limited evidence".
 */
export type Confidence = "low" | "medium" | "high";

export type Expression =
  | "serene"
  | "bright"
  | "tender"
  | "pensive"
  | "irritated"
  | "uneasy"
  | "startled";

export type Gesture =
  | "composed"
  | "soft_smile"
  | "hand_to_heart"
  | "averted_gaze"
  | "crossed_arms"
  | "guarded"
  | "double_take";

/** A half-open UTF-16 range `[start, end)` into the exact original input string. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** Text whose contents must never act as affect evidence (directive §5.1.3). */
export type ProtectedKind = "url" | "email" | "code" | "mention" | "channel" | "path" | "quoted_reply";

export interface ProtectedSpan extends Span {
  readonly kind: ProtectedKind;
}

/** A source range connected to an evidence item or exclusion, labeled with its role. */
export interface RelatedSpan extends Span {
  readonly role: "anchor" | "modifier" | "negator" | "accent" | "contrast" | "quote" | "subject" | "condition" | "mask" | "marker" | "tense";
}

export interface Token {
  readonly index: number;
  /** The exact original substring: `input.slice(start, end) === value`. */
  readonly value: string;
  /** Per-token NFKC + `en-US` lowercase + apostrophe canonicalization (see `normalizeToken`). */
  readonly normalized: string;
  /**
   * `emoji` is one complete UTS #51 sequence (ZWJ, modifiers, flags, keycaps), as one opaque
   * token. `emoticon` (added in 0.2.0) is a curated ASCII form such as `:)`.
   */
  readonly kind: "word" | "emoji" | "emoticon" | "punctuation";
  /**
   * UTF-16 code-unit offset of this token's first unit in the **original, unnormalized** input
   * string. `input.slice(start, end)` is exactly `value`. Normalization happens per token,
   * after the range is captured (see `tokenize`), so it never shifts offsets.
   */
  readonly start: number;
  /** Exclusive UTF-16 end offset in the original input, matching `String.prototype.slice`. */
  readonly end: number;
  /** Present when the token lies inside a protected span (added in 0.2.0). */
  readonly protected?: ProtectedKind;
}

/**
 * One reader-facing line of the trace, derived 1:1 from a ledger event (0.3.0+). Deltas are in
 * legacy *points*: ledger integer units ÷ 100. The deltas for a label always sum exactly to
 * `scores[label]`.
 */
export interface EmotionEvidence {
  /**
   * Source text this line points at: the anchor, modifier, negator, "!", or contrast word. For
   * a phrase anchor (0.4.0) it's the whole phrase ("over the moon"), exactly `span`'s text.
   */
  readonly token: string;
  readonly emotion: Emotion;
  readonly delta: number;
  readonly rule: "lexicon" | "intensifier" | "diminisher" | "negation" | "punctuation" | "contrast" | "repetition" | "clamp" | "tense" | "emphasis";
  /**
   * Index into `tokens` for the token this line points at. Since 0.3.0 every line has one,
   * including the exclamation accent, which now points at its own "!" token. For a phrase
   * anchor it's the phrase's FIRST token; use `span` for the whole range.
   */
  readonly tokenIndex?: number;
  /** Stable ID: `<ruleId>:<clause>:<start>:<end>:<ordinal>` (added in 0.2.0). */
  readonly id?: string;
  /** The rule-pack entry or core rule that produced this line (added in 0.2.0). */
  readonly ruleId?: string;
  /**
   * Original range of `token` (added in 0.2.0). It starts at `tokenIndex`'s token. For a single
   * token it's that token's range; for a phrase it runs to the phrase's last token.
   */
  readonly span?: Span;
  /** Other source ranges this line relates to, e.g. a negation's suppressed anchor (added in 0.3.0). */
  readonly related?: readonly RelatedSpan[];
}

export type ExclusionReason =
  | `protected:${ProtectedKind}`
  | "quoted"
  | "reported"
  | "other_experiencer"
  | "addressee"
  | "hypothetical"
  | "not_self_attributed"
  | "ambiguous_negation"
  /** Inside a curated conventional phrase, e.g. "would love" in "Would love an ETA" (0.4.0). */
  | "conventional"
  /** A positive cue in a message with an explicit irony marker such as "/s" (0.4.0). */
  | "ironic"
  /** A conditional cue whose condition wasn't met, e.g. a "Yes" with no "!" or no other cue (0.4.0-dev.2). */
  | "uncorroborated"
  /** In a yes/no question ("is it scary?"), which asks rather than expresses (0.4.0-dev.4). */
  | "question"
  /** Swearing next to a cue for another feeling, read as emphasis (0.4.0-dev.4). */
  | "emphasis";

/** A lexicon match that contributed nothing, with the reason (directive R3). Never a vote. */
export interface EvidenceExclusion {
  readonly ruleId: string;
  readonly token: string;
  readonly tokenIndex: number;
  readonly span: Span;
  readonly reason: ExclusionReason;
  /** The quotation, subject, condition, or negators that caused the exclusion (added in 0.3.0). */
  readonly related?: readonly RelatedSpan[];
}

export type AbstentionReason =
  | "ordinary"
  | "weak"
  | "negated"
  | "ambiguous"
  | "quoted_or_reported"
  | "protected_content"
  | "unsupported_locale"
  | "input_limit"
  | "empty";

export type Decision =
  | { readonly kind: "expressed"; readonly primary: Signal; readonly secondary: readonly Signal[] }
  | { readonly kind: "mixed"; readonly candidates: readonly Signal[] }
  | { readonly kind: "abstained"; readonly reason: AbstentionReason };

/** The versioned inputs that, with the text, fully determine a result (directive R2, §4). */
export interface ResultIdentity {
  readonly engineVersion: string;
  readonly pack: { readonly id: string; readonly digest: string };
  readonly localeProfile: string;
  readonly decisionPolicy: string;
}

export interface RenderingInstruction {
  readonly emotion: Emotion;
  readonly expression: Expression;
  readonly gesture: Gesture;
  readonly intensity: number;
}

// --- Ledger and trace (0.3.0+) ---------------------------------------------------------------

export type LedgerKind = "anchor" | "intensifier" | "diminisher" | "negation" | "accent" | "contrast" | "repetition" | "clamp" | "tense" | "emphasis";

/** One integer change to one label's raw support. The full trace is the ordered list of these. */
export interface LedgerEvent {
  readonly kind: LedgerKind;
  readonly label: Signal;
  /** Signed integer support units. */
  readonly delta: number;
  readonly ruleId: string;
  /** The anchor this event belongs to (its `AnchorRecord.id`). */
  readonly anchorId: string;
  /** The token the event points at (the anchor, modifier, negator, "!", or contrast word). */
  readonly tokenIndex: number;
  /** For an anchor phrase: exclusive end token, so the event covers the whole phrase (0.4.0). */
  readonly endTokenIndex?: number;
  readonly clause: number;
}

export type Attribution = "self" | "interjection" | "deictic";

/** A lexicon anchor that reached the reducer (eligible, or suppressed by negation). */
export interface AnchorRecord {
  readonly id: string;
  readonly ruleId: string;
  readonly label: Signal;
  readonly tokenIndex: number;
  /** Exclusive end token; greater than `tokenIndex + 1` for phrases (0.4.0). */
  readonly endTokenIndex: number;
  readonly clause: number;
  /** Pack support class: 100 weak, 200 ordinary, 300 explicit. */
  readonly base: number;
  readonly status: "eligible" | "negated";
  readonly attribution: Attribution;
  /** 0–100 expression intensity this anchor alone carries (base × degree + emphasis). */
  readonly intensity: number;
  /** A past-tense self-report (0.4.0): reduced support, and never enough for the high band. */
  readonly past?: true;
}

/** Everything `replay` needs to rebuild scores and the decision, without the scanner. */
export interface Trace {
  readonly policy: string;
  readonly events: readonly LedgerEvent[];
  readonly anchors: readonly AnchorRecord[];
  /** True when the input was empty or whitespace only (gives the `empty` abstention). */
  readonly blank: boolean;
  /** Abstention context: how many anchors were excluded, by reason family. */
  readonly excluded: { readonly negated: number; readonly ambiguous: number; readonly attributed: number; readonly protected: number; readonly descriptive: number };
}

export interface EmotionResult {
  readonly engineVersion: string;
  /** Compatibility label: the primary for `expressed`, `neutral` for `mixed` and `abstained`. */
  readonly emotion: Emotion;
  /** Support band (see `Confidence`). */
  readonly confidence: Confidence;
  /** Legacy points: integer support units ÷ 100. Always exactly seven finite entries. */
  readonly scores: Readonly<Record<Emotion, number>>;
  readonly rendering: RenderingInstruction;
  readonly tokens: readonly Token[];
  readonly evidence: readonly EmotionEvidence[];
  readonly summary: string;
  /** Added in 0.2.0. */
  readonly identity?: ResultIdentity;
  /** Added in 0.2.0; produced by the V1 resolver since 0.3.0. */
  readonly decision?: Decision;
  /** Added in 0.2.0. Sorted and never overlapping, over the original text. */
  readonly protectedSpans?: readonly ProtectedSpan[];
  /** Added in 0.2.0. */
  readonly exclusions?: readonly EvidenceExclusion[];
  /** Added in 0.3.0. Full results only. */
  readonly trace?: Trace;
  /**
   * Added in 0.4.0. When the trace has more lines than the display bound, `evidence` keeps the
   * most important lines and this says what was left out. For every label, the sum of
   * `evidence` deltas plus `omitted.byLabel` equals `scores` exactly. `trace.events` is never
   * truncated.
   */
  readonly omitted?: { readonly count: number; readonly byLabel: Readonly<Partial<Record<Signal, number>>> };
}

/**
 * The minimal reading for message badges (directive §4). Produced by the same resolver as the
 * full result, with the trace discarded. A full result's fields project exactly onto this.
 */
export interface CompactResult {
  readonly identity: ResultIdentity;
  readonly decision: Decision;
  readonly emotion: Emotion;
  readonly confidence: Confidence;
  /** 0–1, equal to `rendering.intensity`. */
  readonly intensity: number;
  readonly rendering: RenderingInstruction;
}
