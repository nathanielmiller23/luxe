# Luxe responsive design

Supplements `docs/DESIGN_STANDARDS.md` §10.6–10.8 (binding). Mobile and tablet are first-class environments, not a compressed desktop layout.

## Breakpoints

- **≥1161px (desktop):** three columns — 208px sidebar, fluid thread, 56px collapsed / 320px expanded analysis rail.
- **761–1160px (tablet):** two columns — 208px sidebar, fluid thread; analysis moves below the thread as a full-width block, still disclosure-driven.
- **≤760px (mobile):** single column. Channel navigation moves into `MobileNavDrawer`, triggered by the topbar's "Channels" button — the sidebar itself is not rendered inline and is not just hidden-by-default content the user can never reach.

Verify all three, plus 200% browser zoom, before calling a layout change done (`DESIGN_STANDARDS.md` §11).

## Why the drawer, not a hidden sidebar

Hiding `.luxe-app__sidebar-section`/`-footer` at narrow widths while leaving the sidebar container visible (the pre-Iteration-1 behavior) removed the only way to switch rooms on mobile — a real usability defect, not a cosmetic one. The drawer makes every desktop channel action available on mobile through a real, accessible interaction instead of silently dropping it.

## Composer on mobile

Keep the send control reachable without covering message content; don't auto-focus the message field on room open (avoids unwanted keyboard pop-up); 16px input font size avoids iOS Safari's automatic zoom-on-focus.

## Analysis on mobile

The Typelex Glance row and the collapsed inspector rail both exist on mobile too — analysis is reachable, just not permanently occupying screen space, matching the same disclosure model as desktop rather than a separate mobile-only implementation.
