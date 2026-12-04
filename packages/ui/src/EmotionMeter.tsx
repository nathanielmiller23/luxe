import { describeSupport, type Emotion } from "@luxe/typelex";

export interface EmotionMeterProps {
  readonly emotion: Emotion;
  readonly intensity: number;
  /** Support band. Shown as "Limited / Moderate / Strong evidence", never as a probability. */
  readonly confidence: "low" | "medium" | "high";
  /** Reading label from `describeDecision`, e.g. "Withheld · negated". Defaults to `emotion`. */
  readonly label?: string;
}

export function EmotionMeter({ emotion, intensity, confidence, label }: EmotionMeterProps) {
  const score = Math.round(Math.min(Math.max(intensity, 0), 1) * 100);
  const reading = label ?? emotion;
  return (
    <div className="luxe-emotion-meter">
      <div className="luxe-emotion-meter__header">
        <span className="luxe-kicker">Reading</span>
        <span className="luxe-emotion-meter__confidence">{describeSupport(confidence)}</span>
      </div>
      <div className="luxe-emotion-meter__reading">
        <strong>{reading}</strong>
        <span className="luxe-numeric">{score} / 100</span>
      </div>
      <div
        aria-label={`${reading} heuristic intensity ${score} out of 100`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={score}
        className="luxe-emotion-meter__track"
        role="meter"
      >
        <span style={{ width: `${score}%` }} />
      </div>
      <small>Heuristic intensity, not probability</small>
    </div>
  );
}
