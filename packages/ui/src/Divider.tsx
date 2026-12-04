export interface DividerProps {
  /** `strong` for a boundary that separates controls (3:1, §2.5); default for content. */
  readonly tone?: "default" | "strong";
}

/** A 1px rule between groups (§4.5: dividers and spacing, not nested cards). */
export function Divider({ tone = "default" }: DividerProps) {
  return <hr className={tone === "strong" ? "luxe-divider luxe-divider--strong" : "luxe-divider"} />;
}
