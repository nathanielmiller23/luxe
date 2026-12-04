export interface AnalysisSummaryProps {
  readonly summary: string;
}

export function AnalysisSummary({ summary }: AnalysisSummaryProps) {
  return <p className="luxe-analysis-summary">{summary}</p>;
}
