export function snapshotRecord(result: unknown): Record<string, unknown>;
export function buildSnapshot(
  analyze: (text: string) => unknown,
  items: ReadonlyArray<{ id: string; text: string }>,
  identity: unknown,
): { schema: string; identity: unknown; note: string; items: Record<string, unknown> };
