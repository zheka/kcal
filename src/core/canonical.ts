/**
 * The one way a value is written down: the fields of each object in alphabetical order (by code
 * unit), fields that are `undefined` left out, -0 written as 0.
 */

/** Compares strings by code unit, never by locale: the same order on each device. */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Normalized JSON, on one line: two states are the same if theirs is (storage.md, Local
 * changes).
 */
export function normalizedJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** Canonical JSON for a file: normalized, with 2-space indentation and a final newline. */
export function canonicalJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'number') return value === 0 ? 0 : value;
  if (typeof value !== 'object' || value === null) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort(compareCodeUnits)) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) sorted[key] = sortKeys(v);
  }
  return sorted;
}
