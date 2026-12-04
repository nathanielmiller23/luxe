import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRoomRepository } from "./room-repository";
import { createLocalTransport, createWebSocketTransport, MAX_OUTBOX_PER_ROOM, OUTBOX_KEY, ROOM_KEYS_KEY, type WebSocketLike } from "./transport";

describe("LocalTransport", () => {
  it("starts connected (there is no real connection to fail)", () => {
    const transport = createLocalTransport(createInMemoryRoomRepository());
    expect(transport.status).toBe("connected");
  });

  it("returns an empty snapshot for a room with no history", () => {
    const transport = createLocalTransport(createInMemoryRoomRepository());
    expect(transport.getSnapshot("01")).toEqual({ messages: [], draft: "" });
  });

  it("setDraft updates the snapshot and notifies subscribers", () => {
    const transport = createLocalTransport(createInMemoryRoomRepository());
    const listener = vi.fn();
    transport.subscribe(listener);
    transport.setDraft("01", "in progress");
    expect(transport.getSnapshot("01").draft).toBe("in progress");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("sendMessage appends a message as the current user and clears the draft", () => {
    const transport = createLocalTransport(createInMemoryRoomRepository());
    transport.setDraft("01", "hello there");
    transport.sendMessage("01", "hello there");
    const snapshot = transport.getSnapshot("01");
    expect(snapshot.messages).toHaveLength(1);
    expect(snapshot.messages[0]).toMatchObject({ text: "hello there", currentUser: true });
    expect(snapshot.draft).toBe("");
  });

  it("ignores a send of empty or whitespace-only text", () => {
    const transport = createLocalTransport(createInMemoryRoomRepository());
    transport.sendMessage("01", "   ");
    expect(transport.getSnapshot("01").messages).toHaveLength(0);
  });

  it("persists across a new transport instance over the same repository (reload)", () => {
    const repository = createInMemoryRoomRepository();
    const first = createLocalTransport(repository);
    first.sendMessage("01", "survives reload");
    first.setDraft("02", "also survives");

    const second = createLocalTransport(repository);
    expect(second.getSnapshot("01").messages[0]).toMatchObject({ text: "survives reload" });
    expect(second.getSnapshot("02").draft).toBe("also survives");
  });

  it("keeps rooms independent", () => {
    const transport = createLocalTransport(createInMemoryRoomRepository());
    transport.sendMessage("01", "room one message");
    expect(transport.getSnapshot("02").messages).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// WebSocketTransport, exercised against an in-memory fake server (no real network).
// ---------------------------------------------------------------------------

class FakeWebSocket implements WebSocketLike {
  readyState = 0;
  sent: string[] = [];
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: unknown) => void) {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.dispatch("close", {});
  }

  dispatch(type: string, event: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  lastSentFrame(): Record<string, unknown> {
    const last = this.sent.at(-1);
    if (!last) throw new Error("no frame sent yet");
    return JSON.parse(last);
  }
}

function fakeFetchReturningToken() {
  return vi.fn(async () => ({
    ok: true,
    json: async () => ({ roomId: "01", clientId: "client-a", token: "fake-token" }),
  })) as unknown as typeof fetch;
}

describe("WebSocketTransport", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("getSnapshot is pure and stable: same object until the room changes, and it never connects", async () => {
    const sockets: FakeWebSocket[] = [];
    const fetchImpl = fakeFetchReturningToken();
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl,
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });

    // useSyncExternalStore calls getSnapshot repeatedly during render. A new object per call
    // made React re-render until it aborted (error #185) in gateway mode.
    const first = transport.getSnapshot("01");
    expect(transport.getSnapshot("01")).toBe(first);
    expect(transport.getSnapshot("02")).toBe(transport.getSnapshot("02"));
    await Promise.resolve();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(transport.status).toBe("disconnected");

    transport.setDraft("01", "x");
    const afterDraft = transport.getSnapshot("01");
    expect(afterDraft).not.toBe(first);
    expect(transport.getSnapshot("01")).toBe(afterDraft);

    transport.activate("01");
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    transport.dispose();
  });

  it("shows the sender's own message when the server echoes it (the server broadcasts to every participant)", async () => {
    const sockets: FakeWebSocket[] = [];
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: fakeFetchReturningToken(),
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });
    transport.activate("01");
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    const ws = sockets[0]!;
    ws.dispatch("open", {});
    ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });
    transport.sendMessage("01", "mine");
    ws.dispatch("message", { data: JSON.stringify({ type: "ack", idempotencyId: "x", sequence: 1 }) });
    ws.dispatch("message", { data: JSON.stringify({ type: "message", sequence: 1, id: "m1", authorClientId: "client-a", text: "mine", sentAt: 5 }) });
    expect(transport.getSnapshot("01").messages).toEqual([{ id: "m1", authorLabel: "Ren Ito", authorHandle: "client-a", text: "mine", sentAt: 5, currentUser: true, sequence: 1, authorClientId: "client-a" }]);
    transport.dispose();
  });

  it("starts disconnected and reports connecting/connected as the fake server responds", async () => {
    const sockets: FakeWebSocket[] = [];
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: fakeFetchReturningToken(),
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });

    expect(transport.status).toBe("disconnected");

    transport.activate("01"); // connects
    await vi.waitFor(() => expect(sockets).toHaveLength(1));

    const ws = sockets[0]!;
    ws.dispatch("open", {});
    expect(JSON.parse(ws.sent[0]!)).toMatchObject({ type: "join", roomId: "01", clientId: "client-a" });

    ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });
    expect(transport.status).toBe("connected");

    transport.dispose();
  });

  it("delivers a broadcast message into the room snapshot and dedups by id", async () => {
    const sockets: FakeWebSocket[] = [];
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: fakeFetchReturningToken(),
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });

    transport.activate("01");
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    const ws = sockets[0]!;
    ws.dispatch("open", {});
    ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });

    const messageFrame = { type: "message", sequence: 1, id: "msg-1", authorClientId: "client-b", text: "hi", sentAt: 1 };
    ws.dispatch("message", { data: JSON.stringify(messageFrame) });
    ws.dispatch("message", { data: JSON.stringify(messageFrame) }); // duplicate delivery

    expect(transport.getSnapshot("01").messages).toHaveLength(1);
    expect(transport.getSnapshot("01").messages[0]).toMatchObject({ id: "msg-1", text: "hi", currentUser: false });

    transport.dispose();
  });

  it("queues a send made before connecting, clears the draft, and sends it once joined", async () => {
    const sockets: FakeWebSocket[] = [];
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: fakeFetchReturningToken(),
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });

    transport.setDraft("01", "hello");
    transport.sendMessage("01", "hello"); // not connected yet: queued, not sent, not a throw
    expect(transport.getSnapshot("01")).toMatchObject({ draft: "", pending: [{ text: "hello" }] });

    transport.activate("01");
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    const ws = sockets[0]!;
    ws.dispatch("open", {});
    expect(ws.sent.map((raw) => JSON.parse(raw).type)).toEqual(["join"]);
    ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });

    expect(ws.lastSentFrame()).toMatchObject({ type: "send", text: "hello" });

    transport.dispose();
  });

  it("a send frame carries exactly the protocol keys: no Typelex reading, draft analysis, or override (R6)", async () => {
    const sockets: FakeWebSocket[] = [];
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: fakeFetchReturningToken(),
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });
    transport.activate("01");
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    const ws = sockets[0]!;
    ws.dispatch("open", {});
    ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });

    // Text the engine reads as a strong reading, so leaking it would be visible.
    transport.sendMessage("01", "I’m furious");
    const frames = ws.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
    expect(Object.keys(ws.lastSentFrame()).sort()).toEqual(["idempotencyId", "protocolVersion", "text", "type"]);
    for (const f of frames) {
      expect(JSON.stringify(f)).not.toMatch(/emotion|decision|confidence|intensity|evidence|typelex|override/i);
    }
    transport.dispose();
  });

  it("reconnects with a resume frame carrying the last-seen sequence after a disconnect", async () => {
    const sockets: FakeWebSocket[] = [];
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: fakeFetchReturningToken(),
      reconnectDelayMs: 1000,
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    });

    transport.activate("01");
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    sockets[0]!.dispatch("open", {});
    sockets[0]!.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });
    sockets[0]!.dispatch("message", {
      data: JSON.stringify({ type: "message", sequence: 1, id: "m1", authorClientId: "client-b", text: "hi", sentAt: 1 }),
    });

    sockets[0]!.dispatch("close", {});
    expect(transport.status).toBe("disconnected");

    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(sockets).toHaveLength(2));
    sockets[1]!.dispatch("open", {});
    expect(JSON.parse(sockets[1]!.sent[0]!)).toMatchObject({ type: "resume", lastSeenSequence: 1 });

    transport.dispose();
  });

  it("reports disconnected without throwing when the token request fails", async () => {
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "client-a",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as unknown as typeof fetch,
      createWebSocket: () => new FakeWebSocket(),
    });

    transport.activate("01");
    await vi.waitFor(() => expect(transport.status).toBe("disconnected"));

    transport.dispose();
  });

  describe("reliability", () => {
    function setup(extra: Partial<Parameters<typeof createWebSocketTransport>[0]> = {}) {
      const sockets: FakeWebSocket[] = [];
      const fetchImpl = fakeFetchReturningToken();
      const transport = createWebSocketTransport({
        gatewayHttpUrl: "https://gateway.example",
        clientId: "client-a",
        authorLabel: "Ren Ito",
        authorHandle: "ren.noir",
        fetchImpl,
        reconnectDelayMs: 1000,
        random: () => 0,
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
        ...extra,
      });
      const connectSocket = async (n: number) => {
        await vi.waitFor(() => expect(sockets).toHaveLength(n));
        const ws = sockets[n - 1]!;
        ws.readyState = 1;
        ws.dispatch("open", {});
        return ws;
      };
      const joined = (ws: FakeWebSocket, sequence = 0) => ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence }) });
      return { sockets, fetchImpl, transport, connectSocket, joined };
    }
    const framesOf = (ws: FakeWebSocket) => ws.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);

    it("pings an open connection and reconnects when the server goes silent", async () => {
      const { sockets, transport, connectSocket, joined } = setup({ heartbeatIntervalMs: 1000, heartbeatTimeoutMs: 500 });
      transport.activate("01");
      const ws = await connectSocket(1);
      joined(ws);
      await vi.advanceTimersByTimeAsync(1000);
      expect(framesOf(ws).at(-1)).toEqual({ type: "ping" });
      ws.dispatch("message", { data: JSON.stringify({ type: "pong" }) });
      await vi.advanceTimersByTimeAsync(600);
      expect(transport.status).toBe("connected"); // a pong cancels the deadline
      await vi.advanceTimersByTimeAsync(1000); // next ping, then silence
      await vi.advanceTimersByTimeAsync(500);
      expect(transport.status).toBe("disconnected");
      await vi.advanceTimersByTimeAsync(1000);
      await vi.waitFor(() => expect(sockets).toHaveLength(2));
      transport.dispose();
    });

    it("backs off on consecutive failures and resets after a successful join", async () => {
      const failing = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;
      const { transport } = setup({ fetchImpl: failing });
      transport.activate("01");
      await vi.waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
      // failures 1 → 2000 ms, 2 → 4000 ms, 3 → 8000 ms
      for (const [wait, calls] of [[1999, 1], [1, 2], [3999, 2], [1, 3], [7999, 3], [1, 4]] as const) {
        await vi.advanceTimersByTimeAsync(wait);
        expect(failing).toHaveBeenCalledTimes(calls);
      }
      transport.dispose();
    });

    it("never waits longer than maxReconnectDelayMs", async () => {
      const failing = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;
      const { transport } = setup({ fetchImpl: failing, maxReconnectDelayMs: 3000, random: () => 1 });
      transport.activate("01");
      await vi.waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
      for (let i = 2; i <= 6; i++) {
        await vi.advanceTimersByTimeAsync(3000);
        expect(failing).toHaveBeenCalledTimes(i);
      }
      transport.dispose();
    });

    it("a rejected join drops the socket and retries with a fresh token", async () => {
      const { sockets, fetchImpl, transport, connectSocket } = setup();
      transport.activate("01");
      const ws = await connectSocket(1);
      ws.dispatch("message", { data: JSON.stringify({ type: "error", code: "unauthorized", message: "expired" }) });
      expect(ws.readyState).toBe(3);
      expect(transport.status).toBe("disconnected");
      await vi.advanceTimersByTimeAsync(2000);
      await vi.waitFor(() => expect(sockets).toHaveLength(2));
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      transport.dispose();
    });

    it("re-sends an unacknowledged message after reconnecting, with the same idempotencyId", async () => {
      const { transport, connectSocket, joined } = setup();
      transport.activate("01");
      const first = await connectSocket(1);
      joined(first);
      transport.sendMessage("01", "survives a drop");
      const sent = framesOf(first).find((f) => f.type === "send")!;
      first.dispatch("close", {});
      await vi.advanceTimersByTimeAsync(1000);
      const second = await connectSocket(2);
      joined(second);
      const resent = framesOf(second).filter((f) => f.type === "send");
      expect(resent).toEqual([sent]);
      second.dispatch("message", { data: JSON.stringify({ type: "ack", idempotencyId: sent.idempotencyId, sequence: 1 }) });
      second.dispatch("close", {});
      await vi.advanceTimersByTimeAsync(1000);
      const third = await connectSocket(3);
      joined(third);
      expect(framesOf(third).filter((f) => f.type === "send")).toEqual([]); // acked: not sent again
      transport.dispose();
    });

    it("retries a rate-limited send after a delay with the same idempotencyId", async () => {
      const { transport, connectSocket, joined } = setup({ rateLimitRetryMs: 500 });
      transport.activate("01");
      const ws = await connectSocket(1);
      joined(ws);
      transport.sendMessage("01", "busy room");
      const sent = framesOf(ws).find((f) => f.type === "send")!;
      ws.dispatch("message", { data: JSON.stringify({ type: "error", code: "rate_limited", message: "slow", idempotencyId: sent.idempotencyId }) });
      expect(framesOf(ws).filter((f) => f.type === "send")).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(500);
      expect(framesOf(ws).filter((f) => f.type === "send")).toEqual([sent, sent]);
      expect(transport.status).toBe("connected");
      transport.dispose();
    });

    it("puts the text of a send the server won't accept back in an empty draft", async () => {
      const { transport, connectSocket, joined } = setup();
      transport.activate("01");
      const ws = await connectSocket(1);
      joined(ws);
      transport.sendMessage("01", "rejected text");
      expect(transport.getSnapshot("01").draft).toBe("");
      const sent = framesOf(ws).find((f) => f.type === "send")!;
      ws.dispatch("message", { data: JSON.stringify({ type: "error", code: "too_large", message: "big", idempotencyId: sent.idempotencyId }) });
      expect(transport.getSnapshot("01").draft).toBe("rejected text");
      expect(transport.getSnapshot("01").pending).toEqual([]);
      expect(transport.status).toBe("connected");
      transport.dispose();
    });

    describe("outbox", () => {
      const memoryStore = () => {
        const data = new Map<string, string>();
        return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
      };
      const sends = (ws: FakeWebSocket) => framesOf(ws).filter((f) => f.type === "send");
      const ack = (ws: FakeWebSocket, f: Record<string, unknown>, sequence: number) =>
        ws.dispatch("message", { data: JSON.stringify({ type: "ack", idempotencyId: f.idempotencyId, sequence }) });
      const echo = (ws: FakeWebSocket, f: Record<string, unknown>, sequence: number) =>
        ws.dispatch("message", { data: JSON.stringify({ type: "message", sequence, id: `m${sequence}`, authorClientId: "client-a", text: f.text, sentAt: sequence }) });
      const pendingTexts = (t: ReturnType<typeof setup>["transport"]) => (t.getSnapshot("01").pending ?? []).map((p) => p.text);

      it("queues messages written while disconnected and sends them in order, one at a time, after reconnecting", async () => {
        const { transport, connectSocket, joined } = setup({ outboxStore: memoryStore() });
        transport.activate("01");
        const first = await connectSocket(1);
        joined(first);
        first.dispatch("close", {});
        expect(transport.status).toBe("disconnected");

        transport.sendMessage("01", "first while away");
        transport.sendMessage("01", "second while away");
        expect(pendingTexts(transport)).toEqual(["first while away", "second while away"]);
        expect(transport.getSnapshot("01").draft).toBe("");

        await vi.advanceTimersByTimeAsync(1000);
        const second = await connectSocket(2);
        expect(sends(second)).toEqual([]); // nothing before the room accepts the resume
        joined(second);
        expect(sends(second).map((f) => f.text)).toEqual(["first while away"]); // one on the wire
        ack(second, sends(second)[0]!, 1);
        expect(sends(second).map((f) => f.text)).toEqual(["first while away", "second while away"]);
        ack(second, sends(second)[1]!, 2);

        // Acknowledged entries stay visible until their message arrives, then make way for it.
        expect(pendingTexts(transport)).toEqual(["first while away", "second while away"]);
        echo(second, sends(second)[0]!, 1);
        expect(transport.getSnapshot("01").messages.map((m) => m.text)).toEqual(["first while away"]);
        expect(pendingTexts(transport)).toEqual(["second while away"]);
        echo(second, sends(second)[1]!, 2);
        expect(transport.getSnapshot("01").messages.map((m) => m.text)).toEqual(["first while away", "second while away"]);
        expect(pendingTexts(transport)).toEqual([]);
        transport.dispose();
      });

      it("keeps a rate-limited message ahead of the ones queued behind it", async () => {
        const { transport, connectSocket, joined } = setup({ rateLimitRetryMs: 500, outboxStore: null });
        transport.activate("01");
        const ws = await connectSocket(1);
        joined(ws);
        transport.sendMessage("01", "one");
        transport.sendMessage("01", "two");
        const one = sends(ws)[0]!;
        ws.dispatch("message", { data: JSON.stringify({ type: "error", code: "rate_limited", message: "slow", idempotencyId: one.idempotencyId }) });
        expect(sends(ws).map((f) => f.text)).toEqual(["one"]);
        await vi.advanceTimersByTimeAsync(500);
        expect(sends(ws).map((f) => f.text)).toEqual(["one", "one"]);
        ack(ws, one, 1);
        expect(sends(ws).map((f) => f.text)).toEqual(["one", "one", "two"]);
        transport.dispose();
      });

      it("keeps the queue across a reload in this tab, and drops a re-send the room already has", async () => {
        const store = memoryStore();
        const before = setup({ outboxStore: store });
        before.transport.activate("01");
        await vi.waitFor(() => expect(before.sockets).toHaveLength(1)); // never opens: offline
        before.transport.sendMessage("01", "written offline");
        expect(store.data.get(OUTBOX_KEY)).toContain("written offline");
        const queuedId = before.transport.getSnapshot("01").pending![0]!.id;
        before.transport.dispose();

        const after = setup({ outboxStore: store });
        expect(pendingTexts(after.transport)).toEqual(["written offline"]);
        after.transport.activate("01");
        const ws = await after.connectSocket(1);
        after.joined(ws);
        const resent = sends(ws)[0]!;
        expect(resent).toMatchObject({ idempotencyId: queuedId, text: "written offline" });
        // The room's history already holds it (sent before the reload); the server dedups and acks.
        echo(ws, resent, 7);
        ack(ws, resent, 7);
        expect(pendingTexts(after.transport)).toEqual([]);
        expect(after.transport.getSnapshot("01").messages.map((m) => m.text)).toEqual(["written offline"]);
        expect(store.data.has(OUTBOX_KEY)).toBe(false);
        after.transport.dispose();
      });

      it("ignores a stored queue from another client id or with malformed entries", () => {
        const store = memoryStore();
        store.setItem(OUTBOX_KEY, JSON.stringify({ clientId: "someone-else", rooms: { "01": [{ id: "a", text: "not mine", queuedAt: 1 }] } }));
        expect(setup({ outboxStore: store }).transport.getSnapshot("01").pending).toBeUndefined();
        store.setItem(OUTBOX_KEY, JSON.stringify({ clientId: "client-a", rooms: { "01": [{ id: "ok-1", text: "kept", queuedAt: 1 }, { id: "<bad>", text: "x", queuedAt: 1 }, { id: "ok-2", text: 5 }] } }));
        expect(pendingTexts(setup({ outboxStore: store }).transport)).toEqual(["kept"]);
        store.setItem(OUTBOX_KEY, "{not json");
        expect(setup({ outboxStore: store }).transport.getSnapshot("01").pending).toBeUndefined();
      });

      it("caps the queue per room: past the cap the text stays in the draft", () => {
        const { transport } = setup({ outboxStore: null });
        for (let i = 0; i < MAX_OUTBOX_PER_ROOM; i++) transport.sendMessage("01", `m${i}`);
        transport.setDraft("01", "one too many");
        transport.sendMessage("01", "one too many");
        expect(transport.getSnapshot("01").pending).toHaveLength(MAX_OUTBOX_PER_ROOM);
        expect(transport.getSnapshot("01").draft).toBe("one too many");
        transport.dispose();
      });
    });
  });

  describe("private rooms, presence, and typing", () => {
    type Reply = { status: number; body: Record<string, unknown> };
    function setup(replies: (body: Record<string, unknown>) => Reply, extra: Partial<Parameters<typeof createWebSocketTransport>[0]> = {}) {
      const sockets: FakeWebSocket[] = [];
      const requests: Record<string, unknown>[] = [];
      const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        requests.push(body);
        const r = replies(body);
        return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
      }) as unknown as typeof fetch;
      const store = new Map<string, string>();
      const passStore = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
      const transport = createWebSocketTransport({
        gatewayHttpUrl: "https://gateway.example",
        clientId: "client-a",
        authorLabel: "Ren Ito",
        authorHandle: "ren.noir",
        fetchImpl,
        passStore,
        random: () => 0,
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
        ...extra,
      });
      const open = async (n: number) => {
        await vi.waitFor(() => expect(sockets).toHaveLength(n));
        const ws = sockets[n - 1]!;
        ws.readyState = 1;
        ws.dispatch("open", {});
        ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0 }) });
        return ws;
      };
      return { sockets, requests, fetchImpl, store, transport, open };
    }
    const framesOf = (ws: FakeWebSocket) => ws.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
    const privateRoom = (password: string) => (body: Record<string, unknown>): Reply =>
      body.password === undefined
        ? { status: 401, body: { error: "password_required" } }
        : body.password === password
          ? { status: 200, body: { token: "tok", expiresAt: Date.now() + 3600_000 } }
          : { status: 401, body: { error: "password_rejected" } };

    it("asks for a password, rejects a wrong one, and joins with the right one without retry loops", async () => {
      const { requests, sockets, transport, open } = setup(privateRoom("correct horse"));
      transport.activate("01");
      await vi.waitFor(() => expect(transport.getSnapshot("01").access).toBe("password_required"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(requests).toHaveLength(1); // waiting on the user, not polling
      transport.setRoomPassword("01", "wrong horse");
      await vi.waitFor(() => expect(transport.getSnapshot("01").access).toBe("password_rejected"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(requests).toHaveLength(2);
      expect(sockets).toHaveLength(0);
      transport.setRoomPassword("01", "correct horse");
      await open(1);
      expect(transport.getSnapshot("01").access).toBe("granted");
      expect(transport.status).toBe("connected");
      transport.dispose();
    });

    it("reuses the room pass for reconnects and keeps it across a reload, never storing the password", async () => {
      const first = setup(privateRoom("correct horse"));
      first.transport.activate("01");
      await vi.waitFor(() => expect(first.transport.getSnapshot("01").access).toBe("password_required"));
      first.transport.setRoomPassword("01", "correct horse");
      const ws = await first.open(1);
      ws.dispatch("close", {});
      await vi.advanceTimersByTimeAsync(2000);
      await first.open(2);
      expect(first.requests).toHaveLength(2); // the reconnect used the pass
      expect([...first.store.values()].join()).not.toContain("correct horse");
      first.transport.dispose();

      // A reload in the same tab: a new transport over the same sessionStorage.
      const second = setup(privateRoom("correct horse"));
      for (const [k, v] of first.store) second.store.set(k, v);
      second.transport.activate("01");
      await second.open(1);
      expect(second.requests).toHaveLength(0);
      second.transport.dispose();
    });

    it("forgets a pass the server rejects, so a private room asks for its password again", async () => {
      const { requests, sockets, store, transport, open } = setup(privateRoom("correct horse"));
      transport.activate("01");
      await vi.waitFor(() => expect(transport.getSnapshot("01").access).toBe("password_required"));
      transport.setRoomPassword("01", "correct horse");
      const ws = await open(1);
      ws.dispatch("close", {});
      await vi.advanceTimersByTimeAsync(2000);
      await vi.waitFor(() => expect(sockets).toHaveLength(2));
      // The server no longer accepts the cached token (e.g. its secret was rotated).
      const second = sockets[1]!;
      second.readyState = 1;
      second.dispatch("open", {});
      second.dispatch("message", { data: JSON.stringify({ type: "error", code: "unauthorized", message: "expired" }) });
      expect([...store.values()].join()).not.toContain("tok");
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() => expect(transport.getSnapshot("01").access).toBe("password_required"));
      expect(requests.at(-1)).toEqual({ clientId: "client-a" });
      transport.dispose();
    });

    it("reports a room that doesn't exist and doesn't retry", async () => {
      const { requests, transport } = setup(() => ({ status: 404, body: { error: "not_found" } }));
      transport.activate("zzzzzzzzzz");
      await vi.waitFor(() => expect(transport.getSnapshot("zzzzzzzzzz").access).toBe("not_found"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(requests).toHaveLength(1);
      transport.dispose();
    });

    it("sends the display name on join and shows other authors by their name", async () => {
      const { transport, open } = setup(() => ({ status: 200, body: { token: "t", expiresAt: Date.now() + 3600_000 } }), { displayName: "Ren" });
      transport.activate("01");
      const ws = await open(1);
      expect(framesOf(ws)[0]).toMatchObject({ type: "join", displayName: "Ren" });
      ws.dispatch("message", { data: JSON.stringify({ type: "message", sequence: 1, id: "m1", authorClientId: "bobbobbob", text: "hi", sentAt: 1, authorName: "Bob" }) });
      ws.dispatch("message", { data: JSON.stringify({ type: "message", sequence: 2, id: "m2", authorClientId: "caf3babe", text: "old", sentAt: 2 }) });
      ws.dispatch("message", { data: JSON.stringify({ type: "message", sequence: 3, id: "m3", authorClientId: "client-a", text: "mine", sentAt: 3, authorName: "Old name" }) });
      expect(transport.getSnapshot("01").messages.map((m) => m.authorLabel)).toEqual(["Bob", "Guest CAF3", "Ren"]);
      transport.dispose();
    });

    it("a new display name rejoins to announce it", async () => {
      const { transport, open } = setup(() => ({ status: 200, body: { token: "t", expiresAt: Date.now() + 3600_000 } }), { displayName: "Ren" });
      transport.activate("01");
      await open(1);
      transport.setDisplayName("Ren Ito");
      const second = await open(2);
      expect(framesOf(second)[0]).toMatchObject({ type: "resume", displayName: "Ren Ito" });
      transport.dispose();
    });

    it("tracks presence from the server", async () => {
      const { transport, open } = setup(() => ({ status: 200, body: { token: "t", expiresAt: Date.now() + 3600_000 } }));
      transport.activate("01");
      const ws = await open(1);
      ws.dispatch("message", { data: JSON.stringify({ type: "presence", participants: [{ clientId: "client-a", displayName: "Ren" }, { clientId: "b", displayName: "Bob" }] }) });
      expect(transport.getSnapshot("01").participants).toEqual([{ clientId: "client-a", displayName: "Ren" }, { clientId: "b", displayName: "Bob" }]);
      transport.dispose();
    });

    it("shows remote typists, ignores its own other tabs, and expires a typist after 6 s", async () => {
      const { transport, open } = setup(() => ({ status: 200, body: { token: "t", expiresAt: Date.now() + 3600_000 } }));
      transport.activate("01");
      const ws = await open(1);
      const typing = (clientId: string, displayName: string, active: boolean) => ws.dispatch("message", { data: JSON.stringify({ type: "typing", clientId, displayName, active }) });
      typing("b", "Bob", true);
      typing("client-a", "Ren", true);
      typing("c", "Cy", true);
      expect(transport.getSnapshot("01").typing).toEqual([{ clientId: "b", displayName: "Bob" }, { clientId: "c", displayName: "Cy" }]);
      typing("c", "Cy", false);
      expect(transport.getSnapshot("01").typing).toEqual([{ clientId: "b", displayName: "Bob" }]);
      await vi.advanceTimersByTimeAsync(4000);
      typing("b", "Bob", true); // a refresh restarts Bob's 6 s
      await vi.advanceTimersByTimeAsync(4000);
      expect(transport.getSnapshot("01").typing).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2000);
      expect(transport.getSnapshot("01").typing).toEqual([]);
      transport.dispose();
    });

    it("throttles its own typing signal, stops after 5 idle seconds, and stops silently on send", async () => {
      const { transport, open } = setup(() => ({ status: 200, body: { token: "t", expiresAt: Date.now() + 3600_000 } }));
      transport.activate("01");
      const ws = await open(1);
      const typingFrames = () => framesOf(ws).filter((f) => f.type === "typing").map((f) => f.active);
      transport.setTyping("01", true);
      await vi.advanceTimersByTimeAsync(1000);
      transport.setTyping("01", true);
      expect(typingFrames()).toEqual([true]);
      await vi.advanceTimersByTimeAsync(2500);
      transport.setTyping("01", true);
      expect(typingFrames()).toEqual([true, true]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(typingFrames()).toEqual([true, true, false]);
      transport.setTyping("01", true);
      transport.sendMessage("01", "done");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(typingFrames()).toEqual([true, true, false, true]); // the server ends typing on send
      transport.setTyping("01", false);
      expect(typingFrames()).toEqual([true, true, false, true]);
      transport.dispose();
    });
  });
});

describe("WebSocketTransport: identity, room keys, and moderation", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  type Reply = { status: number; body: Record<string, unknown> };
  function setup(replies: (body: Record<string, unknown>) => Reply, extra: Partial<Parameters<typeof createWebSocketTransport>[0]> = {}) {
    const sockets: FakeWebSocket[] = [];
    const requests: Record<string, unknown>[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      requests.push(body);
      const r = replies(body);
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
    }) as unknown as typeof fetch;
    const keys = new Map<string, string>();
    const keyStore = { getItem: (k: string) => keys.get(k) ?? null, setItem: (k: string, v: string) => void keys.set(k, v) };
    const transport = createWebSocketTransport({
      gatewayHttpUrl: "https://gateway.example",
      clientId: "placeholder",
      authorLabel: "Ren Ito",
      authorHandle: "ren.noir",
      fetchImpl,
      passStore: null,
      outboxStore: null,
      keyStore,
      random: () => 0,
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
      ...extra,
    });
    const open = async (n: number, role?: string) => {
      await vi.waitFor(() => expect(sockets).toHaveLength(n));
      const ws = sockets[n - 1]!;
      ws.readyState = 1;
      ws.dispatch("open", {});
      ws.dispatch("message", { data: JSON.stringify({ type: "joined", roomId: "01", sequence: 0, ...(role ? { role } : {}) }) });
      return ws;
    };
    const frame = (ws: FakeWebSocket, f: Record<string, unknown>) => ws.dispatch("message", { data: JSON.stringify(f) });
    return { sockets, requests, transport, open, frame, keys };
  }
  const OWNER_KEY = `o_${"a".repeat(43)}`;
  const ok = (extra: Record<string, unknown> = {}): Reply => ({ status: 200, body: { token: "tok", expiresAt: Date.now() + 3600_000, ...extra } });

  it("adopts the identity the server issues, and presents it with its key afterwards", async () => {
    const onIdentity = vi.fn();
    const { transport, requests, open, frame } = setup(() => ok({ clientId: "issued-1", clientKey: "key-1" }), { onIdentity });
    transport.activate("01");
    const ws = await open(1);
    expect(requests[0]).toEqual({ clientId: "placeholder" });
    expect(onIdentity).toHaveBeenCalledWith({ clientId: "issued-1", clientKey: "key-1" });
    expect(transport.clientId).toBe("issued-1");
    expect(JSON.parse(ws.sent[0]!)).toMatchObject({ type: "join", clientId: "issued-1" });
    frame(ws, { type: "message", sequence: 1, id: "m1", authorClientId: "issued-1", text: "mine", sentAt: 1 });
    expect(transport.getSnapshot("01").messages[0]).toMatchObject({ currentUser: true, sequence: 1, authorClientId: "issued-1" });
    transport.dispose();
  });

  it("sends a held room key with the token request, and keeps it across a new transport", async () => {
    const { transport, requests, open, keys } = setup((b) => (b.roomKey === OWNER_KEY ? ok({ role: "owner" }) : ok()));
    transport.setRoomKey("01", OWNER_KEY);
    transport.activate("01");
    await open(1, "owner");
    expect(requests.at(-1)).toMatchObject({ roomKey: OWNER_KEY });
    expect(transport.getSnapshot("01")).toMatchObject({ role: "owner", heldKey: OWNER_KEY });
    expect(JSON.parse(keys.get(ROOM_KEYS_KEY)!)).toEqual({ "01": OWNER_KEY });
    transport.dispose();
  });

  it("reports a wrong key just entered, but quietly drops a stored key that stopped working", async () => {
    const rejectKeys = (b: Record<string, unknown>): Reply => (b.roomKey ? { status: 403, body: { error: "key_rejected" } } : ok());
    const fresh = setup(rejectKeys);
    fresh.transport.activate("01");
    await fresh.open(1);
    fresh.transport.setRoomKey("01", OWNER_KEY);
    await vi.waitFor(() => expect(fresh.transport.getSnapshot("01").access).toBe("key_rejected"));
    expect(fresh.transport.getSnapshot("01").heldKey).toBeUndefined();
    fresh.transport.dispose();

    const storedKeys = new Map([[ROOM_KEYS_KEY, JSON.stringify({ "01": OWNER_KEY })]]);
    const again = setup(rejectKeys, { keyStore: { getItem: (k) => storedKeys.get(k) ?? null, setItem: (k, v) => void storedKeys.set(k, v) } });
    again.transport.activate("01");
    await again.open(1);
    expect(again.requests.map((r) => r.roomKey)).toEqual([OWNER_KEY, undefined]);
    expect(again.transport.getSnapshot("01").access).toBe("granted");
    again.transport.dispose();
  });

  it("stops at banned and locked rooms instead of retrying", async () => {
    for (const error of ["banned", "locked"] as const) {
      const { transport, requests } = setup(() => ({ status: 403, body: { error } }));
      transport.activate("01");
      await vi.waitFor(() => expect(transport.getSnapshot("01").access).toBe(error));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(requests).toHaveLength(1);
      transport.dispose();
    }
  });

  it("removed: no automatic reconnect; retryAccess joins again", async () => {
    const { transport, sockets, open, frame } = setup(() => ok());
    transport.activate("01");
    const ws = await open(1);
    frame(ws, { type: "removed", reason: "removed" });
    ws.dispatch("close", {});
    expect(transport.getSnapshot("01").access).toBe("removed");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
    transport.retryAccess("01");
    await open(2);
    expect(transport.getSnapshot("01").access).toBe("granted");
    transport.dispose();
  });

  it("password_changed: forgets the pass and waits for the new password", async () => {
    const { transport, requests, open, frame } = setup((b) => (b.password === "new password" ? ok() : { status: 401, body: { error: "password_required" } }));
    transport.setRoomPassword("01", "new password");
    transport.activate("01");
    const ws = await open(1);
    frame(ws, { type: "removed", reason: "password_changed" });
    ws.dispatch("close", {});
    expect(transport.getSnapshot("01").access).toBe("password_changed");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requests).toHaveLength(1);
    transport.setRoomPassword("01", "new password");
    await open(2);
    expect(requests.at(-1)).toMatchObject({ password: "new password" });
    transport.dispose();
  });

  it("applies deletions, management state, roles, and moderation outcomes", async () => {
    const keys = new Map([[ROOM_KEYS_KEY, JSON.stringify({ "01": `m_${"b".repeat(43)}` })]]);
    const t = setup(() => ok({ role: "moderator" }), { keyStore: { getItem: (k) => keys.get(k) ?? null, setItem: (k, v) => void keys.set(k, v) } });
    t.transport.activate("01");
    const ws = await t.open(1, "moderator");
    t.frame(ws, { type: "message", sequence: 1, id: "m1", authorClientId: "x", text: "a", sentAt: 1 });
    t.frame(ws, { type: "message", sequence: 2, id: "m2", authorClientId: "x", text: "b", sentAt: 2 });
    t.frame(ws, { type: "message_deleted", sequence: 1, id: "m1" });
    expect(t.transport.getSnapshot("01").messages.map((m) => m.id)).toEqual(["m2"]);
    t.frame(ws, { type: "admin", locked: true, hasPassword: false, bans: [], audit: [] });
    expect(t.transport.getSnapshot("01").admin).toEqual({ locked: true, hasPassword: false, bans: [], audit: [] });

    t.transport.moderate("01", { action: "delete_message", sequence: 2 });
    expect(JSON.parse(ws.sent.at(-1)!)).toEqual({ type: "moderate", action: "delete_message", sequence: 2 });
    t.frame(ws, { type: "moderation_result", action: "delete_message", ok: true, message: "Message removed." });
    expect(t.transport.getSnapshot("01").moderationResult).toMatchObject({ ok: true, message: "Message removed." });

    t.frame(ws, { type: "role", role: "participant" });
    expect(t.transport.getSnapshot("01")).toMatchObject({ role: "participant", admin: undefined, heldKey: undefined });
    expect(JSON.parse(keys.get(ROOM_KEYS_KEY)!)).toEqual({});

    ws.dispatch("close", {});
    t.transport.moderate("01", { action: "lock" });
    expect(t.transport.getSnapshot("01").moderationResult).toMatchObject({ ok: false, message: "Not connected. Try again once the room is connected." });
    t.transport.dispose();
  });

  describe("opening a room", () => {
    function setup(fetchImpl = fakeFetchReturningToken()) {
      const sockets: FakeWebSocket[] = [];
      const transport = createWebSocketTransport({
        gatewayHttpUrl: "https://gateway.example",
        clientId: "client-a",
        clientKey: "key-a",
        authorLabel: "Ren Ito",
        authorHandle: "ren.noir",
        fetchImpl,
        passStore: null,
        outboxStore: null,
        keyStore: null,
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
      });
      return { transport, sockets, fetchImpl };
    }
    const message = (sequence: number) => ({ data: JSON.stringify({ type: "message", sequence, id: `m${sequence}`, authorClientId: "client-b", text: `text ${sequence}`, sentAt: sequence }) });
    const joined = (roomId: string, sequence: number) => ({ data: JSON.stringify({ type: "joined", roomId, sequence }) });

    it("publishes the replayed history once, when its last message arrives", async () => {
      const t = setup();
      const listener = vi.fn();
      t.transport.subscribe(listener);
      t.transport.activate("01");
      await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
      const ws = t.sockets[0]!;
      ws.dispatch("open", {});
      ws.dispatch("message", joined("01", 3));
      expect(t.transport.getSnapshot("01").historyLoaded).toBeUndefined();
      listener.mockClear();
      ws.dispatch("message", message(1));
      ws.dispatch("message", message(2));
      expect(listener).not.toHaveBeenCalled();
      ws.dispatch("message", message(3));
      expect(listener).toHaveBeenCalledTimes(1);
      expect(t.transport.getSnapshot("01")).toMatchObject({ historyLoaded: true });
      expect(t.transport.getSnapshot("01").messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
      // After the replay, every message is published as it arrives.
      ws.dispatch("message", message(4));
      expect(listener).toHaveBeenCalledTimes(2);
      t.transport.dispose();
    });

    it("an empty room is loaded as soon as it's joined", async () => {
      const t = setup();
      t.transport.activate("01");
      await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
      t.sockets[0]!.dispatch("open", {});
      t.sockets[0]!.dispatch("message", joined("01", 0));
      expect(t.transport.getSnapshot("01").historyLoaded).toBe(true);
      t.transport.dispose();
    });

    it("stops waiting for history that never arrives (the newest messages were deleted)", async () => {
      const t = setup();
      const listener = vi.fn();
      t.transport.activate("01");
      await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
      const ws = t.sockets[0]!;
      ws.dispatch("open", {});
      ws.dispatch("message", joined("01", 3));
      ws.dispatch("message", message(1));
      t.transport.subscribe(listener);
      expect(t.transport.getSnapshot("01").historyLoaded).toBeUndefined();
      vi.advanceTimersByTime(400);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(t.transport.getSnapshot("01")).toMatchObject({ historyLoaded: true });
      expect(t.transport.getSnapshot("01").messages.map((m) => m.id)).toEqual(["m1"]);
      t.transport.dispose();
    });

    it("going back to a room is connecting, not reconnecting, and resumes from what it has", async () => {
      const t = setup();
      t.transport.activate("01");
      await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
      t.sockets[0]!.dispatch("open", {});
      t.sockets[0]!.dispatch("message", joined("01", 1));
      t.sockets[0]!.dispatch("message", message(1));

      t.transport.activate("02");
      expect(t.transport.status).toBe("connecting");
      await vi.waitFor(() => expect(t.sockets).toHaveLength(2));
      t.sockets[1]!.dispatch("open", {});
      t.sockets[1]!.dispatch("message", joined("02", 0));

      t.transport.activate("01");
      expect(t.transport.status).toBe("connecting");
      // What was loaded before is still there while it connects.
      expect(t.transport.getSnapshot("01").messages.map((m) => m.id)).toEqual(["m1"]);
      await vi.waitFor(() => expect(t.sockets).toHaveLength(3));
      t.sockets[2]!.dispatch("open", {});
      expect(JSON.parse(t.sockets[2]!.sent[0]!)).toMatchObject({ type: "resume", roomId: "01", lastSeenSequence: 1 });
      t.sockets[2]!.dispatch("message", joined("01", 1));
      expect(t.transport.status).toBe("connected");
      t.transport.dispose();
    });

    it("prepare fetches a pass for another room once, and never connects", async () => {
      const store = new Map<string, string>();
      const passStore = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
      const fetchImpl = fakeFetchReturningToken();
      const sockets: FakeWebSocket[] = [];
      const transport = createWebSocketTransport({
        gatewayHttpUrl: "https://gateway.example",
        clientId: "client-a",
        clientKey: "key-a",
        authorLabel: "Ren Ito",
        authorHandle: "ren.noir",
        fetchImpl,
        passStore,
        outboxStore: null,
        keyStore: null,
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
      });
      transport.activate("01");
      await vi.waitFor(() => expect(sockets).toHaveLength(1));
      expect(fetchImpl).toHaveBeenCalledTimes(1);

      transport.prepare!("02");
      transport.prepare!("02"); // already in flight
      transport.prepare!("01"); // the open room
      await vi.waitFor(() => expect(store.get("luxe-chat:room-passes:v1")).toContain('"02"'));
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      transport.prepare!("02"); // already has a pass
      await Promise.resolve();
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(sockets).toHaveLength(1);
      expect(transport.status).toBe("connecting");

      // Opening the room uses the pass: no third request.
      transport.activate("02");
      await vi.waitFor(() => expect(sockets).toHaveLength(2));
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      transport.dispose();
    });
  });
});
