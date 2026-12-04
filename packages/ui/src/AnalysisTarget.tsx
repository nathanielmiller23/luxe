import type { ReactNode } from "react";

export interface AnalysisTargetProps {
  /** e.g. "Draft" or "Message 02" — what the current result was computed from. */
  readonly label: string;
  readonly action?: ReactNode;
}

export function AnalysisTarget({ label, action }: AnalysisTargetProps) {
  return (
    <div className="luxe-analysis-target">
      <span className="luxe-kicker">Analyzing</span>
      <strong>{label}</strong>
      {action}
    </div>
  );
}
