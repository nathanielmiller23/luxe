export interface TypingIndicatorProps {
  /** Names of the others typing now, in the order they started. */
  readonly names: readonly string[];
}

/** "Mika is typing…" in words. The row keeps its height when empty, so the layout doesn't jump. */
export function TypingIndicator({ names }: TypingIndicatorProps) {
  const text =
    names.length === 0
      ? ""
      : names.length === 1
        ? `${names[0]} is typing…`
        : names.length === 2
          ? `${names[0]} and ${names[1]} are typing…`
          : `${names[0]}, ${names[1]}, and ${names.length - 2} more are typing…`;
  return (
    <p aria-live="polite" className="luxe-typing" data-empty={names.length === 0 || undefined}>
      {text}
    </p>
  );
}
