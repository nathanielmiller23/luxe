/**
 * The interface theme: Luxe Quiet (default) or Luxe Classic. Stored in this browser only and
 * applied as `<html data-luxe-theme="quiet">` (Classic is the attribute's absence). layout.tsx
 * renders the attribute, and THEME_BOOT_SCRIPT removes it before the first paint for a reader
 * who chose Classic, so a reload doesn't flash the other theme.
 */
import type { StorageLike } from "./room-repository";

export type LuxeTheme = "classic" | "quiet";
/** v2: the default became Luxe Quiet. A choice stored under v1 was made against the old default, and is dropped. */
export const THEME_KEY = "luxe-chat:theme:v2";
/** What a browser with no stored choice gets (Luxe Quiet since 2026-12-03; it was Classic). */
export const DEFAULT_THEME: LuxeTheme = "quiet";

export function parseTheme(raw: string | null | undefined): LuxeTheme {
  return raw === "classic" ? "classic" : "quiet";
}

export function applyTheme(root: { dataset: DOMStringMap } | null, theme: LuxeTheme): void {
  if (!root) return;
  if (theme === "quiet") root.dataset.luxeTheme = "quiet";
  else delete root.dataset.luxeTheme;
}

/** Inlined in <head>: same parse and apply as above, before React or the CSS render anything. */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(THEME_KEY)})==="classic")delete document.documentElement.dataset.luxeTheme;else document.documentElement.dataset.luxeTheme="quiet"}catch(e){}`;

export interface ThemeStore {
  getSnapshot(): LuxeTheme;
  subscribe(onChange: () => void): () => void;
  set(theme: LuxeTheme): void;
  dispose(): void;
}

export function createThemeStore({
  storage,
  root = null,
  eventTarget = null,
}: {
  storage: StorageLike | null;
  root?: { dataset: DOMStringMap } | null;
  eventTarget?: Pick<Window, "addEventListener" | "removeEventListener"> | null;
}): ThemeStore {
  const read = () => {
    try {
      return parseTheme(storage?.getItem(THEME_KEY));
    } catch {
      return DEFAULT_THEME;
    }
  };
  let theme = read();
  applyTheme(root, theme);
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  const onStorage = (event: Event) => {
    const key = (event as StorageEvent).key;
    if (key !== null && key !== THEME_KEY) return;
    theme = read();
    applyTheme(root, theme);
    notify();
  };
  eventTarget?.addEventListener("storage", onStorage);
  return {
    getSnapshot: () => theme,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    set(next) {
      if (next === theme) return;
      theme = next;
      try {
        storage?.setItem(THEME_KEY, next);
      } catch {
        // Best effort: the theme holds for this page.
      }
      applyTheme(root, next);
      notify();
    },
    dispose() {
      eventTarget?.removeEventListener("storage", onStorage);
      listeners.clear();
    },
  };
}

export function createDefaultThemeStore(): ThemeStore {
  if (typeof window === "undefined") return createThemeStore({ storage: null });
  let storage: StorageLike | null = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  return createThemeStore({ storage, root: document.documentElement, eventTarget: window });
}
