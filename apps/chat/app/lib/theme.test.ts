import { describe, expect, it } from "vitest";
import { applyTheme, createThemeStore, parseTheme, THEME_BOOT_SCRIPT, THEME_KEY } from "./theme";

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("theme", () => {
  it("defaults to Luxe Quiet and treats anything unknown as Quiet", () => {
    for (const raw of [null, undefined, "", "Classic", "dark", "quiet"]) expect(parseTheme(raw)).toBe("quiet");
    expect(parseTheme("classic")).toBe("classic");
  });

  it("a browser with no stored choice starts in Quiet, and one that chose Classic keeps it", () => {
    const fresh = { dataset: {} as DOMStringMap };
    expect(createThemeStore({ storage: memory(), root: fresh }).getSnapshot()).toBe("quiet");
    expect(fresh.dataset.luxeTheme).toBe("quiet");
    const storage = memory();
    storage.setItem(THEME_KEY, "classic");
    const chosen = { dataset: { luxeTheme: "quiet" } as DOMStringMap };
    expect(createThemeStore({ storage, root: chosen }).getSnapshot()).toBe("classic");
    expect(chosen.dataset.luxeTheme).toBeUndefined();
  });

  it("applies Quiet as a data attribute and removes it for Classic", () => {
    const root = { dataset: {} as DOMStringMap };
    applyTheme(root, "quiet");
    expect(root.dataset.luxeTheme).toBe("quiet");
    applyTheme(root, "classic");
    expect(root.dataset.luxeTheme).toBeUndefined();
  });

  it("persists the choice, applies it, and notifies once per change", () => {
    const storage = memory();
    const root = { dataset: {} as DOMStringMap };
    const store = createThemeStore({ storage, root });
    let n = 0;
    store.subscribe(() => n++);
    store.set("classic");
    store.set("classic");
    expect([store.getSnapshot(), storage.data.get(THEME_KEY), root.dataset.luxeTheme, n]).toEqual(["classic", "classic", undefined, 1]);
    expect(createThemeStore({ storage, root: { dataset: {} as DOMStringMap } }).getSnapshot()).toBe("classic");
  });

  it("follows other tabs", () => {
    const storage = memory();
    const listeners: Array<(e: Event) => void> = [];
    const root = { dataset: {} as DOMStringMap };
    const store = createThemeStore({ storage, root, eventTarget: { addEventListener: (_: string, l: (e: Event) => void) => void listeners.push(l), removeEventListener: () => {} } as never });
    storage.setItem(THEME_KEY, "classic");
    listeners.forEach((l) => l({ key: THEME_KEY } as unknown as Event));
    expect([store.getSnapshot(), root.dataset.luxeTheme]).toEqual(["classic", undefined]);
  });

  it("the boot script reads the same key and value", () => {
    expect(THEME_BOOT_SCRIPT).toContain(JSON.stringify(THEME_KEY));
    expect(THEME_BOOT_SCRIPT).toContain('"quiet"');
    expect(THEME_BOOT_SCRIPT).toContain('"classic"');
  });
});
