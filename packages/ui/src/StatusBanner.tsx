import type { ReactNode } from "react";

export interface StatusBannerProps {
  readonly tone?: "info" | "success" | "warning" | "danger";
  readonly children: ReactNode;
  /** One next action, when there is one. */
  readonly action?: ReactNode;
}

/**
 * A full-width status line above content: connection, sync, or a page-level error. The tone is a
 * border color paired with the words (§2.4). Errors are announced assertively, the rest politely.
 */
export function StatusBanner({ tone = "info", children, action }: StatusBannerProps) {
  return (
    <div className="luxe-status-banner" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <span className="luxe-status-banner__text">{children}</span>
      {action ? <span className="luxe-status-banner__action">{action}</span> : null}
    </div>
  );
}
