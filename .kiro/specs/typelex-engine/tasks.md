# Typelex engine: tasks

## Slice 0 · Freeze and measure (this PR)
- [x] 0.1 Record the base SHA (83a009d) and map the current tests and UI callers (`docs/typelex/BASELINE.md`)
- [x] 0.2 Fix the stale `Token.start` comment in `types.ts` (comment only; no behavior change)
- [x] 0.3 Freeze the foundation: byte copy plus `FROZEN.json` hashes, with a test that blocks edits
- [x] 0.4 Run the existing 20 tests against the frozen copy as well
- [x] 0.5 Fixtures: the §2 baseline probes and a smoke set transcribed from the directive, with provenance
- [x] 0.6 Canonical JSON and experiment manifest
- [x] 0.7 Committed foundation outputs, with a regeneration test that blocks baseline rewrites
- [x] 0.8 Baseline probes: observed behavior asserted on the foundation, V1 predicates as `it.fails` on `src/`
- [x] 0.9 `bench:typelex` (warm 120/500/4,000 and cold-start) with a recorded result from this environment
- [x] 0.10 `eval:typelex` (foundation over the fixtures; descriptive only, no quality claims)
- [x] 0.11 `parity:typelex`: Node and Chromium locally; CI matrix Node 22/24 plus Chromium, WebKit, Firefox
- [x] 0.12 Full repository verification, PR, CI green, report; merge only on explicit approval

## Slice 1 · Safe text and evidence (0.2.0-dev.1)
- [x] 1.1 `types.ts` evolution, all additive: Span, Signal, Decision, AbstentionReason, ResultIdentity, ProtectedSpan, EvidenceExclusion, evidence id/ruleId/span
- [x] 1.2 Single-pass original-offset scanner (`scan.ts`): ASCII fast path, Unicode fallback, UTS #51 emoji sequences as one token, curated emoticons, always advances
- [x] 1.3 Protected spans: URL, email, code/fence, mention, channel, path/filename, quoted reply; unfinished forms protected conservatively
- [x] 1.4 Rule-pack schema, validator, and reproducible compiler (`pack.ts`, `rules/en.ts` → `rules/en.compiled.ts`, digest); runtime ships only the compiled tables
- [x] 1.5 Own-key (`Map`) lookups; exactly seven finite scores on every input
- [x] 1.6 Input limit of 4,000 units with an explicit `input_limit` outcome, checked before allocation
- [x] 1.7 Versioned identity and stable evidence IDs; protected exclusions with reason codes
- [x] 1.8 Import-boundary check (R6); engine compiles against plain ES2022
- [x] 1.9 Compat test against the frozen foundation, with an explicit difference list, plus `docs/typelex/CHANGELOG.md`
- [x] 1.10 Parity requires strict candidate canonicalization; CI runs `pack:check`
- [x] 1.11 Full verification, PR, CI green; merge only on approval

## Slice 2 · First complete vertical slice (0.3.0-dev.1, policy v1-slice2/1)
- [x] 2.1 Quotation detection (curly, guillemet, ASCII; apostrophe-safe; unfinished quotes run to end of line)
- [x] 2.2 Clause segmentation (sentence, quote, and `!`/`?` boundaries; soft comma and dash; contrast clauses)
- [x] 2.3 Attribution: self / interjection / deictic-evaluative vs quoted / reported / other / addressee / hypothetical / descriptive, with reason codes and causing ranges; linear forward pass
- [x] 2.4 Scoped negation (contractions, window 4, stops at new predicates; `not only` exception; double negation is ambiguous; suppression, not flipping)
- [x] 2.5 Integer reducer and ledger (anchor, intensifier, diminisher, negation, accent, contrast, repetition, clamp), legacy points conversion, exact reconciliation
- [x] 2.6 Typed decision (expressed / mixed / abstained+reason), support band, separate intensity; `replay(trace)`
- [x] 2.7 `analyzeCompact` and `toCompact`, with a parity property test
- [x] 2.8 Sadness family curated with executable hard negatives; `broken` and `hello` removed; pack schema gets §5.4 classes and lexical classes
- [x] 2.9 Single formatter (`describe*`); inspector, Glance, MessageRecord, and composer show engine labels; exclusions as trace rows; multi-range marks with accessible roles; new stories
- [x] 2.10 V0-locking tests rewritten with V1 expectations and rationale (originals still run on the foundation)
- [x] 2.11 Behavior snapshot replaces the Slice 1 difference list; CHANGELOG 0.3.0
- [x] 2.12 Production-browser e2e of the exit criterion (offline, network-blocked) and a CI job
- [x] 2.13 Full verification, PR, CI green; merge only on approval

## Slice 3 · Six-signal V1 (0.4.0-dev.1, policy v1/1 frozen untuned)
Curated English pack, phrase trie (≤6 tokens), multi-clause scope, emphasis, mixed
decisions, bounded trace, behavior changelog, ablations. Thresholds frozen.
- [x] 3.1 Pack schema: masks, phrase priority, `standalone`, past-tense lexical class; validator limits phrases to ≤6 tokens and to anchors/masks
- [x] 3.2 Phrase matching: candidates indexed by first token, longest first, then priority, then rule ID (a first-token index with ≤6-token candidates does the trie's job, so no separate trie structure); clause- and quote-bounded; consumed tokens
- [x] 3.3 Masks with `conventional` exclusions and the mask range
- [x] 3.4 Six curated families (90 anchors, 17 of them multi-token phrases, plus 14 masks), each entry with executable `fires`/`withholds`; `beautiful` removed
- [x] 3.5 Past tense (50% support), explicit irony marker `/s` (excludes joy and affection, never inverts), caps and elongation (+5 intensity only), elongation recovery of verified roots
- [x] 3.6 Weak cues corroborate, never assert; high band counts a weak cue of another rule as corroboration
- [x] 3.7 Bounded evidence (64 lines) with `omitted { count, byLabel }` that still reconciles
- [x] 3.8 `analyzeExperiment` ablation switches (phrases, attribution, scope, styling), evaluation only
- [x] 3.9 Per-label pair tests (positive, negated, quoted, other, hypothetical, intensity ordering, §1 boundary) and mechanism tests (`test/pairs.test.ts`)
- [x] 3.10 `fixtures/minimal-pairs.json` (23 directive-sourced cases, known gaps declared) and the ablation report in `eval:typelex`
- [x] 3.11 Policy freeze: `DECISION_POLICY = "v1/1"` with a pinned constant fingerprint (`test/policy-freeze.test.ts`)
- [x] 3.12 Inspector words for `conventional`, `ironic`, `mask`, `marker`, `tense` (exclusion map typed exhaustively)
- [x] 3.13 Snapshot regenerated and every difference explained in CHANGELOG 0.4.0
- [x] 3.14 Full verification, artifacts (`docs/typelex/slice-3/`), PR, CI green; merge only on approval
- Decided: diminishers lower intensity only, not support (owner, 2026-11-30)
- Open: `Yes! It finally passes 🎉` known gap; `relieved` not in the pack

## Slice 4 · Chat latency and controls
App-layer coordinator and cache in `apps/chat/app/lib/`, one analysis per append,
disable and override, IME handling, UI and Storybook updates, input-to-paint harness.
- [x] 4.1 Coordinator: compact per message (id + text cache, LRU), full only when inspected, memoized draft; call-count test (one append to a cached 200-message room = one analysis)
- [x] 4.2 Preferences store (`luxe-chat:typelex:v1`): off switch and per-message overrides, tolerant reads, SSR snapshot, cross-tab sync
- [x] 4.3 App wiring: deferred draft analysis, IME pause, no engine calls when off, inspector closes when off
- [x] 4.4 UI: Glance off state and toggle, composer composition passthrough and paused or off copy, `TypelexOverride` component, stories
- [x] 4.5 Boundaries: import-graph test, frame-key test
- [x] 4.6 Browser e2e for controls and IME (network-blocked), in CI
- [x] 4.7 Input-to-paint harness (on/off, 1×/4×), bundle delta, cache heap; artifacts in `docs/typelex/slice-4/`
- [x] 4.8 Full verification, PR, CI green; merge only on approval

## Slice 5 · Evidence for release
Rubric, scorecard, performance artifacts, failure taxonomy (`docs/typelex/`), roadmap
status.
Shortened by owner decision (2026-11-30, requirements.md): no independent review, so no rubric
for annotators and no quality figures.
- [x] 5.1 Record the decision; gates that need human labels are "not evaluated", never estimated
- [x] 5.2 `bench:typelex` also times the compact path and the dense worst case, the paths the §9 budgets name
- [x] 5.3 Release artifacts at one commit (`docs/typelex/slice-5/`): bench, eval, parity, bundle, heap, input-to-paint
- [x] 5.4 `docs/typelex/RELEASE.md`: R1–R8 and G1–G12 scorecard with evidence, claims and non-claims, limitations
- [x] 5.5 `docs/typelex/FAILURES.md`: failure taxonomy from directive and structural fixtures
- [x] 5.6 Roadmap status
- [x] 5.7 Full verification, PR, CI green; merge only on approval

## Slice 6 · Context and overlays experiment
Gated V2, zero-default transition table, true, empty, and shuffled ablations.
