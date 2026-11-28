import { pickIngredient } from './foods';
import { formatNumber, parseNumber } from './format';
import { consumedAtFor } from './meals';
import { buildFoodTable, type FoodTable } from './nutrition';
import { isValidLocalMinute, localMinuteOf } from './time';
import type { Entities, Food, FoodUnit, Ingredient, Meal, Snapshot } from './types';

/**
 * The meal composer's draft (docs/ui-0.3.md, Screens): the meal as typed, and the foods that
 * it makes or changes (a new food, a unit added to a food). They are saved with the meal, in
 * one `apply`, and only if an ingredient uses them. The draft is kept in memory until Save; the
 * food form opened from the meal hands its food back into it (`handBack`).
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
  /** The foods that the meal makes (new) or changes (stored ones with added units). */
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

/** The units that the draft added to stored foods. */
export function newUnits(draft: MealDraft): Set<string> {
  const ids = new Set<string>();
  for (const old of draft.oldFoods) {
    const mine = draft.foods.find((f) => f.id === old.id);
    for (const u of mine?.units ?? []) if (!old.units.some((o) => o.id === u.id)) ids.add(u.id);
  }
  return ids;
}

/** Adds a unit to `food` (as the draft sees it): a new food, or a stored one that it changes. */
export function addUnit(draft: MealDraft, food: Food, unit: FoodUnit): MealDraft {
  const changed: Food = { ...food, units: [...food.units, unit] };
  const known = draft.foods.some((f) => f.id === food.id);
  return {
    ...draft,
    foods: known
      ? draft.foods.map((f) => (f.id === food.id ? changed : f))
      : [...draft.foods, changed],
    oldFoods: known ? draft.oldFoods : [...draft.oldFoods, food],
  };
}

/**
 * What the food form opened from the meal hands back (docs/ui-0.3.md, Scans): a food that it
 * made or edited (`food`, new to the store), or a stored food that its scan found (only its
 * id). A food that the meal does not have yet gets a row when the composer opens. A row on a
 * unit that the edit removed goes back to the base.
 */
export function handBack(draft: MealDraft, food_id: string, food?: Food): MealDraft {
  if (!food) return { ...draft, picked: [...(draft.picked ?? []), food_id] };
  const had = draft.foods.some((f) => f.id === food.id);
  const units = new Set(['', ...food.units.map((u) => u.id)]);
  return {
    ...draft,
    foods: had ? draft.foods.map((f) => (f.id === food.id ? food : f)) : [...draft.foods, food],
    rows: draft.rows.map((r) =>
      r.food_id === food.id && !units.has(r.unit_key)
        ? { ...r, unit_key: '', amountText: '100' }
        : r,
    ),
    ...(!had && { picked: [...(draft.picked ?? []), food.id] }),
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

/** The foods and units that a save makes: for "Save + 1 new food, 1 new unit". */
export function whatsNew(draft: MealDraft, ingredients: readonly Ingredient[]) {
  const used = new Set(ingredients.map((i) => i.food_id));
  const foods = draft.foods.filter((f) => used.has(f.id) && isNewFood(draft, f.id)).length;
  const added = newUnits(draft);
  const units = draft.foods
    .filter((f) => used.has(f.id))
    .flatMap((f) => f.units)
    .filter((u) => added.has(u.id)).length;
  return { foods, units };
}

/** "Save", or what the save makes too: "Save + 1 new food, 2 new units". */
export function saveLabel({ foods, units }: { foods: number; units: number }): string {
  const parts = [
    foods > 0 && `${foods} new food${foods === 1 ? '' : 's'}`,
    units > 0 && `${units} new unit${units === 1 ? '' : 's'}`,
  ].filter(Boolean);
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
