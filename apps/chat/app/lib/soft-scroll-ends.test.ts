import { describe, expect, it } from "vitest";
import { pullFor, pushShare, settle, SOFT_END_MAX_PX, SOFT_END_PUSH_MS, SOFT_END_RELEASE_MS, stretchAfterWheel, stretchFor } from "./soft-scroll-ends";

describe("soft scroll ends", () => {
  it("moves less for each further pixel, and never reaches the maximum", () => {
    expect(stretchFor(0)).toBe(0);
    expect(stretchFor(-40)).toBe(0);
    const steps = [20, 40, 60, 80, 100].map((pull) => stretchFor(pull));
    for (let i = 1; i < steps.length; i += 1) {
      expect(steps[i]!).toBeGreaterThan(steps[i - 1]!);
      expect(steps[i]! - steps[i - 1]!).toBeLessThanOrEqual(steps[i - 1]! - (steps[i - 2] ?? 0));
    }
    expect(stretchFor(1_000_000)).toBeLessThan(SOFT_END_MAX_PX);
  });

  it("can be undone: the pull for a stretch gives that stretch back", () => {
    for (const pull of [1, 12, 60, 150]) expect(pullFor(stretchFor(pull))).toBeCloseTo(pull, 6);
    expect(pullFor(0)).toBe(0);
    expect(Number.isFinite(pullFor(SOFT_END_MAX_PX * 2))).toBe(true);
  });

  it("stretches only at an end, and in the direction of the scroll", () => {
    expect(stretchAfterWheel(0, 30, null)).toBe(0);
    expect(stretchAfterWheel(0, -30, null)).toBe(0);
    // Past the top the content is pushed down; past the bottom it is pulled up.
    expect(stretchAfterWheel(0, -30, "top")).toBeGreaterThan(0);
    expect(stretchAfterWheel(0, 30, "bottom")).toBeLessThan(0);
    expect(stretchAfterWheel(0, 30, "bottom")).toBeCloseTo(-stretchAfterWheel(0, -30, "top"), 6);
  });

  it("builds up with more scrolling the same way, and comes off when scrolling back", () => {
    const once = stretchAfterWheel(0, 30, "bottom");
    const twice = stretchAfterWheel(once, 30, "bottom");
    expect(twice).toBeLessThan(once);
    expect(Math.abs(twice)).toBeLessThan(SOFT_END_MAX_PX);
    // Scrolling back up, even after the region has left the end, takes the stretch off first.
    expect(stretchAfterWheel(twice, -30, null)).toBeCloseTo(once, 6);
    expect(stretchAfterWheel(twice, -500, null)).toBe(0);
  });

  it("a gesture pushes less the longer it goes on, but always comes off in full", () => {
    expect(pushShare(0)).toBe(1);
    expect(pushShare(SOFT_END_PUSH_MS)).toBeCloseTo(1 / Math.E, 6);
    expect(pushShare(10 * SOFT_END_PUSH_MS)).toBeLessThan(0.001);
    const full = stretchAfterWheel(0, 30, "bottom");
    const late = stretchAfterWheel(0, 30, "bottom", pushShare(SOFT_END_PUSH_MS));
    expect(Math.abs(late)).toBeLessThan(Math.abs(full));
    expect(stretchAfterWheel(0, 30, "bottom", 0)).toBe(0);
    // Scrolling back isn't scaled.
    expect(stretchAfterWheel(full, -30, "bottom", 0)).toBe(0);
  });

  it("one notch of a mouse wheel is a small push", () => {
    const notch = Math.abs(stretchAfterWheel(0, 100, "bottom"));
    expect(notch).toBeGreaterThan(8);
    expect(notch).toBeLessThan(SOFT_END_MAX_PX);
  });

  it("settles back to rest", () => {
    expect(settle(10, 0, SOFT_END_RELEASE_MS)).toBe(10);
    expect(settle(10, SOFT_END_RELEASE_MS, SOFT_END_RELEASE_MS)).toBeCloseTo(10 / Math.E, 6);
    expect(Math.abs(settle(-18, 5 * SOFT_END_RELEASE_MS, SOFT_END_RELEASE_MS))).toBeLessThan(0.2);
  });
});
