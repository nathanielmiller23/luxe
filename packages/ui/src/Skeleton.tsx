export interface SkeletonProps {
  /** Placeholder lines, sized like the content that will replace them. */
  readonly lines?: number;
  /** Announced to assistive technology while loading (§6.8). */
  readonly label?: string;
}

/**
 * Holds the layout while content loads (§6.8). Static: shimmer is prohibited (§7.4), and the
 * status is in text for assistive technology.
 */
export function Skeleton({ lines = 3, label = "Loading…" }: SkeletonProps) {
  return (
    <div aria-busy="true" className="luxe-skeleton" role="status">
      <span className="luxe-visually-hidden">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span aria-hidden="true" className="luxe-skeleton__line" data-last={i === lines - 1 || undefined} key={i} />
      ))}
    </div>
  );
}
