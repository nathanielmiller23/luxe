# Threat model — real-time communication foundation

Scope: the pieces actually built in `.kiro/specs/luxe-chat-realtime-foundation/` —
`packages/protocol`, `apps/worker`, and `apps/chat`'s transport abstraction. This is not a
full security audit and does not constitute production-readiness or security certification.
It names what's covered and what's explicitly deferred, so neither is assumed silently.

## What the join token protects against

The Worker issues a room-scoped token (HMAC-SHA256 over `{roomId, clientId, issuedAt}`,
`apps/worker/src/tokens.ts`) when a client requests to join a room. The Durable Object
verifies the signature and that the token's `roomId` and `clientId` claims match the room and
client attempting to join or resume.

This stops:
- A client connecting to a room's WebSocket without ever having requested a token for it.
- A token issued for one room being replayed against a different room.
- A token being forged without knowledge of the Worker's `JOIN_TOKEN_SECRET`.
- A token being accepted long after issuance (`verifyJoinToken`'s `maxAgeMs`, default 12
  hours) or one claiming to be issued in the future beyond a small clock-skew allowance.

## Rooms and passwords

- **Rooms must exist.** A token is issued only for a room that was created (`POST /rooms`) or
  one of the three default public rooms. Codes of created rooms are 10 random characters (50
  bits), chosen by the server. Room creation is limited to 3 per IP per 10 minutes.
- **Private rooms** aren't listed in the directory. A token needs the room's password.
  - **Storage:** the password is stored only as a PBKDF2-HMAC-SHA256 hash: 100,000 iterations,
    a random 16-byte salt per room, compared in constant time
    (`apps/worker/src/passwords.ts`).
  - **Iteration count:** 100,000 is the most the Workers runtime allows. That's below OWASP's
    600,000 for PBKDF2-SHA256.
  - **Guessing:** each IP gets 5 wrong passwords per room, then one more every 3 minutes. The
    limit is checked before any hashing, so guesses can't buy CPU time.
  - **Not covered:** the limit is in memory (an evicted room resets it), and an attacker with
    many IPs gets many budgets. **Use a long password** (a passphrase) for anything sensitive.
  - **Changing it:** the owner can change it (Manage room). Everyone else in the room is
    signed out, and passes issued before the change are refused, so they need the new one.
  - **No recovery:** a forgotten password can't be recovered. The owner key still opens the
    room, and the owner can set a new password.
- **Room passes.** After a correct password, the browser keeps the 12-hour join token in
  `sessionStorage` to reconnect without asking again. The password itself is never stored, and
  is held in memory only until the token arrives.
  - **Exposure:** anyone who can run script in the page (XSS) can read the pass and join until
    it expires.
  - **Lifetime:** a pass lasts up to 12 hours. A password change, a ban, or a revoked
    moderator key ends it early (the room checks its config on every join).
- **Knowing the code is enough to learn a private room's name** (`GET /rooms/:id`). The code
  itself is the secret that keeps the room unlisted. The password keeps its messages private.
- **Display names are unverified.** Anyone can call themselves anything, so
  names in presence, typing, and messages aren't identity. The server rejects control
  characters, bidi overrides, and leading or trailing spaces, so a name can't hide or reorder
  surrounding text. Logs never include names.

## Client identity, owners, and moderators

- **Client identity.** A `clientId` is public: presence, typing, and every message carry it.
  So the server issues each one with a client key, `HMAC(JOIN_TOKEN_SECRET,
  "luxe-client-key:v1:" + clientId)`, and a token request must present both. Without a valid
  pair the request gets a fresh id and key, so nobody can request a token, send, or be banned
  in someone else's name. The browser keeps the pair in `localStorage` (`luxe-chat:client:v1`).
  Rotating the secret gives everyone new ids, which also forgets bans.
- **What an identity is not.** It's a browser, not a person. Clearing storage or using another
  browser gives a new identity, so **a ban can be evaded** that way. Accounts would be needed
  to stop that; there are none.
- **Owner key.** Creating a room returns a 32-byte random owner key once, to the creator's
  browser, which keeps it in `localStorage` (`luxe-chat:room-keys:v1`). The room stores only
  its SHA-256. The directory never sees or lists it. Default rooms have no owner and can't be
  moderated.
- **Moderator keys.** The owner creates them (at most 20) and hands them over out of band.
  Only their hashes are stored. Revoking one demotes any session using it at once, and its
  passes stop granting the role.
- **Roles come from the token.** A token request that presents a room key gets a token with
  the role (`owner` or `moderator`, plus the key id). Every join re-checks the role against
  the room's current config, and every `moderate` frame is checked against the session's role
  on the server (`apps/worker/src/moderation.ts`, `PERMITTED`). The client's display of
  controls is a convenience, never the check.
- **Guessing keys.** Wrong keys share the wrong-password budget (5 per IP per room, then one
  every 3 minutes). With 256-bit keys, guessing isn't a practical attack anyway.
- **Exposure.** As with room passes, script running in the page (XSS) can read stored keys.
  Anyone holding an owner key is the owner; there's no way to rotate it.

## Cross-origin access

`ALLOWED_ORIGINS` (`apps/worker/src/cors.ts`) lists the exact origins a browser may call the
Worker from. A browser on any other origin can't obtain a token: its preflight and token
request get 403. It can't open a room socket either: a WebSocket upgrade with a foreign
`Origin` gets 403. This matters because browsers don't apply CORS to WebSockets. Unset means
no cross-origin browser access.

This stops other websites from using a visitor's browser against the Worker. It does **not**
stop non-browser clients (scripts, curl): they send no `Origin` header, and CORS is a browser
mechanism. Those clients are still limited only by the join token, as described below.

## Input validation at the Worker

Before anything reaches a room:
- **Ids:** room and client ids must match `ID_PATTERN` (letters, digits, `_`, `-`) and be at
  most 64 characters. Otherwise the request gets 400. An id that needs URL encoding therefore
  never reaches a room, so the id in the path, the token, and the join frame always agree.
- **Token body:** at most 1 KiB (413). Invalid JSON or an invalid `clientId` gets 400. An
  invalid (malformed) `clientId` is refused, not silently replaced. A well-formed one without
  its client key is replaced with a new identity (see "Client identity"). A malformed room key
  gets 400.
- **Secret:** if `JOIN_TOKEN_SECRET` is missing or shorter than 16 characters, the Worker
  refuses token and connect requests with 503 rather than sign or verify with a guessable key.

## What it does not protect against

- **Identity of a person.** A client identity proves "the same browser as before", nothing
  more (see "Client identity" above). There are no accounts.
- **Token issuance across rooms.** Token issuance is rate limited inside each room's Durable
  Object: 20 per IP (burst, then one per 3 s) and 60 per room (burst, then one per second). A
  client spreading requests over many room ids isn't limited globally. The limits are in
  memory, so they reset if the Durable Object is evicted.
- **Revocation of a single token.** The room can refuse whole classes of tokens early (all
  participant passes from before a password change, a banned client's, a revoked moderator
  key's), but not one specific token. Rotating `JOIN_TOKEN_SECRET` invalidates every token for
  every room at once.
- **Room privacy / discovery.** Public rooms (the defaults and those created public) are open
  to anyone who can reach the Worker, unless the owner locks them. Private rooms need their
  password (see above). Roles are owner, moderator, and participant; there are no per-user
  invitations.
- **Transport confidentiality/integrity in transit.** This is Cloudflare's TLS termination
  for a real `wss://` deployment, not something `apps/worker` implements itself. Locally, over
  `wrangler dev`, there is no TLS at all — that's expected for local development, not a gap in
  the deployed path.
- **Abuse beyond rate limiting and size limits.** These limits bound load per client and per
  room. They do not detect or block coordinated abuse across many rooms or many IPs:
  - per client, a send rate (`DEFAULT_RATE_LIMIT_CONFIG`: burst 10, refill 5/s) that is kept
    across reconnects;
  - per room, a send rate (burst 30, refill 20/s), at most 100 concurrent sockets, and
    `MAX_ROOM_HISTORY` (1,000) retained messages;
  - per frame and per message, `MAX_FRAME_BYTES` and `MAX_MESSAGE_TEXT_LENGTH`.
- **Durable Object storage contents.** Message history is stored in the room's Durable
  Object storage without additional encryption beyond Cloudflare's platform-level storage
  encryption at rest. Each room keeps at most its 1,000 most recent messages, and older ones are
  deleted. Owners and moderators can delete a message: it's removed from storage, and every
  connected or resuming client drops it. What's kept, and for how long, is in
  [`PRIVACY.md`](PRIVACY.md).

## Logging

The Durable Object logs only structured metadata — `{event, roomId, clientId, sequence}` —
and never the message `text`, consistent with `DESIGN_STANDARDS.md`'s privacy-mechanism
language. `clientId` identifies a browser, not a person (see above). Moderation is logged as
`{event: "moderation", roomId, action, actorRole}`, without names or targets. The room's own
moderation log (shown to owners and moderators) records display names, which are unverified.

## Honest summary

This gives a room-scoped "you were handed a ticket for this specific room" check, server-side
input validation, and basic abuse bounds (size, rate). It does not give account security,
moderation, or revocation. Those gaps are named here on purpose rather than implied to be
solved, so a decision to expose this publicly can be made with the real picture.
