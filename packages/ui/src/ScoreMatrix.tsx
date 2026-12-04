export interface ScoreItem {
  readonly label: string;
  readonly value: number;
  readonly active?: boolean;
}

export interface ScoreMatrixProps {
  readonly items: readonly ScoreItem[];
}

export function ScoreMatrix({ items }: ScoreMatrixProps) {
  const maximum = Math.max(1, ...items.map((item) => item.value));

  return (
    <div className="luxe-score-matrix" aria-label="Relative emotion evidence scores">
      {items.map((item) => {
        const width = Math.round((Math.max(0, item.value) / maximum) * 100);
        return (
          <div className="luxe-score-matrix__row" data-active={item.active || undefined} key={item.label}>
            <span>{item.label}</span>
            <div aria-hidden="true" className="luxe-score-matrix__track">
              <i style={{ width: `${width}%` }} />
            </div>
            <strong className="luxe-numeric">{item.value.toFixed(2)}</strong>
          </div>
        );
      })}
    </div>
  );
}
