/**
 * The layout breakpoints styles.css uses, for code that needs them (media queries can't read
 * custom properties). Compact: one column with drawer navigation. Medium: navigation and
 * conversation. Wide: navigation, conversation, and analysis.
 */
export const LUXE_BREAKPOINTS = { compactMax: 760, wideMin: 1161 } as const;

export type LuxeLayout = "compact" | "medium" | "wide";

export function layoutForWidth(width: number): LuxeLayout {
  if (width <= LUXE_BREAKPOINTS.compactMax) return "compact";
  return width >= LUXE_BREAKPOINTS.wideMin ? "wide" : "medium";
}
