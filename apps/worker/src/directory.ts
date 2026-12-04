/**
 * The public room directory: one Durable Object instance (named "directory") that lists public
 * rooms and creates rooms. Private rooms are created here too, but never listed.
 *
 * Internal routes, reachable only through the Worker:
 *   GET  /list     { rooms: RoomSummary[] } — default rooms, then created public rooms, newest first
 *   POST /create   { name, description, visibility, password?, ip } → 201 RoomSummary + ownerKey
 *                  (the owner key goes to the creator only; it's never stored or listed here)
 *
 * Storage: `r:<createdAt>:<roomId>` → RoomSummary for each listed room.
 */
import { BucketMap } from "./buckets";
import { DEFAULT_ROOMS, newRoomCode, roomRequest, type RoomSummary, type RoomVisibility } from "./rooms";

export interface DirectoryEnv {
  readonly ROOM: DurableObjectNamespace;
}

/** Room creation per IP: 3, then one more every 200 seconds (3 per 10 minutes). */
export const CREATE_PER_IP_LIMIT = { capacity: 3, refillPerMs: 1 / 200_000 } as const;
/** How many created public rooms the directory returns. */
export const MAX_LISTED_ROOMS = 200;

export interface CreateRoomInput {
  readonly name: string;
  readonly description: string;
  readonly visibility: RoomVisibility;
  readonly password?: string;
  readonly ip: string;
}

export class DirectoryDurableObject implements DurableObject {
  private readonly createPerIp = new BucketMap(1000, CREATE_PER_IP_LIMIT);

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: DirectoryEnv,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/list" && request.method === "GET") return this.list();
    if (path === "/create" && request.method === "POST") return this.create((await request.json()) as CreateRoomInput);
    return new Response("Not found.", { status: 404 });
  }

  private async list(): Promise<Response> {
    const created = await this.state.storage.list<RoomSummary>({ prefix: "r:", reverse: true, limit: MAX_LISTED_ROOMS });
    return Response.json({ rooms: [...DEFAULT_ROOMS, ...created.values()] });
  }

  private async create(input: CreateRoomInput): Promise<Response> {
    const now = Date.now();
    if (!this.createPerIp.consume(input.ip, now)) {
      return Response.json({ error: "rate_limited", message: "You've created several rooms recently. Try again in a few minutes." }, { status: 429, headers: { "Retry-After": "200" } });
    }
    // A 50-bit code collides with an existing room essentially never. Retry once anyway.
    for (let attempt = 0; attempt < 2; attempt++) {
      const roomId = newRoomCode();
      const stub = this.env.ROOM.get(this.env.ROOM.idFromName(roomId));
      const r = await stub.fetch(
        roomRequest(roomId, "init", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: input.name, description: input.description, visibility: input.visibility, password: input.password, createdAt: now }),
        }),
      );
      if (r.status === 409) continue;
      if (r.status !== 201) return r;
      const { ownerKey, ...rest } = (await r.json()) as RoomSummary & { ownerKey: string };
      const summary: RoomSummary = { roomId: rest.roomId, name: rest.name, description: rest.description, private: rest.private };
      if (!summary.private) await this.state.storage.put(`r:${String(now).padStart(15, "0")}:${roomId}`, summary);
      return Response.json({ ...summary, ownerKey }, { status: 201 });
    }
    return Response.json({ error: "unavailable", message: "Couldn't create the room. Try again." }, { status: 503 });
  }
}
