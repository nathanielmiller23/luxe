# Real-time communication foundation — requirements

Source: "Luxe Chat — Frontend Approval and Backend Development Authorization" (received 2026-12-01). Combines `docs/ROADMAP.md` Iteration 3 (local communication workspace) and Iteration 4 (real-time rooms) scope, per the directive's own framing.

## Sandbox constraint (read this before anything else)

This environment has **no Cloudflare account configured** — no API token, no `wrangler login` session (confirmed: `wrangler --version` works via `npx`, but there is no `~/.wrangler` config and no `CLOUDFLARE_*` environment variables). That means:

- Everything in this pass can be **built and tested locally** (unit tests, and Worker/Durable Object behavior via `wrangler dev`'s local Miniflare simulation).
- **Nothing can be deployed** to a real Cloudflare account from here. `wrangler deploy` requires credentials this sandbox doesn't have and that I should not assume I'm authorized to create or use even if they existed.
- This is disclosed up front rather than silently claiming deployment happened. See "Decisions and blockers" below for what the repository owner needs to do to actually go live.

## R1 — Versioned shared protocol (P0)
- A single source of truth for every message shape that crosses the client↔server boundary, versioned explicitly, runtime-validated (not just TypeScript-checked, since the wire is untrusted input).
- Acceptance: `packages/protocol` exports a `PROTOCOL_VERSION`, schemas for every frame type, and a pure validation function; unit tests cover valid and malformed input for each frame type.

## R2 — Package boundaries (P0)
- `packages/protocol`: wire schema + pure ordering/dedup logic. No React, no Durable Object API, no Next.js.
- `apps/worker`: the Cloudflare Worker gateway and the per-room Durable Object. Depends on `packages/protocol`; owns no UI.
- `apps/chat`: UI and a `RoomRepository`/transport abstraction. Depends on `packages/protocol` for types only.
- Acceptance: no package imports another package's internals; `apps/chat` has zero Cloudflare-specific imports.

## R3 — Replace demonstration state with real local persistence (P0)
- `LuxeChatDemo`'s ad hoc `useState` room/message/draft state (added as a prototype in Iteration 1) is replaced by a `RoomRepository` interface with a `localStorage`-backed implementation: rooms, message history, and per-room drafts persist across a reload.
- Acceptance: reloading the page preserves the transcript and draft text; the repository interface has no DOM/`localStorage` reference in its type signature (so a network-backed implementation can satisfy it later without changing UI components).

## R4 — Cloudflare Worker gateway + per-room Durable Object (P0, local-only this pass)
- One Durable Object instance per room, reachable through a Worker that validates the upgrade request and forwards to the room's Durable Object.
- Ordered message delivery (a monotonic per-room sequence number assigned by the Durable Object, never the client).
- Reconnect: a client can resume from its last-seen sequence number and receive exactly the messages it missed, no duplicates.
- Heartbeat ping/pong to detect dead connections.
- Duplicate rejection: a client-supplied idempotency id is deduplicated server-side even if the client retries a send.
- Acceptance: demonstrated with an automated test that runs two simulated clients against the same Durable Object (via `wrangler dev`'s local runtime or an equivalent local harness), not just a written description.

## R5 — Server-side trust boundary (P0, local-only this pass)
- Every inbound frame is schema-validated before any further processing (R1's schemas, enforced server-side — client-side validation is not a trust boundary).
- Message size limit and per-connection rate limit (token bucket), enforced server-side.
- A minimal, honestly-scoped authorization model: a room-scoped join token the Worker issues and validates — not a full account/password system (that's `docs/ROADMAP.md` Iteration 6, explicitly out of scope here).
- Logging never includes raw message text — only event type, room id, and timing, consistent with `DESIGN_STANDARDS.md`'s privacy-mechanism language.
- Acceptance: a test sends an invalid frame, an oversized frame, and a burst exceeding the rate limit, and asserts each is rejected without crashing the Durable Object.

## R6 — Client transport abstraction (P1)
- A `WebSocketTransport` implementing the same interface as the local repository's transport, connecting to `NEXT_PUBLIC_CHAT_GATEWAY_URL` when configured.
- When no gateway URL is configured (the default in this sandbox, since nothing is deployed), the client stays on the local-only transport and **does not claim a connection it doesn't have** — continuing the truthful-status rule already established in Iteration 1 ("Local session," not "Connected," when there's no real transport).
- Acceptance: with `NEXT_PUBLIC_CHAT_GATEWAY_URL` unset, the app behaves exactly as it does today (regression-free); the transport interface is exercised by a test using an in-memory fake server, independent of any real network.

## R7 — Documentation (P1)
- Update `docs/ARCHITECTURE.md` if the implemented shape differs from its existing Mermaid diagram (it mostly already describes this target).
- A short threat-model note for the pieces actually built this pass (not a full security audit): what the join token protects against, what it doesn't, and what's deferred to Iteration 6.

## Explicitly deferred (per the directive's own scope and the sandbox constraint)

- Real deployment to Cloudflare. Documented as the repository owner's next manual step once they choose to run it with their own account.
- Password hashing, moderator roles, bans, audit log (`docs/ROADMAP.md` Iteration 6).
- Public room directory.
- Any new microservice, external analysis provider, or AI API — none are introduced; Typelex remains a local, deterministic, dependency-free engine, unchanged by this work.
