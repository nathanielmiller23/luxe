import probesDoc from "../fixtures/baseline-probes.json";
import smokeDoc from "../fixtures/smoke.json";

export interface Probe {
  readonly id: string;
  readonly text: string;
  readonly observed: Readonly<Record<string, unknown>>;
  readonly v1: string;
  readonly predicate: string | null;
}

export const probes: readonly Probe[] = probesDoc.probes as Probe[];

/** All fixture inputs in the same order the baseline script uses. */
export const allItems: ReadonlyArray<{ id: string; text: string }> = [
  ...probesDoc.probes.map((p) => ({ id: p.id, text: p.text })),
  ...smokeDoc.items.map((s) => ({ id: s.id, text: s.text })),
];

export function probe(id: string): Probe {
  const found = probes.find((p) => p.id === id);
  if (!found) throw new Error(`unknown probe ${id}`);
  return found;
}

export { default as minimalPairsDoc } from "../fixtures/minimal-pairs.json";

/** Text of a smoke.json item by ID (minimal-pairs members reference these). */
export function smokeText(id: string): string {
  const found = smokeDoc.items.find((s) => s.id === id);
  if (!found) throw new Error(`unknown smoke item ${id}`);
  return found.text;
}
