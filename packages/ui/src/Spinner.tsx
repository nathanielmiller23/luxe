export interface SpinnerProps {
  /** Visible status text ("Loading rooms…"). Required: the mark alone means nothing (§6.8). */
  readonly label: string;
}

/**
 * A busy indicator. The mark doesn't rotate: rotation isn't an allowed animation (§7.3), and the
 * text carries the state. Use it where something is in progress but the layout can't be held
 * with a Skeleton.
 */
export function Spinner({ label }: SpinnerProps) {
  return (
    <span className="luxe-spinner" role="status">
      <span aria-hidden="true" className="luxe-spinner__mark" />
      {label}
    </span>
  );
}
