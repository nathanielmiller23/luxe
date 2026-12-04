import { useId } from "react";
import { Button } from "./Button";

export interface TypelexOverrideOption {
  /** Opaque value the owner understands (e.g. a signal name). Never the empty string. */
  readonly value: string;
  readonly label: string;
}

export interface TypelexOverrideProps {
  /** e.g. "Message 02". */
  readonly targetLabel: string;
  /** The Typelex reading's own label, which an override never replaces in the trace. */
  readonly originalLabel: string;
  readonly options: readonly TypelexOverrideOption[];
  /** The current override's value, or null when the Typelex reading is shown. */
  readonly value: string | null;
  /** `null` removes the override. */
  readonly onChange: (value: string | null) => void;
}

/**
 * A reader's reversible override of one message's reading (directive R5, DESIGN_STANDARDS
 * §9.6). It's a presentation choice: the owner stores it locally and labels it "your override"
 * wherever it's shown. The original reading and its full trace stay visible in the inspector,
 * and "Remove override" restores the Typelex reading.
 */
export function TypelexOverride({ targetLabel, originalLabel, options, value, onChange }: TypelexOverrideProps) {
  const selectId = useId();
  const noteId = useId();
  const chosen = value === null ? undefined : options.find((o) => o.value === value);

  return (
    <section aria-label={`Your reading of ${targetLabel}`} className="luxe-typelex-override">
      <label className="luxe-typelex-override__label" htmlFor={selectId}>
        Override the reading of {targetLabel}
      </label>
      <select
        aria-describedby={noteId}
        className="luxe-typelex-override__select"
        id={selectId}
        onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
        value={value ?? ""}
      >
        <option value="">Keep the Typelex reading ({originalLabel})</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <p className="luxe-typelex-override__note" id={noteId}>
        {chosen ? (
          <>
            Shown as <strong>{chosen.label} · your override</strong>. Typelex read “{originalLabel}”. That reading and its
            evidence are unchanged in this panel. The override is stored only in this browser and is never sent.
          </>
        ) : (
          <>Shown only in this browser.</>
        )}
      </p>
      {chosen ? (
        <Button onClick={() => onChange(null)} size="small" tone="quiet" type="button">
          Remove override
        </Button>
      ) : null}
    </section>
  );
}
