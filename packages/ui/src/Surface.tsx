import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

export interface SurfaceProps extends HTMLAttributes<HTMLElement> {
  readonly children: ReactNode;
  readonly as?: "section" | "aside" | "div" | "article";
  readonly variant?: "base" | "raised" | "inset";
}

export function Surface({ children, className, as: Element = "section", variant = "base", ...props }: SurfaceProps) {
  return (
    <Element className={cx("luxe-surface", `luxe-surface--${variant}`, className)} {...props}>
      {children}
    </Element>
  );
}
