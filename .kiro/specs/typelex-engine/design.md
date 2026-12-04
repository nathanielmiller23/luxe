# Typelex engine: design

This file defines the architecture and contracts. The directive's §4–§7 hold the full
behavioral detail; this file records how it maps onto the repository and which parts are
fixed now.

## Package boundary (ADR-0003)

Everything lives inside the existing `packages/emotion-engine` (`@luxe/typelex`). No new
packages. The app-layer analysis coordinator goes in `apps/chat/app/lib/` (Slice 4).

```text
packages/emotion-engine/
├── src/                       shipped engine (public entry: src/index.ts)
│   ├── analyze.ts             orchestration (kept)
│   ├── types.ts, index.ts     stable entry boundary (kept, extended compatibly)
│   ├── scan.ts                Slice 1 · original-offset scanner, protected spans
│   ├── rules/en.ts            Slice 1–3 · authored English pack (typed data)
│   ├── pack.ts                Slice 1 · pack validator/compiler → static tables
│   ├── scope.ts               Slice 2 · clause, attribution, negation scope
│   ├── resolve.ts             Slice 2 · integer reducer, ledger, decision
│   └── context.ts             Slice 6 only
├── foundation/v0.1.0/         Slice 0 · frozen byte copy of the engine at 83a009d
├── fixtures/                  Slice 0 · development fixtures with provenance (never gold)
├── baseline/                  Slice 0 · committed canonical foundation outputs
└── scripts/                   Slice 0 · harness: canonical JSON, bench, eval, parity
```

The engine (`src/`, excluding tests) imports no React, storage, OS, browser, transport, or
analytics module. Slice 1 adds an import-graph check that enforces this.

## Public contract (§4)

- `analyze(text, options?)` stays synchronous and pure, returning `EmotionResultV1`. That
  type extends today's `EmotionResult` by adding `decision`, an identity block, spans, and the
  ledger.
- `analyzeCompact(text, options?)` returns `CompactResult`, which holds identity, decision,
  compatibility emotion, support band, intensity, and rendering. It uses the same resolver with
  a discarding trace sink. The full result's fields project exactly onto `CompactResult`, and a
  test asserts that.
- `Decision` = `expressed | mixed | abstained(reason)`. These are distinct types, so an empty
  evidence array can't be mistaken for an abstention.
- Rendering mappings are preserved exactly (§4). Mixed and abstained results render as
  neutral with intensity 0. `confidence` keeps its name and is documented as a *support band*.
- Identity in fixed order: engine version, pack ID and content digest, locale-profile version,
  decision-policy version. The core result contains no clocks, random IDs, elapsed time, or
  cache status. Evidence IDs are `ruleId:segment:start:end:ordinal`.

## Scoring (§5.4)

Bounded signed integers throughout. Base support is 100, 200, or 300. Modifiers use a
×100 scale (diminisher 70, intensifier 125). A diminisher scales intensity only, never
support (owner decision, 2026-11-30: §8 keeps "I’m slightly happy" as joy, which §5.4.2's
literal ×0.7 on support would break). Style is capped at +50 per anchor and +75 per
clause. Each label is clamped to [0, 1000], and the clamp delta is recorded. The minimum
primary support is 150, and the mixed margin is 75. Intensity is a separate value: 20/40/65
base, the same degree factor, and +5/+10/+15 for exclamations. One reducer serves compact and
full mode. `replay(trace)` rebuilds the scores and decision without rescanning. These are
**starting parameters**. They're tuned on dev and calibration data, then frozen before any
locked test is opened.

The legacy `scores` units are integer hundredths shown as points. That conversion is defined
once.

## Harness (Slice 0)

### Canonical bytes

`scripts/lib/canonical.mjs` serializes values with object keys sorted by UTF-16 code unit and
arrays kept in order. It rejects non-finite numbers (`NaN`/`Infinity` throw rather than becoming
`null`), `undefined` inside arrays, and non-plain objects. Keys whose value is `undefined` are
omitted, matching `JSON.stringify`. The output is UTF-8 and is hashed with SHA-256.

Because non-finite numbers throw, foundation outputs that contain `NaN`, such as `constructor`,
can't be canonicalized as-is. The baseline records them with a tagged `"__nonfinite__"`
marker, so the defect itself is frozen as data.

### Frozen foundation

`foundation/v0.1.0/` is a byte-for-byte copy of `src/{analyze,lexicon,types,index}.ts` at
83a009d, with a `FROZEN.json` manifest of SHA-256 hashes and the source SHA. A test fails if
any byte changes. Its outputs over every fixture are committed in
`baseline/foundation-outputs.json` (canonical form). A test regenerates them and requires an
exact match, so later slices can't rewrite the baseline.

The existing 20 tests are copied to run against the frozen copy, so the V0 behaviors they
lock (opposite-label negation transfer, anger-first tie order) survive as foundation facts
once `src/` changes.

### Baseline probes

These are the §2 cases. Each records the observed foundation behavior (asserted against the
frozen copy) and a machine-checkable V1 acceptance predicate. Each predicate is registered as
`it.fails` against `src/`. CI stays green while the defect exists, and the test **flips to
failing the moment a slice fixes it**, which forces the author to promote it to a normal `it`
in the same PR.

### Benchmark

`bench:typelex` follows the §2 methodology. It uses five phrase patterns, rotated, repeated,
and sliced to 120, 500, and 4,000 UTF-16 units. Each length gets 1,200 warm-ups and 5,000
timed sequential calls, the output is consumed, and there is no cache. Per-call timing uses
`performance.now()`, and the timer overhead is calibrated and reported. It also runs a
cold-start distribution of 30 fresh processes (import, initialization, first result). The
output is JSON plus Markdown, recording the git SHA, engine source digest, Node, V8, ICU, and
Unicode versions, CPU model, OS, corpus digest, seed, warm-up, and repetition counts. The
patterns are defined in the script. They aren't the directive's unpublished patterns, so the
numbers are comparable in scale only.

### Parity

`parity:typelex` runs the foundation and `src/` over all fixtures in Node, and in Chromium,
WebKit, and Firefox through Playwright. It compares canonical SHA-256 digests. Locally, only
Chromium runs, because this sandbox lacks WebKit and Firefox system dependencies. CI installs
all three with `--with-deps` and also runs Node 24.

### Experiment manifest

`scripts/lib/manifest.mjs` produces the record attached to every bench, eval, and parity
artifact: git SHA, dirty flag, engine source digest, foundation digest, fixture digests,
runtime identity, and command arguments.

## Later slices

Slices 1–6 follow §10 and are expanded here as each begins. Each slice states its changed
paths, the failure it prevents, its fixtures, and its measured deltas.

## Slice 4: chat latency and controls

Changed paths: `apps/chat/app/lib/` (new coordinator and preferences modules),
`apps/chat/app/LuxeChatDemo.tsx`, `packages/ui/src/{ChatComposer,TypelexGlance,TypelexOverride}.tsx`,
`apps/chat/e2e/`, `apps/chat/scripts/`. The engine doesn't change.

**Failure it prevents.** Today `LuxeChatDemo` re-analyzes the whole transcript, with full
traces, on every append. A WebSocket history replay is therefore O(n²) analyses. The draft runs
a full `analyze` synchronously on every keystroke, including IME composition updates. There is
no way to turn analysis off and no way to disagree with a reading.

### Coordinator (`app/lib/typelex-coordinator.ts`)

Framework-free and injectable, so it's unit-tested in Node with a counting engine.
- **Messages:** `compactFor(id, text)` runs `analyzeCompact` once per message and caches the
  result by message id. A cached entry is reused only while its text is identical. The cache
  is LRU, bounded by entry count (default 2,000). Array identity, room switches, and
  re-delivered frames (resume, dedup) cost nothing. One append costs one analysis.
- **Inspector:** `fullFor(id, text)` runs the full `analyze` only for the message being
  inspected (small LRU, default 4). By construction `toCompact(full) == compact`, which is
  tested in the engine.
- **Draft:** `draftCompact(text)` and `draftFull(text)` memoize the last text. The full trace
  is computed only while the inspector is open on the draft.
- `stats()` returns call, hit, and eviction counts for tests. Results never enter transport,
  storage, or logs.

**Scheduling.** The textarea stays an urgent update. Draft analysis reads
`useDeferredValue(draft)`, so React can paint the keystroke before the reading. This isn't an
artificial delay: on an idle main thread the deferred render follows immediately.

**IME.** `ChatComposer` forwards `compositionstart`/`compositionend`. While composing, the
analysis input stays at the text committed before composition started, and the composer says
the reading is paused. On `compositionend` the committed text is analyzed. The draft itself
(the textarea value) is never held back.

### Controls (R5)

`app/lib/typelex-preferences.ts` is a `useSyncExternalStore` store in `localStorage` under
`luxe-chat:typelex:v1`. It reads tolerantly, swallows write failures, has a server snapshot
for SSR, and syncs across tabs with `storage` events.
- **Off switch.** When analysis is off, the app makes **no** engine calls. The Glance says
  "Analysis off", messages say "Analysis off", the inspector closes, and the composer drops
  its signal status. Turning it back on restores readings from the cache.
- **Override.** A per-message presentation choice (the six signals or "No signal"), keyed by
  room and message id and capped at 500 entries. It's labelled "· your override" wherever it's
  shown, never by color alone (DESIGN_STANDARDS §9.6). The inspector keeps showing the
  original Typelex reading and its full trace, and "Remove override" reverses it. Overrides
  stay in this browser and are never sent.

### Boundaries (R6)

- **Import-graph test:** transport, room repository, seed, `@luxe/protocol`,
  `@luxe/irc-protocol`, the IRC gateway, and the worker import neither `@luxe/typelex` nor
  the coordinator or preferences modules.
- **Frame-key test:** a sent frame has exactly `type, protocolVersion, idempotencyId, text`,
  with analysis on and an override present.
- **Network-blocked browser test:** off, on, override, and IME flows with every non-origin
  request blocked and counted.

### Measurement (R4, G11, G12)

- `e2e/input-to-paint.mjs`, run against the production build in Chromium:
  - **Responsiveness:** input-to-next-paint per keystroke (input `timeStamp` → rAF → message
    channel). Event Timing entries ≥16 ms and long tasks are counted.
  - **Scenarios:** typing 120 characters; pasting 500; Send in a 200-message room; hydrating a
    200-message room on load.
  - **Conditions:** analysis on vs off, each at 1× and 4× CPU throttle (emulation, not a device).
  - **Not covered:** reconnect needs the gateway. Its Typelex cost is covered by the
    one-analysis-per-append test. The §9 input-to-paint budget values aren't transcribed into
    this repository, so the harness reports numbers without a pass/fail, and G11 stays
    unverified (no reference devices).
- `scripts/bundle-delta.mjs` builds the app twice, once with `@luxe/typelex` aliased to a
  stub, and reports the client JS gzip difference (G12).
- `scripts/cache-heap.mjs` measures the retained heap of a full coordinator cache in Node
  (`--expose-gc`) (G12, ≤4 MiB).
