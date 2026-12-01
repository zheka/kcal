import { BASES } from '../config';
import { readDraft } from './foodDraft';
import { formatNumber } from './format';
import {
  handBack,
  ingredientRow,
  newMealDraft,
  type IngredientRow,
  type MealDraft,
} from './mealDraft';
import { buildFoodTable } from './nutrition';
import { libraryMatches, sharedDraft, type SharedMeal, type SharedMealFood } from './sharedFood';
import { nameKey } from './text';
import type { Food } from './types';

/**
 * A shared meal as a new meal's draft (docs/share-target.md, A shared meal): a row for each
 * shared food, in their order. A food the library has (its barcode, else its name; the first,
 * live first) gets the shared values and units, as a food the meal changes; any other is a
 * new food of the meal. Shared foods that are one food (the same library food; with no library
 * food, the same barcode or name) are one food, with the first one's values. Each row has the
 * shared amount, in the unit it names; with no amount, or a unit the food doesn't have, the
 * amount is empty, in the food's first unit (else its base).
 */
export function sharedMealDraft(
  shared: SharedMeal,
  stored: readonly Food[],
  minute: string,
  newId: () => string,
): { draft: MealDraft; bad: string[] } {
  const table = buildFoodTable(stored);
  const bad = [...shared.bad];
  let draft = newMealDraft(newId(), minute, []);
  /** The foods made so far, by the keys that make a shared food the same. */
  const taken = new Map<string, Food>();
  for (const food of shared.foods) {
    const match = libraryMatches(table, food)[0];
    const old = match && stored.find((f) => f.id === match.id);
    const keys = old
      ? [`id:${old.id}`]
      : [...(food.barcode ? [`code:${food.barcode}`] : []), `name:${nameKey(food.name)}`];
    const reused = keys.map((k) => taken.get(k)).find((f) => f !== undefined);
    const made = reused ?? readDraft(sharedDraft(food, old, newId), stored).food;
    if (!made) {
      bad.push(food.name);
      continue;
    }
    draft = { ...draft, rows: [...draft.rows, rowOf(made, food)] };
    for (const k of keys) if (!taken.has(k)) taken.set(k, made);
    if (reused) continue;
    // In the meal now: handBack only keeps it as a food that the meal makes or changes.
    draft = handBack(draft, made.id, made, old);
  }
  return { draft, bad };
}

/** The row of a shared food: its amount in the unit it names, else empty in the first unit. */
function rowOf(food: Food, shared: SharedMealFood): IngredientRow {
  const named = unitOf(food, shared.amountUnit);
  const known = shared.amount !== undefined && (named !== undefined || isBase(shared.amountUnit));
  const unit = known ? named : food.units.find((u) => u.deleted_at === undefined)?.id;
  const row = ingredientRow({ food_id: food.id, ...(unit && { unit_id: unit }), amount: 0 });
  row.amountText = known ? formatNumber(shared.amount!, 3) : '';
  return row;
}

const isBase = (unit: string | undefined) =>
  unit === undefined || BASES.some((b) => nameKey(b) === nameKey(unit));

/** The id of the food's live unit of this name; none for the base (g or ml) or a name it lacks. */
function unitOf(food: Food, name: string | undefined): string | undefined {
  if (isBase(name)) return undefined;
  return food.units.find((u) => u.deleted_at === undefined && nameKey(u.name) === nameKey(name!))
    ?.id;
}
