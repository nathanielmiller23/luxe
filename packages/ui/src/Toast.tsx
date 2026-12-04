import type { ReactNode } from "react";

export interface ToastProps {
  readonly children: ReactNode;
  readonly tone?: "info" | "success" | "danger";
  /** Optional single action ("Undo"). */
  readonly action?: ReactNode;
  readonly onDismiss: () => void;
}

/**
 * A brief confirmation that stays until dismissed: no timer, so nobody has to read against a
 * clock (WCAG 2.2.1). Render inside a `ToastRegion`.
 */
export function Toast({ children, tone = "info", action, onDismiss }: ToastProps) {
  return (
    <div className="luxe-toast" data-tone={tone}>
      <span className="luxe-toast__text">{children}</span>
      {action}
      <button className="luxe-toast__dismiss" onClick={onDismiss} type="button">
        Dismiss
      </button>
    </div>
  );
}

export interface ToastRegionProps {
  readonly children?: ReactNode;
}

/** The live region toasts appear in, fixed to the bottom of the viewport. */
export function ToastRegion({ children }: ToastRegionProps) {
  return (
    <div aria-live="polite" className="luxe-toast-region" role="region" aria-label="Notifications">
      {children}
    </div>
  );
}
