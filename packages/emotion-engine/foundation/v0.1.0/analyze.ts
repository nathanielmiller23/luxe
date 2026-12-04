import { DIMINISHERS, INTENSIFIERS, LEXICON, NEGATORS } from "./lexicon";
import {
  EMOTIONS,
  type Emotion,
  type EmotionEvidence,
  type EmotionResult,
  type Expression,
  type Gesture,
  type Token,
} from "./types";

export const TYPELEX_VERSION = "0.1.0-foundation";

const TIE_BREAK_ORDER: readonly Emotion[] = [
  "anger",
  "fear",
  "sadness",
  "surprise",
  "affection",
  "joy",
  "neutral",
];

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

const NEGATED_DESTINATION: Readonly<Record<Exclude<Emotion, "neutral">, Emotion>> = {
  joy: "sadness",
  affection: "sadness",
  sadness: "joy",
  anger: "neutral",
  fear: "neutral",
  surprise: "neutral",
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function emptyScores(): Record<Emotion, number> {
  return Object.fromEntries(EMOTIONS.map((emotion) => [emotion, 0])) as Record<Emotion, number>;
}

const TOKEN_PATTERN = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’_-]*|\p{Extended_Pictographic}|[!?]+/gu;

/**
 * Tokenizes the input as given — no whole-string normalization before matching. `start`/`end`
 * therefore always index into the exact original string, which is required for `EvidenceExcerpt`
 * to highlight the real source span. (A prior version normalized the full string with NFKC
 * before matching; since NFKC can change string length — e.g. the single-codepoint ligature "ﬁ"
 * expands to the two codepoints "fi" — offsets computed that way were not valid against the
 * original text whenever a normalization-sensitive character appeared. See
 * analyze.test.ts "Unicode offset correctness".)
 *
 * `token.value` is therefore the literal original substring (so a ligature stays a ligature in
 * `value`), while `token.normalized` applies NFKC per-token — after matching, not before — so
 * lexicon lookups still canonicalize ligatures, fullwidth forms, and the like without disturbing
 * any offset.
 */
export function tokenize(input: string): readonly Token[] {
  const matches = Array.from(input.matchAll(TOKEN_PATTERN));

  return matches.map((match, index) => {
    const value = match[0];
    const start = match.index ?? 0;
    return {
      index,
      value,
      normalized: value.normalize("NFKC").toLocaleLowerCase("en-US").replaceAll("’", "'"),
      kind: /^[!?]+$/.test(value)
        ? "punctuation"
        : /^\p{Extended_Pictographic}$/u.test(value)
          ? "emoji"
          : "word",
      start,
      end: start + value.length,
    };
  });
}

function nearbyWord(tokens: readonly Token[], index: number, offset: number): string | undefined {
  const token = tokens[index - offset];
  return token?.kind === "word" ? token.normalized : undefined;
}

export function analyze(input: string): EmotionResult {
  const tokens = tokenize(input);
  const scores = emptyScores();
  const evidence: EmotionEvidence[] = [];

  for (const token of tokens) {
    const entry = LEXICON[token.normalized];
    if (!entry) continue;

    const previous = nearbyWord(tokens, token.index, 1);
    const twoBack = nearbyWord(tokens, token.index, 2);
    const negated = [previous, twoBack].some((word) => word !== undefined && NEGATORS.has(word));
    const intensityWord = [previous, twoBack].find(
      (word) => word !== undefined && (INTENSIFIERS[word] !== undefined || DIMINISHERS[word] !== undefined),
    );
    const multiplier = intensityWord
      ? (INTENSIFIERS[intensityWord] ?? DIMINISHERS[intensityWord] ?? 1)
      : 1;
    const delta = round(entry.weight * multiplier);

    if (negated) {
      const destination = NEGATED_DESTINATION[entry.emotion];
      if (destination !== "neutral") scores[destination] = round(scores[destination] + delta * 0.75);
      evidence.push({
        token: token.value,
        emotion: destination,
        delta: round(delta * 0.75),
        rule: "negation",
        tokenIndex: token.index,
      });
      continue;
    }

    scores[entry.emotion] = round(scores[entry.emotion] + delta);
    evidence.push({
      token: token.value,
      emotion: entry.emotion,
      delta,
      rule: intensityWord
        ? INTENSIFIERS[intensityWord] !== undefined
          ? "intensifier"
          : "diminisher"
        : "lexicon",
      tokenIndex: token.index,
    });
  }

  const exclamation = tokens.find((token) => token.kind === "punctuation" && token.value.includes("!"));
  if (exclamation && evidence.length > 0) {
    const latestEmotion = evidence.at(-1)?.emotion ?? "neutral";
    if (latestEmotion !== "neutral") {
      scores[latestEmotion] = round(scores[latestEmotion] + Math.min(exclamation.value.length * 0.25, 0.75));
      // No tokenIndex: this bump reflects the whole exclamation run reinforcing the prior
      // evidence, not a single lexicon match, so there is no one token to point back to.
      evidence.push({
        token: exclamation.value,
        emotion: latestEmotion,
        delta: Math.min(exclamation.value.length * 0.25, 0.75),
        rule: "punctuation",
      });
    }
  }

  const emotion = TIE_BREAK_ORDER.reduce((winner, candidate) =>
    scores[candidate] > scores[winner] ? candidate : winner,
  "neutral");
  const topScore = scores[emotion];
  const resolvedEmotion = topScore >= 1 ? emotion : "neutral";
  const intensity = resolvedEmotion === "neutral" ? 0 : round(Math.min(topScore / 6, 1));
  const confidence = topScore >= 4 ? "high" : topScore >= 2 ? "medium" : "low";

  return {
    engineVersion: TYPELEX_VERSION,
    emotion: resolvedEmotion,
    confidence,
    scores,
    rendering: {
      emotion: resolvedEmotion,
      expression: EXPRESSION_BY_EMOTION[resolvedEmotion],
      gesture: GESTURE_BY_EMOTION[resolvedEmotion],
      intensity,
    },
    tokens,
    evidence,
    summary:
      resolvedEmotion === "neutral"
        ? "No strong emotional evidence; Typelex abstained."
        : `${resolvedEmotion} selected from ${evidence.length} deterministic evidence cue${evidence.length === 1 ? "" : "s"}.`,
  };
}
