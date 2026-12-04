import { describe, expect, it } from "vitest";
import { createFacesStore, FACES_KEY } from "./faces";
import { faceFor, STRONG_FACE_INTENSITY, type ReadingView } from "./typelex-view";

const view = (emotion: ReadingView["emotion"], intensity: number | null = 0.4): ReadingView => ({ emotion, label: emotion, intensity, overridden: intensity === null });

describe("faceFor", () => {
  it("maps each reading to a Comic Chat face", () => {
    expect([faceFor(view("neutral")), faceFor(view("joy")), faceFor(view("affection")), faceFor(view("sadness")), faceFor(view("anger")), faceFor(view("surprise")), faceFor(view("fear"))]).toEqual(["neu", "hap", "coy", "sad", "ang", "sho", "sho"]);
  });
  it("laughs for strong joy and shouts for strong anger", () => {
    expect(faceFor(view("joy", STRONG_FACE_INTENSITY))).toBe("laf");
    expect(faceFor(view("joy", STRONG_FACE_INTENSITY - 0.01))).toBe("hap");
    expect(faceFor(view("anger", 0.75))).toBe("sho");
  });
  it("gives an override (no intensity) the plain face for its emotion", () => {
    expect(faceFor(view("joy", null))).toBe("hap");
    expect(faceFor(view("anger", null))).toBe("ang");
  });
});

describe("faces store", () => {
  it("is on by default, and remembers off", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const store = createFacesStore(storage);
    expect(store.getSnapshot()).toBe(true);
    store.set(false);
    expect(data.get(FACES_KEY)).toBe("off");
    expect(createFacesStore(storage).getSnapshot()).toBe(false);
  });
});
