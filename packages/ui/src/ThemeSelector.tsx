export type LuxeTheme = "classic" | "quiet";

export interface ThemeSelectorProps {
  readonly value: LuxeTheme;
  readonly onChange: (theme: LuxeTheme) => void;
}

const OPTIONS: ReadonlyArray<{ value: LuxeTheme; label: string }> = [
  { value: "quiet", label: "Luxe Quiet" },
  { value: "classic", label: "Luxe Classic" },
];

/** Chooses the interface theme. Both themes follow DESIGN_STANDARDS.md; only the presentation differs. */
export function ThemeSelector({ value, onChange }: ThemeSelectorProps) {
  return (
    <fieldset className="luxe-choice luxe-theme-selector">
      <legend className="luxe-field__label">Theme</legend>
      {OPTIONS.map((o) => (
        <label className="luxe-choice__option" key={o.value}>
          <input checked={value === o.value} name="luxe-theme" onChange={() => onChange(o.value)} type="radio" value={o.value} />
          <span>
            <strong>{o.label}</strong>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
