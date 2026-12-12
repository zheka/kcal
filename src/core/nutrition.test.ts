import { describe, expect, it } from 'vitest';
import {
  buildFoodTable,
  dayTotals,
  FoodTableError,
  ingredientPortion,
  ingredientsTotals,
  mealsOn,
  unitOf,
} from './nutrition';
import { AT, bread, egg, food, ing, meal, unit, water } from './testData';
import { toTime } from './time';

const coffee = food(
  'coffee',
  { kcal: 2, protein_g: 0.1, water_ml: 99 },
  { is_base_in_ml: true, units: [unit('coffee', 'mug', 300)] },
);
const table = buildFoodTable([water, egg, bread, coffee]);
const kcal = (i: Parameters<typeof ingredientPortion>[1], t = table) =>
  ingredientPortion(t, i).kcal;

describe('foods', () => {
  it('give nutrients for any amount in the base or in a unit', () => {
    expect(kcal(ing(egg, 2, 'u:egg:L'))).toBeCloseTo(171.6);
    expect(ingredientPortion(table, ing(egg, 2, 'u:egg:L')).protein_g).toBeCloseTo(15.12);
    expect(kcal(ing(bread, 60))).toBeCloseTo(150);
    expect(ingredientPortion(table, ing(coffee, 1, 'u:coffee:mug')).water_ml).toBeCloseTo(297);
  });

  it('count a value not given as 0, fiber too', () => {
    const portion = ingredientPortion(table, ing(egg, 100));
    expect(portion.carbs_g).toBe(0);
    expect(portion.fiber_g).toBe(0);
    expect(ingredientPortion(table, ing(bread, 1, 'u:bread:slice')).fiber_g).toBeCloseTo(0.9);
  });

  it('give exactly the same result for the same amount in any unit', () => {
    const a = food(
      'a',
      { kcal: 333.3, protein_g: 11.1 },
      {
        units: [unit('a', 'Aa', 25), unit('a', 'tenth', 0.1)],
      },
    );
    const t = buildFoodTable([a]);
    const p = (amount: number, unitId?: string) => ingredientPortion(t, ing(a, amount, unitId));
    expect(p(4, 'u:a:Aa')).toEqual(p(100));
    // 3 × 0.1 g is 0.30000000000000004 in floating point, but exactly 0.3 g here
    expect(p(3, 'u:a:tenth')).toEqual(p(0.3));
  });

  it('list the base unit first, then the live units, then the deleted ones', () => {
    const jam = food(
      'jam',
      { kcal: 250 },
      {
        units: [
          { ...unit('jam', 'jar', 400), deleted_at: AT },
          unit('jam', 'tsp', 7),
          unit('jam', '', 20),
        ],
      },
    );
    const entry = buildFoodTable([jam]).get(jam.id)!;
    expect(entry.units.map((u) => u.label)).toEqual(['g', 'tsp', 'piece', '(deleted) jar']);
    expect(entry.units.map((u) => u.key)).toEqual(['', 'u:jam:tsp', 'u:jam:', 'u:jam:jar']);
    expect(entry.units[0]!.id).toBeUndefined();
    // a deleted unit still counts
    expect(entry.portion('u:jam:jar', 1)?.kcal).toBe(1000);
  });

  it('show a deleted food as deleted: its units are deleted too, without a second label', () => {
    const gone = { ...egg, deleted_at: AT };
    const entry = buildFoodTable([gone]).get(egg.id)!;
    expect(entry.label).toBe('(deleted) egg');
    expect(entry.units.map((u) => u.label)).toEqual(['g', 'L']);
    expect(entry.units.every((u) => u.deleted)).toBe(true);
    expect(entry.portion('u:egg:L', 1)?.kcal).toBeCloseTo(85.8);
  });

  it('take ml as the base of a food in ml', () => {
    expect(table.get(coffee.id)!.base).toBe('ml');
    expect(unitOf(table, ing(coffee, 100)).label).toBe('ml');
    expect(unitOf(table, ing(egg, 100)).label).toBe('g');
  });

  it('refuse unknown foods and units', () => {
    expect(() => ingredientPortion(table, { food_id: 'none', amount: 1 })).toThrow(FoodTableError);
    expect(() => ingredientPortion(table, ing(egg, 1, 'u:none'))).toThrow(
      '"egg" has no unit u:none',
    );
    expect(table.get(egg.id)!.portion('u:none', 1)).toBeUndefined();
  });
});

describe('meals and days', () => {
  // Europe/Berlin: 07:30 UTC is 08:30 local; 23:30 UTC is 00:30 the next local day.
  const at = (utc: string) => toTime(new Date(utc));
  const breakfast = meal('b', at('2026-11-17T07:30:41.512Z'), [
    ing(egg, 2, 'u:egg:L'),
    ing(water, 330),
  ]);
  const lunch = meal('l', at('2026-11-17T12:00:00.000Z'), [ing(bread, 100)]);
  const lateSnack = meal('s', at('2026-11-17T23:30:00.000Z'), [ing(egg, 1, 'u:egg:L')]);
  const deleted = {
    ...meal('d', at('2026-11-17T13:00:00.000Z'), [ing(bread, 500)]),
    deleted_at: AT,
  };
  const meals = [lateSnack, lunch, deleted, breakfast];

  it('belong to their local day, in time order; deleted meals are not there', () => {
    expect(mealsOn(meals, '2026-11-17')).toEqual([breakfast, lunch]);
    expect(mealsOn(meals, '2026-11-18')).toEqual([lateSnack]);
  });

  it('sum up into the day, without deleted meals', () => {
    const day = dayTotals(table, meals, '2026-11-17');
    expect(day.kcal).toBeCloseTo(171.6 + 250);
    expect(day.water_ml).toBe(330);
    expect(dayTotals(table, meals, '2026-11-19').kcal).toBe(0);
    expect(ingredientsTotals(table, []).kcal).toBe(0);
  });
});
