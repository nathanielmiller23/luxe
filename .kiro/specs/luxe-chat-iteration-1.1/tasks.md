# Iteration 1.1 — craftsmanship, correctness, interaction refinement

Source: external reassessment of Iteration 1 (PR #5), received 2026-11-30. Scope restriction from that directive: no further aesthetic overhaul — fix regressions, correctness, and interaction, preserving the existing identity and architecture.

## P0 — Correctness (verified empirically before fixing, not assumed from the critique)

- [x] **Unicode offset bug — confirmed real.** `tokenize()` matched against the NFKC-normalized whole string but returned offsets used against the *original* text in `EvidenceExcerpt`. NFKC can change string length (ligatures, fullwidth forms), so offsets could misalign. Fixed: match against the original string directly; normalize per-token only for the `normalized` field. 5 new regression tests (ligature, fullwidth, combining marks, emoji).
- [x] **Trace-row grid bug — confirmed real** (reproduced with a before/after screenshot, not just read). The `:has()` override never reset `display`/`grid-template-columns` on the `<li>`, so the interactive button (sole child of a 3-column grid) was auto-placed into the first 24px column instead of the full row. Fixed with `display: block` on the overridden `<li>`.
- [x] Independent per-room drafts (currently one shared `draft` across all rooms).
- [x] Inspecting a message should immediately expand the inspector, not require a second click.
- [x] Persistent, keyboard-aware mobile composer.
- [x] Harden `MobileNavDrawer`: exclude disabled elements from the focus trap, add a visible close control, lock background scroll.

## P1 — Visual craftsmanship (confirmed, not re-litigating the whole layout)

- [x] Reduce single-line message height — make the existing Typelex label itself the inspection control instead of a separate bordered button.
- [x] Remove the redundant persistent collapsed-rail — the Glance row's "Show analysis" is already a sufficient entry point.
- [x] Visually unify the composer assembly.
- [x] Fix mobile topbar wrapping at 375px.
- [x] Remove the red/green valence implication from trace marks (a positive contribution to anger is not a positive outcome).
- [x] Nest `ScoreMatrix` behind its own disclosure, separate from the plain-language explanation, so the default view is the explanation, not a chart.

## P1 — Engineering quality

- [x] Separate stable message identity from display sequence (currently `Date.now()` id, `id % 100` displayed).
- [x] `useId()` in `ChatComposer` instead of a hardcoded `"luxe-message"` id.
- [x] Reset stale evidence selection when the draft changes while analyzing the draft.
- [x] Explain confidence/normalization terminology in the inspector copy.
- [x] Label the demo participant counts as local/demo data explicitly.
- [x] Expand engine tests (negation/intensifier/diminisher combinations, tie-breaking, empty/malformed input) beyond the Unicode set added for the P0 fix. 6 → 20 tests.
- [x] Add a CI workflow (typecheck/test/lint/build/build-storybook) and verify it actually runs.

## Deliverables

- [x] Updated gallery at additional breakpoints (390, 1024, 1440) and a 200% zoom proxy case.
- [x] Long-conversation screenshot (12 messages).
- [x] Unicode evidence-selection screenshot (the exact ligature case from the P0 fix).
- [x] Mobile-with-keyboard screenshot — **not achievable in this sandbox**; no mobile keyboard simulation available. Documented as a limitation, not faked.
- [x] CI run results (checked after push — see PR for this iteration).
- [x] Updated before/after critique against the 2026-11-30 Iteration 1 baseline (`docs/design/critique/2026-12-01-iteration-1.1.md`).
- [x] Documented unresolved findings (in the critique above).

## Explicitly out of scope this pass (per the directive's own restriction)

- Vendoring external skill repositories, Agentation.
- A full diffing visual-regression pipeline (CI runs the existing checks; no screenshot-diff tooling added).
- 150-case engine test target — expanded meaningfully, not to that specific count (see critique for the actual number and reasoning).
