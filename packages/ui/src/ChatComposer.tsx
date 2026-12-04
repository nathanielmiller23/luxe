import { useId, type CompositionEventHandler, type KeyboardEvent, type Ref, type SyntheticEvent, type TextareaHTMLAttributes } from "react";
import { Button } from "./Button";
import { cx } from "./utils";

const MAX_LENGTH = 500;
const NEAR_LIMIT_RATIO = 0.9;

/**
 * What the composer's signal status reports. The owner decides; the composer only words it.
 * - `live`: `emotionLabel` is the reading of the current draft.
 * - `paused`: an IME composition is in progress, so `emotionLabel` is the reading of the text
 *   committed before it started.
 * - `off`: the reader turned analysis off. No reading is shown.
 */
export type ComposerAnalysisState = "live" | "paused" | "off";

export interface ChatComposerProps {
  readonly value: string;
  readonly onChange: TextareaHTMLAttributes<HTMLTextAreaElement>["onChange"];
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement | HTMLTextAreaElement>) => void;
  readonly emotionLabel?: string;
  readonly analysisState?: ComposerAnalysisState;
  /** Forwarded to the textarea, so the owner can pause analysis during IME composition. */
  readonly onCompositionStart?: CompositionEventHandler<HTMLTextAreaElement>;
  readonly onCompositionEnd?: CompositionEventHandler<HTMLTextAreaElement>;
  readonly disabled?: boolean;
  /** The textarea, so the owner can put the cursor back in it (after a send, or on opening a room). */
  readonly inputRef?: Ref<HTMLTextAreaElement>;
}

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  analysisState = "live",
  onCompositionStart,
  onCompositionEnd,
  disabled = false,
  inputRef,
}: ChatComposerProps) {
  // Unique per mounted instance, so two composers on one page never collide on a hardcoded id.
  const messageId = useId();
  const hintId = useId();
  const remaining = MAX_LENGTH - value.length;
  const atLimit = remaining <= 0;
  const nearLimit = !atLimit && remaining <= MAX_LENGTH * (1 - NEAR_LIMIT_RATIO);
  const canSend = !disabled && value.trim().length > 0;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter inserts a newline (default textarea behavior, no handling needed).
    // Never submit while an IME composition is in progress, and never submit an empty draft.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (!canSend) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    onSubmit(event);
  }

  return (
    <form className="luxe-composer" onSubmit={onSubmit}>
      <label className="luxe-composer__label" htmlFor={messageId}>Message</label>
      <div className="luxe-composer__body">
        <textarea
          aria-describedby={hintId}
          autoComplete="off"
          disabled={disabled}
          id={messageId}
          maxLength={MAX_LENGTH}
          onChange={onChange}
          onCompositionEnd={onCompositionEnd}
          onCompositionStart={onCompositionStart}
          onKeyDown={handleKeyDown}
          ref={inputRef}
          rows={2}
          value={value}
        />
        <Button disabled={!canSend} type="submit">Send message</Button>
      </div>
      <div className="luxe-composer__meta" id={hintId}>
        <span>
          {analysisState === "off" ? "" : "Analyzed in this browser · "}Enter to send, Shift+Enter for a new line
        </span>
        {analysisState === "paused" ? (
          <span className="luxe-composer__emotion" data-state={analysisState}>
            Analysis paused while composing
          </span>
        ) : null}
        {/* The count appears only as the limit gets close. */}
        {nearLimit || atLimit ? (
          <span className={cx("luxe-numeric", "luxe-composer__count", atLimit && "luxe-composer__count--limit", nearLimit && "luxe-composer__count--near-limit")}>
            {value.length} / {MAX_LENGTH}
          </span>
        ) : null}
      </div>
    </form>
  );
}
