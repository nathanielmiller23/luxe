/** Moderation decisions and admission rules, without a Durable Object. */
import { appendMessage, createRoomLog, type ModerateFrame, type Role } from "@luxe/protocol";
import { describe, expect, it } from "vitest";
import { admit, decideModeration, MAX_BANS, MAX_MODERATOR_KEYS, PERMITTED, type ModerationInput } from "./moderation";
import type { RoomConfig } from "./rooms";

const PRIVATE: RoomConfig = { name: "Board", description: "", visibility: "private", createdAt: 1, ownerKeyHash: "h" };
const log = appendMessage(createRoomLog(), { authorClientId: "blake", idempotencyId: "i1", text: "hello", now: 5, makeId: () => "m1", authorName: "Blake" }).log;

function decide(frame: Omit<ModerateFrame, "type">, role: Role = "owner", config: RoomConfig = PRIVATE, extra: Partial<ModerationInput> = {}) {
  return decideModeration({
    config,
    log,
    frame: { type: "moderate", ...frame },
    actor: { clientId: "avery", displayName: "Avery", role },
    now: 100,
    nameOf: (id) => (id === "blake" ? "Blake" : `Guest ${id.slice(0, 4).toUpperCase()}`),
    connectedParticipant: (id) => id === "blake",
    ...extra,
  });
}

describe("who may moderate", () => {
  it("refuses participants everything, and moderators the owner's actions, in words", () => {
    for (const action of Object.keys(PERMITTED) as (keyof typeof PERMITTED)[]) {
      expect(decide({ action, clientId: "blake", sequence: 1, password: "new password", keyId: "k" }, "participant")).toEqual({ ok: false, message: "Only the room's owner or a moderator can do that." });
    }
    for (const action of ["lock", "unlock", "set_password", "create_moderator_key", "revoke_moderator_key"] as const) {
      expect(decide({ action, password: "new password", keyId: "k" }, "moderator")).toEqual({ ok: false, message: "Only the room's owner can do that." });
    }
    expect(decide({ action: "remove", clientId: "blake" }, "moderator").ok).toBe(true);
  });
});

describe("actions", () => {
  it("delete_message: removes an existing message and names its author in the audit entry", () => {
    const d = decide({ action: "delete_message", sequence: 1 }, "moderator");
    expect(d).toMatchObject({ ok: true, message: "Message removed.", effect: { kind: "delete", sequence: 1, id: "m1" }, audit: { actorName: "Avery", actorRole: "moderator", action: "delete_message", target: "a message from Blake", at: 100 } });
    expect(decide({ action: "delete_message", sequence: 9 })).toEqual({ ok: false, message: "That message is no longer in the room." });
  });

  it("remove: only someone connected, never yourself", () => {
    expect(decide({ action: "remove", clientId: "blake" })).toMatchObject({ ok: true, message: "Removed Blake.", effect: { kind: "disconnect", clientId: "blake", reason: "removed" } });
    expect(decide({ action: "remove", clientId: "avery" })).toEqual({ ok: false, message: "You can't remove yourself." });
    expect(decide({ action: "remove", clientId: "nobody" })).toEqual({ ok: false, message: "Guest NOBO isn't in the room right now." });
  });

  it("ban and unban: recorded in the config, not twice, and capped", () => {
    const banned = decide({ action: "ban", clientId: "blake" });
    expect(banned).toMatchObject({ ok: true, message: "Banned Blake.", effect: { kind: "disconnect", clientId: "blake", reason: "banned" } });
    const config = (banned as { config: RoomConfig }).config;
    expect(config.bans).toEqual([{ clientId: "blake", displayName: "Blake", at: 100 }]);
    expect(decide({ action: "ban", clientId: "blake" }, "owner", config)).toEqual({ ok: false, message: "Blake is already banned." });
    const unbanned = decide({ action: "unban", clientId: "blake" }, "moderator", config);
    expect(unbanned).toMatchObject({ ok: true, message: "Lifted the ban on Blake." });
    expect((unbanned as { config: RoomConfig }).config.bans).toEqual([]);
    expect(decide({ action: "unban", clientId: "blake" })).toEqual({ ok: false, message: "That person isn't banned." });
    const full: RoomConfig = { ...PRIVATE, bans: Array.from({ length: MAX_BANS }, (_, i) => ({ clientId: `c${i}`, displayName: "x", at: 0 })) };
    expect(decide({ action: "ban", clientId: "blake" }, "owner", full).ok).toBe(false);
    expect(decide({ action: "ban", clientId: "avery" })).toEqual({ ok: false, message: "You can't ban yourself." });
  });

  it("lock and unlock, with no audit entry for a no-op", () => {
    const locked = decide({ action: "lock" });
    expect(locked).toMatchObject({ ok: true, config: { lockedAt: 100 } });
    const config = (locked as { config: RoomConfig }).config;
    expect(decide({ action: "lock" }, "owner", config)).toEqual({ ok: true, message: "Already locked.", effect: { kind: "none" } });
    const unlocked = decide({ action: "unlock" }, "owner", config) as { config: RoomConfig };
    expect(unlocked.config.lockedAt).toBeUndefined();
  });

  it("set_password: private rooms only", () => {
    expect(decide({ action: "set_password", password: "a new password" })).toMatchObject({ ok: true, effect: { kind: "set_password", password: "a new password" } });
    expect(decide({ action: "set_password", password: "a new password" }, "owner", { ...PRIVATE, visibility: "public" })).toEqual({ ok: false, message: "Only private rooms have a password." });
  });

  it("moderator keys: capped, and revoking needs an existing key", () => {
    expect(decide({ action: "create_moderator_key", label: "Blake" })).toMatchObject({ ok: true, effect: { kind: "create_key", label: "Blake" } });
    const many: RoomConfig = { ...PRIVATE, moderatorKeys: Array.from({ length: MAX_MODERATOR_KEYS }, (_, i) => ({ keyId: `k${i}`, keyHash: "x", createdAt: 0 })) };
    expect(decide({ action: "create_moderator_key" }, "owner", many).ok).toBe(false);
    const revoked = decide({ action: "revoke_moderator_key", keyId: "k3" }, "owner", many) as { ok: true; config: RoomConfig };
    expect(revoked.ok).toBe(true);
    expect(revoked.config.moderatorKeys).toHaveLength(MAX_MODERATOR_KEYS - 1);
    expect(decide({ action: "revoke_moderator_key", keyId: "nope" })).toEqual({ ok: false, message: "That moderator key doesn't exist." });
  });
});

describe("admission on join", () => {
  const config: RoomConfig = { ...PRIVATE, moderatorKeys: [{ keyId: "k1", keyHash: "x", createdAt: 0 }], bans: [{ clientId: "blake", displayName: "Blake", at: 0 }], accessEpoch: 500 };

  it("owner and live moderator tokens keep their role, past bans and password changes", () => {
    expect(admit(config, { clientId: "blake", issuedAt: 1, role: "owner" })).toEqual({ ok: true, role: "owner" });
    expect(admit(config, { clientId: "blake", issuedAt: 1, role: "moderator", keyId: "k1" })).toEqual({ ok: true, role: "moderator", keyId: "k1" });
  });

  it("a revoked moderator key falls back to a participant, who is subject to every rule", () => {
    expect(admit(config, { clientId: "avery", issuedAt: 600, role: "moderator", keyId: "gone" })).toEqual({ ok: true, role: "participant" });
    expect(admit(config, { clientId: "avery", issuedAt: 1, role: "moderator", keyId: "gone" })).toEqual({ ok: false, reason: "stale" });
  });

  it("refuses banned clients and passes from before a password change", () => {
    expect(admit(config, { clientId: "blake", issuedAt: 600 })).toEqual({ ok: false, reason: "banned" });
    expect(admit(config, { clientId: "avery", issuedAt: 499 })).toEqual({ ok: false, reason: "stale" });
    expect(admit(config, { clientId: "avery", issuedAt: 500 })).toEqual({ ok: true, role: "participant" });
  });

  it("an owner claim on a room without an owner (a default room) is just a participant", () => {
    expect(admit(undefined, { clientId: "avery", issuedAt: 1, role: "owner" })).toEqual({ ok: true, role: "participant" });
  });
});
