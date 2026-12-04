import { useState, type FormEvent } from "react";
import { Button } from "./Button";
import { SectionHeading } from "./SectionHeading";
import { TextField } from "./TextField";

export interface CreateRoomValues {
  readonly name: string;
  readonly description: string;
  readonly visibility: "public" | "private";
  readonly password?: string;
}

export interface CreateRoomFormProps {
  readonly onSubmit: (values: CreateRoomValues) => void;
  readonly onCancel: () => void;
  readonly pending?: boolean;
  /** A server-side failure, shown above the actions. */
  readonly error?: string | null;
}

const NAME_MAX = 48;
const DESCRIPTION_MAX = 140;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

/**
 * Create a public or password-protected room. Checks the same limits the server enforces, so
 * most mistakes are explained before anything is sent. The server remains the authority.
 */
export function CreateRoomForm({ onSubmit, onCancel, pending = false, error = null }: CreateRoomFormProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const nameError = !name.trim() ? "Give the room a name." : name.trim().length > NAME_MAX ? `Use at most ${NAME_MAX} characters.` : null;
  const descriptionError = description.trim().length > DESCRIPTION_MAX ? `Use at most ${DESCRIPTION_MAX} characters.` : null;
  const passwordError =
    visibility !== "private" ? null : password.length < PASSWORD_MIN ? `Use at least ${PASSWORD_MIN} characters.` : password.length > PASSWORD_MAX ? `Use at most ${PASSWORD_MAX} characters.` : null;
  const confirmError = visibility === "private" && !passwordError && confirm !== password ? "The passwords don't match." : null;
  const valid = !nameError && !descriptionError && !passwordError && !confirmError;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!valid || pending) return;
    onSubmit({ name: name.trim(), description: description.trim(), visibility, ...(visibility === "private" ? { password } : {}) });
  }

  const show = (e: string | null) => (submitted ? e : null);

  return (
    <form aria-labelledby="create-room-title" className="luxe-room-form" noValidate onSubmit={submit}>
      <SectionHeading title="Create a room" titleId="create-room-title" />
      <TextField autoComplete="off" error={show(nameError)} label="Room name" maxLength={NAME_MAX + 20} onChange={(e) => setName(e.target.value)} value={name} />
      <TextField
        autoComplete="off"
        error={show(descriptionError)}
        label="Description (optional)"
        maxLength={DESCRIPTION_MAX + 20}
        onChange={(e) => setDescription(e.target.value)}
        value={description}
      />
      <fieldset className="luxe-choice">
        <legend className="luxe-field__label">Who can join</legend>
        <label className="luxe-choice__option">
          <input checked={visibility === "public"} name="visibility" onChange={() => setVisibility("public")} type="radio" value="public" />
          <span>
            <strong>Public</strong>
            <small>Listed. Anyone can join.</small>
          </span>
        </label>
        <label className="luxe-choice__option">
          <input checked={visibility === "private"} name="visibility" onChange={() => setVisibility("private")} type="radio" value="private" />
          <span>
            <strong>Private</strong>
            <small>Unlisted. Needs the code and password.</small>
          </span>
        </label>
      </fieldset>
      {visibility === "private" ? (
        <>
          <TextField
            autoComplete="new-password"
            error={show(passwordError)}
            hint={`At least ${PASSWORD_MIN} characters. It can't be recovered.`}
            label="Password"
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            value={password}
          />
          <TextField autoComplete="new-password" error={show(confirmError)} label="Confirm password" onChange={(e) => setConfirm(e.target.value)} type="password" value={confirm} />
        </>
      ) : null}
      {error ? (
        <p className="luxe-room-form__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="luxe-room-form__actions">
        <Button aria-busy={pending || undefined} disabled={pending} type="submit">
          {pending ? "Creating room…" : "Create room"}
        </Button>
        <Button onClick={onCancel} tone="quiet" type="button">
          Cancel
        </Button>
      </div>
    </form>
  );
}
