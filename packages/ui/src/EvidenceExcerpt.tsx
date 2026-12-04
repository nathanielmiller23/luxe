import type { EmotionEvidence, RelatedSpan, Span, Token } from "@luxe/typelex";
import type { ReactNode } from "react";

export interface ExcerptHighlight extends Span {
  /** `selected` is the trace line itself; anything else is a range it relates to. */
  readonly role: "selected" | RelatedSpan["role"];
}

export interface EvidenceExcerptProps {
  readonly sourceText: string;
  /** Exact original ranges to mark (0.3.0+). They take precedence over `tokens`/`selected`. */
  readonly highlights?: readonly ExcerptHighlight[];
  /** Legacy: mark `tokens[selected.tokenIndex]`. */
  readonly tokens?: readonly Token[];
  readonly selected?: EmotionEvidence;
}

const ROLE_WORD: Readonly<Record<ExcerptHighlight["role"], string>> = {
  selected: "selected",
  anchor: "cue",
  modifier: "modifier",
  negator: "negation",
  accent: "emphasis",
  contrast: "contrast",
  quote: "quotation",
  subject: "subject",
  condition: "condition",
  mask: "conventional phrase",
  marker: "irony marker",
  tense: "past tense",
};

/**
 * Read-only highlighted excerpt of the analyzed text: Luxe's evidence-to-source interaction
 * (Addendum A.6). It marks only exact engine ranges into the original string and never guesses.
 * The selected range and its related ranges (e.g. a negation and the cue it suppresses) look
 * different, and each mark's role is in its accessible name, so color isn't the only cue.
 */
export function EvidenceExcerpt({ sourceText, highlights, tokens, selected }: EvidenceExcerptProps) {
  let marks: ExcerptHighlight[] = [];
  if (highlights) marks = [...highlights];
  else if (selected?.tokenIndex !== undefined && tokens?.[selected.tokenIndex]) {
    const t = tokens[selected.tokenIndex]!;
    marks = [{ start: t.start, end: t.end, role: "selected" }];
  }
  // Keep only valid, non-overlapping ranges, in order. A stale range never paints.
  marks = marks
    .filter((m) => m.start >= 0 && m.end <= sourceText.length && m.start < m.end)
    .sort((a, b) => a.start - b.start || (a.role === "selected" ? -1 : 1))
    .filter((m, i, all) => i === 0 || m.start >= all[i - 1]!.end);

  if (marks.length === 0) {
    return (
      <p aria-label="Analyzed text" className="luxe-evidence-excerpt">
        {sourceText || "Nothing to analyze yet."}
      </p>
    );
  }

  const parts: ReactNode[] = [];
  let at = 0;
  marks.forEach((m, i) => {
    if (m.start > at) parts.push(sourceText.slice(at, m.start));
    const text = sourceText.slice(m.start, m.end);
    parts.push(
      <mark
        className={m.role === "selected" ? "luxe-evidence-excerpt__mark" : "luxe-evidence-excerpt__mark luxe-evidence-excerpt__mark--related"}
        data-role={m.role}
        key={`${m.start}-${i}`}
        title={ROLE_WORD[m.role]}
      >
        {text}
      </mark>,
    );
    at = m.end;
  });
  if (at < sourceText.length) parts.push(sourceText.slice(at));

  const described = marks.map((m) => `“${sourceText.slice(m.start, m.end)}” (${ROLE_WORD[m.role]})`).join(", ");
  return (
    <p aria-label={`Analyzed text, highlighted: ${described}`} className="luxe-evidence-excerpt">
      {parts}
    </p>
  );
}
