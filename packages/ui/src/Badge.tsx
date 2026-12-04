import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly children: ReactNode;
  readonly tone?: "neutral" | "accent" | "success" | "warning";
  readonly dot?: boolean;
  /**
   * A status that is true right now and can stop being true ("Connected"). In Luxe Classic the
   * dot pulses slowly; Luxe Quiet and reduced motion show it still. The words carry the status.
   */
  readonly live?: boolean;
  /** Text and dot only, without the pill's border: for a status that sits in a bar beside other text. */
  readonly plain?: boolean;
}

export function Badge({ children, className, tone = "neutral", dot = false, live = false, plain = false, ...props }: BadgeProps) {
  return (
    <span className={cx("luxe-badge", `luxe-badge--${tone}`, live && "luxe-badge--live", plain && "luxe-badge--plain", className)} {...props}>
      {dot ? <span aria-hidden="true" className="luxe-badge__dot" /> : null}
      {children}
    </span>
  );
}
