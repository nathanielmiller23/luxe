import type { Emotion } from "@luxe/typelex";
import { ComicFace } from "./ComicFace";
import type { ComicFaceName } from "./comicFaces";
import { ConfirmButton } from "./ConfirmButton";

export interface MessageRecordProps {
  readonly author: string;
  readonly handle: string;
  readonly time: string;
  readonly text: string;
  readonly emotion: Emotion;
  /** Reading label from `describeDecision`. Defaults to `emotion`. */
  readonly label?: string;
  readonly sequence?: string;
  readonly currentUser?: boolean;
  /** Whether this message is the Typelex inspector's current analysis target. */
  readonly inspected?: boolean;
  /** When provided, renders an explicit control to make this message the analysis target. */
  readonly onInspect?: () => void;
  /**
   * A message this browser sent that the room hasn't shown yet: `waiting` for a connection, or
   * `sending`. The footer then states that instead of a reading, and there's nothing to inspect.
   */
  readonly delivery?: MessageDelivery;
  /** Owners and moderators: removes the message for everyone, after a confirmation. */
  readonly onDelete?: () => void;
  /** Experimental: a Comic Chat face for the reading, shown above the sequence number. */
  readonly face?: ComicFaceName;
}

export type MessageDelivery = "waiting" | "sending";

const DELIVERY_COPY: Readonly<Record<MessageDelivery, string>> = {
  waiting: "Not sent yet",
  sending: "Sending…",
};

export function MessageRecord({
  author,
  handle,
  time,
  text,
  emotion,
  label,
  sequence = "01",
  currentUser = false,
  inspected = false,
  onInspect,
  delivery,
  onDelete,
  face,
}: MessageRecordProps) {
  return (
    <article
      className="luxe-message"
      data-current-user={currentUser || undefined}
      data-delivery={delivery}
      data-face={face}
      data-inspected={inspected || undefined}
    >
      <header className="luxe-message__header">
        {face ? (
          <span className="luxe-message__marker">
            <ComicFace face={face} />
            <span className="luxe-message__sequence luxe-numeric">{sequence}</span>
          </span>
        ) : (
          <span className="luxe-message__sequence luxe-numeric">{sequence}</span>
        )}
        <div className="luxe-message__identity">
          <strong>{author}</strong>
          <span>{handle}</span>
        </div>
        <time className="luxe-numeric">{time}</time>
      </header>
      <p>{text}</p>
      {delivery ? (
        <footer>
          <strong>{DELIVERY_COPY[delivery]}</strong>
        </footer>
      ) : (
        <footer>
          <span>Typelex</span>
          {onInspect ? (
            <button
              aria-label={`${label ?? emotion}: ${inspected ? "hide" : "show"} Typelex analysis for this message`}
              aria-pressed={inspected}
              className="luxe-message__emotion-trigger"
              onClick={onInspect}
              type="button"
            >
              {label ?? emotion}
            </button>
          ) : (
            <strong>{label ?? emotion}</strong>
          )}
          {onDelete ? (
            <span className="luxe-message__moderation">
              <ConfirmButton ariaLabel={`Remove message ${sequence}`} confirmLabel="Remove message" label="Remove" onConfirm={onDelete} prompt="Remove this message for everyone? It can't be restored." />
            </span>
          ) : null}
        </footer>
      )}
    </article>
  );
}
