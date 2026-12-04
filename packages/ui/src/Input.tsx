import type { InputHTMLAttributes, Ref } from "react";
import { cx } from "./utils";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly invalid?: boolean;
  readonly ref?: Ref<HTMLInputElement>;
}

/**
 * The bare text input. It has no label of its own: give it one with `<label htmlFor>` or
 * `aria-labelledby` (§10.4), or use `TextField`, which includes the label, hint, and error.
 */
export function Input({ className, invalid = false, ...props }: InputProps) {
  return <input aria-invalid={invalid || undefined} className={cx("luxe-field__input", invalid && "luxe-field__input--invalid", className)} {...props} />;
}
