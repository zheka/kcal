import { normalizedJson } from './canonical';
import { pickIngredient } from './foods';
import { formatNumber, parseNumber } from './format';
import { consumedAtFor } from './meals';
import { buildFoodTable, type FoodTable } from './nutrition';
import { isValidLocalMinute, localMinuteOf } from './time';
import type { Entities, Food, Ingredient, Meal, Snapshot } from './types';

/**
 * The meal composer's draft (docs/ui-0.3.md, Screens): the meal as typed, and the foods that
 * it makes (new) or changes (stored ones edited from the meal). They are saved with the meal,
 * in one `apply`, and only if an ingredient uses them. The draft is kept in memory until Save;
 * the food form opened from the meal hands its food back into it (`handBack`).
 */

/** An ingredient as typed: the amount stays text while typing ("2," is fine). */
export interface IngredientRow {
  key: string;
  food_id: string;
  /** The key of the unit: its id, or `""` for the base unit. */
  unit_key: string;
  amountText: string;
}

export interface MealDraft {
  kind: 'meal-draft';
  id: string;
  /** The meal as the composer opened it (or as the last merge gave it); none for a new meal. */
  old?: Meal;
  /** The local minute, as in the datetime-local input. */
  minute: string;
  rows: IngredientRow[];
  /** The foods that the meal makes (new) or changes (stored ones, edited from the meal). */
  foods: Food[];
  /** The stored state of each changed stored food: its `old` for the save. */
  oldFoods: Food[];
  /** Foods that the food form chose for this meal: the composer adds a row for each. */
  picked?: string[];
}

let nextKey = 1;
export function ingredientRow(ingredient: Ingredient): IngredientRow {
  return {
    key: `row${nextKey++}`,
    food_id: ingredient.food_id,
    unit_key: ingredient.unit_id ?? '',
    amountText: formatNumber(ingredient.amount, 3),
  };
}

/** A new meal at `minute`, with these ingredients (a quick button's, or those of Eat again). */
export function newMealDraft(id: string, minute: string, ingredients: Ingredient[]): MealDraft {
  return {
    kind: 'meal-draft',
    id,
    minute,
    rows: ingredients.map(ingredientRow),
    foods: [],
    oldFoods: [],
  };
}

/** The draft of a stored meal. */
export function mealDraft(meal: Meal): MealDraft {
  return {
    kind: 'meal-draft',
    id: meal.id,
    old: meal,
    minute: localMinuteOf(meal.consumed_at),
    rows: meal.ingredients.map(ingredientRow),
    foods: [],
    oldFoods: [],
  };
}

export const isMealDraft = (kept: unknown): kept is MealDraft =>
  (kept as MealDraft | undefined)?.kind === 'meal-draft';

/** The foods as the draft sees them: the stored ones with its changes, then its new ones. */
export function draftFoods(stored: readonly Food[], draft: MealDraft): Food[] {
  const mine = new Map(draft.foods.map((f) => [f.id, f]));
  const storedIds = new Set(stored.map((f) => f.id));
  return [
    ...stored.map((f) => mine.get(f.id) ?? f),
    ...draft.foods.filter((f) => !storedIds.has(f.id)),
  ];
}

/** A food that the draft made: not stored. */
export function isNewFood(draft: MealDraft, id: string): boolean {
  return draft.foods.some((f) => f.id === id) && !draft.oldFoods.some((f) => f.id === id);
}

/** A stored food that the draft changed. */
export function isChangedFood(draft: MealDraft, id: string): boolean {
  return draft.oldFoods.some((f) => f.id === id);
}

/**
 * What the food form opened from the meal hands back (docs/ui-0.3.md, A food for a meal): a
 * food that it made or edited (`food`; `old`, its stored state, for a stored food), or a stored
 * food that its scan found (only its id). A food that the meal does not have yet gets a row
 * when the composer opens. A stored food handed back as it is stored is not changed. A row on a
 * unit that the edit removed goes back to the base.
 */
export function handBack(draft: MealDraft, food_id: string, food?: Food, old?: Food): MealDraft {
  const inMeal = draft.rows.some((r) => r.food_id === food_id);
  const picked =
    inMeal || draft.picked?.includes(food_id) ? {} : { picked: [...(draft.picked ?? []), food_id] };
  if (!food) return { ...draft, ...picked };
  const units = new Set(['', ...food.units.map((u) => u.id)]);
  const unchanged = old !== undefined && normalizedJson(food) === normalizedJson(old);
  const had = draft.foods.some((f) => f.id === food.id);
  return {
    ...draft,
    ...picked,
    ...(unchanged
      ? {
          foods: draft.foods.filter((f) => f.id !== food.id),
          oldFoods: draft.oldFoods.filter((f) => f.id !== food.id),
        }
      : {
          foods: had
            ? draft.foods.map((f) => (f.id === food.id ? food : f))
            : [...draft.foods, food],
          oldFoods:
            old === undefined || isChangedFood(draft, food.id)
              ? draft.oldFoods
              : [...draft.oldFoods, old],
        }),
    rows: draft.rows.map((r) =>
      r.food_id === food.id && !units.has(r.unit_key)
        ? { ...r, unit_key: '', amountText: '100' }
        : r,
    ),
  };
}

/** The draft with a row for each picked food: the amount of its last use in `meals`. */
export function takePicked(draft: MealDraft, meals: readonly Meal[], table: FoodTable): MealDraft {
  const { picked, ...rest } = draft;
  const rows = (picked ?? []).flatMap((id) => {
    const entry = table.get(id);
    return entry ? [ingredientRow(pickIngredient(meals, entry))] : [];
  });
  return { ...rest, rows: [...rest.rows, ...rows] };
}

/** What a save sends: `apply(old, next)`. */
export interface MealSave {
  old: Entities;
  next: Entities;
}

export interface MealCheck {
  /** Field keys: `time`, `ingredients`, `row.<key>`. */
  errors: Map<string, string>;
  /** The rows with a valid amount, as ingredients. */
  ingredients: Ingredient[];
  /** The save; none if there is an error. */
  save?: MealSave;
}

/** Reads the draft; `now` gives a new meal the seconds of now. */
export function readMeal(draft: MealDraft, now: Date): MealCheck {
  const errors = new Map<string, string>();
  const ingredients: Ingredient[] = [];
  let invalid = false;
  for (const row of draft.rows) {
    const amount = parseNumber(row.amountText);
    if (amount === null || amount <= 0) {
      errors.set(`row.${row.key}`, 'Add an amount');
      invalid = true;
      continue;
    }
    ingredients.push({
      food_id: row.food_id,
      ...(row.unit_key !== '' && { unit_id: row.unit_key }),
      amount,
    });
  }
  if (!isValidLocalMinute(draft.minute)) errors.set('time', 'Set the date and time');
  if (draft.rows.length === 0) errors.set('ingredients', 'Add food');
  else if (invalid) errors.set('ingredients', 'Check the amounts');
  if (errors.size > 0) return { errors, ingredients };

  const meal: Meal = {
    id: draft.id,
    consumed_at: consumedAtFor(draft.minute, draft.old, now),
    ingredients,
  };
  return { errors, ingredients, save: saveOf(draft, meal) };
}

/** The delete of the stored meal: it gets `deleted_at`; the draft's foods are not saved. */
export function deleteMeal(draft: MealDraft, now: number): MealSave | undefined {
  if (!draft.old) return undefined;
  return { old: { meals: [draft.old] }, next: { meals: [{ ...draft.old, deleted_at: now }] } };
}

/** The meal, and the foods of the draft that its ingredients use. */
function saveOf(draft: MealDraft, meal: Meal): MealSave {
  const used = new Set(meal.ingredients.map((i) => i.food_id));
  const foods = draft.foods.filter((f) => used.has(f.id));
  const oldFoods = draft.oldFoods.filter((f) => used.has(f.id));
  const old: Entities = draft.old ? { meals: [draft.old] } : {};
  if (oldFoods.length > 0) old.foods = oldFoods;
  const next: Entities = { meals: [meal] };
  if (foods.length > 0) next.foods = foods;
  return { old, next };
}

/** The foods that a save makes and changes: for "Save + 1 new food, 1 changed food". */
export function whatsNew(draft: MealDraft, ingredients: readonly Ingredient[]) {
  const used = new Set(ingredients.map((i) => i.food_id));
  const saved = draft.foods.filter((f) => used.has(f.id));
  return {
    foods: saved.filter((f) => isNewFood(draft, f.id)).length,
    changed: saved.filter((f) => isChangedFood(draft, f.id)).length,
  };
}

/** "Save", or what the save makes too: "Save + 1 new food, 2 changed foods". */
export function saveLabel({ foods, changed }: { foods: number; changed: number }): string {
  const count = (n: number, what: string) => n > 0 && `${n} ${what} food${n === 1 ? '' : 's'}`;
  const parts = [count(foods, 'new'), count(changed, 'changed')].filter(Boolean);
  return parts.length > 0 ? `Save + ${parts.join(', ')}` : 'Save';
}

/**
 * The draft after "Merge and continue editing": the merged meal and foods, with the new
 * snapshot as their old state. A meal not in the snapshot has no `old`: it is gone.
 */
export function mergedDraft(draft: MealDraft, merged: Entities, snapshot: Snapshot): MealDraft {
  const meal = merged.meals?.find((m) => m.id === draft.id);
  const theirs = snapshot.meals.find((m) => m.id === draft.id);
  const foods = merged.foods ?? [];
  const oldFoods = foods.flatMap((f) => snapshot.foods.find((s) => s.id === f.id) ?? []);
  const next: MealDraft = {
    kind: 'meal-draft',
    id: draft.id,
    minute: meal ? localMinuteOf(meal.consumed_at) : draft.minute,
    rows: meal ? meal.ingredients.map(ingredientRow) : draft.rows,
    foods,
    oldFoods,
  };
  if (theirs) next.old = theirs;
  return next;
}

/** The food table of the draft's foods. */
export function draftTable(stored: readonly Food[], draft: MealDraft): FoodTable {
  return buildFoodTable(draftFoods(stored, draft));
}
