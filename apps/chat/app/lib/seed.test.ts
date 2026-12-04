import { describe, expect, it } from "vitest";
import { createInMemoryRoomRepository } from "./room-repository";
import { seedRoomIfEmpty } from "./seed";

const SEED = [
  { authorLabel: "Mika Sato", authorHandle: "mika.01", text: "first", sentAt: 1 },
  { authorLabel: "Aoi Mercer", authorHandle: "aoi.signal", text: "second", sentAt: 2 },
];

describe("seedRoomIfEmpty", () => {
  it("seeds messages and a draft into an empty room", () => {
    const repo = createInMemoryRoomRepository();
    seedRoomIfEmpty(repo, "01", SEED, "draft text");
    expect(repo.loadMessages("01").map((m) => m.text)).toEqual(["first", "second"]);
    expect(repo.loadMessages("01").every((m) => m.currentUser === false)).toBe(true);
    expect(repo.loadDraft("01")).toBe("draft text");
  });

  it("does not reseed a room that already has a real message", () => {
    const repo = createInMemoryRoomRepository();
    repo.appendMessage("01", {
      id: "real-1",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      text: "a real message",
      sentAt: 10,
      currentUser: true,
    });
    seedRoomIfEmpty(repo, "01", SEED, "draft text");
    expect(repo.loadMessages("01").map((m) => m.text)).toEqual(["a real message"]);
    expect(repo.loadDraft("01")).toBe("");
  });

  it("leaves other rooms untouched", () => {
    const repo = createInMemoryRoomRepository();
    seedRoomIfEmpty(repo, "01", SEED, "draft text");
    expect(repo.loadMessages("02")).toEqual([]);
  });
});
