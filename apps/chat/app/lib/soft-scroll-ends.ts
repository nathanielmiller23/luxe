/**
 * Soft scroll ends for a scrolling region driven by a mouse wheel or a trackpad.
 *
 * Scrolling past the top or the bottom moves the content a few pixels further, against growing
 * resistance, and then lets it settle back. The region's own scroll position never changes: only
 * a transform on the content does, so nothing reflows and "pinned to the newest message" holds.
 *
 * Touch screens aren't handled here. They never send wheel events, and the browser has its own
 * edge effect for a finger.
 *
 * One scroll gesture gives once. A trackpad keeps sending its fading momentum for a second or so
 * after the fingers lift; if all of that pushed, the content would hang at the end until it ran
 * out. So the push counts for less and less from the moment it starts, and counts in full again
 * only after the wheel has gone quiet or the region has left the end.
 *
 * The numbers below are the whole feel. `SOFT_END_MAX_PX` is the one to change first.
 */

/** The content never moves further than this, however hard the scroll. */
export const SOFT_END_MAX_PX = 24;
/** How quickly resistance builds. Lower is stiffer. Same curve as a native rubber band. */
export const SOFT_END_RESISTANCE = 0.55;
/** How long a push keeps counting: after this long it counts for about a third. */
export const SOFT_END_PUSH_MS = 140;
/** A pause in the wheel at least this long starts a new gesture, which can push again. */
export const SOFT_END_GESTURE_GAP_MS = 100;
/** Time constant of the settle back to rest. About three of these and it is home. */
export const SOFT_END_RELEASE_MS = 120;
/** Smoothing between the wheel and the screen, so one notch of a mouse wheel is a push, not a jump. */
export const SOFT_END_FOLLOW_MS = 40;

/** The stretch stays under the maximum by this share, which keeps `pullFor` finite. */
const CEILING = 0.92;
const REST_PX = 0.05;
/** Firefox reports a wheel notch in lines. */
const LINE_PX = 16;

/** How far the content moves for a given distance scrolled past the end. Both in px, both ≥ 0. */
export function stretchFor(pull: number, max: number = SOFT_END_MAX_PX): number {
  if (!(pull > 0)) return 0;
  return Math.min(max * CEILING, max * (1 - 1 / ((pull * SOFT_END_RESISTANCE) / max + 1)));
}

/** The inverse of `stretchFor`: the distance past the end that gives this stretch. */
export function pullFor(stretch: number, max: number = SOFT_END_MAX_PX): number {
  if (!(stretch > 0)) return 0;
  const capped = Math.min(stretch, max * CEILING);
  return ((max / SOFT_END_RESISTANCE) * capped) / (max - capped);
}

/** A value that falls to 1/e of itself every `timeConstantMs`. */
export function settle(value: number, elapsedMs: number, timeConstantMs: number): number {
  return value * Math.exp(-elapsedMs / timeConstantMs);
}

/** The share of a wheel delta that still pushes, `elapsedMs` after the push began. */
export function pushShare(elapsedMs: number): number {
  return elapsedMs <= 0 ? 1 : Math.exp(-elapsedMs / SOFT_END_PUSH_MS);
}

/**
 * The stretch after scrolling `delta` px at an end. `stretch` is signed like the transform:
 * above zero the content is pushed down (past the top), below zero it is pulled up (past the
 * bottom). `delta` is the wheel's: below zero scrolls up. `share` scales a push outward (see
 * `pushShare`). Scrolling back the other way takes the stretch off in full, before anything else.
 */
export function stretchAfterWheel(stretch: number, delta: number, end: "top" | "bottom" | null, share: number = 1, max: number = SOFT_END_MAX_PX): number {
  const direction = stretch !== 0 ? Math.sign(stretch) : end === "top" ? 1 : end === "bottom" ? -1 : 0;
  if (direction === 0) return 0;
  // Past the top the wheel's delta is negative and the stretch positive, so "outward" is -delta there.
  const outward = -delta * direction;
  const pull = pullFor(Math.abs(stretch), max) + (outward > 0 ? outward * share : outward);
  const moved = stretchFor(pull, max);
  return moved === 0 ? 0 : direction * moved;
}

function scrollsInside(target: EventTarget | null, scroller: HTMLElement, delta: number): boolean {
  let node = target instanceof Element ? target : null;
  while (node && node !== scroller) {
    if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight + 1) {
      const overflow = getComputedStyle(node).overflowY;
      if (overflow === "auto" || overflow === "scroll") {
        const room = delta < 0 ? node.scrollTop : node.scrollHeight - node.clientHeight - node.scrollTop;
        if (room > 1) return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export type SoftScrollEndsParts = {
  /** The element that scrolls. */
  scroller: HTMLElement;
  /** The scroller's one child. It never moves, so the scroll height can't change under a stretch. */
  extent: HTMLElement;
  /** The extent's one child, holding everything that scrolls. This is what moves. */
  content: HTMLElement;
};

/** Gives `scroller` soft ends. Returns the function that takes them away again. */
export function attachSoftScrollEnds({ scroller, extent, content }: SoftScrollEndsParts): () => void {
  const reducedMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  let target = 0;
  let shown = 0;
  let frame = 0;
  let last = 0;
  let lastWheelAt = -Infinity;
  let pushAt: number | null = null;

  const rest = () => {
    target = 0;
    shown = 0;
    content.style.transform = "";
    content.style.willChange = "";
    extent.style.minHeight = "";
  };

  const tick = (now: number) => {
    // A background tab can hold a frame for seconds; don't let that become one big step. And a
    // frame's own time can be a little before the wheel event that asked for it: never step back.
    const elapsed = Math.min(Math.max(now - last, 0), 64);
    last = now;
    target = settle(target, elapsed, SOFT_END_RELEASE_MS);
    shown += (target - shown) * (1 - Math.exp(-elapsed / SOFT_END_FOLLOW_MS));
    if (Math.abs(target) < REST_PX && Math.abs(shown) < REST_PX) {
      frame = 0;
      rest();
      return;
    }
    content.style.transform = `translate3d(0, ${shown.toFixed(2)}px, 0)`;
    frame = requestAnimationFrame(tick);
  };

  const onWheel = (event: WheelEvent) => {
    if (event.timeStamp - lastWheelAt > SOFT_END_GESTURE_GAP_MS) pushAt = null;
    lastWheelAt = event.timeStamp;
    if (event.ctrlKey || reducedMotion?.matches) return;
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const delta = event.deltaMode === 1 ? event.deltaY * LINE_PX : event.deltaMode === 2 ? event.deltaY * scroller.clientHeight : event.deltaY;
    if (delta === 0) return;

    const room = scroller.scrollHeight - scroller.clientHeight;
    // Nothing to scroll (a short room, or the short-window layout where the page scrolls): no ends.
    if (room <= 1 && target === 0) return;
    if (scrollsInside(event.target, scroller, delta)) return;

    const end = delta < 0 && scroller.scrollTop <= 0 ? "top" : delta > 0 && room - scroller.scrollTop <= 1 ? "bottom" : null;
    if (end === null) {
      // Back inside the list: the next arrival at an end is a new push.
      if (target === 0) {
        pushAt = null;
        return;
      }
    } else if (pushAt === null) {
      pushAt = event.timeStamp;
    }

    target = stretchAfterWheel(target, delta, end, pushAt === null ? 1 : pushShare(event.timeStamp - pushAt));
    if (frame === 0 && target !== 0) {
      content.style.willChange = "transform";
      // Moved content counts toward the scroll height in its moved place. Something that reaches
      // past the last message (a 44px hit area does) would take the height down with it and the
      // browser would pull the scroll position back. Holding the height here keeps both still.
      extent.style.minHeight = `${scroller.scrollHeight}px`;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  scroller.addEventListener("wheel", onWheel, { passive: true });
  return () => {
    scroller.removeEventListener("wheel", onWheel);
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;
    rest();
  };
}
