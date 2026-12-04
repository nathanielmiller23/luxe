export function canonicalStringify(value: unknown): string;
export function tagFoundationDefects(value: unknown): unknown;
export function buildOutputs(
  analyze: (text: string) => unknown,
  items: ReadonlyArray<{ id: string; text: string }>,
  options: { tagDefects: boolean },
): Array<{ id: string; result: unknown }>;
