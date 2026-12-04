import { useState, type FormEvent } from "react";
import { Button } from "./Button";
import { ConfirmButton } from "./ConfirmButton";
import { ParticipantRecord, type ParticipantRole } from "./ParticipantRecord";
import { SectionHeading } from "./SectionHeading";
import { TextField } from "./TextField";

export type ManageAction =
  | "delete_message"
  | "remove"
  | "ban"
  | "unban"
  | "lock"
  | "unlock"
  | "set_password"
  | "create_moderator_key"
  | "revoke_moderator_key";

export interface ManageParticipant {
  readonly clientId: string;
  readonly displayName: string;
  readonly role?: ParticipantRole;
  readonly self?: boolean;
}

export interface ManageAuditEntry {
  readonly at: number;
  readonly actorName: string;
  readonly actorRole: ParticipantRole;
  readonly action: ManageAction;
  readonly target?: string;
}

export interface ManageState {
  readonly locked: boolean;
  readonly hasPassword: boolean;
  readonly bans: readonly { readonly clientId: string; readonly displayName: string; readonly at: number }[];
  /** Owners only. */
  readonly moderatorKeys?: readonly { readonly keyId: string; readonly label?: string; readonly createdAt: number }[];
  readonly audit: readonly ManageAuditEntry[];
}

export interface RoomManagePanelProps {
  readonly role: "owner" | "moderator";
  readonly roomName: string;
  readonly participants: readonly ManageParticipant[];
  /** Undefined until the server sends it. */
  readonly state?: ManageState;
  /** The outcome of the last action, in words. `key` is a moderator key just created. */
  readonly result?: { readonly ok: boolean; readonly message: string; readonly key?: string };
  /** The owner key this browser holds, so the owner can keep a copy. */
  readonly ownerKey?: string;
  readonly onRemove: (clientId: string) => void;
  readonly onBan: (clientId: string) => void;
  readonly onUnban: (clientId: string) => void;
  readonly onSetLocked: (locked: boolean) => void;
  readonly onChangePassword: (password: string) => void;
  readonly onCreateModeratorKey: (label?: string) => void;
  readonly onRevokeModeratorKey: (keyId: string) => void;
  readonly onClose: () => void;
  readonly formatTime?: (ms: number) => string;
}

const defaultTime = (ms: number) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** One moderation log line in plain words: "Avery (owner) banned Blake." */
export function describeAuditEntry(e: ManageAuditEntry): string {
  const who = `${e.actorName} (${e.actorRole})`;
  const target = e.target ?? "";
  switch (e.action) {
    case "delete_message":
      return `${who} removed ${target || "a message"}.`;
    case "remove":
      return `${who} removed ${target} from the room.`;
    case "ban":
      return `${who} banned ${target}.`;
    case "unban":
      return `${who} lifted the ban on ${target}.`;
    case "lock":
      return `${who} locked the room.`;
    case "unlock":
      return `${who} unlocked the room.`;
    case "set_password":
      return `${who} changed the password.`;
    case "create_moderator_key":
      return target ? `${who} created a moderator key for ${target}.` : `${who} created a moderator key.`;
    case "revoke_moderator_key":
      return `${who} revoked the moderator key for ${target}.`;
  }
}

/**
 * Room management for owners and moderators: who's here, bans, the lock, the password,
 * moderator keys, and the moderation log. It renders what it's given and reports intents; the
 * server decides and its answer comes back as `result` and `state`.
 */
export function RoomManagePanel(props: RoomManagePanelProps) {
  const { role, roomName, participants, state, result, ownerKey, formatTime = defaultTime } = props;
  const owner = role === "owner";
  const [password, setPassword] = useState("");
  const [passwordTried, setPasswordTried] = useState(false);
  const [label, setLabel] = useState("");
  const passwordError = password.length < 8 ? "Use at least 8 characters." : null;

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordTried(true);
    if (passwordError) return;
    props.onChangePassword(password);
    setPassword("");
    setPasswordTried(false);
  }

  function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onCreateModeratorKey(label.trim() || undefined);
    setLabel("");
  }

  const others = participants.filter((p) => !p.self);
  return (
    <section aria-labelledby="manage-room-title" className="luxe-manage">
      <SectionHeading
        action={
          <Button onClick={props.onClose} tone="quiet">
            Back to the room
          </Button>
        }
        title={`Manage ${roomName}`}
        titleId="manage-room-title"
      />

      {result ? (
        <p className={result.ok ? "luxe-manage__result" : "luxe-room-form__error"} role={result.ok ? "status" : "alert"}>
          {result.message}
        </p>
      ) : null}
      {result?.key ? (
        <TextField
          hint="Shown once. They enter it under Join with a code."
          label="New moderator key"
          onFocus={(e) => e.currentTarget.select()}
          readOnly
          spellCheck={false}
          value={result.key}
        />
      ) : null}

      <div className="luxe-manage__section">
        <h3>People here</h3>
        {others.length === 0 ? (
          <p className="luxe-manage__note">Nobody else is here.</p>
        ) : (
          <ul className="luxe-participant-list">
            {participants.map((p) => (
              <ParticipantRecord
                actions={
                  p.self || (p.role && p.role !== "participant") ? undefined : (
                    <>
                      <Button aria-label={`Remove ${p.displayName}`} onClick={() => props.onRemove(p.clientId)} size="small" tone="quiet">
                        Remove
                      </Button>
                      <ConfirmButton ariaLabel={`Ban ${p.displayName}`} confirmLabel={`Ban ${p.displayName}`} label="Ban" onConfirm={() => props.onBan(p.clientId)} prompt={`Ban ${p.displayName} from this room?`} />
                    </>
                  )
                }
                key={p.clientId}
                name={p.displayName}
                role={p.role}
                self={p.self}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="luxe-manage__section">
        <h3>Banned</h3>
        {!state ? (
          <p className="luxe-manage__note">Loading…</p>
        ) : state.bans.length === 0 ? (
          <p className="luxe-manage__note">Nobody is banned.</p>
        ) : (
          <ul className="luxe-participant-list">
            {state.bans.map((b) => (
              <ParticipantRecord
                actions={
                  <Button aria-label={`Lift ban on ${b.displayName}`} onClick={() => props.onUnban(b.clientId)} size="small" tone="quiet">
                    Lift ban
                  </Button>
                }
                key={b.clientId}
                name={b.displayName}
              />
            ))}
          </ul>
        )}
      </div>

      {owner && state ? (
        <div className="luxe-manage__section">
          <h3>Room access</h3>
          {state.locked ? <p className="luxe-manage__note">Locked. Nobody new can join.</p> : null}
          <div className="luxe-room-form__actions">
            <Button onClick={() => props.onSetLocked(!state.locked)} tone="quiet">
              {state.locked ? "Unlock room" : "Lock room"}
            </Button>
          </div>
        </div>
      ) : null}

      {owner && state?.hasPassword ? (
        <form className="luxe-manage__section" noValidate onSubmit={changePassword}>
          <h3>Password</h3>
          <TextField
            autoComplete="new-password"
            error={passwordTried ? passwordError : null}
            hint="Signs everyone else out."
            label="New password"
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            value={password}
          />
          <div className="luxe-room-form__actions">
            <Button type="submit">Change password</Button>
          </div>
        </form>
      ) : null}

      {owner && state ? (
        <form className="luxe-manage__section" onSubmit={createKey}>
          <h3>Moderator keys</h3>
          {(state.moderatorKeys ?? []).length > 0 ? (
            <ul className="luxe-participant-list">
              {(state.moderatorKeys ?? []).map((k) => (
                <ParticipantRecord
                  actions={
                    <ConfirmButton
                      ariaLabel={`Revoke the key for ${k.label ?? `key ${k.keyId}`}`}
                      confirmLabel="Revoke key"
                      label="Revoke"
                      onConfirm={() => props.onRevokeModeratorKey(k.keyId)}
                      prompt={`Revoke ${k.label ? `${k.label}'s key` : "this key"}?`}
                    />
                  }
                  key={k.keyId}
                  name={`${k.label ?? `Key ${k.keyId}`} · created ${formatTime(k.createdAt)}`}
                />
              ))}
            </ul>
          ) : (
            <p className="luxe-manage__note">None yet.</p>
          )}
          <TextField label="Moderator name (optional)" maxLength={32} onChange={(e) => setLabel(e.target.value)} value={label} />
          <div className="luxe-room-form__actions">
            <Button tone="quiet" type="submit">
              Create moderator key
            </Button>
          </div>
        </form>
      ) : null}

      {owner && ownerKey ? (
        <div className="luxe-manage__section">
          <h3>Owner key</h3>
          <TextField
            hint="Enter it under Join with a code to manage from another browser. Anyone with it is the owner."
            label="Owner key"
            onFocus={(e) => e.currentTarget.select()}
            readOnly
            spellCheck={false}
            value={ownerKey}
          />
        </div>
      ) : null}

      <div className="luxe-manage__section">
        <h3>Moderation log</h3>
        {!state ? (
          <p className="luxe-manage__note">Loading…</p>
        ) : state.audit.length === 0 ? (
          <p className="luxe-manage__note">No moderation yet.</p>
        ) : (
          <ol className="luxe-audit-list">
            {state.audit.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <time className="luxe-numeric">{formatTime(e.at)}</time> {describeAuditEntry(e)}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
