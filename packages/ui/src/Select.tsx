import { useId, type SelectHTMLAttributes } from "react";
import { cx } from "./utils";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "children"> {
  readonly label: string;
  readonly options: readonly SelectOption[];
  readonly hint?: string;
  readonly error?: string | null;
}

/** A labelled native select: the platform's own keyboard and screen-reader behavior. */
export function Select({ label, options, hint, error, className, ...props }: SelectProps) {
  const id = useId();
  const hintId = useId();
  const errorId = useId();
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("luxe-field", error && "luxe-field--error", className)}>
      <label className="luxe-field__label" htmlFor={id}>
        {label}
      </label>
      <select aria-describedby={describedBy} aria-invalid={error ? true : undefined} className="luxe-field__input luxe-field__select" id={id} {...props}>
        {options.map((o) => (
          <option disabled={o.disabled} key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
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
