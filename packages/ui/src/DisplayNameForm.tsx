import { useEffect, useState, type FormEvent } from "react";
import { Button } from "./Button";
import { TextField } from "./TextField";

export interface DisplayNameFormProps {
  readonly value: string;
  readonly onSave: (name: string) => void;
}

const MAX = 32;

/** Change the name others see in the room. */
export function DisplayNameForm({ value, onSave }: DisplayNameFormProps) {
  const [draft, setDraft] = useState(value);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(value), [value]);
  const trimmed = draft.trim();
  const error = !trimmed ? "Enter a name." : trimmed.length > MAX ? `Use at most ${MAX} characters.` : /[\u0000-\u001f\u007f-\u009f]/.test(trimmed) ? "Use visible characters only." : null;
  const changed = trimmed !== value;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (error || !changed) return;
    onSave(trimmed);
    setSaved(true);
  }

  return (
    <form className="luxe-name-form" noValidate onSubmit={submit}>
      <TextField
        autoComplete="nickname"
        error={changed ? error : null}
        hint={saved && !changed ? "Saved." : undefined}
        label="Your name"
        maxLength={MAX + 8}
        onChange={(e) => {
          setDraft(e.target.value);
          setSaved(false);
        }}
        value={draft}
      />
      {/* Shown only when there's something to save. */}
      {changed ? (
        <Button disabled={Boolean(error)} size="small" tone="quiet" type="submit">
          Save name
        </Button>
      ) : null}
    </form>
  );
}
