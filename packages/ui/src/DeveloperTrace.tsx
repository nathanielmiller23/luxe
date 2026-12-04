export interface DeveloperTraceProps {
  readonly engineVersion: string;
  readonly policy?: string;
  /** Pack digest or id. */
  readonly pack?: string;
  /** How long the analysis took, in milliseconds. */
  readonly durationMs?: number;
  /** Rule ids that contributed, in order. */
  readonly ruleIds?: readonly string[];
}

/** Engine details for developers: version, policy, pack, timing, and the rules that fired. */
export function DeveloperTrace({ engineVersion, policy, pack, durationMs, ruleIds = [] }: DeveloperTraceProps) {
  return (
    <dl className="luxe-developer-trace">
      <div>
        <dt>Engine</dt>
        <dd className="luxe-numeric">{engineVersion}</dd>
      </div>
      {policy ? (
        <div>
          <dt>Policy</dt>
          <dd className="luxe-numeric">{policy}</dd>
        </div>
      ) : null}
      {pack ? (
        <div>
          <dt>Pack</dt>
          <dd className="luxe-numeric">{pack}</dd>
        </div>
      ) : null}
      {durationMs !== undefined ? (
        <div>
          <dt>Time</dt>
          <dd className="luxe-numeric">{durationMs.toFixed(2)} ms</dd>
        </div>
      ) : null}
      <div>
        <dt>Rules</dt>
        <dd className="luxe-numeric">{ruleIds.length ? ruleIds.join(", ") : "None"}</dd>
      </div>
    </dl>
  );
}
