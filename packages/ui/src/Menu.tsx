import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "./utils";

export interface MenuItem {
  readonly label: string;
  readonly onSelect: () => void;
  readonly tone?: "default" | "danger";
  readonly disabled?: boolean;
}

export interface MenuProps {
  /** The trigger's text: a verb or a noun for the group ("Room actions"). */
  readonly label: string;
  readonly items: readonly MenuItem[];
}

/**
 * A button that opens a list of actions. Arrow keys move, Home and End jump, Enter or Space
 * chooses, Escape closes and returns focus to the trigger, and a click outside closes it.
 */
export function Menu({ label, items }: MenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[active]?.focus();
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function openAt(index: number) {
    if (enabled.length === 0) return;
    setActive(index);
    setOpen(true);
  }

  function close(focusTrigger: boolean) {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    const at = enabled.indexOf(active);
    const move = (to: number) => {
      e.preventDefault();
      setActive(enabled[(to + enabled.length) % enabled.length]!);
    };
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(enabled.length - 1);
    else if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab") setOpen(false);
  }

  return (
    <div className="luxe-menu" ref={root}>
      <button
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        className="luxe-button luxe-button--quiet luxe-button--medium luxe-menu__trigger"
        onClick={() => (open ? close(false) : openAt(enabled[0] ?? 0))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            openAt(e.key === "ArrowDown" ? (enabled[0] ?? 0) : (enabled.at(-1) ?? 0));
          }
        }}
        ref={trigger}
        type="button"
      >
        {label}
      </button>
      {open ? (
        <div aria-label={label} className="luxe-menu__list" id={menuId} onKeyDown={onMenuKey} role="menu">
          {items.map((item, i) => (
            <button
              className={cx("luxe-menu__item", item.tone === "danger" && "luxe-menu__item--danger")}
              disabled={item.disabled}
              key={item.label}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              role="menuitem"
              tabIndex={i === active ? 0 : -1}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
