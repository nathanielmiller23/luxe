export interface TraceItem {
  readonly label: string;
  readonly value: string;
  readonly tone?: "positive" | "negative" | "neutral";
}

export interface TraceListProps {
  readonly items: readonly TraceItem[];
  /**
   * When provided, each row becomes an interactive control that reports its index on
   * activation — the basis for Luxe's evidence-to-source interaction (selecting a trace
   * entry highlights its matching span in `EvidenceExcerpt`). Omit for a read-only list.
   */
  readonly onSelect?: (index: number) => void;
  readonly selectedIndex?: number;
}

export function TraceList({ items, onSelect, selectedIndex }: TraceListProps) {
  return (
    <ol className="luxe-trace-list">
      {items.length === 0 ? (
        <li className="luxe-trace-list__empty">Waiting for lexical evidence.</li>
      ) : (
        items.map((item, index) => {
          const body = (
            <>
              <span className="luxe-numeric">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <strong>{item.label}</strong>
                <small>{item.value}</small>
              </div>
              <i className={`luxe-trace-list__mark luxe-trace-list__mark--${item.tone ?? "neutral"}`} />
            </>
          );

          if (!onSelect) {
            return <li key={`${item.label}-${index}`}>{body}</li>;
          }

          const selected = selectedIndex === index;
          return (
            <li key={`${item.label}-${index}`}>
              <button
                aria-pressed={selected}
                className="luxe-trace-list__row"
                data-selected={selected || undefined}
                onClick={() => onSelect(index)}
                type="button"
              >
                {body}
              </button>
            </li>
          );
        })
      )}
    </ol>
  );
}
