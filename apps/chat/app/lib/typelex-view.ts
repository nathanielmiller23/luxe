import { describeDecision, SIGNALS, type CompactResult, type Emotion } from "@luxe/typelex";
import type { OverrideChoice } from "./typelex-preferences";

/**
 * What a badge shows for one reading: the engine's compact result, an override, or "off".
 * Presentation only. It reads the engine's labels through `describeDecision` and never
 * computes a reading of its own.
 */
export interface ReadingView {
  readonly emotion: Emotion;
  readonly label: string;
  /** The engine's 0–1 intensity, or null when the label is an override (not a measurement). */
  readonly intensity: number | null;
  readonly overridden: boolean;
}

export const OFF_VIEW: ReadingView = Object.freeze({ emotion: "neutral", label: "Analysis off", intensity: 0, overridden: false });

const NO_SIGNAL_LABEL = "No signal";

/** The plain label of an override choice, without the "your override" marker. */
export function overrideChoiceLabel(choice: OverrideChoice): string {
  return choice === "none" ? NO_SIGNAL_LABEL : describeDecision({ kind: "expressed", primary: choice, secondary: [] });
}

/** Override options in the fixed signal order, then "No signal". */
export const OVERRIDE_OPTIONS: ReadonlyArray<{ value: OverrideChoice; label: string }> = [
  ...SIGNALS.map((s) => ({ value: s as OverrideChoice, label: overrideChoiceLabel(s) })),
  { value: "none", label: NO_SIGNAL_LABEL },
];

export function readingView(result: CompactResult, override: OverrideChoice | undefined): ReadingView {
  if (override === undefined) {
    return { emotion: result.emotion, label: describeDecision(result.decision), intensity: result.rendering.intensity, overridden: false };
  }
  // An override sets the label and color only. Intensity is the engine's measurement of the
  // text, so an override shows none rather than inventing one.
  return {
    emotion: override === "none" ? "neutral" : override,
    label: `${overrideChoiceLabel(override)} · your override`,
    intensity: null,
    overridden: true,
  };
}

/** Comic Chat's emotion-wheel faces (see @luxe/ui `ComicFace`). */
export type FaceName = "neu" | "hap" | "laf" | "coy" | "sad" | "ang" | "sho";

/** At or above this intensity, joy laughs and anger shouts (e.g. "I'm thrilled!!!", "I'm furious!!"). */
export const STRONG_FACE_INTENSITY = 0.65;

/**
 * Experimental: which Comic Chat face shows a reading. Presentation only, from the same view the
 * badge shows. Comic Chat's wheel has seven faces and no scared one, so fear and surprise share
 * the open-mouthed face. A withheld, mixed, or empty reading is neutral. An override (no
 * intensity) gets the plain face for its emotion.
 */
export function faceFor(view: ReadingView): FaceName {
  const strong = view.intensity !== null && view.intensity >= STRONG_FACE_INTENSITY;
  switch (view.emotion) {
    case "joy":
      return strong ? "laf" : "hap";
    case "affection":
      return "coy";
    case "sadness":
      return "sad";
    case "anger":
      return strong ? "sho" : "ang";
    case "surprise":
    case "fear":
      return "sho";
    default:
      return "neu";
  }
}
