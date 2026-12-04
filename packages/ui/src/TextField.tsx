import { useId, type InputHTMLAttributes } from "react";
import { cx } from "./utils";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  readonly label: string;
  /** Persistent help text under the field. */
  readonly hint?: string;
  /** A validation message. Shown in words and announced, not only as a red border. */
  readonly error?: string | null;
}

/** A labelled text input with optional hint and error (DESIGN_STANDARDS §10.4: persistent labels). */
export function TextField({ label, hint, error, className, ...props }: TextFieldProps) {
  const id = useId();
  const hintId = useId();
  const errorId = useId();
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("luxe-field", error && "luxe-field--error", className)}>
      <label className="luxe-field__label" htmlFor={id}>
        {label}
      </label>
      <input aria-describedby={describedBy} aria-invalid={error ? true : undefined} className="luxe-field__input" id={id} {...props} />
      {hint ? (
        <span className="luxe-field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="luxe-field__error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
