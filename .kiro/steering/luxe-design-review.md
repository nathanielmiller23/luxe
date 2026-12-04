# Luxe design review pipeline

Supplements `docs/DESIGN_STANDARDS.md` §11 (binding review gate). Use this sequence for any iteration that changes visible UI.

1. **Structural pass** — information architecture, hierarchy, reading order. Does the thread stay primary?
2. **Reduction pass** — remove controls, labels, borders, or repeated statuses that don't carry new information (e.g. the Iteration 1 removal of the context section's "Typelex active" badge, which duplicated the topbar's connection status).
3. **Interaction pass** — walk every interactive control through rest, hover, focus-visible, pressed, selected, disabled, pending, empty, error as applicable (`luxe-interface-craft.md`).
4. **Craft pass** — typography, optical alignment, spacing relationships (`luxe-interface-craft.md`), numeric stability.
5. **Accessibility pass** — run `npm run lint:css` (token/hex enforcement) and the Storybook a11y addon; verify contrast against the *actual* backgrounds a token is used on, not just one. (The Iteration 1 `--luxe-text-faint` fix came from measuring all four surfaces, not assuming the original value was fine.)
6. **Performance pass** — no unnecessary re-renders or layout thrash from a disclosure toggle.
7. **Gallery pass** — capture the current state as a dated gallery (`docs/DESIGN_GALLERY.md`) covering every primary composition, breakpoint, component family, and meaningful interaction/failure state, and write a before/after critique against the previous gallery.

## Verification commands

```
npm run typecheck
npm run test
npm run lint:css
npm run build-storybook
```

All four must pass before a UI pull request is considered reviewable.

## Exceptions

Follow `DESIGN_STANDARDS.md` §12 exactly — an exception needs the rule, the user need, a prototype, the accessibility impact, and sign-off. "Looks better" is never sufficient, and neither is "the design directive suggested it" — every adopted external pattern in `docs/design/references.md` is justified by the Luxe-specific problem it solves, not by its source's popularity.
