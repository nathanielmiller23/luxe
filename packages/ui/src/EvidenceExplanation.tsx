export interface EvidenceExplanationProps {
  /**
   * One plain-language sentence from the engine's formatter (`summary`, `describeEvidence`,
   * `describeExclusion`). This component never writes its own interpretation (directive §4:
   * one formatter).
   */
  readonly text: string;
}

export function EvidenceExplanation({ text }: EvidenceExplanationProps) {
  return (
    <p aria-live="polite" className="luxe-evidence-explanation">
      {text}
    </p>
  );
}
