# `@luxe/worker`

The Cloudflare Worker gateway and per-room Durable Object for Luxe Chat's real-time
transport. See `.kiro/specs/luxe-chat-realtime-foundation/design.md` for the full design
and `docs/design/THREAT_MODEL.md` for what the join-token auth model does and doesn't cover.

## Local development (no Cloudflare account needed)

```bash
cd apps/worker
cp .dev.vars.example .dev.vars   # fill in any local secret value
npm run dev                      # wrangler dev, runs entirely locally via Miniflare
```

`npm run typecheck` and `npm run test` run the worker's pure logic (`room-logic.ts`,
`tokens.ts`, `cors.ts`, and the fetch handler) under plain vitest. No Miniflare is needed for
those.

`npm run demo` in the repository root does all of this, and starts the app, in one command.

To use the chat app against the local Worker by hand, start the app with
`NEXT_PUBLIC_CHAT_GATEWAY_URL=http://127.0.0.1:8787`. The app's origin must be in
`ALLOWED_ORIGINS` in `.dev.vars`. The example allows `http://localhost:3000` and
`http://127.0.0.1:3000`.

### Routes

| Route | Purpose |
| --- | --- |
| `GET /rooms` | Public directory: the default rooms (`01`, `02`, `04`) plus created public rooms |
| `POST /rooms` | Create `{name, description?, visibility: "public" \| "private", password?}` |
| `GET /rooms/:id` | A room's name and whether it's private, for someone with its code |
| `POST /rooms/:id/token` | Join token: `{clientId?, clientKey?, password?, roomKey?}` → `{token, expiresAt, role, clientId}`, plus a new `clientKey` when the identity is new |
| `GET /rooms/:id/connect` | WebSocket |

Only created rooms and the defaults issue tokens. Private rooms need their password.
`POST /rooms` returns the room's owner key once (`ownerKey`); only its hash is stored. A
`roomKey` (owner or moderator) issues a token with that role, past the password, the lock,
and bans. Moderation is a WebSocket frame, `{type: "moderate", action, …}`, checked against
the session's role in `src/moderation.ts`. See `docs/design/THREAT_MODEL.md`.

### Browser end to end (runs in CI)

`npm run e2e:realtime --workspace @luxe/chat` starts `wrangler dev` itself and runs the smoke
test below. It then builds the chat app against the Worker and drives real Chromium browsers
through it: shared message order, own messages shown live, history after a reload and in a new
browser, and reconnection with no duplicates after the Worker restarts.

### Two-client smoke test

With `wrangler dev` running in one terminal, in another:

```bash
cd apps/worker
node scripts/worker-smoke.mjs
```

This connects real WebSocket clients to the local Durable Object. It asserts join, the
rejection of an invalid token, ordered broadcast (the sender gets the same broadcast as
everyone else), ack, idempotent duplicate rejection, resume/replay with no gaps, history for a
late joiner, ping/pong, that a malformed frame is rejected without crashing the room, input
validation on the token route, and the token issuance rate limit.

`JOIN_TOKEN_SECRET` must be at least 16 characters. With a shorter or missing secret the
Worker answers 503 instead of issuing guessable tokens. It only ever talks to
`http://127.0.0.1:8787` (override with `WORKER_BASE_URL`) — it never touches a real Cloudflare
account.

## Deploying for real (not done by this repository's automation)

This repository's sandbox has no Cloudflare account configured, so none of this has been
run here. The step-by-step version, including the app, is "B. Host it" in the root
[`README.md`](../../README.md). Once the repository owner has their own account:

```bash
cd apps/worker
npx wrangler login
npx wrangler deploy --var ALLOWED_ORIGINS:https://your-chat-app.example
npx wrangler secret put JOIN_TOKEN_SECRET   # a strong random value, not the .dev.vars one
```

Deploy first: Cloudflare can't store a secret for a Worker that doesn't exist yet. Until the
secret is set the Worker answers 503 rather than issue tokens.

Then, in the chat app's environment, set `NEXT_PUBLIC_CHAT_GATEWAY_URL` to the deployed
Worker's `https://` URL. The transport derives the `wss://` URL for the socket itself. `apps/chat`
then picks `WebSocketTransport` over the local-only transport.

## What this does and doesn't protect against

See `docs/design/THREAT_MODEL.md`. Short version: the join token proves a client was handed
a token for this specific room; it is not a password or account system, and it does not
support revocation.
