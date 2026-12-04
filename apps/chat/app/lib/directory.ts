/**
 * The gateway's room directory over HTTP: list public rooms, look up a room by code, create a
 * room. Networked mode only. Nothing here touches Typelex or the message transport.
 */
export interface DirectoryRoom {
  readonly roomId: string;
  readonly name: string;
  readonly description: string;
  readonly private: boolean;
  readonly default?: boolean;
}

export interface CreateRoomRequest {
  readonly name: string;
  readonly description: string;
  readonly visibility: "public" | "private";
  readonly password?: string;
}

/** `ownerKey` is returned once, to the creator: it's what makes this browser the room's owner. */
export type CreateRoomResult = { ok: true; room: DirectoryRoom; ownerKey?: string } | { ok: false; message: string };

export interface DirectoryClient {
  list(): Promise<DirectoryRoom[]>;
  /** The room with this code, or null if there's none. Throws on network errors. */
  info(roomId: string): Promise<DirectoryRoom | null>;
  create(input: CreateRoomRequest): Promise<CreateRoomResult>;
}

function isRoom(v: unknown): v is DirectoryRoom {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r.roomId === "string" && typeof r.name === "string" && typeof r.description === "string" && typeof r.private === "boolean";
}

export function createDirectoryClient({ gatewayHttpUrl, fetchImpl = fetch }: { gatewayHttpUrl: string; fetchImpl?: typeof fetch }): DirectoryClient {
  const base = gatewayHttpUrl.replace(/\/+$/, "");
  const messageOf = async (r: Response, fallback: string) => {
    try {
      const body = (await r.json()) as { message?: unknown };
      return typeof body.message === "string" ? body.message : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    async list() {
      const r = await fetchImpl(`${base}/rooms`);
      if (!r.ok) throw new Error(`directory: ${r.status}`);
      const body = (await r.json()) as { rooms?: unknown };
      return Array.isArray(body.rooms) ? body.rooms.filter(isRoom) : [];
    },
    async info(roomId) {
      const r = await fetchImpl(`${base}/rooms/${encodeURIComponent(roomId)}`);
      if (r.status === 404 || r.status === 400) return null;
      if (!r.ok) throw new Error(`room info: ${r.status}`);
      const body: unknown = await r.json();
      return isRoom(body) ? body : null;
    },
    async create(input) {
      let r: Response;
      try {
        r = await fetchImpl(`${base}/rooms`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      } catch {
        return { ok: false, message: "Couldn't reach the server. Check the connection and try again." };
      }
      if (r.status === 201) {
        const body: unknown = await r.json();
        if (isRoom(body)) {
          const { ownerKey, ...room } = body as DirectoryRoom & { ownerKey?: unknown };
          return { ok: true, room, ...(typeof ownerKey === "string" ? { ownerKey } : {}) };
        }
      }
      return { ok: false, message: await messageOf(r, "Couldn't create the room. Try again.") };
    },
  };
}
