import type { Emotion } from "./types";

export interface LexiconEntry {
  readonly emotion: Exclude<Emotion, "neutral">;
  readonly weight: number;
}

// Foundation vocabulary only. The curated 40–60 term lexicon belongs to Typelex V1.
export const LEXICON: Readonly<Record<string, LexiconEntry>> = {
  adore: { emotion: "affection", weight: 3 },
  amazing: { emotion: "joy", weight: 3 },
  angry: { emotion: "anger", weight: 3 },
  anxious: { emotion: "fear", weight: 2 },
  beautiful: { emotion: "affection", weight: 2 },
  broken: { emotion: "sadness", weight: 2 },
  excited: { emotion: "joy", weight: 3 },
  furious: { emotion: "anger", weight: 4 },
  happy: { emotion: "joy", weight: 3 },
  hate: { emotion: "anger", weight: 3 },
  hello: { emotion: "joy", weight: 1 },
  hurt: { emotion: "sadness", weight: 3 },
  love: { emotion: "affection", weight: 4 },
  nervous: { emotion: "fear", weight: 2 },
  sad: { emotion: "sadness", weight: 3 },
  scared: { emotion: "fear", weight: 3 },
  shocked: { emotion: "surprise", weight: 4 },
  surprise: { emotion: "surprise", weight: 3 },
  wow: { emotion: "surprise", weight: 3 },
  yay: { emotion: "joy", weight: 3 },
};

export const INTENSIFIERS: Readonly<Record<string, number>> = {
  absolutely: 1.6,
  extremely: 1.8,
  really: 1.35,
  so: 1.25,
  very: 1.5,
};

export const DIMINISHERS: Readonly<Record<string, number>> = {
  barely: 0.4,
  kind: 0.7,
  slightly: 0.55,
  somewhat: 0.65,
};

export const NEGATORS = new Set(["hardly", "never", "no", "not"]);
