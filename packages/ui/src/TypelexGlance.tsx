import type { Emotion } from "@luxe/typelex";
import { Button } from "./Button";

export interface TypelexGlanceProps {
  readonly targetLabel: string;
  readonly emotion: Emotion;
  /** Reading label from `describeDecision` (e.g. "Mixed cues · joy and sadness"). Defaults to `emotion`. */
  readonly label?: string;
  /**
   * 0–1 heuristic intensity, matching `EmotionResult.rendering.intensity`. `null` when the
   * shown label isn't a measurement (a reader's override), so no score is shown.
   */
  readonly intensity: number | null;
  readonly expanded: boolean;
  readonly onToggleExpanded: () => void;
  /** Whether the reader has analysis turned on. Default true. */
  readonly analysisEnabled?: boolean;
  /** When provided, renders the local on/off control for analysis (directive R5). */
  readonly onToggleAnalysis?: () => void;
}

/**
 * Typelex tier 1 ("Glance") — the compact reading next to the composer. Sufficient on its own
 * for someone who doesn't want to inspect evidence; the expansion control is explicit, not
 * implied by hover or an icon alone. With analysis off it says so in words and offers only the
 * control that turns it back on.
 */
export function TypelexGlance({
  targetLabel,
  emotion,
  label,
  intensity,
  expanded,
  onToggleExpanded,
  analysisEnabled = true,
  onToggleAnalysis,
}: TypelexGlanceProps) {
  const score = intensity === null ? null : Math.round(Math.min(Math.max(intensity, 0), 1) * 100);

  return (
    <div className="luxe-typelex-glance" data-analysis={analysisEnabled ? "on" : "off"}>
      {analysisEnabled ? <span className="luxe-kicker">{targetLabel}</span> : null}
      <strong className="luxe-typelex-glance__emotion">{analysisEnabled ? (label ?? emotion) : "Analysis off"}</strong>
      {analysisEnabled && score !== null && score > 0 ? <span className="luxe-numeric luxe-typelex-glance__intensity">{score} / 100</span> : null}
      <div className="luxe-typelex-glance__actions">
        {analysisEnabled ? (
          <Button aria-expanded={expanded} onClick={onToggleExpanded} size="small" tone="quiet" type="button">
            {expanded ? "Hide analysis" : "Show analysis"}
          </Button>
        ) : null}
        {onToggleAnalysis ? (
          <Button onClick={onToggleAnalysis} size="small" tone="quiet" type="button">
            {analysisEnabled ? "Turn analysis off" : "Turn analysis on"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
