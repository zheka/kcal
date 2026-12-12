import type {
  Food,
  FoodUnit,
  Goals,
  Ingredient,
  Meal,
  Nutrients,
  Preferences,
  Snapshot,
  Time,
} from './types';

/**
 * Test builders for 0.3 data: readable ids derived from names (`egg` → `f:egg`, its unit
 * `piece` → `u:egg:piece`).
 */

export function unit(food: string, name: string, amount_in_base: number): FoodUnit {
  return { id: `u:${food}:${name}`, name, amount_in_base };
}

/** A food in g, or in ml with `is_base_in_ml`. */
export function food(
  name: string,
  per_100: Nutrients,
  { is_base_in_ml = false, units = [] as FoodUnit[], barcodes = [] as string[] } = {},
): Food {
  return { id: `f:${name}`, name, barcodes, label: { is_base_in_ml, per_100 }, units };
}

export function ing(f: Food, amount: number, unit_id?: string): Ingredient {
  return unit_id === undefined ? { food_id: f.id, amount } : { food_id: f.id, unit_id, amount };
}

export function meal(id: string, consumed_at: Time, ingredients: Ingredient[]): Meal {
  return { id, consumed_at, ingredients };
}

/** A time for tests where only its being a time matters (a `deleted_at`). */
export const AT = '2026-11-20T10:00:00.000+01:00';

export const water = food('water', { kcal: 0, water_ml: 100 }, { is_base_in_ml: true });
export const egg = food(
  'egg',
  { kcal: 143, protein_g: 12.6, fat_g: 9.5 },
  { units: [unit('egg', 'L', 60)] },
);
export const bread = food(
  'bread',
  { kcal: 250, carbs_g: 49, fiber_g: 3 },
  { units: [unit('bread', 'slice', 30)], barcodes: ['4006040007017'] },
);

export const noGoals = (): Goals => ({ at_least: {}, at_most: {} });
export const prefs = (): Preferences => ({
  quick_buttons: [{ label: '💧', ingredient: ing(water, 250) }, { label: '🍽️' }],
});

/** A valid snapshot: three foods, two meals, goals and the fresh preferences. */
export function snapshot(): Snapshot {
  return {
    foods: [water, egg, bread],
    goals: { at_least: { protein_g: 100 }, at_most: { kcal: 2000, protein_g: 180 } },
    preferences: prefs(),
    meals: [
      meal('m:1', '2026-11-28T17:25:03.207+01:00', [
        ing(egg, 2, 'u:egg:L'),
        ing(bread, 1, 'u:bread:slice'),
      ]),
      meal('m:2', '2026-11-28T18:30:00.000+01:00', [ing(water, 330)]),
    ],
  };
}
