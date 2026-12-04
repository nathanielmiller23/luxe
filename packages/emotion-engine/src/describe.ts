/**
 * The single formatter for reader-facing text (directive §4: "deterministic reason codes and
 * a single formatter"). The UI shows these strings. It never composes its own.
 *
 * Language rules (§22.2): describe the text, never the person. Say "textual cues", "withheld",
 * "no clear signal". Never write "this person is angry".
 */
import type { AbstentionReason, Confidence, Decision, EmotionEvidence, EvidenceExclusion, ExclusionReason, Signal } from "./types";

const LABEL: Readonly<Record<Signal, string>> = {
  joy: "Joy",
  affection: "Affection",
  sadness: "Sadness",
  anger: "Anger",
  fear: "Fear",
  surprise: "Surprise",
};

const WITHHELD: Readonly<Record<AbstentionReason, string>> = {
  ordinary: "No clear signal",
  weak: "Withheld · limited evidence",
  negated: "Withheld · negated",
  ambiguous: "Withheld · ambiguous",
  quoted_or_reported: "Withheld · another speaker",
  protected_content: "Withheld · code or links only",
  unsupported_locale: "Withheld · unsupported language",
  input_limit: "Not analyzed · too long",
  empty: "Nothing to analyze",
};

function list(labels: readonly Signal[]): string {
  const words = labels.map((l) => l.toLowerCase());
  return words.length <= 2 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Short label for badges, Glance, and the inspector heading. */
export function describeDecision(decision: Decision | undefined): string {
  if (!decision) return "No clear signal";
  switch (decision.kind) {
    case "expressed":
      return LABEL[decision.primary];
    case "mixed":
      return `Mixed cues · ${list(decision.candidates)}`;
    case "abstained":
      return WITHHELD[decision.reason];
  }
}

/** Support-band copy. Never a percentage (§4 "Rendering"). */
export function describeSupport(confidence: Confidence): string {
  return confidence === "high" ? "Strong evidence" : confidence === "medium" ? "Moderate evidence" : "Limited evidence";
}

const EXCLUSION: Readonly<Record<Exclude<ExclusionReason, `protected:${string}`>, string>> = {
  quoted: "is inside a quotation, so it belongs to the quoted speaker",
  reported: "is reported speech, not the author's own statement",
  other_experiencer: "describes someone else",
  addressee: "is about the person being addressed",
  hypothetical: "is in a hypothetical clause",
  not_self_attributed: "describes something rather than expressing the author's own feeling",
  ambiguous_negation: "has more than one negation in scope, so its reading is ambiguous",
  conventional: "is part of a conventional phrase, not an expressed feeling",
  ironic: "is marked as ironic (“/s”), so its literal reading is withheld",
  emphasis: "is emphasis for another feeling in the message, not anger of its own",
  question: "is in a yes/no question, which asks rather than expresses",
  uncorroborated: "reads as an ordinary acknowledgement here: it counts only when followed by “!” and backed by another cue for the same feeling",
};

export function describeExclusion(x: EvidenceExclusion): string {
  const why = x.reason.startsWith("protected:") ? `is inside ${x.reason.slice("protected:".length).replace("_", " ")} text` : EXCLUSION[x.reason as keyof typeof EXCLUSION];
  return `“${x.token}” ${why}, and contributes nothing.`;
}

const fmt = (points: number) => `${points >= 0 ? "+" : "−"}${Math.abs(points).toFixed(2)}`;

/** One trace line in words, for the inspector. */
export function describeEvidence(e: EmotionEvidence, anchorText?: string): string {
  const target = anchorText ? `“${anchorText}”` : "the cue";
  switch (e.rule) {
    case "lexicon":
      return `“${e.token}” is a ${e.emotion} cue (${fmt(e.delta)} ${e.emotion}).`;
    case "negation":
      return `“${e.token}” negates ${target}, removing its ${e.emotion} support (${fmt(e.delta)}).`;
    case "intensifier":
      return `“${e.token}” intensifies ${target} (${fmt(e.delta)} ${e.emotion}).`;
    case "diminisher":
      return `“${e.token}” softens ${target}: lower intensity, unchanged support.`;
    case "punctuation":
      return `“${e.token}” emphasizes ${target} in the same clause (${fmt(e.delta)} ${e.emotion}).`;
    case "contrast":
      return `“${e.token}” shifts focus to ${target} (${fmt(e.delta)} ${e.emotion}).`;
    case "repetition":
      return `Repeating ${target} in one clause counts less (${fmt(e.delta)} ${e.emotion}).`;
    case "clamp":
      return `${e.emotion} support was capped (${fmt(e.delta)}).`;
    case "tense":
      return `“${e.token}” puts ${target} in the past, so it counts for less (${fmt(e.delta)} ${e.emotion}).`;
    case "emphasis":
      return `“${e.token}” is emphasized (capitals or stretched letters): higher intensity, unchanged support.`;
  }
}

/** The one-sentence summary stored in `EmotionResult.summary`. */
export function summarize(decision: Decision, confidence: Confidence, decisive: { anchor?: string; negator?: string; excluded?: EvidenceExclusion }): string {
  switch (decision.kind) {
    case "expressed": {
      const extra = decision.secondary.length ? `, with weaker ${list(decision.secondary)} cues` : "";
      return `${LABEL[decision.primary]}: textual cues led by “${decisive.anchor ?? "?"}”${extra}. ${describeSupport(confidence)}.`;
    }
    case "mixed":
      return `Mixed cues: ${list(decision.candidates)} have comparable support, so Typelex shows both instead of picking one.`;
    case "abstained":
      switch (decision.reason) {
        case "negated":
          return `Withheld: “${decisive.negator ?? "a negation"}” negates “${decisive.anchor ?? "the cue"}”. A negated feeling is not read as its opposite.`;
        case "quoted_or_reported":
        case "ambiguous":
          return decisive.excluded ? `Withheld: ${describeExclusion(decisive.excluded)}` : "Withheld.";
        case "protected_content":
          return "Withheld: the only cues are inside code, links, mentions, or quoted replies.";
        case "weak":
          return "Withheld: the cues are too weak to support a reading.";
        case "input_limit":
          return "Not analyzed: the text exceeds the 4000-character analysis limit.";
        case "empty":
          return "Nothing to analyze.";
        case "unsupported_locale":
          return "Withheld: this language isn't supported.";
        case "ordinary":
          return decisive.excluded ? `No clear signal: ${describeExclusion(decisive.excluded)}` : "No clear signal: no affect cues were found.";
      }
  }
  return "No clear signal.";
}
