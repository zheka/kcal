import { describe, expect, it } from 'vitest';
import {
  addUnit,
  deleteMeal,
  draftFoods,
  draftTable,
  handBack,
  ingredientRow,
  isNewFood,
  mealDraft,
  mergedDraft,
  newMealDraft,
  newUnits,
  readMeal,
  saveLabel,
  takePicked,
  whatsNew,
  type MealDraft,
} from './mealDraft';
import { bread, egg, food, ing, meal, snapshot, unit, water } from './testData';
import type { Food } from './types';

// Tests run in Europe/Berlin (UTC+1 in November).
const NOW = new Date('2026-11-17T18:45:12.345Z');
const soup = food('soup', { kcal: 45 });
const cup = { id: 'u:egg:cup', name: 'cup', amount_in_base: 250 };
const stored = [water, egg, bread];

function draft(changes: Partial<MealDraft> = {}): MealDraft {
  return { ...newMealDraft('m:new', '2026-11-17T19:45', [ing(water, 250)]), ...changes };
}

describe('the meal draft', () => {
  it('reads a new meal: the seconds of now, ingredients in the base without unit_id', () => {
    const check = readMeal(draft(), NOW);
    expect(check.errors).toEqual(new Map());
    expect(check.save).toEqual({
      old: {},
      next: {
        meals: [
          {
            id: 'm:new',
            consumed_at: Date.parse('2026-11-17T18:45:12.345Z'),
            ingredients: [ing(water, 250)],
          },
        ],
      },
    });
  });

  it('keeps the seconds of a stored meal, and names it as old', () => {
    const m = meal('m:1', Date.parse('2026-11-17T07:30:41.512Z'), [ing(egg, 2, 'u:egg:L')]);
    const d = { ...mealDraft(m), minute: '2026-11-17T09:00' };
    expect(d.rows.map((r) => [r.food_id, r.unit_key, r.amountText])).toEqual([
      ['f:egg', 'u:egg:L', '2'],
    ]);
    const save = readMeal(d, NOW).save!;
    expect(save.old).toEqual({ meals: [m] });
    expect(save.next.meals![0]!.consumed_at).toBe(Date.parse('2026-11-17T08:00:41.512Z'));
  });

  it('gives errors for a bad amount, a bad time and no food', () => {
    const rows = [{ ...ingredientRow(ing(water, 1)), amountText: '0' }];
    const check = readMeal(draft({ rows, minute: '' }), NOW);
    expect(check.save).toBeUndefined();
    expect([...check.errors.keys()]).toEqual([`row.${rows[0]!.key}`, 'time', 'ingredients']);
    expect(check.errors.get('ingredients')).toBe('Check the amounts');
    expect(readMeal(draft({ rows: [] }), NOW).errors.get('ingredients')).toBe('Add food');
  });

  it('saves the new foods and changed foods that the ingredients use, with their old state', () => {
    let d = handBack(draft(), soup.id, soup);
    d = addUnit(d, egg, cup);
    d = addUnit(d, bread, unit('bread', 'loaf', 500));
    d = takePicked(d, [], draftTable(stored, d));
    d = { ...d, rows: [...d.rows, ingredientRow(ing(egg, 1, cup.id))] };
    expect(d.rows.map((r) => r.food_id)).toEqual(['f:water', 'f:soup', 'f:egg']);
    expect(isNewFood(d, soup.id)).toBe(true);
    expect(isNewFood(d, egg.id)).toBe(false);
    expect(newUnits(d)).toEqual(new Set([cup.id, 'u:bread:loaf']));
    const { ingredients, save } = readMeal(d, NOW);
    const eggWithCup = { ...egg, units: [...egg.units, cup] };
    expect(save!.old).toEqual({ foods: [egg] });
    expect(save!.next.foods).toEqual([soup, eggWithCup]);
    expect(whatsNew(d, ingredients)).toEqual({ foods: 1, units: 1 });
    expect(saveLabel(whatsNew(d, ingredients))).toBe('Save + 1 new food, 1 new unit');
    expect(saveLabel({ foods: 0, units: 2 })).toBe('Save + 2 new units');
    expect(saveLabel({ foods: 0, units: 0 })).toBe('Save');
  });

  it('sees the stored foods with its changes, then its new foods', () => {
    const d = addUnit(handBack(draft(), soup.id, soup), egg, cup);
    expect(draftFoods(stored, d).map((f) => [f.id, f.units.length])).toEqual([
      ['f:water', 0],
      ['f:egg', 2],
      ['f:bread', 1],
      ['f:soup', 0],
    ]);
  });

  it('a food handed back again replaces the new food, without a new row; a removed unit goes back to the base', () => {
    const bowl = unit('soup', 'bowl', 300);
    let d = handBack(draft(), soup.id, { ...soup, units: [bowl] });
    d = takePicked(d, [], draftTable(stored, d));
    d = {
      ...d,
      rows: d.rows.map((r) => (r.food_id === soup.id ? { ...r, unit_key: bowl.id } : r)),
    };
    const edited: Food = { ...soup, name: 'pumpkin soup' };
    d = handBack(d, soup.id, edited);
    expect(d.picked).toBeUndefined();
    expect(d.foods).toEqual([edited]);
    expect(d.rows.at(-1)).toMatchObject({ food_id: soup.id, unit_key: '', amountText: '100' });
  });

  it('a stored food handed back gets a row with its last amount', () => {
    let d = handBack(draft(), egg.id);
    const meals = snapshot().meals;
    d = takePicked(d, meals, draftTable(stored, d));
    expect(d.picked).toBeUndefined();
    expect(d.rows.at(-1)).toMatchObject({ food_id: egg.id, unit_key: 'u:egg:L', amountText: '2' });
  });

  it('deletes a stored meal only', () => {
    const m = meal('m:1', 1, [ing(water, 1)]);
    expect(deleteMeal(mealDraft(m), 5)).toEqual({
      old: { meals: [m] },
      next: { meals: [{ ...m, deleted_at: 5 }] },
    });
    expect(deleteMeal(draft(), 5)).toBeUndefined();
  });

  it('after a merge: the merged meal and foods, the snapshot as old', () => {
    const m = meal('m:1', Date.parse('2026-11-17T07:30:00.000Z'), [ing(water, 1)]);
    const theirs = { ...m, consumed_at: Date.parse('2026-11-17T06:00:00.000Z') };
    const merged = { ...theirs, ingredients: [ing(egg, 1, cup.id)] };
    const eggWithCup = { ...egg, units: [...egg.units, cup] };
    const d = addUnit(mealDraft(m), egg, cup);
    const after = mergedDraft(
      d,
      { meals: [merged], foods: [eggWithCup, soup] },
      {
        ...snapshot(),
        meals: [theirs],
      },
    );
    expect(after.old).toEqual(theirs);
    expect(after.minute).toBe('2026-11-17T07:00');
    expect(after.rows.map((r) => r.unit_key)).toEqual([cup.id]);
    expect(after.oldFoods).toEqual([egg]);
    expect(isNewFood(after, soup.id)).toBe(true);
    // a meal that is not in the snapshot: gone
    expect(mergedDraft(d, { meals: [merged] }, { ...snapshot(), meals: [] }).old).toBeUndefined();
  });
});
