import { useState } from "react";
import { Button } from "./Button";

export interface ConfirmButtonProps {
  /** The first button: a verb ("Ban", "Remove"). */
  readonly label: string;
  /** What will happen, asked before it does ("Ban Blake from this room?"). */
  readonly prompt: string;
  /** The confirming button: explicit wording ("Ban Blake"). */
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  readonly disabled?: boolean;
  /** An accessible name for the first button when `label` alone is ambiguous in a list. */
  readonly ariaLabel?: string;
}

/**
 * A destructive action that asks first, in place (DESIGN_STANDARDS §6.7: explicit wording and
 * confirmation when the result is hard to reverse). Cancel returns to the single button.
 */
export function ConfirmButton({ label, prompt, confirmLabel, onConfirm, disabled = false, ariaLabel }: ConfirmButtonProps) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button aria-label={ariaLabel} disabled={disabled} onClick={() => setAsking(true)} size="small" tone="quiet">
        {label}
      </Button>
    );
  }
  return (
    <span className="luxe-confirm" role="group" aria-label={prompt}>
      <span className="luxe-confirm__prompt">{prompt}</span>
      <Button
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
        size="small"
        tone="danger"
      >
        {confirmLabel}
      </Button>
      <Button onClick={() => setAsking(false)} size="small" tone="quiet">
        Cancel
      </Button>
    </span>
  );
}
