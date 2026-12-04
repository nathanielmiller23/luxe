/** Room configuration shared by the Worker, the directory, and each room's Durable Object. */
import type { Ban } from "@luxe/protocol";
import type { PasswordRecord } from "./passwords";

export type RoomVisibility = "public" | "private";

/** Stored in the room's own Durable Object under `config`: the authoritative record. */
export interface ModeratorKeyRecord {
  readonly keyId: string;
  /** SHA-256 of the key. The key itself is shown to the owner once and never stored. */
  readonly keyHash: string;
  readonly label?: string;
  readonly createdAt: number;
}

export interface RoomConfig {
  readonly name: string;
  readonly description: string;
  readonly visibility: RoomVisibility;
  readonly password?: PasswordRecord;
  readonly createdAt: number;
  /** SHA-256 of the owner key returned once at creation. Default rooms have no owner. */
  readonly ownerKeyHash?: string;
  readonly moderatorKeys?: readonly ModeratorKeyRecord[];
  readonly bans?: readonly Ban[];
  /** Set while the room is locked: no new join tokens without a room key. */
  readonly lockedAt?: number;
  /** Participant tokens issued before this time are refused. Set when the owner changes the password. */
  readonly accessEpoch?: number;
}

/** What the directory lists, and what `GET /rooms/:id` returns. Never includes the password. */
export interface RoomSummary {
  readonly roomId: string;
  readonly name: string;
  readonly description: string;
  readonly private: boolean;
  /** One of the built-in rooms that exist without being created. */
  readonly default?: boolean;
}

/**
 * Public rooms that exist without being created, so a fresh deployment isn't empty. Their ids
 * match the local demo's rooms. The local-only "03 Archive" has no gateway equivalent.
 */
export const DEFAULT_ROOMS: readonly (RoomSummary & { readonly default: true })[] = [
  { roomId: "01", name: "Velvet Lobby", description: "A low-noise room for the work that continues after hours.", private: false, default: true },
  { roomId: "02", name: "Northbound", description: "A quiet room for cross-team handoffs.", private: false, default: true },
  { roomId: "04", name: "After Hours", description: "Informal, off-the-record conversation.", private: false, default: true },
];

export function defaultRoomConfig(roomId: string): RoomConfig | undefined {
  const d = DEFAULT_ROOMS.find((r) => r.roomId === roomId);
  return d ? { name: d.name, description: d.description, visibility: "public", createdAt: 0 } : undefined;
}

export function summarize(roomId: string, config: RoomConfig): RoomSummary {
  return { roomId, name: config.name, description: config.description, private: config.visibility === "private" };
}

/** 10 characters from a–z and 2–7 (base32, 50 bits). Matches ID_PATTERN. */
export function newRoomCode(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => alphabet[b & 31]).join("");
}

/** The internal request a component sends to a room's Durable Object. Never built from client URLs. */
export function roomRequest(roomId: string, action: "token" | "info" | "init" | "connect", init?: RequestInit): Request {
  return new Request(`https://room.internal/rooms/${roomId}/${action}`, init);
}
