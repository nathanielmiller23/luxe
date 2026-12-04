# Luxe interface craft

Supplements `docs/DESIGN_STANDARDS.md` (binding) with the Iteration 1 craftsmanship rules from Addendum A. Where this file and `DESIGN_STANDARDS.md` conflict, `DESIGN_STANDARDS.md` wins.

## Spacing communicates relationship, not just scale

Use the semantic aliases defined in `packages/ui/src/styles.css` instead of reaching for a raw numeric scale value, so the call site names the relationship:

- `--luxe-space-inline` (8px) — icon+label, label+value, related metadata.
- `--luxe-space-record` (12px) — within one message: header → body → footer.
- `--luxe-space-group` (16px) — adjacent message records, inspector blocks.
- `--luxe-space-section` (24px) — independent component groups.
- `--luxe-space-structural` (32px) — major functional sections.

Every alias resolves to a value already on the approved 4/8/12/16/24/32/48/64px scale. Do not introduce a new raw size to "fix" a layout problem — find the relationship it should express instead.

## Motion vocabulary

Two durations only: `--luxe-motion-fast` (120ms, hover/press/selection) and `--luxe-motion-base` (160ms, disclosure open/close). Ease: `--luxe-motion-ease`. Only color, background-color, border-color, opacity, and transforms up to 4px may animate (unchanged from `DESIGN_STANDARDS.md` §7.3).

Remove an animation rather than add one when the interaction is just as clear without it. No ambient motion (one exception: the dot beside the live “Connected” status in Luxe Classic, `DESIGN_STANDARDS.md` §7.6), no stretch or bounce (one exception: the conversation's soft scroll ends, §7.7), no per-keystroke animation, no artificial delay before showing a deterministic result.

## Numeric typography

Every score, count, timestamp, and character counter gets the `.luxe-numeric` class (`font-variant-numeric: tabular-nums lining-nums`) so a changing value never reflows its neighbors or its own label.

## Stable interaction geometry

A control's dimensions should not change because of a routine state change (disabled, selected, a count going from 9 to 10). Reserve space; don't fix-width content that needs to reflow at 200% zoom or under localization — the goal is predictable layout, not rigid layout.

## Component states

Define the states that actually apply to a component (not all apply to all): rest, hover, focus-visible, pressed, selected, disabled, pending, success, error, empty. Keep the vocabulary consistent — "selected" and "focused" are not interchangeable, and a positive emotion score is not a "success" state (don't reuse the `--luxe-success` token to imply one emotion is better than another).
