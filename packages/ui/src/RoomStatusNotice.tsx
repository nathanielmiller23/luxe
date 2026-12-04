import type { ReactNode } from "react";

export interface RoomStatusNoticeProps {
  /** A short label for the condition ("Banned", "Locked", "Not found"). */
  readonly kicker: string;
  /** What happened and what's possible now, in words (DESIGN_STANDARDS §6.9, §8.5). */
  readonly message: string;
  /** One clear next action, when there is one. */
  readonly action?: ReactNode;
}

/** Why a room can't be shown right now, in place of the conversation. */
export function RoomStatusNotice({ kicker, message, action }: RoomStatusNoticeProps) {
  return (
    <div className="luxe-empty-room" role="status">
      <span className="luxe-kicker">{kicker}</span>
      <p>{message}</p>
      {action ? <div className="luxe-room-form__actions">{action}</div> : null}
    </div>
  );
}
