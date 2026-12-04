/**
 * Networked-mode identity and the private rooms this browser has joined. Stored in localStorage.
 * Never a password: private rooms are remembered by code and name only.
 */
import { isValidDisplayName } from "@luxe/protocol";
import type { StorageLike } from "./room-repository";

export const DISPLAY_NAME_KEY = "luxe-chat:displayName";
export const JOINED_ROOMS_KEY = "luxe-chat:joined-rooms:v1";
/** The most private rooms remembered; the oldest are forgotten first. */
export const MAX_JOINED_ROOMS = 50;

export interface JoinedRoom {
  readonly roomId: string;
  readonly name: string;
}

export function defaultDisplayName(clientId: string): string {
  return `Guest ${clientId.slice(0, 4).toUpperCase()}`;
}

/** Trims and checks a display name the same way the server does. */
export function cleanDisplayName(name: string): string | null {
  const trimmed = name.trim();
  return isValidDisplayName(trimmed) ? trimmed : null;
}

/** The name this browser's user chose, or null if they never chose one. */
export function loadStoredDisplayName(storage: StorageLike | null): string | null {
  try {
    const stored = storage?.getItem(DISPLAY_NAME_KEY);
    return stored ? cleanDisplayName(stored) : null;
  } catch {
    return null;
  }
}

export function loadDisplayName(storage: StorageLike | null, clientId: string): string {
  return loadStoredDisplayName(storage) ?? defaultDisplayName(clientId);
}

export function saveDisplayName(storage: StorageLike | null, name: string): void {
  try {
    storage?.setItem(DISPLAY_NAME_KEY, name);
  } catch {
    // Best effort.
  }
}

export function loadJoinedRooms(storage: StorageLike | null): JoinedRoom[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(JOINED_ROOMS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r): r is JoinedRoom => typeof r === "object" && r !== null && typeof r.roomId === "string" && typeof r.name === "string").slice(-MAX_JOINED_ROOMS);
  } catch {
    return [];
  }
}

/** Adds (or moves to the end) a joined private room, and returns the new list. */
export function rememberJoinedRoom(storage: StorageLike | null, room: JoinedRoom): JoinedRoom[] {
  const next = [...loadJoinedRooms(storage).filter((r) => r.roomId !== room.roomId), { roomId: room.roomId, name: room.name }].slice(-MAX_JOINED_ROOMS);
  try {
    storage?.setItem(JOINED_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // Best effort.
  }
  return next;
}

export function forgetJoinedRoom(storage: StorageLike | null, roomId: string): JoinedRoom[] {
  const next = loadJoinedRooms(storage).filter((r) => r.roomId !== roomId);
  try {
    storage?.setItem(JOINED_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // Best effort.
  }
  return next;
}
