export interface PresenceSummaryProps {
  readonly count: number;
  readonly label?: string;
  /** Who is here: the first three shown after the count (then "and N more"), all of them in the accessible name. */
  readonly names?: readonly string[];
}

function nameList(names: readonly string[]): string {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")}, and ${names.length - 3} more`;
}

export function PresenceSummary({ count, label = "participants", names }: PresenceSummaryProps) {
  const list = names && names.length ? nameList(names) : null;
  // The visible line is shortened; the accessible name lists everyone.
  const everyone = names && names.length ? `: ${names.join(", ")}` : "";
  return (
    <div className="luxe-presence" aria-label={`${count} ${label}${everyone}`} role="group">
      <span aria-hidden="true" className="luxe-presence__indicator" />
      <strong className="luxe-numeric">{String(count).padStart(2, "0")}</strong>
      <span>{label}</span>
      {list ? <span className="luxe-presence__names">{list}</span> : null}
    </div>
  );
}
