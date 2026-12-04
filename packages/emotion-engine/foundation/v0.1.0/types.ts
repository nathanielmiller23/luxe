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

export interface Token {
  readonly index: number;
  readonly value: string;
  readonly normalized: string;
  readonly kind: "word" | "emoji" | "punctuation";
  /** Character offset of the first character of this token in the NFKC-normalized input. */
  readonly start: number;
  /** Character offset one past the last character of this token (exclusive), matching `String.slice`. */
  readonly end: number;
}

export interface EmotionEvidence {
  readonly token: string;
  readonly emotion: Emotion;
  readonly delta: number;
  readonly rule: "lexicon" | "intensifier" | "diminisher" | "negation" | "punctuation";
  /**
   * Index into the `tokens` array of the `EmotionResult` this evidence was derived from, for
   * mapping evidence back to its exact source span. `undefined` when the evidence has no single
   * source token (for example the synthetic exclamation-run intensity bump) — callers must not
   * guess a span in that case.
   */
  readonly tokenIndex?: number;
}

export interface RenderingInstruction {
  readonly emotion: Emotion;
  readonly expression: Expression;
  readonly gesture: Gesture;
  readonly intensity: number;
}

export interface EmotionResult {
  readonly engineVersion: string;
  readonly emotion: Emotion;
  readonly confidence: Confidence;
  readonly scores: Readonly<Record<Emotion, number>>;
  readonly rendering: RenderingInstruction;
  readonly tokens: readonly Token[];
  readonly evidence: readonly EmotionEvidence[];
  readonly summary: string;
}
