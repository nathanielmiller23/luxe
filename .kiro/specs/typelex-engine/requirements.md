# Typelex engine: requirements

Source: "Typelex · Kiro implementation directive" (received 2026-11-30). Section references
(§n) point to that directive.

**Recorded base:** `feat/luxe-chat-foundation` at `83a009db905f236475d8cd712cbe73672e33f7f3`
(PR #11). This is the same SHA the directive reviewed, so no call sites changed between the
review and the start of implementation.

## Product definition (§1)

Typelex predicts the affect **expressed by the author in this message**, as a careful reader
could justify it from the available text. It is a local, deterministic TypeScript engine with
no LLM, hosted classifier, embedding endpoint, model download, model inference, generated
training oracle, API key, or metered request anywhere in the design.

Public categories stay the existing seven-value `Emotion` enum. The meaning of each one, and
its decision boundary, is the §1 table. `neutral` is a compatibility rendering. Internally
it is split into abstention reasons. Mixed evidence is a first-class outcome.

## Acceptance requirements

Every PR states which IDs it advances and shows the evidence for each.

| ID | Requirement | Verified by |
| --- | --- | --- |
| **R1 Fidelity** | Every asserted reading has an anchor that is in the current message, eligible, and linked to its source. Style, names, room context, or earlier predictions can't supply one on their own. | Unit invariant over every fixture: an `expressed` or `mixed` decision implies at least one eligible anchor with a valid span. Minimal-pair suite (§8). |
| **R2 Reproducibility** | Equal text, context snapshot, locale profile, rule pack, and engine version produce identical canonical result bytes in every supported runtime. All five inputs, or their versioned identities, are recorded for replay. | Canonical-JSON digest compared across Node 22, Node 24, Chromium, WebKit, and Firefox (`parity:typelex`). Experiment manifest. |
| **R3 Evidence** | The inspector can point to the exact original UTF-16 range of each anchor and its modifiers. Every score change reconciles to a trace ledger entry. Exclusions and ambiguity decisions carry reason codes. | Span round-trip on every fixture. Ledger replay equals the final scores. Reason-code enum is checked exhaustively. |
| **R4 Speed** | Typing and Send stay responsive during typing, paste, reconnect, and history hydration. The pure engine and input-to-paint are measured separately, on desktop and on mobile. | `bench:typelex` (engine), the browser input-to-paint harness (Slice 4), and the §9 budgets. |
| **R5 User control** | Analysis can be turned off locally. An explicit override is a reversible presentation choice, and the original reading stays available. | App tests (Slice 4). |
| **R6 Boundaries** | Typelex is offline, framework-free, and bounded. Native frames, IRC lines, gateway APIs, analytics, and crash reports carry no Typelex output or draft-analysis payload. | Import-graph check. Frame-key assertions. Network-blocked browser test (Slice 4). |
| **R7 Evidence for release** | The frozen foundation, the ablations, and the release candidate are compared on identical held-out messages, reporting quality, coverage, disagreement, latency, bundle growth, and known errors. | `eval:typelex` report in `docs/typelex/` (Slice 5). |
| **R8 Compatibility** | Existing imports, original-text offsets, native chat, accessible inspector tiers, and ordinary send/reconnect behavior survive the migration. Behavior differences are versioned and tested. | Existing tests stay. Foundation comparison. Behavior changelog. |

## Release gates (§8 scorecard, §9 budgets)

A gate is **met** only when it's measured on the named data or device. Until then it's
**unverified**. Missing human annotations or devices leave a gate open; they never pass it.

| Gate | Target (flagship English V1) | Needs |
| --- | --- | --- |
| G1 Selective primary precision | ≥90%, lower 95% bound ≥85%, traffic-mix holdout | Locked human-annotated test set |
| G2 Coverage | Acceptable reading on ≥60% of human-expressive messages, with coverage reported at 5/10/15% selective risk | Same |
| G3 Macro-F1, class challenge | ≥ foundation +0.08 absolute, paired lower bound above 0 | Same + frozen foundation |
| G4 False affect on ordinary text | ≤3%, upper 95% bound ≤6% | Same (≥200 ordinary/operational/quote-only) |
| G5 Author misattribution | 0 on named blocking fixtures; ≤3% on the attribution challenge | Fixtures (now) + challenge set |
| G6 Mixed readings | Median Jaccard ≥0.5 on mixed gold; false-mixed ≤5% | Annotated set |
| G7 Evidence correctness | 100% valid ranges and ledger replay; token-overlap F1 ≥0.80 against human cue spans | Fixtures (structural) + annotated spans (semantic) |
| G8 Support and intensity | High band ≥95% precision where n allows; ≥85% correctly ordered intensity pairs | Annotated set + pairwise intensity judgments |
| G9 Determinism and fail-soft | Exact byte parity on every conformance fixture. Any mismatch blocks promotion. | Parity harness (now) |
| G10 Engine latency | §9 table (warm compact, full 4,000-unit, cold init) | `bench:typelex`; desktop reference hardware; physical mobile |
| G11 Input-to-paint | §9 table | Production browser harness + devices |
| G12 Bundle and memory | ≤40 KiB incremental gzip JS; ≤4 MiB retained analysis cache | Bundle-delta check, heap harness |

## Evaluation data requirements (§8)

- **Development:** 50–100 annotated messages to begin with. Directive examples, seed messages,
  Storybook scenarios, and mutations of them are development material only.
- **Public quality claim:** about 1,800 unique, independently authored messages (600 dev,
  300 calibration, 900 locked test). At least 3 independent, blind human reviewers per locked
  example. Splits are made by conversation, author, family, and template.
- **Provenance rule for this repository:** a message written by Kiro (an AI) is not
  human-authored material, so it is never used as evaluation data. Kiro may only *transcribe*
  human-authored examples (such as this directive's) with their source recorded, and may
  generate deterministic structural variants for functional tests. Variants never count as
  independent messages.

## Out of scope for V1 (§6, §1)

Contextual V2 is released separately, and only when its own ablation passes. Also out of
scope: longitudinal mood profiles, room sentiment aggregates (including the stale
`feat/expression-tiles-room-sentiment` branch), languages other than English, generic sarcasm
inversion, and positive reinterpretation of negation.

## Owner decision: no independent review for this release (2026-11-30)

The project is due this week, so the owner dropped independent human review. Consequences,
applied in `docs/typelex/RELEASE.md`:
- G1–G4, G6, G8, the human-cue half of G7, and the challenge-set half of G5 are **not
  evaluated** for this release. They aren't passed, waived, or estimated.
- The release makes **no quality claim**: no precision, recall, F1, coverage, or false-affect
  rate.
- Kiro-labelled or Kiro-written messages are still never used as a stand-in for evaluation
  data (Provenance rule above).
- Everything that doesn't need human labels is reported as measured: determinism, evidence
  structure, named attribution fixtures, latency in this sandbox, bundle, and heap.

## Decisions awaiting the owner

1. **Annotators.** *Closed for this release by the decision above.* Gates G1–G4, G6, and G8,
   plus the semantic half of G7, need human annotators that Kiro can't supply. They're
   reopened if a later release makes a quality claim.
2. **Reference devices.** No physical device is available here. The G10 and G11 mobile rows
   stay unverified until someone runs the harness on the named devices.
3. **Research references (§3)** come from the directive. Slice 0 has not independently
   verified them. Each one is cited where a design choice depends on it.
