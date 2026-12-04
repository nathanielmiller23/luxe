import { useState, type FormEvent } from "react";
import { Button } from "./Button";
import { SectionHeading } from "./SectionHeading";
import { TextField } from "./TextField";

export interface JoinRoomFormProps {
  /**
   * `code`: join any room by its code (a password is asked for only if the room needs one).
   * `password`: the room is known (`roomName`) and needs its password.
   */
  readonly mode: "code" | "password";
  readonly roomName?: string;
  /** `roomKey`: an owner or moderator key, only in `code` mode. Empty when not given. */
  readonly onSubmit: (values: { code: string; password: string; roomKey: string }) => void;
  readonly onCancel?: () => void;
  readonly pending?: boolean;
  /** Why the last attempt failed, in words. */
  readonly error?: string | null;
}

/** Join a room by code, or unlock a private room with its password. */
export function JoinRoomForm({ mode, roomName, onSubmit, onCancel, pending = false, error = null }: JoinRoomFormProps) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [roomKey, setRoomKey] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const normalized = code.trim().toLowerCase();
  const codeError = mode === "code" && !/^[a-z0-9_-]{1,64}$/.test(normalized) ? "Enter the room code you were given." : null;
  const passwordError = mode === "password" && !password ? "Enter the room's password." : null;
  const trimmedKey = roomKey.trim();
  const keyError = trimmedKey && !/^[om]_[A-Za-z0-9_-]{43}$/.test(trimmedKey) ? "That isn't a valid key." : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (codeError || passwordError || keyError || pending) return;
    onSubmit({ code: normalized, password, roomKey: trimmedKey });
  }

  const title = mode === "password" ? `${roomName ?? "This room"} is private` : "Join a room";
  return (
    <form aria-labelledby="join-room-title" className="luxe-room-form" noValidate onSubmit={submit}>
      <SectionHeading title={title} titleId="join-room-title" />
      {mode === "code" ? (
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          error={submitted ? codeError : null}
          label="Room code"
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          value={code}
        />
      ) : null}
      {mode === "code" ? (
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          error={submitted ? keyError : null}
          label="Owner or moderator key (optional)"
          onChange={(e) => setRoomKey(e.target.value)}
          spellCheck={false}
          value={roomKey}
        />
      ) : null}
      {mode === "password" ? (
        <TextField autoComplete="current-password" error={submitted ? passwordError : null} label="Password" onChange={(e) => setPassword(e.target.value)} type="password" value={password} />
      ) : null}
      {error ? (
        <p className="luxe-room-form__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="luxe-room-form__actions">
        <Button aria-busy={pending || undefined} disabled={pending} type="submit">
          {pending ? "Joining…" : mode === "password" ? "Unlock room" : "Join room"}
        </Button>
        {onCancel ? (
          <Button onClick={onCancel} tone="quiet" type="button">
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
