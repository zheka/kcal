import { BASES } from '../config';
import { readDraft } from './foodDraft';
import { formatNumber } from './format';
import { handBack, ingredientRow, newMealDraft, type MealDraft } from './mealDraft';
import { buildFoodTable } from './nutrition';
import { libraryMatches, sharedDraft, type SharedMeal } from './sharedFood';
import { nameKey } from './text';
import type { Food } from './types';

/**
 * A shared meal as a new meal's draft (docs/share-target.md, A shared meal): a row for each
 * shared food, in their order. A food the library has (its barcode, else its name; the first,
 * live first) gets the shared values and units, as a food the meal changes; any other is a
 * new food of the meal. Each row has the shared amount, in the unit it names; with no amount,
 * or a unit the food doesn't have, the amount is empty. Two shared foods that are the same
 * library food are one food, with the first one's values.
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
  const taken = new Map<string, Food>();
  for (const food of shared.foods) {
    const match = libraryMatches(table, food)[0];
    const old = match && stored.find((f) => f.id === match.id);
    const reused = old && taken.get(old.id);
    const made = reused ?? readDraft(sharedDraft(food, old, newId), stored).food;
    if (!made) {
      bad.push(food.name);
      continue;
    }
    const unit = unitOf(made, food.amountUnit);
    const known = unit !== undefined || isBase(food.amountUnit);
    const row = ingredientRow({ food_id: made.id, ...(unit && { unit_id: unit }), amount: 0 });
    row.amountText = food.amount && known ? formatNumber(food.amount, 3) : '';
    draft = { ...draft, rows: [...draft.rows, row] };
    if (reused) continue;
    // In the meal now: handBack only keeps it as a food that the meal makes or changes.
    draft = handBack(draft, made.id, made, old);
    if (old) taken.set(old.id, made);
  }
  return { draft, bad };
}

const isBase = (unit: string | undefined) =>
  unit === undefined || BASES.some((b) => nameKey(b) === nameKey(unit));

/** The id of the food's live unit of this name; none for the base (g or ml) or a name it lacks. */
function unitOf(food: Food, name: string | undefined): string | undefined {
  if (isBase(name)) return undefined;
  return food.units.find((u) => u.deleted_at === undefined && nameKey(u.name) === nameKey(name!))
    ?.id;
}
