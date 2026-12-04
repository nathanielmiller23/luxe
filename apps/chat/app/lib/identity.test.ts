import { describe, expect, it } from "vitest";
import { cleanDisplayName, forgetJoinedRoom, loadDisplayName, loadJoinedRooms, loadStoredDisplayName, MAX_JOINED_ROOMS, rememberJoinedRoom, saveDisplayName } from "./identity";

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("networked identity", () => {
  it("defaults to a guest name, and keeps a saved valid name", () => {
    const s = memory();
    expect(loadDisplayName(s, "abcd-1234")).toBe("Guest ABCD");
    saveDisplayName(s, "Ren Ito");
    expect(loadDisplayName(s, "abcd-1234")).toBe("Ren Ito");
    s.setItem("luxe-chat:displayName", "bad\nname");
    expect(loadDisplayName(s, "abcd-1234")).toBe("Guest ABCD");
  });

  it("tells a chosen name apart from the guest default", () => {
    const s = memory();
    expect(loadStoredDisplayName(s)).toBeNull();
    expect(loadStoredDisplayName(null)).toBeNull();
    saveDisplayName(s, "Ren Ito");
    expect(loadStoredDisplayName(s)).toBe("Ren Ito");
    s.setItem("luxe-chat:displayName", "bad\nname");
    expect(loadStoredDisplayName(s)).toBeNull();
  });

  it("cleans names like the server", () => {
    expect(cleanDisplayName("  Ren  ")).toBe("Ren");
    expect(cleanDisplayName("")).toBeNull();
    expect(cleanDisplayName("x".repeat(33))).toBeNull();
  });

  it("remembers joined private rooms by code and name only, bounded and deduplicated", () => {
    const s = memory();
    rememberJoinedRoom(s, { roomId: "aaaaaaaaaa", name: "Board" });
    rememberJoinedRoom(s, { roomId: "bbbbbbbbbb", name: "Ops" });
    rememberJoinedRoom(s, { roomId: "aaaaaaaaaa", name: "Board" });
    expect(loadJoinedRooms(s).map((r) => r.roomId)).toEqual(["bbbbbbbbbb", "aaaaaaaaaa"]);
    expect(JSON.parse(s.data.get("luxe-chat:joined-rooms:v1")!)[0]).toEqual({ roomId: "bbbbbbbbbb", name: "Ops" });
    for (let i = 0; i < MAX_JOINED_ROOMS + 5; i++) rememberJoinedRoom(s, { roomId: `r${i}`, name: "x" });
    expect(loadJoinedRooms(s)).toHaveLength(MAX_JOINED_ROOMS);
    expect(forgetJoinedRoom(s, "r10").some((r) => r.roomId === "r10")).toBe(false);
  });

  it("reads corrupted data as empty", () => {
    const s = memory();
    s.setItem("luxe-chat:joined-rooms:v1", "{not json");
    expect(loadJoinedRooms(s)).toEqual([]);
    s.setItem("luxe-chat:joined-rooms:v1", '[{"roomId":1},{"roomId":"ok","name":"Ok"}]');
    expect(loadJoinedRooms(s)).toEqual([{ roomId: "ok", name: "Ok" }]);
  });
});
