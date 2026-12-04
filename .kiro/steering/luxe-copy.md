---
inclusion: always
---

# Interface copy: functional text only

Owner direction (2026-12-01): keep the interface minimal and ergonomic. Strip anything that
isn't needed; keep every piece of functional text.

Keep:
- labels for controls and fields (they're required, §10.4);
- button verbs, statuses, errors, and confirmations;
- instructions someone needs to complete a task (keyboard hints, "Shown once");
- required analysis semantics (confidence term, intensity, "Heuristic intensity, not
  probability", the plain-language summary).

Remove:
- decorative kickers and section labels that repeat what the content already shows ("Channel
  context", "Message log", "Analyzing draft");
- counts nobody acts on ("03 records", demo participant counts);
- explanations of how a feature works, when the control's label already says it;
- the same fact said in two places (keep the one next to the thing it describes);
- placeholders that repeat the label; descriptions under self-explanatory options;
- disabled controls with an apology, when the control can simply be absent.

Prefer short, literal phrasing: "Removed Blake." over "Blake was removed from the room. They can
join again." Policies and caveats belong in docs/design/, not on screen.
