# Luxe interaction design

Supplements `docs/DESIGN_STANDARDS.md` (binding). Covers Typelex disclosure, the evidence-to-source interaction, and keyboard/focus rules introduced in Iteration 1.

## Typelex has three densities, one data source

`TypelexGlance` (compact, next to the composer) and `TypelexInspector` (Explanation + nested "Full evidence trace" disclosure) both read the same `EmotionResult` from `@luxe/typelex`. Never compute or reinterpret analysis in a presentation component — if a tier needs different information, read more of the existing result, don't add a parallel calculation.

Expanding or collapsing a disclosure (`AnalysisDisclosure`) must not: reset a draft, move keyboard focus unexpectedly, change the selected room, disturb thread scroll position, or change the analysis values themselves. `AnalysisDisclosure` holds no state of its own for exactly this reason — `open` always lives in the component that owns the thing being disclosed.

## Evidence-to-source (the signature interaction)

Selecting a trace entry (`TraceList` with `onSelect`) highlights the matching span in `EvidenceExcerpt`, using the engine's real `Token.start`/`Token.end` offsets via `EmotionEvidence.tokenIndex`. Never guess which occurrence of a repeated word produced a given piece of evidence — if `tokenIndex` is `undefined` (the synthetic exclamation-run bump has no single source token), render the plain excerpt instead of a highlight.

## Inspector target switching

The inspector can analyze the draft or a past message (`MessageRecord`'s explicit "Analyze this message" control — never switch targets on hover). When analyzing a message, show an explicit "Back to draft analysis" control; don't require the user to find and re-click the same message to get back.

## Composer keyboard behavior

Enter sends; Shift+Enter inserts a newline. Guard every send path with `event.nativeEvent.isComposing` so an IME composition in progress is never interrupted. Never submit an empty or whitespace-only draft.

## Mobile navigation

`MobileNavDrawer` is a real modal: it traps focus, closes on Escape, and restores focus to whatever triggered it. Don't rely on an animated trigger icon alone to communicate open/closed state — it has an accessible name and `aria-expanded`/`aria-modal` as appropriate.

## Truthful status

A visible status must reflect something the app can actually observe. Connection status ("Connected", "Reconnecting…", `ConnectionBanner`) appears only when the WebSocket transport is active (`NEXT_PUBLIC_CHAT_GATEWAY_URL` set), and it must come from `Transport.status`, never be assumed. In local mode the app says "Local session" and shows no connection state. See `docs/REALTIME_STATUS.md` for what the real-time path does today. A control with no real effect (e.g. room creation, pending Iteration 3) is disabled with a short explanation, not left clickable-but-inert.
