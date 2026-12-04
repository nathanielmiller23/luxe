import { SIGNALS, type Signal } from "@luxe/typelex";
// Type-only: the room repository stays free of any Typelex import (boundaries.test.ts).
import type { StorageLike } from "./room-repository";

/**
 * Local Typelex preferences (directive R5): the analysis on/off switch and per-message
 * overrides. They're a presentation choice in this browser only. Nothing here reaches the
 * transport, the room repository, or any frame (see boundaries.test.ts).
 *
 * The store fits `useSyncExternalStore`: `getSnapshot` returns the same object until something
 * changes, and `SERVER_PREFERENCES` is the snapshot during server rendering.
 */

/** A reader's override: one of the six signals, or "none" for "No signal". */
export type OverrideChoice = Signal | "none";

export interface TypelexPreferences {
  readonly enabled: boolean;
  /** Keyed by `overrideKey(roomId, messageId)`. Insertion order is age (oldest first). */
  readonly overrides: ReadonlyMap<string, OverrideChoice>;
}

export interface PreferencesStore {
  getSnapshot(): TypelexPreferences;
  subscribe(onChange: () => void): () => void;
  setEnabled(enabled: boolean): void;
  setOverride(key: string, choice: OverrideChoice): void;
  clearOverride(key: string): void;
  dispose(): void;
}

export const PREFERENCES_STORAGE_KEY = "luxe-chat:typelex:v1";
/** The oldest overrides are dropped past this many, so storage stays bounded. */
export const MAX_OVERRIDES = 500;

export const SERVER_PREFERENCES: TypelexPreferences = Object.freeze({ enabled: true, overrides: new Map<string, OverrideChoice>() });

const CHOICES = new Set<string>([...SIGNALS, "none"]);

export function overrideKey(roomId: string, messageId: string): string {
  return `${roomId}\u0000${messageId}`;
}

/** Tolerant read: anything missing, corrupted, or foreign-shaped falls back to defaults. */
export function parsePreferences(raw: string | null): TypelexPreferences {
  if (!raw) return SERVER_PREFERENCES;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return SERVER_PREFERENCES;
    const v = value as Record<string, unknown>;
    const overrides = new Map<string, OverrideChoice>();
    if (Array.isArray(v.overrides)) {
      for (const pair of v.overrides) {
        if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && typeof pair[1] === "string" && CHOICES.has(pair[1])) {
          overrides.delete(pair[0]);
          overrides.set(pair[0], pair[1] as OverrideChoice);
        }
      }
    }
    while (overrides.size > MAX_OVERRIDES) overrides.delete(overrides.keys().next().value!);
    return { enabled: v.enabled !== false, overrides };
  } catch {
    return SERVER_PREFERENCES;
  }
}

export function serializePreferences(p: TypelexPreferences): string {
  return JSON.stringify({ enabled: p.enabled, overrides: [...p.overrides] });
}

export interface PreferencesStoreOptions {
  /** `null` keeps preferences in memory only (SSR, or storage unavailable). */
  readonly storage: StorageLike | null;
  readonly storageKey?: string;
  /** For cross-tab sync: the `window` whose `storage` events are observed. */
  readonly eventTarget?: Pick<Window, "addEventListener" | "removeEventListener"> | null;
}

export function createPreferencesStore({ storage, storageKey = PREFERENCES_STORAGE_KEY, eventTarget = null }: PreferencesStoreOptions): PreferencesStore {
  const read = () => {
    try {
      return parsePreferences(storage?.getItem(storageKey) ?? null);
    } catch {
      return SERVER_PREFERENCES;
    }
  };
  let snapshot = read();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  function commit(next: TypelexPreferences) {
    snapshot = next;
    try {
      storage?.setItem(storageKey, serializePreferences(next));
    } catch {
      // Best effort, like the room repository: the preference holds for this session.
    }
    notify();
  }

  const onStorage = (event: Event) => {
    const e = event as StorageEvent;
    if (e.key !== null && e.key !== storageKey) return;
    snapshot = read();
    notify();
  };
  eventTarget?.addEventListener("storage", onStorage);

  return {
    getSnapshot: () => snapshot,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    setEnabled(enabled) {
      if (snapshot.enabled !== enabled) commit({ ...snapshot, enabled });
    },
    setOverride(key, choice) {
      if (!CHOICES.has(choice) || snapshot.overrides.get(key) === choice) return;
      const overrides = new Map(snapshot.overrides);
      overrides.delete(key);
      overrides.set(key, choice);
      while (overrides.size > MAX_OVERRIDES) overrides.delete(overrides.keys().next().value!);
      commit({ ...snapshot, overrides });
    },
    clearOverride(key) {
      if (!snapshot.overrides.has(key)) return;
      const overrides = new Map(snapshot.overrides);
      overrides.delete(key);
      commit({ ...snapshot, overrides });
    },
    dispose() {
      eventTarget?.removeEventListener("storage", onStorage);
      listeners.clear();
    },
  };
}

/** The browser store, or an in-memory one when `localStorage` is missing or throws. */
export function createDefaultPreferencesStore(): PreferencesStore {
  if (typeof window === "undefined") return createPreferencesStore({ storage: null });
  try {
    window.localStorage.getItem(`${PREFERENCES_STORAGE_KEY}:probe`);
    return createPreferencesStore({ storage: window.localStorage, eventTarget: window });
  } catch {
    return createPreferencesStore({ storage: null });
  }
}
