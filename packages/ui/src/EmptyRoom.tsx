import type { ReactNode } from "react";

export interface EmptyRoomProps {
  readonly roomLabel: string;
  readonly restricted?: boolean;
  readonly action?: ReactNode;
}

export function EmptyRoom({ roomLabel, restricted = false, action }: EmptyRoomProps) {
  return (
    <div className="luxe-empty-room" role="status">
      <p>{restricted ? `${roomLabel} is restricted. Ask a room owner for access.` : "No messages yet."}</p>
      {action}
    </div>
  );
}
