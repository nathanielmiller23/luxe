import { useId, type ReactNode } from "react";

export interface AnalysisDisclosureProps {
  readonly label: string;
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  readonly children: ReactNode;
}

/**
 * Generic expand/collapse shell. Holds no state of its own — `open` lives in the caller — so
 * toggling it can never reset a draft, move the selected room, or disturb scroll position; it
 * only changes what is rendered under this node (Addendum A.5's disclosure-safety constraint).
 */
export function AnalysisDisclosure({ label, open, onToggle, children }: AnalysisDisclosureProps) {
  const contentId = useId();

  return (
    <div className="luxe-analysis-disclosure">
      <button
        aria-controls={contentId}
        aria-expanded={open}
        className="luxe-analysis-disclosure__trigger"
        onClick={() => onToggle(!open)}
        type="button"
      >
        <span>{label}</span>
        <span aria-hidden="true" className="luxe-analysis-disclosure__chevron" data-open={open || undefined} />
      </button>
      {open ? (
        <div className="luxe-analysis-disclosure__content" id={contentId}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
