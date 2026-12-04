/**
 * First-visit demo content for `LocalTransport` — not something a real user sent. Seeded only
 * when a room has never had anything persisted to it, so a returning user's real history is
 * never overwritten. This is deliberately kept out of `room-repository.ts` and `transport.ts`
 * (both room-agnostic) and `WebSocketTransport` (a real server has its own, real history).
 */
import type { RoomRepository } from "./room-repository";

export interface SeedMessage {
  readonly authorLabel: string;
  readonly authorHandle: string;
  readonly text: string;
  readonly sentAt: number;
}

export function seedRoomIfEmpty(
  repository: RoomRepository,
  roomId: string,
  messages: readonly SeedMessage[],
  draft?: string,
): void {
  if (repository.loadMessages(roomId).length > 0) return;

  for (const message of messages) {
    repository.appendMessage(roomId, {
      id: crypto.randomUUID(),
      authorLabel: message.authorLabel,
      authorHandle: message.authorHandle,
      text: message.text,
      sentAt: message.sentAt,
      currentUser: false,
    });
  }

  if (draft !== undefined) {
    repository.saveDraft(roomId, draft);
  }
}
