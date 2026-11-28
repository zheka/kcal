import { byTime, liveMeals, type FoodEntry, type FoodTable } from './nutrition';
import { nameKey } from './text';
import type { Ingredient, Meal } from './types';

function newestFirst(meals: readonly Meal[]): Meal[] {
  return liveMeals(meals).sort((a, b) => byTime(b, a));
}

/** Live entries first, then the deleted ones; the order is kept within each group. */
export function liveFirst(foods: readonly FoodEntry[]): FoodEntry[] {
  return [...foods.filter((f) => !f.deleted), ...foods.filter((f) => f.deleted)];
}

/**
 * The ingredient to add when a food is picked: the amount and unit of its most recent use in
 * `meals` (if that unit is live), otherwise 1 of the food's first live unit, else 100 of its
 * base.
 */
export function pickIngredient(meals: readonly Meal[], food: FoodEntry): Ingredient {
  for (const { ingredients } of newestFirst(meals)) {
    const last = ingredients.find((i) => i.food_id === food.id);
    if (!last) continue;
    const unit = food.units.find((u) => u.key === (last.unit_id ?? ''));
    if (unit && (!unit.deleted || food.deleted)) return { ...last };
    break;
  }
  const own = food.units.find((u) => u.id !== undefined && !u.deleted);
  return own
    ? { food_id: food.id, unit_id: own.key, amount: 1 }
    : { food_id: food.id, amount: 100 };
}

/**
 * Foods for chips: the most recently consumed first, then the rest by name; deleted foods
 * after all live ones.
 */
export function foodsByRecency(meals: readonly Meal[], table: FoodTable): FoodEntry[] {
  const order: string[] = [];
  for (const meal of newestFirst(meals)) {
    for (const { food_id } of meal.ingredients) if (!order.includes(food_id)) order.push(food_id);
  }
  const recent = order.flatMap((id) => table.get(id) ?? []);
  const rest = [...table.values()]
    .filter((f) => !order.includes(f.id))
    .sort((a, b) => a.food.name.localeCompare(b.food.name));
  return liveFirst([...recent, ...rest]);
}

/** All foods by name, deleted foods after the live ones: the library. */
export function foodsByName(table: FoodTable): FoodEntry[] {
  return liveFirst([...table.values()].sort((a, b) => a.food.name.localeCompare(b.food.name)));
}

/**
 * Foods whose name matches typed text, ignoring case: names starting with it first, then
 * names containing it; deleted foods after the live ones. The given order is kept within each
 * group.
 */
export function matchFoods(foods: readonly FoodEntry[], text: string): FoodEntry[] {
  const typed = nameKey(text);
  if (!typed) return liveFirst(foods);
  const key = (f: FoodEntry) => nameKey(f.food.name);
  const starts = foods.filter((f) => key(f).startsWith(typed));
  const contains = foods.filter((f) => !key(f).startsWith(typed) && key(f).includes(typed));
  return liveFirst([...starts, ...contains]);
}

/** The foods that have this barcode, live first: what a scan finds. */
export function foodsWithBarcode(table: FoodTable, barcode: string): FoodEntry[] {
  return liveFirst([...table.values()].filter((f) => f.food.barcodes.includes(barcode)));
}

/** What a scan in a search finds (docs/ui-0.3.md, Scans). */
export type ScanMatch =
  { kind: 'none' } | { kind: 'one'; food: FoodEntry } | { kind: 'choose'; foods: FoodEntry[] };

/** No food: a new one; one live food: that one; else (more, or only deleted ones): a choice. */
export function scanMatch(table: FoodTable, barcode: string): ScanMatch {
  return matchOf(foodsWithBarcode(table, barcode));
}

/** The match of the foods that a scan found (live first). */
export function matchOf(foods: FoodEntry[]): ScanMatch {
  if (foods.length === 0) return { kind: 'none' };
  if (foods.length === 1 && !foods[0]!.deleted) return { kind: 'one', food: foods[0]! };
  return { kind: 'choose', foods };
}
