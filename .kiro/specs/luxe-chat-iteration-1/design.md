# Iteration 1 — design

## 1. Token layer changes (`packages/ui/src/styles.css`)

- `--luxe-text-faint` changes from `#686E73` (fails AA at 11–16px: 3.21–3.86:1 across the four surfaces) to `#81888E` (4.61–5.55:1), computed by scaling the original hue to the minimum luminance that clears 4.5:1 on the hardest surface (`surface-3`). Still visibly darker than `--luxe-text-muted` (#969B9F), so the three-step text hierarchy (text / muted / faint) survives.
- New semantic spacing aliases layered on the existing approved numeric scale (4/8/12/16/24/32/48/64px) — no new raw values:
  ```css
  --luxe-space-inline: 8px;   /* icon+label, label+value, related metadata */
  --luxe-space-record: 12px;  /* message header → body, body → footer */
  --luxe-space-group: 16px;   /* adjacent message records, inspector blocks */
  --luxe-space-section: 24px; /* independent component groups */
  --luxe-space-structural: 32px; /* major regions */
  ```
  Existing numeric usages are migrated to the semantic alias where the relationship matches; unrelated spacing keeps the numeric scale.
- New motion tokens replacing ad hoc `140ms`/`ease` literals:
  ```css
  --luxe-motion-fast: 120ms;
  --luxe-motion-base: 160ms;
  --luxe-motion-ease: cubic-bezier(.2, 0, 0, 1);
  ```
- `.luxe-numeric { font-variant-numeric: tabular-nums lining-nums; }` utility, applied to every score, count, timestamp, and character counter.

## 2. Layout — conversation-first

- Desktop (`≥1160px`): sidebar width reduced (232px → 208px) by shortening copy ("Private channels" → removed, kept in `aria-label`), channel context block capped to 2 lines with the heading demoted from 32px to 24px display weight (still inside the approved type scale) and description allowed to truncate with a "more" affordance only if needed — in practice the existing copy fits in two lines at the new size. Repeated "Connected" status removed from the context section Badge (`Typelex active`) since it duplicates the topbar's `Connected` badge; the topbar is now the single place connection state is asserted (R6 — one truthful source, not two decorative repeats).
- The thread column gets the width that used to go to the always-open inspector: the inspector becomes a disclosure (`AnalysisDisclosure`), collapsed to a slim "Analysis" rail entry by default on desktop, matching Level 1 (Glance) next to the composer instead. Expanding it does not reflow the thread column (it slides in at a fixed 320px over the existing track via `position: sticky`, same as before) — so no horizontal reflow surprises for users who open it.
- Mobile (`≤760px`): sidebar becomes a real drawer (`<dialog>`-less implementation using a controlled panel + focus trap, since no new runtime dependency is introduced) triggered by a header disclosure button, not a wall of hidden-by-default content stacked above the thread. Analysis becomes a bottom disclosure reachable from the composer's Glance row, not content users must scroll past.

## 3. Typelex tiered disclosure

```
TypelexAnalysis (packages/ui/src/TypelexAnalysis/)
├── AnalysisSummary        — plain-language one-line result (shared by all tiers)
├── AnalysisTarget         — "Analyzing: draft" | "Analyzing: message 02"
├── EmotionMeter           — existing component, reused unmodified
├── EvidenceExplanation    — plain-language paragraph: what matched, why
├── EvidenceExcerpt        — read-only highlighted source span (R9)
├── ScoreMatrix            — existing component, reused unmodified
├── DeveloperTrace         — existing TraceList, reused, now evidence-index aware
└── AnalysisDisclosure     — the expand/collapse shell; owns no analysis logic
```

All tiers read from the same `EmotionResult` (already a single authoritative object from `@luxe/typelex`). `AnalysisDisclosure` only toggles visibility; it never recomputes or mutates the result, and its `open` state lives in the parent (`LuxeChatDemo`) alongside, not inside, draft/room state — so toggling it can't touch the draft, room selection, or scroll position (R4).

- **Glance** (always visible next to the composer): target + emotion + intensity + a button that opens Explanation.
- **Explanation** (default open state of the inspector, desktop sidebar / mobile disclosure): adds `EvidenceExplanation`, `EvidenceExcerpt`, `ScoreMatrix`.
- **Full** (explicit "Show full trace" control inside Explanation): adds `DeveloperTrace`, engine version, raw evidence deltas.

## 4. Engine change (`packages/emotion-engine`)

Additive only, per R8:

- `Token` gains `start`/`end` (character offsets in the normalized input), produced by switching `tokenize` from `String.match` to `String.matchAll`, which already carries `.index` — no new regex, no behavior change to matching.
- `EmotionEvidence` gains an optional `tokenIndex?: number` pointing back into `tokens`, set whenever the evidence was produced from a real token (not the synthetic punctuation-intensity bump, which has no single source token and is left `undefined` — R9 forbids guessing).
- `TYPELEX_VERSION` is unchanged (0.1.0-foundation) since output shape is additive and existing fields are untouched; a CHANGELOG-style comment is added instead of a version bump, since bumping would be a larger decision than this iteration owns.

`EvidenceExcerpt` renders the original text with the matched token's `[start,end)` wrapped in a `<mark>`-equivalent span carrying `aria-label` text ("love, matched affection evidence") instead of relying on color alone (R1).

## 5. Composer (`ChatComposer`)

- `onKeyDown` handler: `Enter` without `Shift` submits, guarded by `event.nativeEvent.isComposing` (never submit mid-IME-composition) and by the existing empty/whitespace guard. `Shift+Enter` inserts a newline (default textarea behavior — no `preventDefault` needed there).
- Character counter: three states — normal (`text-faint`, fixed corrected token), near limit (`≥90%`, `warning` token), at limit (`danger` token) — all three still paired with the numeric text itself, not color alone.
- Submit button keeps a `min-width` sized to its longest label ("Send message") so it does not change width between enabled/disabled.
- No changes to the public `ChatComposerProps` contract (R8).

## 6. Empty / failure states

Scoped to what iteration 0–3 of the roadmap already owns (no network layer exists yet, so "disconnected"/"reconnecting" are documented as Storybook-only previews of a future real state, clearly labeled as such — not wired into the local demo, which would otherwise falsely imply network behavior that doesn't exist, violating R6):

- **Empty room** (Archive / After Hours before any send) — real state in `LuxeChatDemo`, reachable by switching rooms.
- **Restricted room** (Archive, `locked`) — real state, explains the restriction and offers no false "open" affordance.
- **No evidence / abstention** — already producible by the real engine (neutral result); given a dedicated, intentional-looking presentation in `AnalysisSummary` instead of looking like a missing result.
- **Disconnected / reconnecting** — Storybook-only preview components, explicitly out of the real app until Iteration 4 (Real-time rooms) exists to back them with a real transport.

## 7. Verification additions

- `packages/emotion-engine`: add `vitest` (dev-only) with unit tests for `tokenize` offsets and `analyze` determinism (same input twice → identical output, per the architecture's own determinism envelope).
- Root: add `stylelint` + `stylelint-config-standard` (dev-only) with a config that forbids raw hex colors in app/component CSS (enforcing R1/§2.1 of `DESIGN_STANDARDS.md` automatically) and flags non-scale spacing values.
- `scripts/visual-smoke.mjs` (new, not wired to any CI runner yet): renders the same SSR-static technique used for the baseline gallery and diffs nothing yet — it's the capture step the next iteration can turn into a real regression gate. This is intentionally the smallest useful seed, not a full pipeline (see Open Decision 3).

## 8. Variant exploration (A.14) — scoped

Given the size of this iteration, three fully independent functional implementations were not built. Instead:

- **Implemented direction ("Editorial, reduced"):** keeps the existing document-like three-region composition, but demotes repeated/decorative chrome and promotes the thread and tiered Typelex — described above.
- **Rejected — "Operational" (higher density, compressed rows):** evaluated and rejected because message line length would drop below the 45–75ch target in `DESIGN_STANDARDS.md` §3.10 at the increased density, and it reintroduces the "many small panels" pattern the standards' §4.5 already prohibits.
- **Rejected — "Contextual" (analysis hidden until requested, nothing visible by default):** evaluated and rejected because it removes the Glance tier entirely, failing Nielsen's visibility-of-system-status heuristic for a product whose entire value proposition is showing its own reasoning — Typelex would become invisible by default, not progressively disclosed.

This reasoning is logged here and in the critique rather than built three times over, per Open Decision 4.
