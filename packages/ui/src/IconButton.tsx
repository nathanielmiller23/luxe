import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Tooltip } from "./Tooltip";
import { cx } from "./utils";

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> {
  /** The accessible name, also shown as the tooltip (§6.6). */
  readonly label: string;
  /** The glyph: an inline SVG or a single character. It's hidden from assistive technology. */
  readonly icon: ReactNode;
  readonly tone?: "quiet" | "danger";
}

/** A 44×44 control with an icon only. Prefer a text `Button` for primary actions (§6.6). */
export function IconButton({ label, icon, tone = "quiet", className, type = "button", ...props }: IconButtonProps) {
  return (
    <Tooltip text={label}>
      <button aria-label={label} className={cx("luxe-icon-button", `luxe-icon-button--${tone}`, className)} type={type} {...props}>
        <span aria-hidden="true" className="luxe-icon-button__icon">
          {icon}
        </span>
      </button>
    </Tooltip>
  );
}
