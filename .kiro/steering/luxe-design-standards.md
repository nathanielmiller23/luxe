---
inclusion: always
---

# Luxe design enforcement

All UI work in this repository MUST follow the standards below. Treat every MUST and MUST NOT as a merge gate, not a suggestion.

#[[file:../../docs/DESIGN_STANDARDS.md]]

When generating or reviewing UI:

1. Reject characters, faces, portrait avatars, mascots, decorative emoji, gradients, glow, blur, glass effects, oversized radii, pill buttons, and decorative shadows.
2. Use only the documented palette, type scale, spacing scale, and radius limits.
3. Build reusable visible elements in `packages/ui/src` and provide Storybook coverage.
4. Enforce WCAG 2.2 AA, visible focus, 44×44px targets, logical reading order, and 200% zoom support.
5. Present Typelex as explainable heuristic analysis, never as probability or character personality.
6. Remove decorative elements that do not improve comprehension, state recognition, or action.
7. Do not approve an exception without the evidence and ownership requirements in the standards document.
