import { describe, expect, it } from "vitest";
import {
  createPreferencesStore,
  MAX_OVERRIDES,
  overrideKey,
  parsePreferences,
  PREFERENCES_STORAGE_KEY,
  SERVER_PREFERENCES,
} from "./typelex-preferences";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe("typelex preferences (R5)", () => {
  it("defaults to analysis on with no overrides", () => {
    const s = createPreferencesStore({ storage: memoryStorage() });
    expect(s.getSnapshot().enabled).toBe(true);
    expect(s.getSnapshot().overrides.size).toBe(0);
  });

  it("persists the off switch and survives a reload", () => {
    const storage = memoryStorage();
    const a = createPreferencesStore({ storage });
    a.setEnabled(false);
    expect(createPreferencesStore({ storage }).getSnapshot().enabled).toBe(false);
  });

  it("an override is reversible and keyed by room and message", () => {
    const storage = memoryStorage();
    const s = createPreferencesStore({ storage });
    const k = overrideKey("01", "m1");
    s.setOverride(k, "joy");
    expect(createPreferencesStore({ storage }).getSnapshot().overrides.get(k)).toBe("joy");
    expect(s.getSnapshot().overrides.get(overrideKey("02", "m1"))).toBeUndefined();
    s.clearOverride(k);
    expect(createPreferencesStore({ storage }).getSnapshot().overrides.has(k)).toBe(false);
  });

  it("rejects choices that aren't a signal or “none”", () => {
    const s = createPreferencesStore({ storage: memoryStorage() });
    s.setOverride("k", "neutral" as never);
    s.setOverride("k", "nonsense" as never);
    expect(s.getSnapshot().overrides.size).toBe(0);
    s.setOverride("k", "none");
    expect(s.getSnapshot().overrides.get("k")).toBe("none");
  });

  it("keeps the snapshot identity until something changes, and notifies subscribers once per change", () => {
    const s = createPreferencesStore({ storage: memoryStorage() });
    const first = s.getSnapshot();
    let n = 0;
    s.subscribe(() => n++);
    s.setEnabled(true); // no change
    s.clearOverride("missing"); // no change
    expect(s.getSnapshot()).toBe(first);
    expect(n).toBe(0);
    s.setEnabled(false);
    expect(s.getSnapshot()).not.toBe(first);
    expect(n).toBe(1);
  });

  it("stays bounded: the oldest overrides are dropped past MAX_OVERRIDES", () => {
    const s = createPreferencesStore({ storage: memoryStorage() });
    for (let i = 0; i < MAX_OVERRIDES + 5; i++) s.setOverride(`k${i}`, "joy");
    const o = s.getSnapshot().overrides;
    expect(o.size).toBe(MAX_OVERRIDES);
    expect(o.has("k0")).toBe(false);
    expect(o.has(`k${MAX_OVERRIDES + 4}`)).toBe(true);
  });

  it("reads corrupted, foreign, or partial data tolerantly", () => {
    for (const raw of [null, "", "{", "null", "[]", '"x"', '{"enabled":"no"}', '{"overrides":{"a":"joy"}}']) {
      const p = parsePreferences(raw);
      expect(p.enabled).toBe(true);
      expect(p.overrides.size).toBe(0);
    }
    const mixed = parsePreferences(JSON.stringify({ enabled: false, overrides: [["a", "joy"], ["b", "rage"], [1, "joy"], ["c"], ["d", "none"]] }));
    expect(mixed.enabled).toBe(false);
    expect([...mixed.overrides]).toEqual([["a", "joy"], ["d", "none"]]);
  });

  it("swallows storage failures and keeps the preference for the session", () => {
    const s = createPreferencesStore({
      storage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("quota");
        },
      },
    });
    expect(s.getSnapshot()).toBe(SERVER_PREFERENCES);
    s.setEnabled(false);
    expect(s.getSnapshot().enabled).toBe(false);
  });

  it("follows other tabs through storage events", () => {
    const storage = memoryStorage();
    const listeners: Array<(e: Event) => void> = [];
    const target = { addEventListener: (_: string, l: (e: Event) => void) => void listeners.push(l), removeEventListener: () => {} };
    const s = createPreferencesStore({ storage, eventTarget: target as never });
    let n = 0;
    s.subscribe(() => n++);
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ enabled: false, overrides: [] }));
    listeners.forEach((l) => l({ key: PREFERENCES_STORAGE_KEY } as unknown as Event));
    expect(s.getSnapshot().enabled).toBe(false);
    listeners.forEach((l) => l({ key: "luxe-chat:rooms:v1" } as unknown as Event));
    expect(n).toBe(1);
  });

  it("stores no analysis output: only the switch and override choices", () => {
    const storage = memoryStorage();
    const s = createPreferencesStore({ storage });
    s.setEnabled(false);
    s.setOverride(overrideKey("01", "m1"), "anger");
    expect(JSON.parse(storage.data.get(PREFERENCES_STORAGE_KEY)!)).toEqual({ enabled: false, overrides: [["01\u0000m1", "anger"]] });
  });
});
