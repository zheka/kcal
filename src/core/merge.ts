import { normalizedJson } from './canonical';
import type { Entities, Snapshot } from './types';

/**
 * The merge after a conflict (docs/ui-0.3.md, Conflicts): the draft (`mine`) of the entities
 * that a form saves, with their state in a newer snapshot (theirs), both from `old` (the state
 * that the form opened with).
 *
 * - A field that only theirs changed takes their value; a field that mine changed keeps mine.
 * - An object that both changed merges field by field, with these rules.
 * - A list with ids (the units of a food) merges by id: mine in their order, then the items
 *   that only theirs has. Nothing is removed.
 * - Any other list (ingredients, barcodes, quick buttons) is one field.
 * - An entity that is not in the snapshot keeps mine: the form decides (a meal that is gone).
 */
export function merge(old: Entities, mine: Entities, theirs: Snapshot): Entities {
  const merged: Entities = {};
  if (mine.foods) merged.foods = mergeById(old.foods ?? [], mine.foods, theirs.foods, false);
  if (mine.meals) merged.meals = mergeById(old.meals ?? [], mine.meals, theirs.meals, false);
  if (mine.goals) merged.goals = mergeValue(old.goals, mine.goals, theirs.goals);
  if (mine.preferences)
    merged.preferences = mergeValue(old.preferences, mine.preferences, theirs.preferences);
  return merged;
}

interface WithId {
  id: string;
}

const same = (a: unknown, b: unknown) => normalizedJson(a) === normalizedJson(b);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasIds(value: unknown): value is WithId[] {
  return Array.isArray(value) && value.every((v) => isRecord(v) && typeof v.id === 'string');
}

/**
 * Each item of `mine`, merged with the item of `theirs` that has its id. With `addTheirs`, the
 * items that only `theirs` has come at the end (units); without, they are not touched (the
 * entities of the snapshot that the form does not save).
 */
function mergeById<T extends WithId>(old: T[], mine: T[], theirs: T[], addTheirs: boolean): T[] {
  const oldById = new Map(old.map((x) => [x.id, x]));
  const theirsById = new Map(theirs.map((x) => [x.id, x]));
  const result = mine.map((m) => {
    const t = theirsById.get(m.id);
    return t === undefined ? m : mergeValue(oldById.get(m.id), m, t);
  });
  if (addTheirs) {
    const mineIds = new Set(mine.map((m) => m.id));
    result.push(...theirs.filter((t) => !mineIds.has(t.id)));
  }
  return result;
}

function mergeValue<T>(old: T | undefined, mine: T, theirs: T): T {
  if (same(mine, old)) return theirs;
  if (same(theirs, old) || same(theirs, mine)) return mine;
  if (isRecord(old) && isRecord(mine) && isRecord(theirs)) {
    const merged: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = mergeValue(old[key], mine[key], theirs[key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged as T;
  }
  if (hasIds(old) && hasIds(mine) && hasIds(theirs)) return mergeById(old, mine, theirs, true) as T;
  return mine;
}
