export interface BrandMarkProps {
  readonly compact?: boolean;
}

export function BrandMark({ compact = false }: BrandMarkProps) {
  return (
    <div className="luxe-brand" aria-label="Luxe Chat">
      <span aria-hidden="true" className="luxe-brand__sigil">LX</span>
      {compact ? null : (
        <span className="luxe-brand__copy">
          <strong>Luxe</strong>
        </span>
      )}
    </div>
  );
}
