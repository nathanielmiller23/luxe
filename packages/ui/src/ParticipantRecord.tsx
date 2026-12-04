import type { ReactNode } from "react";

export type ParticipantRole = "owner" | "moderator" | "participant";

export interface ParticipantRecordProps {
  readonly name: string;
  readonly role?: ParticipantRole;
  /** This browser. */
  readonly self?: boolean;
  /** Controls for this person (remove, ban). Omitted for a plain listing. */
  readonly actions?: ReactNode;
}

const ROLE_LABEL: Readonly<Record<Exclude<ParticipantRole, "participant">, string>> = { owner: "Owner", moderator: "Moderator" };

/** One person in a room: name, role in words, and optional actions. Render inside a `<ul>`. */
export function ParticipantRecord({ name, role = "participant", self = false, actions }: ParticipantRecordProps) {
  return (
    <li className="luxe-participant">
      <span className="luxe-participant__name">
        {name}
        {self ? <span className="luxe-participant__note"> (you)</span> : null}
      </span>
      {role !== "participant" ? <span className="luxe-participant__role">{ROLE_LABEL[role]}</span> : null}
      {actions ? <span className="luxe-participant__actions">{actions}</span> : null}
    </li>
  );
}
