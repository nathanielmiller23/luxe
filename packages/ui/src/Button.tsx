import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly children: ReactNode;
  readonly tone?: "primary" | "quiet" | "danger";
  readonly size?: "small" | "medium";
  readonly fullWidth?: boolean;
}

export function Button({
  children,
  className,
  tone = "primary",
  size = "medium",
  fullWidth = false,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      className={cx("luxe-button", `luxe-button--${tone}`, `luxe-button--${size}`, fullWidth && "luxe-button--full", className)}
      type={type}
      {...props}
    >
      {children}
    </button>
  );
}
