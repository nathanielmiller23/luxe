# Luxe Chat architecture

```mermaid
flowchart LR
  subgraph Browser[Browser]
    Chat[Next.js chat app]
    Transport{{"Transport\n(chosen once at mount)"}}
    LocalT[LocalTransport]
    WsT[WebSocketTransport]
    Repo[("RoomRepository\n(localStorage)")]
    Inspector[Explainability inspector]
    Transcript[Accessible transcript]
    DS["@luxe/ui components"]
    SB[Storybook]
  end

  subgraph Wire["@luxe/protocol — pure TypeScript"]
    Frames[Versioned frame schemas]
    Order[Ordering and dedup]
    Rate[Token-bucket rate limit]
  end

  subgraph Engine["@luxe/typelex — pure TypeScript"]
    Normalize[Normalize and tokenize]
    Score[Weighted lexical scoring]
    Modify[Negation and intensity]
    Context[Bounded conversation state]
    Resolve[Emotion and intensity]
    Trace[Deterministic trace]
  end

  subgraph Edge["apps/worker — Cloudflare edge"]
    Worker[Worker gateway + join tokens]
    Room[Durable Object per room]
    Store[(Room history)]
  end

  Chat --> DS
  SB --> DS
  Chat --> Transport
  Transport --> LocalT
  Transport --> WsT
  LocalT <--> Repo
  Chat -->|message + bounded context| Normalize
  Normalize --> Score --> Modify --> Context --> Resolve --> Trace
  Trace -->|analysis result| Inspector
  Chat --> Transcript

  WsT <-->|"wss:// (frames from packages/protocol)"| Worker
  Worker --> Frames
  Room --> Order
  Room --> Rate
  Worker <--> Room
  Room <--> Store
  Room -->|ordered messages| WsT
```

`WebSocketTransport` is only reachable once `NEXT_PUBLIC_CHAT_GATEWAY_URL` is set to a real deployed
Worker — unset (this repository's current default, since nothing is deployed from this sandbox),
`LocalTransport` is what actually runs, and the diagram's left-hand `LocalT <--> Repo` path is the
one in effect.

## Package boundaries

| Package | Owns | Must not own |
| --- | --- | --- |
| `apps/chat` | Routing, orchestration, room state, `RoomRepository`/`Transport` selection and integration | Reusable controls, emotion rules, wire schemas, Cloudflare APIs |
| `packages/ui` | Tokens, reusable components, transcript presentation, analysis visuals, stories | Chat transport, room persistence, lexical analysis |
| `packages/emotion-engine` | Deterministic text analysis, context rules, traces | React, browser APIs, network, presentation |
| `packages/protocol` | Versioned wire frame schemas, pure ordering/dedup, pure rate limiting | React, Durable Object storage API, Next.js, any I/O |
| `apps/worker` | Cloudflare Worker fetch handler, per-room Durable Object, join-token issuance/verification | UI, persistence format decisions beyond its own room log |


## Message path

1. The composer emits plain text.
2. The chat app calls Typelex locally for immediate, explainable analysis — always, regardless
   of which `Transport` is active, since analysis never leaves the browser.
3. The active `Transport` persists or sends the message:
   - `LocalTransport` writes it straight to the `RoomRepository` (`localStorage`) and the UI
     updates immediately — there is no server round trip to wait on.
   - `WebSocketTransport` sends a `send` frame (`packages/protocol`) to the room's Durable
     Object, which validates it server-side, assigns it the next sequence number, persists it,
     acks the sender, and broadcasts it to every connected client, including the sender. The
     sender's own copy arrives the same way everyone else's does, so every participant renders
     the same ordered transcript. A fresh join replays the room's most recent messages
     (`MAX_JOIN_HISTORY`), and a resume replays exactly what was missed. Verified by
     `apps/chat/e2e/realtime.e2e.mjs`.
4. Every client renders the same ordered text transcript.
5. The analysis inspector labels heuristic intensity, confidence, relative scores, and lexical evidence.
6. The transcript remains fully usable when analysis is disabled or unavailable.

## Determinism envelope

A result is reproducible only when these inputs remain fixed:

- message text and locale;
- bounded ordered context;
- engine version and rule configuration;
- manual override.

Wall-clock time, random values, network timing, viewport size, and local animation state cannot affect analysis.
