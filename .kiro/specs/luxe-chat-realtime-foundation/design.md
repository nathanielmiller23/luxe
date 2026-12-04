# Real-time communication foundation — design

## 1. `packages/protocol`

Pure TypeScript, zero runtime dependencies beyond `zod` (added here only, for runtime schema validation — the one new dependency this pass introduces, directly serving R1/R5's "runtime schema validation" requirement).

```text
packages/protocol/src/
├── version.ts        PROTOCOL_VERSION constant
├── frames.ts          Zod schemas + inferred types for every frame
├── ordering.ts        Pure sequence/dedup logic (room state machine)
├── rateLimit.ts        Pure token-bucket implementation
└── index.ts
```

### Frames (client → server)

- `join` — `{ type: "join", protocolVersion, roomId, token, clientId }`
- `send` — `{ type: "send", protocolVersion, idempotencyId, text }`
- `resume` — `{ type: "resume", protocolVersion, roomId, token, clientId, lastSeenSequence }`
- `ping` — `{ type: "ping" }`

### Frames (server → client)

- `joined` — `{ type: "joined", roomId, sequence }` (the sequence to resume from next time)
- `message` — `{ type: "message", sequence, id, authorClientId, text, sentAt }`
- `ack` — `{ type: "ack", idempotencyId, sequence }` (confirms a `send` was accepted and assigned `sequence`)
- `error` — `{ type: "error", code, message }` (codes: `invalid_frame`, `unauthorized`, `rate_limited`, `too_large`, `protocol_mismatch`)
- `pong` — `{ type: "pong" }`

Every frame is validated against its Zod schema before use, on both ends — the server treats this as the actual trust boundary (R5); client-side validation is just an early UX signal.

### Ordering and dedup (`ordering.ts`)

Pure functions operating on a `RoomLog` value (`{ sequence: number; messages: readonly LoggedMessage[] }`), independent of Durable Object storage APIs so they're unit-testable without any Cloudflare runtime:

- `appendMessage(log, {idempotencyId, authorClientId, text, now})` → if `idempotencyId` already appears in the log's recent-id window, returns the existing entry's sequence instead of appending (duplicate rejection) — never assigns two sequence numbers to the same idempotency id.
- `messagesSince(log, lastSeenSequence)` → the exact slice a resuming client needs, in order, with no gaps and no duplicates.

### Rate limiting (`rateLimit.ts`)

A plain token-bucket (`{ tokens, lastRefillAt }`, refill rate and burst size as constants), pure functions `tryConsume(bucket, now)` → `{ allowed, bucket }`. The Durable Object owns one bucket per connection; the algorithm itself has no Cloudflare dependency and is unit tested directly.

## 2. `apps/worker`

```text
apps/worker/src/
├── index.ts            Worker fetch handler: validates the upgrade, looks up the room's
│                        Durable Object by room id, forwards the request
├── room.ts              RoomDurableObject class: WebSocket session management, storage,
│                        delegates all protocol logic to packages/protocol
├── tokens.ts             Minimal join-token issuance/verification (see §4)
└── wrangler.toml
```

`RoomDurableObject` responsibilities, deliberately thin:

1. On `join`/`resume`: verify the token (`tokens.ts`), verify `protocolVersion` matches `PROTOCOL_VERSION` (reject with `protocol_mismatch` otherwise — no silent best-effort compatibility), register the WebSocket, send `joined` with the current `sequence`, and (for `resume`) replay `messagesSince(log, lastSeenSequence)`.
2. On `send`: validate the frame against the Zod schema; check the sender's rate-limit bucket; call `appendMessage`; persist the updated log to Durable Object storage; broadcast the resulting `message` frame to every connected session in the room; send the original sender an `ack`.
3. On `ping`: reply `pong` immediately (heartbeat).
4. On any schema failure, oversized frame (checked by byte length before parsing), or rate-limit rejection: send a typed `error` frame and keep the connection open — never crash the Durable Object on bad input (R5's explicit test).
5. Logging: `console.log` only structured metadata (`{event, roomId, clientId, sequence}` — never `text`), per R5.

This is tested locally via `wrangler dev` (Miniflare), not deployed. See `scripts/worker-smoke.mjs` for the local two-client smoke test this design commits to having.

## 3. `apps/worker` ↔ real deployment

Not done this pass (no Cloudflare account in this sandbox). `apps/worker/README.md` documents the exact commands the repository owner runs once they have one: `wrangler login`, `wrangler deploy`, then setting `NEXT_PUBLIC_CHAT_GATEWAY_URL` in the chat app's environment to the deployed Worker's `wss://` URL.

## 4. Join tokens — honestly scoped

A room-scoped token, not an account system: the Worker issues a signed token (HMAC over `{roomId, clientId, issuedAt}` using a Worker secret) when a client first requests to join a public room; the Durable Object verifies the signature and that the token's `roomId` matches the room being joined. This stops a client from joining a room it was never given a token for, and stops a token issued for one room from being replayed against another. It does **not** authenticate a human identity, rate-limit token issuance itself, or support revocation — those gaps are named explicitly in the threat-model note (`docs/design/THREAT_MODEL.md`) rather than implied to be solved.

## 5. `apps/chat` — replacing demonstration state

```text
apps/chat/app/
├── lib/
│   ├── room-repository.ts   RoomRepository interface + LocalRoomRepository
│   │                         (localStorage-backed: rooms, messages, drafts)
│   └── transport.ts          Transport interface + LocalTransport (wraps
│                              LocalRoomRepository, synchronous/deterministic,
│                              today's demo behavior) + WebSocketTransport
│                              (talks to NEXT_PUBLIC_CHAT_GATEWAY_URL)
└── LuxeChatDemo.tsx           Now reads/writes through a Transport, chosen once at
                                mount: WebSocketTransport if a gateway URL is
                                configured, LocalTransport otherwise.
```

`RoomRepository` and `Transport` are plain interfaces with no DOM or Cloudflare types in their signatures, so `LuxeChatDemo.tsx` doesn't need to change when a real server-backed `WebSocketTransport` becomes reachable — only the chosen implementation changes, and only based on whether a gateway URL is actually configured (never implied by a hardcoded flag).

### Truthful status, continued

With no `NEXT_PUBLIC_CHAT_GATEWAY_URL` set (this sandbox's default, since nothing is deployed), the UI continues to say "Local session," exactly as Iteration 1 established — this pass does not introduce a new false "Connected" claim. When `WebSocketTransport` is active, the UI reflects its actual connection state (`connecting` / `connected` / `reconnecting` / `disconnected`) using the `ConnectionBanner` component already built (and previously unused) in Iteration 1.

## 6. What's deferred

See requirements.md "Explicitly deferred." Most relevantly: real deployment, password/account auth, moderation.
