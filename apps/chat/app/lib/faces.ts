/**
 * Experimental: whether messages show Comic Chat faces for their readings. Stored in this
 * browser only. On by default while the experiment runs.
 */
import type { StorageLike } from "./room-repository";

export const FACES_KEY = "luxe-chat:faces:v1";

export interface FacesStore {
  getSnapshot(): boolean;
  subscribe(onChange: () => void): () => void;
  set(on: boolean): void;
}

export function createFacesStore(storage: StorageLike | null): FacesStore {
  const read = () => {
    try {
      return storage?.getItem(FACES_KEY) !== "off";
    } catch {
      return true;
    }
  };
  let on = read();
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => on,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    set(next) {
      if (next === on) return;
      on = next;
      try {
        storage?.setItem(FACES_KEY, next ? "on" : "off");
      } catch {
        // Best effort: the choice lasts for this page.
      }
      listeners.forEach((l) => l());
    },
  };
}

export function createDefaultFacesStore(): FacesStore {
  try {
    return createFacesStore(typeof window === "undefined" ? null : window.localStorage);
  } catch {
    return createFacesStore(null);
  }
}
