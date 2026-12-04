/**
 * Local persistence for room message history and drafts (R3). The interface itself has no
 * DOM or `localStorage` reference in its signature — only plain strings, numbers, and the
 * `StoredMessage` value type — so a different implementation (e.g. one backed by a server)
 * could satisfy it later without any UI change.
 */

export interface StoredMessage {
  readonly id: string;
  readonly authorLabel: string;
  readonly authorHandle: string;
  readonly text: string;
  readonly sentAt: number;
  readonly currentUser: boolean;
}

export interface RoomRepository {
  loadMessages(roomId: string): readonly StoredMessage[];
  appendMessage(roomId: string, message: StoredMessage): void;
  loadDraft(roomId: string): string;
  saveDraft(roomId: string, value: string): void;
}

interface PersistedShape {
  readonly messagesByRoom: Record<string, StoredMessage[]>;
  readonly draftsByRoom: Record<string, string>;
}

const STORAGE_KEY = "luxe-chat:rooms:v1";

function emptyShape(): PersistedShape {
  return { messagesByRoom: {}, draftsByRoom: {} };
}

function isStoredMessage(value: unknown): value is StoredMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    typeof m.authorLabel === "string" &&
    typeof m.authorHandle === "string" &&
    typeof m.text === "string" &&
    typeof m.sentAt === "number" &&
    typeof m.currentUser === "boolean"
  );
}

function sanitize(value: unknown): PersistedShape {
  if (typeof value !== "object" || value === null) return emptyShape();
  const candidate = value as Record<string, unknown>;

  const messagesByRoom: Record<string, StoredMessage[]> = {};
  const rawMessages = candidate.messagesByRoom;
  if (typeof rawMessages === "object" && rawMessages !== null) {
    for (const [roomId, list] of Object.entries(rawMessages as Record<string, unknown>)) {
      if (Array.isArray(list)) {
        messagesByRoom[roomId] = list.filter(isStoredMessage);
      }
    }
  }

  const draftsByRoom: Record<string, string> = {};
  const rawDrafts = candidate.draftsByRoom;
  if (typeof rawDrafts === "object" && rawDrafts !== null) {
    for (const [roomId, draft] of Object.entries(rawDrafts as Record<string, unknown>)) {
      if (typeof draft === "string") draftsByRoom[roomId] = draft;
    }
  }

  return { messagesByRoom, draftsByRoom };
}

/**
 * An in-memory `RoomRepository`. Used as the safe fallback when `localStorage` is unavailable
 * (server-side rendering, a storage-disabled browser context, or `localStorage` throwing on
 * every call) and directly in tests, so repository-consuming code never needs to special-case
 * "storage isn't working" itself.
 */
export function createInMemoryRoomRepository(): RoomRepository {
  const state = emptyShape();
  return {
    loadMessages(roomId) {
      return state.messagesByRoom[roomId] ?? [];
    },
    appendMessage(roomId, message) {
      const existing = state.messagesByRoom[roomId] ?? [];
      (state.messagesByRoom as Record<string, StoredMessage[]>)[roomId] = [...existing, message];
    },
    loadDraft(roomId) {
      return state.draftsByRoom[roomId] ?? "";
    },
    saveDraft(roomId, value) {
      (state.draftsByRoom as Record<string, string>)[roomId] = value;
    },
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * `localStorage`-backed `RoomRepository`. Reads are tolerant of missing, corrupted, or
 * foreign-shaped data (treated as empty rather than thrown). Writes that fail (quota
 * exceeded, storage disabled mid-session) are swallowed — a failed persist degrades to
 * "this message only lives for the current tab session" rather than crashing the send.
 */
export function createLocalRoomRepository(storage: StorageLike, storageKey = STORAGE_KEY): RoomRepository {
  function read(): PersistedShape {
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return emptyShape();
      return sanitize(JSON.parse(raw));
    } catch {
      return emptyShape();
    }
  }

  function write(shape: PersistedShape): void {
    try {
      storage.setItem(storageKey, JSON.stringify(shape));
    } catch {
      // Storage full or unavailable — the in-memory call site already has the new value for
      // this session; persistence is best-effort, not a hard dependency for sending.
    }
  }

  return {
    loadMessages(roomId) {
      return read().messagesByRoom[roomId] ?? [];
    },
    appendMessage(roomId, message) {
      const shape = read();
      const existing = shape.messagesByRoom[roomId] ?? [];
      write({
        ...shape,
        messagesByRoom: { ...shape.messagesByRoom, [roomId]: [...existing, message] },
      });
    },
    loadDraft(roomId) {
      return read().draftsByRoom[roomId] ?? "";
    },
    saveDraft(roomId, value) {
      const shape = read();
      write({ ...shape, draftsByRoom: { ...shape.draftsByRoom, [roomId]: value } });
    },
  };
}

/** Picks a real `localStorage`-backed repository in the browser, an in-memory one otherwise. */
export function createDefaultRoomRepository(): RoomRepository {
  if (typeof window === "undefined" || !window.localStorage) {
    return createInMemoryRoomRepository();
  }
  try {
    // Exercise it once; some browsers expose `localStorage` but throw on first access
    // (e.g. storage fully disabled) rather than at every call.
    window.localStorage.getItem(storageProbeKey());
    return createLocalRoomRepository(window.localStorage);
  } catch {
    return createInMemoryRoomRepository();
  }
}

function storageProbeKey(): string {
  return `${STORAGE_KEY}:probe`;
}
