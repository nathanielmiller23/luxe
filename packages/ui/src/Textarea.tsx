import { useId, type TextareaHTMLAttributes } from "react";
import { cx } from "./utils";

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string | null;
}

/** A labelled multi-line field with optional hint and error, like `TextField`. */
export function Textarea({ label, hint, error, className, ...props }: TextareaProps) {
  const id = useId();
  const hintId = useId();
  const errorId = useId();
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("luxe-field", error && "luxe-field--error", className)}>
      <label className="luxe-field__label" htmlFor={id}>
        {label}
      </label>
      <textarea aria-describedby={describedBy} aria-invalid={error ? true : undefined} className="luxe-field__input luxe-field__textarea" id={id} {...props} />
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
