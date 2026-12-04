"use client";

/**
 * Networked-mode rooms: the public directory, the private rooms this browser has joined, and
 * the create and join-by-code flows. Local mode doesn't use this (its rooms are fixed).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CreateRoomRequest, DirectoryClient, DirectoryRoom } from "./lib/directory";
import { loadJoinedRooms, rememberJoinedRoom, type JoinedRoom } from "./lib/identity";
import type { RoomAccess, Transport } from "./lib/transport";

export interface NetworkedRoom {
  readonly roomId: string;
  readonly name: string;
  readonly description: string;
  readonly private: boolean;
}

export interface NetworkedRooms {
  /** Public rooms from the directory, then this browser's private rooms. Null while loading. */
  readonly rooms: readonly NetworkedRoom[] | null;
  readonly directoryError: string | null;
  /** Rooms known by code but not in the list yet (a private room being unlocked). */
  readonly pending: NetworkedRoom | null;
  create(input: CreateRoomRequest): Promise<{ ok: true; roomId: string } | { ok: false; message: string }>;
  /** Looks a code up. Supplies the password, or an owner or moderator key, to the transport if one was typed. */
  joinByCode(code: string, password: string, roomKey?: string): Promise<{ ok: true; roomId: string } | { ok: false; message: string }>;
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function useNetworkedRooms(directory: DirectoryClient | null, transport: Transport, activeRoomId: string, access: RoomAccess | undefined): NetworkedRooms {
  const [publicRooms, setPublicRooms] = useState<DirectoryRoom[] | null>(null);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [joined, setJoined] = useState<JoinedRoom[]>([]);
  const [pending, setPending] = useState<NetworkedRoom | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    if (!directory) return;
    try {
      const rooms = await directory.list();
      if (!mounted.current) return;
      setPublicRooms(rooms);
      setDirectoryError(null);
    } catch {
      if (mounted.current) setDirectoryError("Couldn't load the room list. Rooms you've joined are still available.");
    }
  }, [directory]);

  useEffect(() => {
    mounted.current = true;
    setJoined(loadJoinedRooms(storage()));
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  // A private room is remembered once this browser has actually been let in.
  useEffect(() => {
    if (access !== "granted" || pending?.roomId !== activeRoomId || !pending.private) return;
    setJoined(rememberJoinedRoom(storage(), { roomId: pending.roomId, name: pending.name }));
    setPending(null);
  }, [access, activeRoomId, pending]);

  const rooms = useMemo<NetworkedRoom[] | null>(() => {
    if (!directory) return null;
    const listed = (publicRooms ?? []).map((r) => ({ roomId: r.roomId, name: r.name, description: r.description, private: false }));
    const mine = joined.filter((j) => !listed.some((r) => r.roomId === j.roomId)).map((j) => ({ roomId: j.roomId, name: j.name, description: "Private room", private: true }));
    if (publicRooms === null && mine.length === 0 && !directoryError) return null;
    return [...listed, ...mine];
  }, [directory, publicRooms, joined, directoryError]);

  const create = useCallback<NetworkedRooms["create"]>(
    async (input) => {
      if (!directory) return { ok: false, message: "Rooms need the server." };
      const r = await directory.create(input);
      if (!r.ok) return r;
      // The owner key makes this browser the room's owner. It's kept with the room keys.
      if (r.ownerKey) transport.setRoomKey(r.room.roomId, r.ownerKey);
      if (r.room.private) {
        // The creator just typed the password: join with it, no second prompt.
        if (input.password) transport.setRoomPassword(r.room.roomId, input.password);
        setPending({ roomId: r.room.roomId, name: r.room.name, description: r.room.description, private: true });
      } else {
        await refresh();
      }
      return { ok: true, roomId: r.room.roomId };
    },
    [directory, refresh, transport],
  );

  const joinByCode = useCallback<NetworkedRooms["joinByCode"]>(
    async (code, password, roomKey) => {
      if (!directory) return { ok: false, message: "Rooms need the server." };
      let room: DirectoryRoom | null;
      try {
        room = await directory.info(code);
      } catch {
        return { ok: false, message: "Couldn't reach the server. Check the connection and try again." };
      }
      if (!room) return { ok: false, message: "No room has that code. Check it with the person who shared it." };
      if (roomKey) transport.setRoomKey(room.roomId, roomKey);
      if (room.private) {
        setPending({ roomId: room.roomId, name: room.name, description: room.description, private: true });
        if (password) transport.setRoomPassword(room.roomId, password);
      }
      return { ok: true, roomId: room.roomId };
    },
    [directory, transport],
  );

  return { rooms, directoryError, pending, create, joinByCode };
}
