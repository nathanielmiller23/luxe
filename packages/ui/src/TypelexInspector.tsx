import { describeDecision, describeEvidence, describeExclusion, type EmotionResult, type ExclusionReason } from "@luxe/typelex";
import { AnalysisDisclosure } from "./AnalysisDisclosure";
import { AnalysisSummary } from "./AnalysisSummary";
import { AnalysisTarget } from "./AnalysisTarget";
import { Button } from "./Button";
import { EmotionMeter } from "./EmotionMeter";
import { EvidenceExcerpt, type ExcerptHighlight } from "./EvidenceExcerpt";
import { EvidenceExplanation } from "./EvidenceExplanation";
import { ScoreMatrix } from "./ScoreMatrix";
import { SectionHeading } from "./SectionHeading";
import { TraceList, type TraceItem } from "./TraceList";

export interface TypelexInspectorProps {
  readonly result: EmotionResult;
  readonly sourceText: string;
  readonly targetLabel: string;
  readonly scoresOpen: boolean;
  readonly onToggleScores: (open: boolean) => void;
  readonly fullTraceOpen: boolean;
  readonly onToggleFullTrace: (open: boolean) => void;
  /** Index into the trace rows: `evidence` lines first, then `exclusions`. */
  readonly selectedEvidenceIndex: number | null;
  readonly onSelectEvidence: (index: number | null) => void;
  /** Present only when the target is not the draft, so the user can explicitly return to it. */
  readonly onResetToDraft?: () => void;
}

interface Row {
  readonly item: TraceItem;
  readonly highlights: readonly ExcerptHighlight[];
  readonly explanation: string;
}

/** Exhaustive over the engine's non-protected reasons: a new reason code fails typecheck here. */
const EXCLUSION_WORD: Readonly<Record<Exclude<ExclusionReason, `protected:${string}`>, string>> = {
  quoted: "quoted speaker",
  reported: "reported speech",
  other_experiencer: "someone else",
  addressee: "addressee",
  hypothetical: "hypothetical",
  not_self_attributed: "description",
  ambiguous_negation: "ambiguous negation",
  conventional: "conventional phrase",
  ironic: "irony marker",
  uncorroborated: "acknowledgement",
  question: "question",
  emphasis: "emphasis",
};

/** Formats engine output into rows. It never computes a reading of its own. */
function rows(result: EmotionResult, sourceText: string): Row[] {
  const evidenceRows: Row[] = result.evidence.map((e) => {
    const anchor = e.related?.find((r) => r.role === "anchor");
    const anchorText = anchor ? sourceText.slice(anchor.start, anchor.end) : e.token;
    return {
      item: {
        label: e.token,
        value: `${e.delta >= 0 ? "+" : ""}${e.delta.toFixed(2)} ${e.emotion} · ${e.rule}`,
        tone: e.delta > 0 ? "positive" : e.delta < 0 ? "negative" : "neutral",
      },
      highlights: [...(e.span ? [{ ...e.span, role: "selected" as const }] : []), ...(e.related ?? [])],
      explanation: describeEvidence(e, anchorText),
    };
  });
  const exclusionRows: Row[] = (result.exclusions ?? []).map((x) => ({
    item: {
      label: x.token,
      value: `0.00 · excluded · ${x.reason.startsWith("protected:") ? x.reason.slice(10).replace("_", " ") : (EXCLUSION_WORD[x.reason as keyof typeof EXCLUSION_WORD] ?? x.reason)}`,
      tone: "neutral",
    },
    highlights: [{ ...x.span, role: "selected" as const }, ...(x.related ?? [])],
    explanation: describeExclusion(x),
  }));
  return [...evidenceRows, ...exclusionRows];
}

/**
 * Typelex tiers 2 ("Explanation", always rendered here) and 3 ("Full evidence", nested behind
 * an `AnalysisDisclosure`). All three Typelex tiers read this one `EmotionResult`. Nothing here
 * recomputes or reinterprets the analysis. It only formats and discloses it, using the engine's
 * formatter for every sentence.
 */
export function TypelexInspector({
  result,
  sourceText,
  targetLabel,
  scoresOpen,
  onToggleScores,
  fullTraceOpen,
  onToggleFullTrace,
  selectedEvidenceIndex,
  onSelectEvidence,
  onResetToDraft,
}: TypelexInspectorProps) {
  const traceRows = rows(result, sourceText);
  const selected = selectedEvidenceIndex !== null ? traceRows[selectedEvidenceIndex] : undefined;
  const label = describeDecision(result.decision);

  const scoreItems = Object.entries(result.scores)
    .filter(([emotion]) => emotion !== "neutral")
    .map(([name, value]) => ({ label: name, value, active: name === result.emotion }));

  return (
    <div className="luxe-typelex-inspector">
      <SectionHeading title="Analysis" />
      <AnalysisTarget
        action={
          onResetToDraft ? (
            <Button onClick={onResetToDraft} size="small" tone="quiet" type="button">
              Back to draft
            </Button>
          ) : undefined
        }
        label={targetLabel}
      />
      <EmotionMeter confidence={result.confidence} emotion={result.emotion} intensity={result.rendering.intensity} label={label} />
      <EvidenceExplanation text={selected?.explanation ?? result.summary} />
      <EvidenceExcerpt highlights={selected?.highlights ?? []} sourceText={sourceText} />
      {/*
        Iteration 1.1: the relative-score chart previously rendered inline, between the
        plain-language explanation and the summary, which made a chart part of the default
        reading instead of a supporting detail. It's now the first thing behind progressive
        disclosure, not the second thing you see.
      */}
      <AnalysisDisclosure label="Relative evidence scores" onToggle={onToggleScores} open={scoresOpen}>
        <ScoreMatrix items={scoreItems} />
      </AnalysisDisclosure>
      <AnalysisDisclosure label="Full evidence trace" onToggle={onToggleFullTrace} open={fullTraceOpen}>
        <TraceList
          items={traceRows.map((r) => r.item)}
          onSelect={(index) => onSelectEvidence(selectedEvidenceIndex === index ? null : index)}
          selectedIndex={selectedEvidenceIndex ?? undefined}
        />
        <p className="luxe-app__version">
          Engine {result.engineVersion} · policy {result.identity?.decisionPolicy ?? "—"}
        </p>
      </AnalysisDisclosure>
    </div>
  );
}
