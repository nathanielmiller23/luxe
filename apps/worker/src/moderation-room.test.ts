/** Moderation carried out by RoomDurableObject, with fake sockets over fake storage. */
import { PROTOCOL_VERSION, type ServerFrame } from "@luxe/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "./passwords";
import { CLOSE_MODERATED, RoomDurableObject } from "./room";
import type { RoomConfig } from "./rooms";
import { fakeState, TEST_SECRET } from "./test-helpers";
import { issueJoinToken, type JoinTokenPayload } from "./tokens";

class FakeSocket {
  frames: ServerFrame[] = [];
  closed?: number;
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  accept() {}
  send(data: string) {
    if (this.closed === undefined) this.frames.push(JSON.parse(data));
  }
  close(code: number) {
    this.closed = code;
  }
  addEventListener(type: string, l: (e: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), l]);
  }
  emit(type: string, e: unknown = {}) {
    for (const l of this.listeners.get(type) ?? []) l(e);
  }
  of<T extends ServerFrame["type"]>(type: T) {
    return this.frames.filter((f) => f.type === type) as Extract<ServerFrame, { type: T }>[];
  }
}

const ROOM = "boardroom1";

async function setup(config: RoomConfig) {
  const state = fakeState({ config });
  const room = new RoomDurableObject(state, { JOIN_TOKEN_SECRET: TEST_SECRET }) as unknown as {
    ready: Promise<void>;
    roomId: string;
    queue: Promise<void>;
    acceptSession(ws: unknown): void;
  };
  await room.ready;
  room.roomId = ROOM;
  const settle = async () => {
    for (let i = 0; i < 8; i++) await room.queue;
  };
  const token = (clientId: string, extra: Partial<JoinTokenPayload> = {}) => issueJoinToken(TEST_SECRET, { roomId: ROOM, clientId, issuedAt: Date.now(), ...extra });
  const say = async (ws: FakeSocket, frame: unknown) => {
    ws.emit("message", { data: JSON.stringify(frame) });
    await settle();
  };
  const connect = async (clientId: string, displayName: string, claims: Partial<JoinTokenPayload> = {}, type: "join" | "resume" = "join", lastSeenSequence = 0) => {
    const ws = new FakeSocket();
    room.acceptSession(ws);
    const t = await token(clientId, claims);
    await say(ws, { type, protocolVersion: PROTOCOL_VERSION, roomId: ROOM, token: t, clientId, displayName, ...(type === "resume" ? { lastSeenSequence } : {}) });
    return ws;
  };
  const moderate = (ws: FakeSocket, frame: Record<string, unknown>) => say(ws, { type: "moderate", ...frame });
  const sendText = (ws: FakeSocket, text: string, id = text) => say(ws, { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: id, text });
  const open = () => {
    const ws = new FakeSocket();
    room.acceptSession(ws);
    return ws;
  };
  return { state, connect, moderate, sendText, say, token, open };
}

const PUBLIC: RoomConfig = { name: "Design", description: "", visibility: "public", createdAt: 1, ownerKeyHash: "owner-hash" };

describe("room moderation", () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_800_000_000_000 }));
  afterEach(() => vi.useRealTimers());

  it("an owner token joins as owner, gets the management state, and shows as owner in presence", async () => {
    const { connect } = await setup(PUBLIC);
    const owner = await connect("avery", "Avery", { role: "owner" });
    expect(owner.of("joined")[0]).toMatchObject({ role: "owner" });
    expect(owner.of("admin").at(-1)).toEqual({ type: "admin", locked: false, hasPassword: false, bans: [], moderatorKeys: [], audit: [] });
    const blake = await connect("blake", "Blake");
    expect(blake.of("joined")[0]).toMatchObject({ role: "participant" });
    expect(blake.of("admin")).toEqual([]);
    expect(blake.of("presence").at(-1)!.participants).toEqual([
      { clientId: "avery", displayName: "Avery", role: "owner" },
      { clientId: "blake", displayName: "Blake" },
    ]);
  });

  it("refuses a participant's moderation in words and changes nothing", async () => {
    const { connect, moderate } = await setup(PUBLIC);
    const blake = await connect("blake", "Blake");
    await moderate(blake, { action: "lock" });
    expect(blake.of("moderation_result")).toEqual([{ type: "moderation_result", action: "lock", ok: false, message: "Only the room's owner or a moderator can do that." }]);
  });

  it("deleting a message removes it from storage and every transcript, including a client that resumes later", async () => {
    const { state, connect, moderate, sendText } = await setup(PUBLIC);
    const owner = await connect("avery", "Avery", { role: "owner" });
    const blake = await connect("blake", "Blake");
    await sendText(blake, "regrettable");
    const sent = blake.of("message")[0]!;
    expect(state.storage.data.has("m:000000000001")).toBe(true);

    await moderate(owner, { action: "delete_message", sequence: sent.sequence });
    for (const ws of [owner, blake]) expect(ws.of("message_deleted")).toEqual([{ type: "message_deleted", sequence: 1, id: sent.id }]);
    expect(owner.of("moderation_result").at(-1)).toMatchObject({ ok: true, message: "Message removed." });
    expect(state.storage.data.has("m:000000000001")).toBe(false);
    expect(owner.of("admin").at(-1)!.audit[0]).toMatchObject({ actorName: "Avery", actorRole: "owner", action: "delete_message", target: "a message from Blake" });

    // A client that had the message and resumes is told it's gone; a fresh join never sees it.
    const resumed = await connect("casey", "Casey", {}, "resume", 1);
    expect(resumed.of("message_deleted")).toEqual([{ type: "message_deleted", sequence: 1, id: sent.id }]);
    const fresh = await connect("drew", "Drew");
    expect(fresh.of("message")).toEqual([]);
  });

  it("removing someone ends their session; they may come back", async () => {
    const { connect, moderate } = await setup(PUBLIC);
    const owner = await connect("avery", "Avery", { role: "owner" });
    const blake = await connect("blake", "Blake");
    await moderate(owner, { action: "remove", clientId: "blake" });
    expect(blake.of("removed")).toEqual([{ type: "removed", reason: "removed" }]);
    expect(blake.closed).toBe(CLOSE_MODERATED);
    expect(owner.of("presence").at(-1)!.participants.map((p) => p.clientId)).toEqual(["avery"]);
    const back = await connect("blake", "Blake");
    expect(back.of("joined")).toHaveLength(1);
  });

  it("a ban ends the session, outlives the token, and is listed for moderators until lifted", async () => {
    const { state, connect, moderate } = await setup(PUBLIC);
    const owner = await connect("avery", "Avery", { role: "owner" });
    const blake = await connect("blake", "Blake");
    await moderate(owner, { action: "ban", clientId: "blake" });
    expect(blake.of("removed")).toEqual([{ type: "removed", reason: "banned" }]);
    expect((state.storage.data.get("config") as RoomConfig).bans).toEqual([{ clientId: "blake", displayName: "Blake", at: Date.now() }]);
    expect(owner.of("admin").at(-1)!.bans.map((b) => b.clientId)).toEqual(["blake"]);

    const again = await connect("blake", "Blake");
    expect(again.of("joined")).toEqual([]);
    expect(again.of("removed")).toEqual([{ type: "removed", reason: "banned" }]);
    expect(again.closed).toBe(CLOSE_MODERATED);

    await moderate(owner, { action: "unban", clientId: "blake" });
    expect((await connect("blake", "Blake")).of("joined")).toHaveLength(1);
  });

  it("changing the password signs out every participant and refuses their old passes", async () => {
    const config: RoomConfig = { ...PUBLIC, visibility: "private", password: await hashPassword("old password", 1000) };
    const { state, connect, moderate, token, say, open } = await setup(config);
    const owner = await connect("avery", "Avery", { role: "owner" });
    const oldToken = await token("blake");
    vi.advanceTimersByTime(1000);
    const blake = await connect("blake", "Blake");
    await moderate(owner, { action: "set_password", password: "a brand new password" });
    expect(blake.of("removed")).toEqual([{ type: "removed", reason: "password_changed" }]);
    expect(owner.closed).toBeUndefined();
    expect((state.storage.data.get("config") as RoomConfig).accessEpoch).toBe(Date.now());

    // A pass from before the change is refused; the client then asks for the new password.
    const retry = open();
    await say(retry, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM, token: oldToken, clientId: "blake" });
    expect(retry.of("joined")).toEqual([]);
    expect(retry.of("error")[0]).toMatchObject({ code: "unauthorized" });
  });

  it("moderator keys: created once, grant moderation, and revoking demotes the live session", async () => {
    const { state, connect, moderate } = await setup(PUBLIC);
    const owner = await connect("avery", "Avery", { role: "owner" });
    await moderate(owner, { action: "create_moderator_key", label: "Blake" });
    const created = owner.of("moderation_result").at(-1)!;
    expect(created).toMatchObject({ ok: true, key: expect.stringMatching(/^m_[A-Za-z0-9_-]{43}$/) });
    const stored = (state.storage.data.get("config") as RoomConfig).moderatorKeys!;
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(state.storage.data.get("config"))).not.toContain(created.key!);
    expect(owner.of("admin").at(-1)!.moderatorKeys).toEqual([{ keyId: stored[0]!.keyId, label: "Blake", createdAt: Date.now() }]);

    const mod = await connect("blake", "Blake", { role: "moderator", keyId: stored[0]!.keyId });
    expect(mod.of("joined")[0]).toMatchObject({ role: "moderator" });
    expect(mod.of("admin").at(-1)!.moderatorKeys).toBeUndefined(); // owners only

    await moderate(owner, { action: "revoke_moderator_key", keyId: stored[0]!.keyId });
    expect(mod.of("role")).toEqual([{ type: "role", role: "participant" }]);
    await moderate(mod, { action: "lock" });
    expect(mod.of("moderation_result").at(-1)).toMatchObject({ ok: false });
  });
});
