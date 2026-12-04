# Iteration 1 — tasks

## Now (this pass) — done

- [x] Contrast-audit the approved palette; fix `--luxe-text-faint`.
- [x] Add semantic spacing + motion tokens; migrate existing literals.
- [x] Add `.luxe-numeric` tabular-nums utility; apply to scores/counts/timestamps.
- [x] Engine: additive `Token.start/end`, `EmotionEvidence.tokenIndex`.
- [x] Engine: vitest unit tests (tokenize offsets, determinism).
- [x] `EvidenceExcerpt` component + story.
- [x] `TypelexGlance`/`TypelexInspector` tiered composition (Glance/Explanation/Full) + `AnalysisDisclosure`.
- [x] Composer: Enter-to-send + Shift+Enter + IME guard, limit states, stable button width.
- [x] Desktop layout rebalance: narrower sidebar, demoted context block, disclosure-based inspector, wider thread.
- [x] Mobile/tablet: drawer-style channel nav, bottom analysis disclosure, verified at 320/375/768/1160/1280px.
- [x] Empty room / restricted room real states in `LuxeChatDemo` (real room switching, previously nonfunctional).
- [x] Storybook: states for buttons, room nav, composer limits, message inspection, empty/restricted rooms, mobile drawer, Typelex tiers; Storybook-only disconnected/reconnecting previews (`ConnectionBanner`).
- [x] stylelint config + `lint:css` script (verified to catch a planted violation).
- [x] `scripts/visual-smoke.mjs` seed capture script (verified against a real export).
- [x] `docs/design/references.md` — Addendum A sources, rephrased + attributed, adopted/rejected/deferred marked per item.
- [x] Steering files: `luxe-interface-craft.md`, `luxe-interaction-design.md`, `luxe-responsive-design.md`, `luxe-design-review.md`.
- [x] New design gallery (`docs/DESIGN_GALLERY.md` revision) covering all compositions/breakpoints/states.
- [x] Before/after critique referencing the Nov 30 baseline (`docs/design/critique/2026-11-30-iteration-1.md`).

## Open, not claimed done (see critique's "Open findings")

- [ ] Trace-entry value wrapping at 320px inspector width.
- [ ] Functional iconography system (Addendum A.17) — P1, deferred.
- [ ] Configurable composer keyboard convention (only Enter-to-send default built).
- [ ] Design-lint rule for the spacing scale (only `color-no-hex` is automated).

## Deferred — needs your sign-off before any work starts

- [ ] Vendor external skill repos (Impeccable, Vercel Web Interface Guidelines, Emil Kowalski's skills) as dependencies vs. apply-and-cite (current default: apply-and-cite, no new deps).
- [ ] Agentation (or equivalent) visual-feedback tool integration — new third-party dependency + local dev server.
- [ ] Full CI/CD visual-regression pipeline (needs a CI provider decision this repo doesn't have configured).
- [ ] Three fully-functional parallel A/B/C prototypes (current default: one implemented direction + two documented, rejected alternatives — see `design.md` §8).
- [ ] True bidirectional evidence inspection (text span → evidence) — needs engine work beyond this iteration's scope once offsets are validated in production use.
- [ ] Real-time "disconnected/reconnecting" states wired to an actual transport — blocked on Iteration 4 (Real-time rooms) per `docs/ROADMAP.md`; previewed in Storybook only for now.
