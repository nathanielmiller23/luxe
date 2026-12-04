/**
 * Pure room-log state machine: sequencing, idempotency-based duplicate
 * rejection, and the exact replay slice a resuming client needs. No
 * Durable Object storage API, no I/O — fully unit-testable in isolation,
 * then wired into `apps/worker`'s `RoomDurableObject` as the single place
 * that persists the result.
 */

export interface LoggedMessage {
  readonly sequence: number;
  readonly id: string;
  readonly authorClientId: string;
  readonly idempotencyId: string;
  readonly text: string;
  readonly sentAt: number;
  /** The author's display name at send time (absent on messages from before display names). */
  readonly authorName?: string;
}

export interface RoomLog {
  readonly sequence: number;
  readonly messages: readonly LoggedMessage[];
  /** Keyed by `${authorClientId}:${idempotencyId}` -> the sequence already assigned to it. */
  readonly idempotencySeen: ReadonlyMap<string, number>;
}

export function createRoomLog(): RoomLog {
  return { sequence: 0, messages: [], idempotencySeen: new Map() };
}

export interface AppendMessageInput {
  readonly authorClientId: string;
  readonly idempotencyId: string;
  readonly text: string;
  readonly now: number;
  /** Id generator, injected so the function stays pure/deterministic in tests. */
  readonly makeId: () => string;
  readonly authorName?: string;
}

export interface AppendMessageResult {
  readonly log: RoomLog;
  readonly message: LoggedMessage;
  /** True if this call assigned a new sequence; false if it returned an existing duplicate. */
  readonly isNew: boolean;
}

function idempotencyKey(authorClientId: string, idempotencyId: string): string {
  return `${authorClientId}:${idempotencyId}`;
}

/**
 * Appends a message to the log, or returns the already-recorded entry if
 * this exact `(authorClientId, idempotencyId)` pair was already appended —
 * never assigns two sequence numbers to the same idempotency id, even if
 * the client retries the same `send` frame.
 */
export function appendMessage(log: RoomLog, input: AppendMessageInput): AppendMessageResult {
  const key = idempotencyKey(input.authorClientId, input.idempotencyId);
  const existingSequence = log.idempotencySeen.get(key);
  if (existingSequence !== undefined) {
    const existing = log.messages.find((m) => m.sequence === existingSequence);
    if (existing) {
      return { log, message: existing, isNew: false };
    }
    // Index referenced a sequence that's no longer present (shouldn't happen
    // in practice); fall through and treat as new rather than throwing.
  }

  const nextSequence = log.sequence + 1;
  const message: LoggedMessage = {
    sequence: nextSequence,
    id: input.makeId(),
    authorClientId: input.authorClientId,
    idempotencyId: input.idempotencyId,
    text: input.text,
    sentAt: input.now,
    ...(input.authorName === undefined ? {} : { authorName: input.authorName }),
  };

  const idempotencySeen = new Map(log.idempotencySeen);
  idempotencySeen.set(key, nextSequence);

  const nextLog: RoomLog = {
    sequence: nextSequence,
    messages: [...log.messages, message],
    idempotencySeen,
  };

  return { log: nextLog, message, isNew: true };
}

/**
 * The exact, gap-free, duplicate-free slice of messages a client resuming
 * from `lastSeenSequence` needs, in order.
 */
export function messagesSince(log: RoomLog, lastSeenSequence: number): readonly LoggedMessage[] {
  return log.messages.filter((m) => m.sequence > lastSeenSequence);
}

/**
 * Keeps the most recent `max` messages and drops the idempotency records of the rest, so a room's
 * state stays bounded. Pure: returns the input unchanged when nothing needs trimming.
 */
export function trimLog(log: RoomLog, max: number): { log: RoomLog; removed: readonly LoggedMessage[] } {
  if (log.messages.length <= max) return { log, removed: [] };
  const cut = log.messages.length - max;
  const removed = log.messages.slice(0, cut);
  const messages = log.messages.slice(cut);
  const firstKept = messages[0]?.sequence ?? log.sequence + 1;
  const idempotencySeen = new Map([...log.idempotencySeen].filter(([, seq]) => seq >= firstKept));
  return { log: { sequence: log.sequence, messages, idempotencySeen }, removed };
}

/** Removes one message (a moderator deleted it) and its idempotency record. Pure. */
export function removeMessage(log: RoomLog, sequence: number): { log: RoomLog; removed?: LoggedMessage } {
  const removed = log.messages.find((m) => m.sequence === sequence);
  if (!removed) return { log };
  const idempotencySeen = new Map(log.idempotencySeen);
  idempotencySeen.delete(idempotencyKey(removed.authorClientId, removed.idempotencyId));
  return { log: { sequence: log.sequence, messages: log.messages.filter((m) => m !== removed), idempotencySeen }, removed };
}

/**
 * Rebuilds a log from its retained messages (in sequence order) and the last assigned sequence.
 * The idempotency index is derived from the messages themselves, so storage needs no separate copy.
 */
export function rebuildLog(sequence: number, messages: readonly LoggedMessage[]): RoomLog {
  const idempotencySeen = new Map<string, number>();
  for (const m of messages) idempotencySeen.set(idempotencyKey(m.authorClientId, m.idempotencyId), m.sequence);
  return { sequence: Math.max(sequence, messages.at(-1)?.sequence ?? 0), messages, idempotencySeen };
}
