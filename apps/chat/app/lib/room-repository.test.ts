import { describe, expect, it } from "vitest";
import { createInMemoryRoomRepository, createLocalRoomRepository, type StoredMessage } from "./room-repository";

function fakeStorage() {
  const store = new Map<string, string>();
  let shouldThrowOnSet = false;
  return {
    storage: {
      getItem(key: string) {
        return store.has(key) ? (store.get(key) as string) : null;
      },
      setItem(key: string, value: string) {
        if (shouldThrowOnSet) throw new Error("quota exceeded");
        store.set(key, value);
      },
    },
    store,
    breakWrites() {
      shouldThrowOnSet = true;
    },
  };
}

const sampleMessage: StoredMessage = {
  id: "m1",
  authorLabel: "Ren Ito",
  authorHandle: "ren.noir",
  text: "hello",
  sentAt: 1700000000000,
  currentUser: true,
};

describe("createInMemoryRoomRepository", () => {
  it("starts empty", () => {
    const repo = createInMemoryRoomRepository();
    expect(repo.loadMessages("01")).toEqual([]);
    expect(repo.loadDraft("01")).toBe("");
  });

  it("stores appended messages and drafts", () => {
    const repo = createInMemoryRoomRepository();
    repo.appendMessage("01", sampleMessage);
    repo.saveDraft("01", "in progress");
    expect(repo.loadMessages("01")).toEqual([sampleMessage]);
    expect(repo.loadDraft("01")).toBe("in progress");
  });

  it("keeps rooms independent", () => {
    const repo = createInMemoryRoomRepository();
    repo.appendMessage("01", sampleMessage);
    repo.saveDraft("01", "draft for 01");
    expect(repo.loadMessages("02")).toEqual([]);
    expect(repo.loadDraft("02")).toBe("");
  });
});

describe("createLocalRoomRepository", () => {
  it("persists messages and drafts across repository instances sharing storage (simulated reload)", () => {
    const { storage } = fakeStorage();
    const first = createLocalRoomRepository(storage);
    first.appendMessage("01", sampleMessage);
    first.saveDraft("01", "half-written");

    const second = createLocalRoomRepository(storage);
    expect(second.loadMessages("01")).toEqual([sampleMessage]);
    expect(second.loadDraft("01")).toBe("half-written");
  });

  it("appends in order without clobbering earlier messages", () => {
    const { storage } = fakeStorage();
    const repo = createLocalRoomRepository(storage);
    repo.appendMessage("01", sampleMessage);
    repo.appendMessage("01", { ...sampleMessage, id: "m2", text: "second" });
    expect(repo.loadMessages("01").map((m) => m.text)).toEqual(["hello", "second"]);
  });

  it("treats missing storage data as empty rather than throwing", () => {
    const { storage } = fakeStorage();
    const repo = createLocalRoomRepository(storage);
    expect(repo.loadMessages("01")).toEqual([]);
    expect(repo.loadDraft("01")).toBe("");
  });

  it("treats corrupted JSON as empty rather than throwing", () => {
    const { storage, store } = fakeStorage();
    store.set("luxe-chat:rooms:v1", "{not valid json");
    const repo = createLocalRoomRepository(storage);
    expect(repo.loadMessages("01")).toEqual([]);
  });

  it("treats a foreign-shaped stored value as empty rather than throwing", () => {
    const { storage, store } = fakeStorage();
    store.set("luxe-chat:rooms:v1", JSON.stringify({ unrelated: true }));
    const repo = createLocalRoomRepository(storage);
    expect(repo.loadMessages("01")).toEqual([]);
    expect(repo.loadDraft("01")).toBe("");
  });

  it("filters out malformed entries within an otherwise valid messages array", () => {
    const { storage, store } = fakeStorage();
    store.set(
      "luxe-chat:rooms:v1",
      JSON.stringify({ messagesByRoom: { "01": [sampleMessage, { not: "a message" }] }, draftsByRoom: {} }),
    );
    const repo = createLocalRoomRepository(storage);
    expect(repo.loadMessages("01")).toEqual([sampleMessage]);
  });

  it("does not throw when the underlying storage write fails (e.g. quota exceeded)", () => {
    const { storage, breakWrites } = fakeStorage();
    const repo = createLocalRoomRepository(storage);
    breakWrites();
    expect(() => repo.appendMessage("01", sampleMessage)).not.toThrow();
    expect(() => repo.saveDraft("01", "x")).not.toThrow();
  });

  it("uses independent storage keys when given a custom key", () => {
    const { storage } = fakeStorage();
    const a = createLocalRoomRepository(storage, "key-a");
    const b = createLocalRoomRepository(storage, "key-b");
    a.appendMessage("01", sampleMessage);
    expect(b.loadMessages("01")).toEqual([]);
  });
});
