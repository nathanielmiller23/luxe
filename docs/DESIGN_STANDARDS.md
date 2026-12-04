# Luxe interface standards

**Status:** Mandatory  
**Applies to:** application UI, `@luxe/ui`, Storybook, screenshots, documentation examples, and future themes

Luxe is a private communication product with local, explainable affect analysis. Its interface must feel controlled, discreet, and credible. Mystery comes from restraint, sequencing, and information density. It must never come from illegibility, theatrical decoration, or borrowed genre imagery.

## Sources and rationale

These rules adapt established guidance rather than copying another product’s visual identity:

- Nielsen Norman Group identifies consistent typography, spacing, hierarchy, a refined palette, and grid alignment as foundations of credible visual design: [Why Does a Design Look Good?](https://www.nngroup.com/articles/why-does-design-look-good/) and [The Anatomy of a Good Design](https://www.nngroup.com/articles/why-does-a-design-look-good-part2/).
- Minimal interfaces still require clear interaction signifiers; visual simplicity cannot make controls ambiguous: [Flat-Design Best Practices](https://www.nngroup.com/articles/flat-design-best-practices/).
- WCAG 2.2 defines minimum text contrast, visible focus, and pointer-target expectations: [Contrast Minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum), [Focus Appearance](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance), and [Target Size Minimum](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum).
- Carbon treats color, type, and spacing as reusable tokens and uses typography to establish product hierarchy: [Designing overview](https://www.carbondesignsystem.com/getting-started/designing/overview) and [Typography](https://v10.carbondesignsystem.com/guidelines/typography/overview/).
- The GOV.UK Design System uses a bounded type scale and spacing scale to maintain vertical rhythm: [Type scale](https://design-system.service.gov.uk/styles/type-scale) and [Spacing](https://design-system.service.gov.uk/styles/spacing/).
- Material guidance requires structure that remains meaningful when assistive technology linearizes the page and warns against relying on color alone for selected states: [Accessible structure](https://m3.material.io/foundations/designing/structure) and [List accessibility](https://m3.material.io/components/lists/accessibility).

Content was rephrased for compliance with licensing restrictions.

## Enforcement language

- **MUST / MUST NOT:** rejection criteria. A change cannot merge while it violates the rule.
- **SHOULD / SHOULD NOT:** expected default. A documented accessibility or product reason may override it.
- **MAY:** permitted but not required.

## 1. Identity

1. Luxe MUST appear as a professional communications tool, not a game interface, fandom product, streaming overlay, or anime imitation.
2. The UI MUST NOT use characters, faces, portrait avatars, mascots, emoji as decoration, reaction illustrations, or human silhouettes.
3. The UI MUST NOT imitate franchise logos, fictional organizations, terminal clichés, or another product’s exact composition.
4. Mystery MUST come from restrained copy, controlled disclosure, serial identifiers, and dark neutral materials.
5. Product copy MUST be literal and calm. Avoid slogans that overstate privacy, emotion, luxury, intelligence, or exclusivity.
6. Decorative elements MUST communicate structure, state, or hierarchy. If an element can be removed without information loss, remove it.

## 2. Color

### Approved core palette

| Token | Value | Use |
| --- | --- | --- |
| `canvas` | `#08090A` | Application background |
| `surface-1` | `#0E1012` | Navigation and inspector |
| `surface-2` | `#14171A` | Raised or selected region |
| `surface-3` | `#1B1F23` | Hover and control fill |
| `line` | `#2A2F34` | Standard dividers |
| `line-strong` | `#626970` | Emphasis and controls |
| `text` | `#E8E5DE` | Primary text |
| `text-muted` | `#969B9F` | Secondary text |
| `text-faint` | `#686E73` | Nonessential metadata only |
| `brass` | `#B7A06A` | Sole brand accent |
| `focus` | `#F1D58A` | Keyboard focus |
| `success` | `#73A982` | Confirmed positive status |
| `warning` | `#C59A5D` | Caution status |
| `danger` | `#C97878` | Destructive or failed status |

### Rules

1. Components MUST consume semantic tokens. Hex values MUST NOT appear in app components.
2. Brand accent coverage MUST remain below 10% of a normal viewport.
3. Gradients, neon colors, glow, chromatic shadows, and translucent glass panels are prohibited.
4. Color MUST NOT be the only indication of selection, error, success, or emotion. Pair it with text, icon shape, border, or position.
5. Normal text MUST meet 4.5:1 contrast. Large text and meaningful non-text boundaries MUST meet 3:1.
6. `text-faint` MUST NOT carry required instructions, values, or statuses.
7. Emotion classes MAY use semantic colors in charts, but their text labels are mandatory.

## 3. Typography

1. The product MUST use one neutral sans-serif family and one monospace family. A third family is prohibited.
2. Sans-serif is mandatory for product copy, headings, controls, and messages. Monospace is reserved for identifiers, timestamps, counts, and engine traces.
3. Body text MUST be at least 16px with line height between 1.45 and 1.65.
4. Metadata MUST be at least 11px. Required instructions and controls MUST be at least 13px.
5. Use only these font weights: 400, 500, 600. Faux bold, 700+, and thin weights are prohibited.
6. Use the bounded type scale: 12, 14, 16, 20, 24, 32, 40px. No arbitrary sizes.
7. Uppercase is limited to short labels of 24 characters or fewer. Paragraphs, buttons, room names, and messages use sentence case.
8. Letter spacing above `0.08em` is prohibited. Wide tracking is not a substitute for hierarchy.
9. Italics are prohibited in the application UI.
10. Message lines SHOULD remain between 45 and 75 characters where layout permits.

## 4. Spacing and grid

1. All spacing MUST use this scale: 4, 8, 12, 16, 24, 32, 48, 64px.
2. Primary layout columns MUST align to a shared 8px grid.
3. The application MAY use three structural columns: navigation, conversation, analysis. Additional persistent rails are prohibited.
4. Content alignment MUST be left-biased. Center alignment is limited to empty states and compact status indicators.
5. Dense areas MUST use dividers and spacing, not nested cards.
6. A surface MUST NOT be placed inside another surface solely for decoration.
7. Responsive layouts MUST preserve reading order: channel context, messages, composer, analysis.

## 5. Shape, borders, and depth

1. Default radius is 0px. Compact controls MAY use 2px. Large containers MUST NOT exceed 4px.
2. Pill shapes are reserved for binary status indicators with very short labels. Buttons and navigation items MUST NOT be pills.
3. Standard border width is 1px. A 2px border is reserved for focus or selected emphasis.
4. Drop shadows are prohibited in the application shell.
5. Blur and backdrop-filter are prohibited.
6. Floating surfaces require a functional reason such as a menu or dialog. Persistent content MUST remain in the grid.

## 6. Components and interaction

1. Every reusable visible element MUST originate in `packages/ui/src` and be exported through `packages/ui/src/index.ts`.
2. Every exported component MUST have Storybook coverage for default, hover/focus where practical, disabled, loading, empty, and error states that apply.
3. Interactive targets MUST be at least 44×44 CSS pixels, exceeding the WCAG 2.2 minimum target requirement.
4. Keyboard focus MUST use a 2px `focus` outline with at least 2px offset. Focus MUST never be removed without a stronger replacement.
5. Clickable and static elements MUST have visibly different shape, border, cursor, and state behavior.
6. Icon-only controls require an accessible name and tooltip. Prefer text labels for primary actions.
7. Destructive actions require explicit wording and confirmation when the result is difficult to reverse.
8. Loading MUST preserve layout and communicate status in text to assistive technology.
9. Empty states MUST explain the condition and, when appropriate, offer one clear next action.
10. Components MUST support 200% browser zoom without clipped required content.

## 7. Motion

1. Motion is optional. Information MUST remain understandable with motion disabled.
2. Transitions MUST be between 100ms and 180ms.
3. Only opacity, color, border color, and transforms up to 4px MAY animate.
4. Bounce, spring, parallax, shimmer, continuous ambient animation, and animated glow are prohibited.
5. `prefers-reduced-motion` MUST reduce all nonessential transitions to effectively zero.
6. One exception to rules 2 and 4, added 2026-12-03 at the design-system owner's request: in Luxe Classic the dot beside the “Connected” status MAY pulse for as long as the connection holds (`Badge` with `live`). Only the dot moves: one two-second cycle of its opacity and a ring around it that grows less than 4px (rule 3). The label and its color stay still and still state the status (rule 1), and reduced motion and Luxe Quiet show the dot still (rule 5). No other element may repeat an animation.
7. One exception to rules 2, 3, and 4, added 2026-12-03 at the design-system owner's request: the conversation's scrolling region has soft ends. Scrolling past the first or the newest message with a mouse wheel or a trackpad MAY move the messages further, against growing resistance, by at most 24px (in practice 5–15px), after which they settle straight back with no overshoot and no oscillation. It happens only in answer to the reader's own scrolling, once per scroll gesture, and never on its own. The top bar, the composer, and the scroll position don't move. Reduced motion turns it off (rule 5). The feel is set by the constants in `apps/chat/app/lib/soft-scroll-ends.ts`; no other region or element may stretch.

## 8. Content

1. Labels MUST describe the object or action: “Send message,” “Create room,” “Analysis.” Avoid theatrical labels such as “Transmit,” “Enter the registry,” or “Expression file.”
2. Buttons MUST use verbs. Navigation items MUST use nouns.
3. Status copy MUST distinguish confirmed state from inference. Typelex scores are heuristic intensity, never probability.
4. Privacy claims MUST state the mechanism. Use “Analyzed locally in this browser,” not “Private by design” without qualification.
5. Error messages MUST identify what failed and the next safe action.
6. Timestamps, room IDs, engine versions, and trace values use monospace formatting.
7. Exclamation marks are prohibited in product copy except when preserving user-authored messages.

## 9. Affect-analysis presentation

1. Typelex output MUST appear as analysis, not as a character’s mood or personality.
2. Emotion, confidence, intensity, evidence, expression, and gesture MUST remain semantically separate in data even when some fields are hidden from the UI.
3. The primary result MUST include an emotion label, intensity value, confidence term, and plain-language summary.
4. A score visualization MUST label every visible series and MUST NOT imply statistical probability.
5. Neutral abstention MUST look intentional, not like an error or missing result.
6. Manual overrides MUST be visibly identified and MUST preserve the original analysis trace.

## 10. Accessibility and responsive behavior

1. WCAG 2.2 AA is the minimum release bar.
2. Page structure MUST remain logical when read linearly by assistive technology.
3. Selected states MUST use more than color.
4. All form controls require persistent visible labels. Placeholder text is not a label.
5. Message author, timestamp, content, and analysis metadata MUST remain available to screen readers.
6. The mobile layout MUST not hide required room context or analysis; it MAY move analysis after the conversation.
7. Horizontal scrolling is prohibited at 320 CSS pixels except for intentionally scrollable data tables.
8. Touch layouts MUST keep the composer and primary action reachable without covering message content.

## 11. Storybook and review gates

A UI pull request MUST be rejected if any answer below is “no”:

- Does every reusable element come from `@luxe/ui`?
- Does the change use only approved tokens and scale values?
- Is the hierarchy clear in grayscale?
- Are all required text and boundaries contrast-compliant?
- Is keyboard focus obvious on every interactive control?
- Are target sizes at least 44×44px?
- Does the design work without characters, decorative imagery, gradients, blur, glow, or shadows?
- Does Storybook show the relevant states?
- Does the layout work at 320px, 768px, 1280px, and 200% zoom?
- Does product copy describe mechanisms rather than make atmospheric claims?
- Does Typelex output avoid implying probability or certainty?
- Has the reviewer removed every element that does not support comprehension or action?

## 12. Exceptions

Exceptions require all of the following in the pull-request description:

1. The exact rule being overridden.
2. The user need that cannot be met within the rule.
3. Screenshots or a prototype of the exception.
4. Accessibility impact and mitigation.
5. Approval from the design-system owner.

“Looks better,” “more premium,” “matches the theme,” and “stakeholder preference” are not valid exception reasons.
