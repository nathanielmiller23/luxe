# Privacy and retention

What Luxe Chat keeps, where, for how long, and who can remove it. This covers networked mode
(the chat server in `apps/worker`). In local mode nothing leaves the browser: messages and
drafts are in its `localStorage` (`luxe-chat:rooms:v1`) until the browser's data is cleared.

Security boundaries (tokens, keys, rate limits) are in [`THREAT_MODEL.md`](THREAT_MODEL.md).

## On the server

Each room is one Cloudflare Durable Object. Its storage holds:

| What | Kept | Removed |
| --- | --- | --- |
| Messages: text, author's client id and display name, time | The room's most recent 1,000 | Older ones are deleted as new ones arrive. An owner or moderator can delete one at any time. |
| Deleted-message markers: sequence and id only, no text | The most recent 200 | Older markers are dropped. They exist so a client that reconnects also drops its copy. |
| Room settings: name, description, visibility, password hash, owner key hash, moderator key hashes | While the room exists | There is no room deletion yet. |
| Bans: client id, display name, time | Until lifted | An owner or moderator lifts the ban. At most 500. |
| Moderation log: time, actor's display name and role, action, target's display name | The most recent 200 entries | Older entries are dropped. No message text is recorded. |

Never stored: passwords (only PBKDF2 hashes), owner or moderator keys (only SHA-256 hashes),
IP addresses (used in memory for rate limits only), Typelex readings (analysis runs in the
reader's browser and is never sent).

The directory Durable Object stores each public room's code, name, and description, so the
room list can show it. Private rooms aren't in it.

Platform logs contain structured events only (`roomId`, `clientId`, sequence, moderation action
and role). They never contain message text, display names, passwords, or keys. Their retention
is the Cloudflare account's log setting.

## In the browser

| Key | Storage | What | Lifetime |
| --- | --- | --- | --- |
| `luxe-chat:client:v1` (and `luxe-chat:clientId`) | localStorage | This browser's client id and client key | Until site data is cleared |
| `luxe-chat:displayName` | localStorage | The chosen display name | Until changed or cleared |
| `luxe-chat:joined-rooms:v1` | localStorage | Code and name of joined private rooms (no passwords) | Up to 50, oldest dropped |
| `luxe-chat:room-keys:v1` | localStorage | Owner and moderator keys this browser holds | Until cleared, or dropped when a key stops working |
| `luxe-chat:room-passes:v1` | sessionStorage | Room passes (12-hour join tokens) | Until the tab closes or the pass expires |
| `luxe-chat:outbox:v1` | sessionStorage | Messages written while disconnected, not yet sent | Until sent, or the tab closes |
| `luxe-chat:typelex:v1` | localStorage | Analysis on or off, and manual reading overrides | Until changed or cleared |
| `luxe-chat:theme:v2` | localStorage | Luxe Classic or Luxe Quiet | Until changed or cleared |

Messages from the server aren't written to storage in networked mode. They're in memory and
fetched again on reload.

## Controls

- **Anyone:** close the tab to end room passes and the outbox; clear site data to remove
  everything this browser stored, including its identity.
- **Owners and moderators** (Manage room): delete a message for everyone, remove someone, ban
  and unban, and read the moderation log.
- **Owners:** lock the room to newcomers, change a private room's password, create and revoke
  moderator keys.

## Not yet available

- Deleting a whole room, or all of its history at once.
- A shorter retention than "the most recent 1,000 messages", per room.
- Authors deleting or editing their own messages.
- Exporting a room's history.
