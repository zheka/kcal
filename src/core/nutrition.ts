import { NUTRIENTS, type Base, type Nutrient } from '../config';
import { compareCodeUnits } from './canonical';
import { THOUSANDTHS, thousandths } from './decimal';
import { localDateOf } from './time';
import type { Food, Ingredient, Meal, Nutrients } from './types';

/**
 * The food table of a snapshot: derived from its foods, never stored, built once for each
 * snapshot (docs/ui-0.3.md). An amount turns into nutrients the same way in any unit: amount ×
 * the unit's size in the base is computed in integer millionths, so 100 g and 4 × a 25 g unit
 * give exactly the same result.
 */

/** Complete nutrients: a value not given counts as 0 (docs/ui-0.3.md, Decisions). */
export type Totals = Readonly<Record<Nutrient, number>>;

function totals(of: (n: Nutrient) => number): Totals {
  return Object.fromEntries(NUTRIENTS.map((n) => [n, of(n)])) as Record<Nutrient, number>;
}

export const ZERO: Totals = totals(() => 0);

/** Stored values as complete nutrients: a value not given counts as 0. */
export function totalsOf(values: Nutrients): Totals {
  return totals((n) => values[n] ?? 0);
}

export function addTotals(a: Totals, b: Totals): Totals {
  return totals((n) => a[n] + b[n]);
}

export function sumTotals(items: Iterable<Totals>): Totals {
  let sum = ZERO;
  for (const item of items) sum = addTotals(sum, item);
  return sum;
}

/** The text before the name of a deleted food or unit. */
export const DELETED = '(deleted)';

/** A name as the lists show it: `(deleted) nutella` if deleted. */
export function shownName(name: string, deleted: boolean): string {
  return deleted ? `${DELETED} ${name}` : name;
}

/** What the lists show for a unit without a name, in grey (`unnamed`). */
export const UNNAMED_UNIT = 'piece';

/** The base of a food: `g`, or `ml`. */
export function baseOf(food: Food): Base {
  return food.label.is_base_in_ml ? 'ml' : 'g';
}

/** A unit a food can be measured in. */
export interface UnitOption {
  /** The unit's id; undefined for the base unit. */
  id: string | undefined;
  /** The value of a selector: the id, or `""` for the base unit (an id is never empty). */
  key: string;
  /** As stored: `g` or `ml` for the base unit. */
  name: string;
  /**
   * As the selectors show it: `(deleted) slice` if the unit is deleted; a grey `piece` for a unit
   * without a name.
   */
  label: string;
  /** A unit without a name: its label is the placeholder, shown in grey. */
  unnamed: boolean;
  /** Its size in the base. */
  size: number;
  /** Deleted, or of a deleted food. */
  deleted: boolean;
}

export interface FoodEntry {
  id: string;
  food: Food;
  /** As the lists show it: `(deleted) nutella`. */
  label: string;
  deleted: boolean;
  base: Base;
  /** The base unit first, then the live units in their order, then the deleted ones. */
  units: readonly UnitOption[];
  /** The nutrients in `amount` of a unit (undefined: the base), or undefined if no such unit. */
  portion(unitId: string | undefined, amount: number): Totals | undefined;
}

/** All foods by id. */
export type FoodTable = ReadonlyMap<string, FoodEntry>;

/** Thrown on a reference to a food or unit that is not there: a read never gives one. */
export class FoodTableError extends Error {}

function foodEntry(food: Food): FoodEntry {
  const deleted = food.deleted_at !== undefined;
  const base = baseOf(food);
  const per100 = totalsOf(food.label.per_100);
  const named = food.units.map((u): UnitOption => ({
    id: u.id,
    key: u.id,
    name: u.name,
    // The food's own "(deleted)" is enough: a unit says it only for its own delete.
    label: shownName(u.name || UNNAMED_UNIT, u.deleted_at !== undefined),
    unnamed: u.name === '',
    size: u.amount_in_base,
    deleted: deleted || u.deleted_at !== undefined,
  }));
  const units: UnitOption[] = [
    { id: undefined, key: '', name: base, label: base, unnamed: false, size: 1, deleted },
    ...named.filter((u) => !u.deleted),
    ...named.filter((u) => u.deleted),
  ];
  // Each unit's size in thousandths of the base.
  const sizes = new Map(units.map((u) => [u.key, thousandths(u.size)]));
  return {
    id: food.id,
    food,
    label: shownName(food.name, deleted),
    deleted,
    base,
    units,
    portion(unitId, amount) {
      const milli = sizes.get(unitId ?? '');
      if (milli === undefined) return undefined;
      // Exact: an integer number of millionths of the base.
      const micro = thousandths(amount) * milli;
      return totals((n) => (per100[n] * micro) / (100 * THOUSANDTHS ** 2));
    },
  };
}

export function buildFoodTable(foods: readonly Food[]): FoodTable {
  return new Map(foods.map((f) => [f.id, foodEntry(f)]));
}

export function foodOf(table: FoodTable, id: string): FoodEntry {
  const food = table.get(id);
  if (!food) throw new FoodTableError(`unknown food ${id}`);
  return food;
}

/** The unit of an ingredient. */
export function unitOf(table: FoodTable, ingredient: Ingredient): UnitOption {
  const food = foodOf(table, ingredient.food_id);
  const unit = food.units.find((u) => u.key === (ingredient.unit_id ?? ''));
  if (!unit) throw new FoodTableError(`"${food.food.name}" has no unit ${ingredient.unit_id}`);
  return unit;
}

/** The nutrients of one ingredient. */
export function ingredientPortion(table: FoodTable, ingredient: Ingredient): Totals {
  const food = foodOf(table, ingredient.food_id);
  const portion = food.portion(ingredient.unit_id, ingredient.amount);
  if (!portion) throw new FoodTableError(`"${food.food.name}" has no unit ${ingredient.unit_id}`);
  return portion;
}

/** The nutrients of a list of ingredients: a meal, or a meal being composed. */
export function ingredientsTotals(table: FoodTable, ingredients: readonly Ingredient[]): Totals {
  return sumTotals(ingredients.map((i) => ingredientPortion(table, i)));
}

/** The day a meal counts towards: its local date. */
export function mealDate(meal: Meal): string {
  return localDateOf(meal.consumed_at);
}

/**
 * Meals in `consumed_at` order as strings (local date, then local time), then by id: the order
 * of the store and of the backup.
 */
export function byTime(a: Meal, b: Meal): number {
  return compareCodeUnits(a.consumed_at, b.consumed_at) || compareCodeUnits(a.id, b.id);
}

/** The meals that are not deleted: deleted meals are not shown and not counted. */
export function liveMeals(meals: readonly Meal[]): Meal[] {
  return meals.filter((m) => m.deleted_at === undefined);
}

/** The live meals of one local date, in time order. */
export function mealsOn(meals: readonly Meal[], date: string): Meal[] {
  return liveMeals(meals)
    .filter((m) => mealDate(m) === date)
    .sort(byTime);
}

export function dayTotals(table: FoodTable, meals: readonly Meal[], date: string): Totals {
  return sumTotals(mealsOn(meals, date).map((m) => ingredientsTotals(table, m.ingredients)));
}
