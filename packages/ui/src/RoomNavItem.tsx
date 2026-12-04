import type { ButtonHTMLAttributes } from "react";
import { cx } from "./utils";

export interface RoomNavItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly label: string;
  readonly code: string;
  readonly count?: number;
  readonly active?: boolean;
  readonly locked?: boolean;
  /** A line under the name, only when it says something the name doesn't ("Private room"). */
  readonly note?: string;
}

export function RoomNavItem({ label, code, count, active = false, locked = false, note, className, ...props }: RoomNavItemProps) {
  return (
    <button
      aria-current={active ? "page" : undefined}
      className={cx("luxe-room-item", active && "luxe-room-item--active", className)}
      type="button"
      {...props}
    >
      <span className="luxe-room-item__code">{code}</span>
      <span className="luxe-room-item__copy">
        <strong>{label}</strong>
        {note ? <small>{note}</small> : null}
      </span>
      {locked ? (
        <span className="luxe-room-item__state">Locked</span>
      ) : count !== undefined ? (
        <span className="luxe-room-item__count luxe-numeric">{count}</span>
      ) : null}
    </button>
  );
}
