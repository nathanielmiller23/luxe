import { useId } from "react";

export interface SwitchProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  /** Optional help under the label. */
  readonly hint?: string;
  readonly disabled?: boolean;
}

/**
 * An on/off setting that applies at once. The state is in words ("On"/"Off") as well as the
 * track's position and fill, never color alone (§2.4, §10.3).
 */
export function Switch({ label, checked, onChange, hint, disabled = false }: SwitchProps) {
  const labelId = useId();
  const hintId = useId();
  return (
    <div className="luxe-switch">
      <button
        aria-checked={checked}
        aria-describedby={hint ? hintId : undefined}
        aria-labelledby={labelId}
        className="luxe-switch__control"
        disabled={disabled}
        onClick={() => onChange(!checked)}
        role="switch"
        type="button"
      >
        <span aria-hidden="true" className="luxe-switch__track">
          <span className="luxe-switch__thumb" />
        </span>
        <span aria-hidden="true" className="luxe-switch__state">
          {checked ? "On" : "Off"}
        </span>
      </button>
      <span className="luxe-switch__text">
        <span className="luxe-switch__label" id={labelId}>
          {label}
        </span>
        {hint ? (
          <span className="luxe-field__hint" id={hintId}>
            {hint}
          </span>
        ) : null}
      </span>
    </div>
  );
}
