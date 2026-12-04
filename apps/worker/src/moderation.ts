/**
 * Room moderation decisions, kept pure so they're unit tested without a Durable Object: who may
 * do what, what each action changes in the room's config, and what to tell the person who acted.
 * `room.ts` carries out the effect (storage, sockets, hashing) and records the audit entry.
 *
 * Roles come from the join token, which carries `owner` or `moderator` only when a valid room
 * key was presented at issuance. A clientId alone never grants anything.
 */
import type { AuditEntry, Ban, ModerateFrame, ModerationAction, Role, RoomLog } from "@luxe/protocol";
import type { RoomConfig } from "./rooms";

export const MAX_BANS = 500;
export const MAX_MODERATOR_KEYS = 20;
/** Audit entries kept per room; the newest 50 are sent to owners and moderators. */
export const MAX_AUDIT = 200;
export const AUDIT_SENT = 50;
/** Recent deletions kept so a client resuming with an old copy of a message drops it too. */
export const MAX_TOMBSTONES = 200;

/** Which roles may take each action. */
export const PERMITTED: Readonly<Record<ModerationAction, readonly Role[]>> = {
  delete_message: ["owner", "moderator"],
  remove: ["owner", "moderator"],
  ban: ["owner", "moderator"],
  unban: ["owner", "moderator"],
  lock: ["owner"],
  unlock: ["owner"],
  set_password: ["owner"],
  create_moderator_key: ["owner"],
  revoke_moderator_key: ["owner"],
};

export const isManager = (role: Role | undefined): boolean => role === "owner" || role === "moderator";

export interface Actor {
  readonly clientId: string;
  readonly displayName: string;
  readonly role: Role;
}

export interface ModerationInput {
  readonly config: RoomConfig;
  readonly log: RoomLog;
  readonly frame: ModerateFrame;
  readonly actor: Actor;
  readonly now: number;
  /** The best known name for a client: connected, recent author, or banned entry. */
  readonly nameOf: (clientId: string) => string;
  /** Whether a participant (not an owner or moderator) with this id is connected. */
  readonly connectedParticipant: (clientId: string) => boolean;
}

/** What `room.ts` must do beyond saving `config`. */
export type ModerationEffect =
  | { readonly kind: "none" }
  | { readonly kind: "delete"; readonly sequence: number; readonly id: string }
  | { readonly kind: "disconnect"; readonly clientId: string; readonly reason: "removed" | "banned" }
  | { readonly kind: "set_password"; readonly password: string }
  | { readonly kind: "create_key"; readonly label?: string }
  | { readonly kind: "revoke_key"; readonly keyId: string };

export type ModerationDecision =
  | { readonly ok: false; readonly message: string }
  | {
      readonly ok: true;
      readonly message: string;
      /** The new config, when the action changes it. */
      readonly config?: RoomConfig;
      readonly effect: ModerationEffect;
      /** Absent for no-op confirmations ("already locked"). */
      readonly audit?: AuditEntry;
    };

const fail = (message: string): ModerationDecision => ({ ok: false, message });

export function decideModeration(input: ModerationInput): ModerationDecision {
  const { config, frame, actor, now } = input;
  const action = frame.action;
  if (!PERMITTED[action].includes(actor.role)) {
    return fail(isManager(actor.role) ? "Only the room's owner can do that." : "Only the room's owner or a moderator can do that.");
  }
  const entry = (target?: string): AuditEntry => ({ at: now, actorName: actor.displayName, actorRole: actor.role, action, ...(target ? { target: target.slice(0, 80) } : {}) });
  const bans = config.bans ?? [];

  switch (action) {
    case "delete_message": {
      if (frame.sequence === undefined) return fail("Choose a message to remove.");
      const message = input.log.messages.find((m) => m.sequence === frame.sequence);
      if (!message) return fail("That message is no longer in the room.");
      const author = message.authorName ?? input.nameOf(message.authorClientId);
      return { ok: true, message: "Message removed.", effect: { kind: "delete", sequence: message.sequence, id: message.id }, audit: entry(`a message from ${author}`) };
    }

    case "remove": {
      const target = frame.clientId;
      if (!target) return fail("Choose someone to remove.");
      if (target === actor.clientId) return fail("You can't remove yourself.");
      const name = input.nameOf(target);
      if (!input.connectedParticipant(target)) return fail(`${name} isn't in the room right now.`);
      return { ok: true, message: `Removed ${name}.`, effect: { kind: "disconnect", clientId: target, reason: "removed" }, audit: entry(name) };
    }

    case "ban": {
      const target = frame.clientId;
      if (!target) return fail("Choose someone to ban.");
      if (target === actor.clientId) return fail("You can't ban yourself.");
      const name = input.nameOf(target);
      if (bans.some((b) => b.clientId === target)) return fail(`${name} is already banned.`);
      if (bans.length >= MAX_BANS) return fail(`The ban list is full (${MAX_BANS}). Unban someone first.`);
      const ban: Ban = { clientId: target, displayName: name, at: now };
      return {
        ok: true,
        message: `Banned ${name}.`,
        config: { ...config, bans: [...bans, ban] },
        effect: { kind: "disconnect", clientId: target, reason: "banned" },
        audit: entry(name),
      };
    }

    case "unban": {
      const target = frame.clientId;
      const ban = target ? bans.find((b) => b.clientId === target) : undefined;
      if (!ban) return fail("That person isn't banned.");
      return { ok: true, message: `Lifted the ban on ${ban.displayName}.`, config: { ...config, bans: bans.filter((b) => b !== ban) }, effect: { kind: "none" }, audit: entry(ban.displayName) };
    }

    case "lock": {
      if (config.lockedAt !== undefined) return { ok: true, message: "Already locked.", effect: { kind: "none" } };
      return { ok: true, message: "Room locked.", config: { ...config, lockedAt: now }, effect: { kind: "none" }, audit: entry() };
    }

    case "unlock": {
      if (config.lockedAt === undefined) return { ok: true, message: "Not locked.", effect: { kind: "none" } };
      const { lockedAt: _unlocked, ...rest } = config;
      return { ok: true, message: "Room unlocked.", config: rest, effect: { kind: "none" }, audit: entry() };
    }

    case "set_password": {
      if (config.visibility !== "private") return fail("Only private rooms have a password.");
      if (!frame.password) return fail("Enter the new password.");
      return {
        ok: true,
        message: "Password changed. Everyone else was signed out.",
        effect: { kind: "set_password", password: frame.password },
        audit: entry(),
      };
    }

    case "create_moderator_key": {
      if ((config.moderatorKeys ?? []).length >= MAX_MODERATOR_KEYS) return fail(`This room has the maximum of ${MAX_MODERATOR_KEYS} moderator keys. Revoke one first.`);
      return {
        ok: true,
        message: "Moderator key created.",
        effect: { kind: "create_key", ...(frame.label ? { label: frame.label } : {}) },
        audit: entry(frame.label),
      };
    }

    case "revoke_moderator_key": {
      const record = (config.moderatorKeys ?? []).find((k) => k.keyId === frame.keyId);
      if (!record) return fail("That moderator key doesn't exist.");
      return {
        ok: true,
        message: "Key revoked.",
        config: { ...config, moderatorKeys: (config.moderatorKeys ?? []).filter((k) => k !== record) },
        effect: { kind: "revoke_key", keyId: record.keyId },
        audit: entry(record.label ?? `key ${record.keyId}`),
      };
    }
  }
}

/**
 * Who a verified join token admits, against the room's current config:
 * - an owner token: always the owner;
 * - a moderator token: a moderator while its key exists, otherwise a participant;
 * - a participant: refused if banned, or if the token predates a password change.
 */
export function admit(
  config: RoomConfig | undefined,
  token: { readonly clientId: string; readonly issuedAt: number; readonly role?: "owner" | "moderator"; readonly keyId?: string },
): { readonly ok: true; readonly role: Role; readonly keyId?: string } | { readonly ok: false; readonly reason: "banned" | "stale" } {
  if (token.role === "owner" && config?.ownerKeyHash) return { ok: true, role: "owner" };
  if (token.role === "moderator" && token.keyId && config?.moderatorKeys?.some((k) => k.keyId === token.keyId)) return { ok: true, role: "moderator", keyId: token.keyId };
  if (config?.bans?.some((b) => b.clientId === token.clientId)) return { ok: false, reason: "banned" };
  if (config?.accessEpoch !== undefined && token.issuedAt < config.accessEpoch) return { ok: false, reason: "stale" };
  return { ok: true, role: "participant" };
}
