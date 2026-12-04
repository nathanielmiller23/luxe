import { useEffect, useRef, type ReactNode } from "react";

export interface MobileNavDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly label: string;
  readonly children: ReactNode;
}

// Elements that are genuinely reachable by Tab. Iteration 1.1 fix: the previous selector
// matched `button` unconditionally, so a `disabled` button (e.g. "Create room") could be
// selected as the trap's first/last element even though the browser skips disabled controls
// during real Tab navigation — focus could then escape the drawer at that boundary.
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Controlled drawer for mobile channel navigation (Addendum A.7). Implements focus management,
 * Escape handling, focus restoration, and background scroll locking directly rather than adding
 * a dialog dependency, since the only requirement is a single, simple modal panel.
 */
export function MobileNavDrawer({ open, onClose, label, children }: MobileNavDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();

    // Lock background scroll while the drawer is open (Iteration 1.1 — not implemented
    // previously), restoring the prior value rather than assuming it was empty.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="luxe-mobile-drawer">
      <button
        aria-label="Close navigation"
        className="luxe-mobile-drawer__backdrop"
        onClick={onClose}
        type="button"
      />
      <div
        aria-label={label}
        aria-modal="true"
        className="luxe-mobile-drawer__panel"
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
      >
        {/* Iteration 1.1: a visible, in-panel close control — previously the only way to close
            was Escape or tapping the backdrop, neither of which is discoverable by looking at
            the panel itself. */}
        <button className="luxe-mobile-drawer__close" onClick={onClose} type="button">
          Close
        </button>
        {children}
      </div>
    </div>
  );
}

export interface MobileNavTriggerProps {
  readonly onClick: () => void;
  /** Visible label. Defaults to "Rooms". */
  readonly label?: string;
}

/** Opens the drawer. Shown only in the compact layout. */
export function MobileNavTrigger({ onClick, label = "Rooms" }: MobileNavTriggerProps) {
  return (
    <button className="luxe-mobile-nav-trigger" onClick={onClick} type="button">
      {label}
    </button>
  );
}
