export function evalPredicate(spec: string, result: unknown): boolean;
export function sevenFinite(result: unknown): boolean;
export function reconciles(result: unknown): boolean;
export function meetsExpectation(spec: string, result: unknown): boolean;
export function meetsExact(exact: { support?: Record<string, number>; intensity?: number } | undefined, result: unknown): boolean;
export interface PairOutcome {
  id: string;
  holds: boolean;
  members: Array<{ item: string; expect: string; holds: boolean }>;
  relation: boolean | null;
  knownGap: string | null;
}
export function evaluatePairs(cases: readonly unknown[], textOf: (id: string) => string, analyze: (text: string) => unknown): PairOutcome[];
