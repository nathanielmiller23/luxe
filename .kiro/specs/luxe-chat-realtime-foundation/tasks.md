# Real-time communication foundation — tasks

**Status (audited 2026-11-30):** implemented and merged in PR #9. These boxes were never
updated at the time. The smoke test (2.5) ran in PR #9 (14 of 14 checks) and again during the
audit. 4.2 was completed during the audit: `ARCHITECTURE.md` had claimed the sender receives
its own broadcast. **Not covered by this spec, and found broken in the audit:** the chat app in
gateway mode in a real browser (no CORS on the token route, and a likely `getSnapshot`
render loop). See `docs/REALTIME_STATUS.md`.

Local-only scope: nothing in this list deploys to a real Cloudflare account (none exists in
this sandbox). Tasks that touch `apps/worker` are verified via `wrangler dev` (Miniflare) or
plain unit tests, never `wrangler deploy`.

## 1. `packages/protocol`
- [x] 1.1 Scaffold package (`package.json`, `tsconfig.json` extending `tsconfig.base.json`, add `zod` dependency, wire into root workspaces)
- [x] 1.2 `version.ts` — `PROTOCOL_VERSION` constant
- [x] 1.3 `frames.ts` — Zod schemas + inferred types for all client→server and server→client frames
- [x] 1.4 `ordering.ts` — `RoomLog` type, `appendMessage`, `messagesSince`, dedup-by-idempotency-id
- [x] 1.5 `rateLimit.ts` — token-bucket `tryConsume`
- [x] 1.6 `index.ts` — public exports
- [x] 1.7 Unit tests: valid + malformed input per frame type, ordering/dedup correctness, rate-limit behavior (local-only, plain vitest)

## 2. `apps/worker` (local-only — Miniflare, no deploy)
- [x] 2.1 Scaffold (`package.json`, `wrangler.toml`, `tsconfig.json` with `@cloudflare/workers-types`, depends on `packages/protocol`)
- [x] 2.2 `tokens.ts` — HMAC join-token issue/verify, scoped to `{roomId, clientId, issuedAt}`
- [x] 2.3 `room.ts` — `RoomDurableObject`: join/resume, send+ack+broadcast, ping/pong, schema/size/rate-limit rejection without crashing, structured metadata-only logging
- [x] 2.4 `index.ts` — fetch handler: validates upgrade, routes to the room's Durable Object
- [x] 2.5 `scripts/worker-smoke.mjs` — two-client local smoke test against `wrangler dev`, run for real and the transcript captured in the PR
- [x] 2.6 `apps/worker/README.md` — exact manual commands for the repo owner to actually deploy later (`wrangler login`, `wrangler deploy`, setting `NEXT_PUBLIC_CHAT_GATEWAY_URL`)

## 3. `apps/chat` — real local persistence and transport abstraction
- [x] 3.1 `lib/room-repository.ts` — `RoomRepository` interface + `LocalRoomRepository` (`localStorage`-backed: rooms, message history, per-room drafts)
- [x] 3.2 `lib/transport.ts` — `Transport` interface + `LocalTransport` (wraps `LocalRoomRepository`) + `WebSocketTransport` (talks to `NEXT_PUBLIC_CHAT_GATEWAY_URL`, using `packages/protocol` frame types)
- [x] 3.3 Refactor `LuxeChatDemo.tsx` to read/write through a `Transport` chosen once at mount (`WebSocketTransport` only if the gateway URL env var is set, else `LocalTransport`), removing the ad hoc `useState` room/message/draft state
- [x] 3.4 Confirm regression-free behavior with no gateway URL configured (reload preserves transcript/drafts; existing demo screens unchanged) — verified by running the app, not assumed
- [x] 3.5 Wire `ConnectionBanner` into real connecting/connected/reconnecting/disconnected states when `WebSocketTransport` is active
- [x] 3.6 Unit tests for the transport interface using an in-memory fake server (no real network)

## 4. Documentation
- [x] 4.1 `docs/design/THREAT_MODEL.md` — what the join token protects against, what it doesn't, what's deferred to Iteration 6
- [x] 4.2 Update `docs/ARCHITECTURE.md` if the implemented shape diverges from its existing diagram

## 5. CI and verification
- [x] 5.1 Extend `.github/workflows/ci.yml` to run `packages/protocol` (and `apps/worker`, if its test runner differs) test suites
- [x] 5.2 Full workspace verification before commit: `typecheck`, `test`, `lint:css`, `build`, `build-storybook`
- [x] 5.3 Commit, push `feat/realtime-protocol-foundation`, open PR against `feat/luxe-chat-foundation` with an honest summary (nothing deployed, and why), poll CI to confirm it actually passes, report back — do not merge until the user says so
- [x] 5.4 Flag in the PR/report: real Cloudflare deployment and the honestly-scoped join-token auth model are decisions awaiting the user's sign-off before any public multi-user exposure
