import { describe, expect, it } from 'vitest';
import { AT, bread, egg, food, ing, meal, snapshot, unit, water } from './testData';
import type { Food } from './types';
import {
  checkEntities,
  checkFood,
  checkGoals,
  checkMeal,
  checkParents,
  checkPreferences,
  checkUnitsKept,
} from './validate';

/** A record that a test may break in any way. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;
const copy = (x: object) => structuredClone(x) as Loose;

/** Problems of a food after `change` (on a deep copy of bread). */
function foodAfter(change: (f: Loose) => void): string[] {
  const f = copy(bread);
  change(f);
  return checkFood(f, 'foods[f:bread]');
}

describe('checkEntities', () => {
  it('accepts a valid snapshot, and empty entities', () => {
    expect(checkEntities(snapshot())).toEqual([]);
    expect(checkEntities({})).toEqual([]);
  });

  it('refuses an unknown kind and a kind that is not a list', () => {
    expect(checkEntities({ recipes: [] })).toEqual(['entities: unknown field "recipes"']);
    expect(checkEntities({ foods: {} })).toEqual(['foods: must be a list']);
    expect(checkEntities(null)).toEqual(['entities: must be an object']);
  });

  it('refuses a food or meal id twice', () => {
    expect(checkEntities({ foods: [egg, egg] })).toEqual(['foods[f:egg]: is there twice']);
    const m = meal('m:1', AT, []);
    expect(checkEntities({ meals: [m, m] })).toEqual(['meals[m:1]: is there twice']);
  });

  it('names a record by its id, or by its index without one', () => {
    expect(checkEntities({ foods: [{ ...egg, name: 1 }] })).toEqual([
      'foods[f:egg]: name must be a string',
    ]);
    expect(checkEntities({ foods: [egg, { ...egg, id: '' }] })).toEqual([
      'foods[1]: id must be a non-empty string',
    ]);
  });

  it('checks goals and preferences when given', () => {
    expect(checkEntities({ goals: { at_least: {} } })).toEqual(['goals: missing at_most']);
    expect(checkEntities({ preferences: { quick_buttons: 1 } })).toEqual([
      'preferences.quick_buttons: must be a list',
    ]);
  });
});

describe('checkFood', () => {
  it('accepts valid foods: no units, no barcodes, empty names, deleted', () => {
    expect(checkFood(water)).toEqual([]);
    expect(checkFood(egg)).toEqual([]);
    expect(checkFood({ ...food('', { kcal: 0 }), deleted_at: AT })).toEqual([]);
    expect(
      checkFood({
        ...egg,
        units: [{ ...unit('egg', '', 50), deleted_at: '0000-01-01T00:00:00.000-12:00' }],
      }),
    ).toEqual([]);
  });

  it('refuses unknown and missing fields', () => {
    expect(foodAfter((f) => (f.barcode = 'x'))).toEqual([
      'foods[f:bread]: unknown field "barcode"',
    ]);
    expect(foodAfter((f) => delete f.units)).toEqual(['foods[f:bread]: missing units']);
    expect(foodAfter((f) => (f.label.extra = 1))).toEqual([
      'foods[f:bread].label: unknown field "extra"',
    ]);
    expect(foodAfter((f) => (f.units[0]!.size = 1))).toEqual([
      'foods[f:bread].units[0]: unknown field "size"',
    ]);
  });

  it('treats a field that is undefined as not given', () => {
    expect(foodAfter((f) => (f.deleted_at = undefined))).toEqual([]);
    expect(foodAfter((f) => (f.other = undefined))).toEqual([]);
    expect(foodAfter((f) => (f.name = undefined))).toEqual(['foods[f:bread]: missing name']);
  });

  it('refuses an empty or non-string id, and any field of the wrong type', () => {
    expect(foodAfter((f) => (f.id = ''))).toEqual([
      'foods[f:bread]: id must be a non-empty string',
    ]);
    expect(foodAfter((f) => (f.id = 3))).toEqual(['foods[f:bread]: id must be a non-empty string']);
    expect(foodAfter((f) => (f.name = null))).toEqual(['foods[f:bread]: name must be a string']);
    expect(foodAfter((f) => (f.label.is_base_in_ml = 'yes'))).toEqual([
      'foods[f:bread].label: is_base_in_ml must be true or false',
    ]);
    expect(foodAfter((f) => (f.label = []))).toEqual(['foods[f:bread].label: must be an object']);
    expect(foodAfter((f) => (f.units = {}))).toEqual(['foods[f:bread].units: must be a list']);
  });

  it('refuses empty or non-string barcodes; repeated barcodes are fine', () => {
    expect(foodAfter((f) => (f.barcodes = ['1', '1']))).toEqual([]);
    expect(foodAfter((f) => (f.barcodes = ['']))).toEqual([
      'foods[f:bread].barcodes[0]: must be a non-empty string',
    ]);
    expect(foodAfter((f) => (f.barcodes = [4006040007017]))).toEqual([
      'foods[f:bread].barcodes[0]: must be a non-empty string',
    ]);
  });

  it('needs 1 nutrient value or more per 100, each finite and 0 or more', () => {
    expect(foodAfter((f) => (f.label.per_100 = {}))).toEqual([
      'foods[f:bread].label.per_100: must have 1 value or more',
    ]);
    expect(foodAfter((f) => (f.label.per_100 = { kcal: undefined }))).toEqual([
      'foods[f:bread].label.per_100: must have 1 value or more',
    ]);
    for (const bad of [-1, NaN, Infinity, '5', null]) {
      expect(foodAfter((f) => (f.label.per_100 = { kcal: bad }))).toEqual([
        'foods[f:bread].label.per_100: kcal must be a number, 0 or more',
      ]);
    }
    expect(foodAfter((f) => (f.label.per_100 = { sugar_g: 1, kcal: 1 }))).toEqual([
      'foods[f:bread].label.per_100: unknown field "sugar_g"',
    ]);
  });

  it('needs each unit size to be a finite number more than 0', () => {
    for (const bad of [0, -1, NaN, Infinity, '30']) {
      expect(foodAfter((f) => (f.units[0]!.amount_in_base = bad))).toEqual([
        'foods[f:bread].units[0]: amount_in_base must be a number more than 0',
      ]);
    }
    expect(foodAfter((f) => (f.units[0]!.amount_in_base = 0.001))).toEqual([]);
  });

  it('needs times as ISO 8601 strings with an offset', () => {
    for (const bad of [1795895103207, '2026-11-28T17:25:03.207Z', '2026-11-28T17:25+01:00', '']) {
      expect(foodAfter((f) => (f.deleted_at = bad))).toEqual([
        'foods[f:bread]: deleted_at must be a time (YYYY-MM-DDTHH:mm:ss.sss±HH:MM)',
      ]);
      expect(foodAfter((f) => (f.units[0]!.deleted_at = bad))).toEqual([
        'foods[f:bread].units[0]: deleted_at must be a time (YYYY-MM-DDTHH:mm:ss.sss±HH:MM)',
      ]);
    }
  });

  it('refuses a unit id twice in its food, and an empty unit id; another food may use it', () => {
    expect(foodAfter((f) => f.units.push({ ...f.units[0]!, name: 'half' }))).toEqual([
      'foods[f:bread].units[1]: unit id u:bread:slice is used twice in this food',
    ]);
    expect(foodAfter((f) => (f.units[0]!.id = ''))).toEqual([
      'foods[f:bread].units[0]: id must be a non-empty string',
    ]);
    const other = { ...egg, units: [bread.units[0]!] };
    expect(checkEntities({ foods: [bread, other] })).toEqual([]);
  });
});

describe('checkMeal', () => {
  const m = () => copy(snapshot().meals[0]!);

  it('accepts a meal, a meal with no ingredients, and a deleted meal', () => {
    expect(checkMeal(m())).toEqual([]);
    expect(checkMeal(meal('m:3', '2026-11-28T08:00:00.000+14:00', []))).toEqual([]);
    expect(
      checkMeal({ ...meal('m:3', '2026-11-28T08:00:00.000-05:00', []), deleted_at: AT }),
    ).toEqual([]);
  });

  it('checks its fields and its times', () => {
    const x = m();
    x.consumed_at = 1795895103207;
    x.extra = true;
    delete x.id;
    expect(checkMeal(x)).toEqual([
      'meal: unknown field "extra"',
      'meal: missing id',
      'meal: consumed_at must be a time (YYYY-MM-DDTHH:mm:ss.sss±HH:MM)',
    ]);
    expect(checkMeal({ ...m(), ingredients: null })).toEqual(['meal.ingredients: must be a list']);
  });

  it('checks each ingredient: food_id, unit_id where given, amount more than 0', () => {
    const x = m();
    x.ingredients[0]!.amount = 0;
    x.ingredients[1]!.unit_id = '';
    x.ingredients.push({ food_id: '', amount: 1 }, { amount: 1, unit: 'g', food_id: 'f:egg' });
    expect(checkMeal(x)).toEqual([
      'meal.ingredients[0]: amount must be a number more than 0',
      'meal.ingredients[1]: unit_id must be a non-empty string',
      'meal.ingredients[2]: food_id must be a non-empty string',
      'meal.ingredients[3]: unknown field "unit"',
    ]);
    expect(
      checkMeal({ ...m(), ingredients: [{ food_id: 'f:egg', unit_id: undefined, amount: 1 }] }),
    ).toEqual([]);
  });
});

describe('checkGoals', () => {
  it('accepts no goals, ranges, and equal ends', () => {
    expect(checkGoals({ at_least: {}, at_most: {} })).toEqual([]);
    expect(checkGoals(snapshot().goals)).toEqual([]);
    expect(checkGoals({ at_least: { kcal: 2000 }, at_most: { kcal: 2000 } })).toEqual([]);
  });

  it('needs at_least ≤ at_most for a nutrient in both', () => {
    expect(checkGoals({ at_least: { kcal: 2001, fat_g: 1 }, at_most: { kcal: 2000 } })).toEqual([
      'goals: kcal: at_least (2001) is more than at_most (2000)',
    ]);
  });

  it('checks the nutrients and the fields', () => {
    expect(checkGoals({ at_least: { kcal: -1 }, at_most: { protein: 3 } })).toEqual([
      'goals.at_least: kcal must be a number, 0 or more',
      'goals.at_most: unknown field "protein"',
    ]);
    expect(checkGoals({ at_least: {} })).toEqual(['goals: missing at_most']);
    expect(checkGoals([])).toEqual(['goals: must be an object']);
  });
});

describe('checkPreferences', () => {
  it('accepts quick buttons with and without an ingredient, and none', () => {
    expect(checkPreferences(snapshot().preferences)).toEqual([]);
    expect(checkPreferences({ quick_buttons: [] })).toEqual([]);
  });

  it('accepts hidden nutrients, and checks each', () => {
    expect(checkPreferences({ quick_buttons: [], hidden_nutrients: [] })).toEqual([]);
    expect(
      checkPreferences({ quick_buttons: [], hidden_nutrients: ['fat_g', 'alcohol_g'] }),
    ).toEqual([]);
    expect(
      checkPreferences({ quick_buttons: [], hidden_nutrients: ['fat_g', 'sugar_g', 'fat_g', 1] }),
    ).toEqual([
      'preferences.hidden_nutrients[1]: not a nutrient: "sugar_g"',
      'preferences.hidden_nutrients[2]: fat_g is there twice',
      'preferences.hidden_nutrients[3]: not a nutrient: 1',
    ]);
    expect(checkPreferences({ quick_buttons: [], hidden_nutrients: 'fat_g' })).toEqual([
      'preferences.hidden_nutrients: must be a list',
    ]);
  });

  it('checks each button', () => {
    expect(
      checkPreferences({
        quick_buttons: [
          { label: 1 },
          { label: '', ingredient: { food_id: 'f:water', amount: -1 } },
          { food: 'x' },
        ],
      }),
    ).toEqual([
      'preferences.quick_buttons[0]: label must be a string',
      'preferences.quick_buttons[1].ingredient: amount must be a number more than 0',
      'preferences.quick_buttons[2]: unknown field "food"',
      'preferences.quick_buttons[2]: missing label',
    ]);
    expect(checkPreferences({})).toEqual(['preferences: missing quick_buttons']);
  });
});

describe('checkUnitsKept', () => {
  it('accepts a food that keeps each unit, edited, deleted, reordered or with new ones', () => {
    const next: Food = {
      ...egg,
      units: [
        unit('egg', 'M', 50),
        { ...egg.units[0]!, name: 'XL', amount_in_base: 70, deleted_at: AT },
      ],
    };
    expect(checkUnitsKept(egg, next)).toEqual([]);
  });

  it('refuses a food that drops a unit or changes its id', () => {
    expect(checkUnitsKept(egg, { ...egg, units: [] })).toEqual([
      'foods[f:egg]: unit u:egg:L is gone (a unit is deleted, never removed)',
    ]);
    expect(
      checkUnitsKept(egg, { ...egg, units: [{ ...egg.units[0]!, id: 'u:other' }] }),
    ).toHaveLength(1);
  });
});

describe('checkParents', () => {
  const lookup = (foods: Food[]) => (id: string) => foods.find((f) => f.id === id);

  it('resolves each food and unit of meals and quick buttons', () => {
    const s = snapshot();
    expect(checkParents(s, lookup(s.foods))).toEqual({ missing: [], problems: [] });
  });

  it('gives each missing food once, in order', () => {
    const s = snapshot();
    expect(checkParents(s, lookup([egg]))).toEqual({
      missing: ['f:bread', 'f:water'],
      problems: [],
    });
  });

  it('gives each ingredient whose food does not have its unit', () => {
    const meals = [meal('m:9', AT, [ing(egg, 1, 'u:bread:slice'), ing(egg, 1, 'u:egg:L')])];
    const preferences = { quick_buttons: [{ label: 'x', ingredient: ing(water, 1, 'u:glass') }] };
    expect(checkParents({ meals, preferences }, lookup([egg, water]))).toEqual({
      missing: [],
      problems: [
        'meals[m:9].ingredients[0]: food f:egg has no unit u:bread:slice',
        'preferences.quick_buttons[0].ingredient: food f:water has no unit u:glass',
      ],
    });
  });

  it('resolves a deleted food and a deleted unit', () => {
    const gone: Food = { ...egg, deleted_at: AT, units: [{ ...egg.units[0]!, deleted_at: AT }] };
    const meals = [meal('m:9', AT, [ing(gone, 1, 'u:egg:L')])];
    expect(checkParents({ meals }, lookup([gone]))).toEqual({ missing: [], problems: [] });
  });
});
