import { cloneElement, useEffect, useId, useState, type ReactElement } from "react";

export interface TooltipProps {
  /** The text shown. Keep it short: it names the control or adds a hint. */
  readonly text: string;
  /** One focusable element. It gets `aria-describedby` pointing at the tooltip. */
  readonly children: ReactElement<{ "aria-describedby"?: string }>;
  readonly placement?: "top" | "bottom";
}

/**
 * Shown on hover and on keyboard focus, hidden with Escape or when the pointer and focus leave
 * (WCAG 1.4.13: dismissible, hoverable, persistent). Required for icon-only controls (§6.6).
 */
export function Tooltip({ text, children, placement = "top" }: TooltipProps) {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (hovered || focused) && !dismissed;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissed(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <span
      className="luxe-tooltip"
      onBlur={() => {
        setFocused(false);
        setDismissed(false);
      }}
      onFocus={() => setFocused(true)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        setDismissed(false);
      }}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span className="luxe-tooltip__bubble" data-placement={placement} hidden={!open} id={id} role="tooltip">
        {text}
      </span>
    </span>
  );
}
