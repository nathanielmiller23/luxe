# Iteration 1 — Conversation-first redesign: requirements

Source documents: "Luxe Chat — Iteration 1 Design Directive" and "Addendum A — Advanced Interface Craftsmanship & Recent Design Research" (both supplied 2026-11-30, after the baseline gallery in `docs/DESIGN_GALLERY.md`).

`docs/DESIGN_STANDARDS.md` remains the binding rulebook. Nothing here may override it; where the directive and the standards conflict, the standards win and the conflict is logged in the critique.

## R1 — Accessibility and semantic-token correctness (P0)
- All text/background token pairs used for normal-size text MUST meet WCAG 2.2 AA (4.5:1); non-text boundaries MUST meet 3:1.
- Every interactive element MUST expose a visible focus state, a correct accessible name, and a ≥44×44px target.
- Selection and status MUST be conveyed by more than color.
- Acceptance: a documented contrast table with before/after values; no component relies on a token that fails its actual usage context.

## R2 — Compact, conversation-first desktop layout (P0)
- The message thread is the primary visual artifact. Chrome (channel description, repeated statuses, persistent full analysis) must not compete with it for width or vertical rhythm.
- Acceptance: thread column width and first-message-visible-without-scroll improve relative to the Nov 30 baseline at 1280px, with a documented before/after measurement.

## R3 — Mobile and tablet as first-class environments (P0)
- Below 1160px and 760px, navigation and analysis must be reachable through real interaction patterns (disclosure/drawer), not a compressed desktop stack dumped in column order.
- Acceptance: the composer and send action remain reachable without obscuring the thread at 320px; channel switching does not require scrolling past the entire thread.

## R4 — Typelex tiered disclosure (P0)
- Three densities — Glance, Explanation, Full — rendered from one shared analysis object.
- Expanding/collapsing must not reset the draft, move focus unexpectedly, change the selected room, or disturb scroll position.
- Acceptance: a single `TypelexAnalysis` composition tree drives all three; no duplicated desktop/mobile implementation.

## R5 — Storybook as a comprehensive reference (P1)
- Every exported component has stories for its applicable states (rest, hover, focus-visible, disabled, pending, selected, empty, error).
- New components (disclosure tiers, evidence excerpt) are included.
- Acceptance: `npm run build-storybook` succeeds; every component in `packages/ui/src/index.ts` has a corresponding story file.

## R6 — Truthful interactive behavior (P0)
- No control implies an effect it does not have (e.g., a "connected" badge when no transport exists must say so accurately, not imply live connectivity it can't verify).
- Acceptance: every visible status in the demo is backed by real local state, not a hard-coded decorative claim beyond what iteration 0/1 scope supports.

## R7 — Automated verification (P1, scoped)
- Deterministic engine logic gets unit tests.
- A static design-lint pass (stylelint + token-usage checks) runs via an npm script.
- A Playwright-based screenshot script exists as the seed of visual regression; full CI wiring is **deferred** (see Open Decisions).
- Acceptance: `npm run test`, `npm run lint:css` are real, runnable scripts with passing output.

## R8 — No unnecessary architectural rewrite (P0)
- Existing component contracts, package boundaries, and the room/message data shapes are preserved. Additive changes only (e.g., new optional fields on `Token`/`EmotionEvidence`).
- Acceptance: `apps/chat` continues to import `@luxe/ui` and `@luxe/typelex` the same way; no new top-level package.

## R9 — Signature interaction: evidence-to-source (P1)
- Selecting a trace entry highlights the matching span in a read-only excerpt of the analyzed text.
- Must use real character offsets from the engine, not guessed positions. If an occurrence can't be disambiguated, say so rather than guessing.
- Acceptance: `Token` carries `start`/`end` offsets; `EmotionEvidence` references a token index; `EvidenceExcerpt` renders the highlighted span from those offsets only.

## R10 — Deliverables (P0)
- Updated design gallery covering every primary composition, each responsive breakpoint, each component family, meaningful interaction states, and failure states.
- A before/after critique referencing the Nov 30, 2026 baseline: resolved findings, open findings, and why.

## Open decisions (require explicit sign-off before work starts — see tasks.md "Deferred")
1. Vendoring external skill repositories (Impeccable, Vercel Web Interface Guidelines, Emil Kowalski's skills) as actual dependencies vs. applying their principles directly and citing them.
2. Agentation (or equivalent) integration for visual feedback — introduces a new third-party dependency and a local dev server.
3. Full CI/CD wiring for visual regression (requires choosing a CI provider and runner budget this repo doesn't currently have configured).
4. Depth of the A/B/C variant exploration (A.14) — three fully-functional parallel implementations vs. one implemented direction plus documented, rejected alternatives.
