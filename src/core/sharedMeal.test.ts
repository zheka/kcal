import { describe, expect, it } from 'vitest';
import { readShared, type SharedMeal } from './sharedFood';
import { sharedMealDraft } from './sharedMeal';
import { bread, egg, water } from './testData';

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};

// From the skill's examples (gemini/report-food/SKILL.md).
const toast = `{"dish_ru":"яичница с тостом","name_ru":"тост пшеничный","basis_unit":"g","units":[{"name_en":"slice","size":30}],"amount":1,"amount_unit":"slice","source":"estimate","basis_amount":100,"fat_g":4,"carbs_g":49,"fiber_g":3,"protein_g":9,"salt_g":1.2}`;
const butter = `{"dish_ru":"яичница с тостом","name_ru":"масло сливочное","basis_unit":"g","amount":8,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":82,"carbs_g":0.6,"fiber_g":0,"protein_g":0.7}`;
const coffee = `{"name_ru":"капучино","hydration":true,"basis_unit":"ml","amount":250,"amount_unit":"ml","source":"estimate","basis_amount":100,"fat_g":2,"carbs_g":2.8,"fiber_g":0,"protein_g":1.9,"salt_g":0.1}`;
const pudding = `{"name":"High Protein Hazelnut Pudding","generic_name_ru":"пудинг","brand":"Ehrmann","barcode":"4002971244403","basis_unit":"g","units":[{"name_en":"cup","size":200}],"source":"label","basis_amount":100,"energy_kj":309,"calories_kcal":80,"fat_g":1,"carbs_g":6,"protein_g":10,"salt_g":0.12}`;
const beer = `{"name_ru":"пиво светлое","basis_unit":"ml","units":[{"name_en":"glass","size":500}],"amount":1,"amount_unit":"glass","source":"estimate","basis_amount":100,"fat_g":0,"carbs_g":3.6,"fiber_g":0,"protein_g":0.5,"alcohol_vol":5}`;
// The library's bread, by its barcode, eaten in slices.
const sharedBread = `{"name":"Bread","barcode":"4006040007017","basis_unit":"g","units":[{"name_en":"slice","size":30}],"amount":2,"amount_unit":"slice","source":"label","basis_amount":100,"calories_kcal":240,"carbs_g":48,"fiber_g":3}`;

const meal = (...records: string[]): SharedMeal => {
  const shared = readShared(`{"foods":[${records.join(',')}]}`);
  if (shared?.kind !== 'meal') throw new Error('not a meal');
  return shared.meal;
};
const MINUTE = '2026-12-01T13:05';

describe('a shared text', () => {
  it('with a foods list is a meal; a record alone is a food', () => {
    expect(readShared(`{"foods":[${toast}]}`)?.kind).toBe('meal');
    expect(readShared(toast)?.kind).toBe('food');
    expect(readShared('{"foods":{}}')).toBeUndefined();
    expect(readShared('{"foods":[]}')).toBeUndefined();
  });

  it("of a meal: each food's amount and its unit", () => {
    expect(meal(toast, butter).foods.map((f) => [f.name, f.amount, f.amountUnit])).toEqual([
      ['тост пшеничный', 1, 'slice'],
      ['масло сливочное', 8, 'g'],
    ]);
    expect(meal(pudding).foods[0]!.amount).toBeUndefined();
  });

  it('of a meal: names the records that are not foods; alcohol is not a food yet', () => {
    const shared = meal(toast, beer, '{"name_ru":"суп"}', '7');
    expect(shared.foods.map((f) => f.name)).toEqual(['тост пшеничный']);
    expect(shared.bad).toEqual(['пиво светлое', 'суп', 'Food 4']);
    expect(readShared(beer)).toBeUndefined();
    expect(readShared(beer.replace('"alcohol_vol":5', '"alcohol_vol":0'))?.kind).toBe('food');
  });
});

describe("a shared meal's draft", () => {
  it('a new meal at the minute; new foods, a row each with the amount in its unit', () => {
    const { draft, bad } = sharedMealDraft(meal(toast, butter, coffee), [], MINUTE, ids());
    expect(bad).toEqual([]);
    expect(draft).toMatchObject({ id: 'id1', minute: MINUTE, oldFoods: [] });
    expect(draft.old).toBeUndefined();
    expect(draft.picked).toBeUndefined();
    expect(draft.foods.map((f) => f.name)).toEqual([
      'тост пшеничный',
      'масло сливочное',
      'капучино',
    ]);
    const [toastFood] = draft.foods;
    expect(draft.rows.map((r) => [r.food_id, r.unit_key, r.amountText])).toEqual([
      [toastFood!.id, toastFood!.units[0]!.id, '1'],
      [draft.foods[1]!.id, '', '8'],
      [draft.foods[2]!.id, '', '250'],
    ]);
    expect(draft.foods[2]!.label).toMatchObject({ is_base_in_ml: true });
  });

  it('a library food gets the shared values and its new units, as a food the meal changes', () => {
    const { draft } = sharedMealDraft(meal(sharedBread), [water, egg, bread], MINUTE, ids());
    expect(draft.oldFoods).toEqual([bread]);
    const [changed] = draft.foods;
    expect(changed).toMatchObject({
      id: bread.id,
      name: 'bread',
      label: { per_100: { kcal: 240, carbs_g: 48, fiber_g: 3 } },
    });
    expect(changed!.units.map((u) => u.name)).toEqual(['slice']);
    expect(draft.rows.map((r) => [r.food_id, r.unit_key, r.amountText])).toEqual([
      [bread.id, 'u:bread:slice', '2'],
    ]);
  });

  it('a library food as stored is not changed; a deleted one is used', () => {
    const same = sharedBread.replace(
      '"calories_kcal":240,"carbs_g":48',
      '"calories_kcal":250,"carbs_g":49',
    );
    expect(sharedMealDraft(meal(same), [bread], MINUTE, ids()).draft.foods).toEqual([]);
    const deleted = { ...bread, deleted_at: 5 };
    const { draft } = sharedMealDraft(meal(sharedBread), [deleted], MINUTE, ids());
    expect(draft.oldFoods).toEqual([deleted]);
    expect(draft.rows[0]!.food_id).toBe(bread.id);
  });

  it('no amount, or a unit the food lacks: empty, in its first unit; ml for a food in g is the base', () => {
    const cups = pudding.replace('"source"', '"amount":2,"amount_unit":"bowl","source"');
    const ml = butter.replace('"amount_unit":"g"', '"amount_unit":"ml"');
    const { draft } = sharedMealDraft(meal(pudding, cups, ml), [], MINUTE, ids());
    const cup = draft.foods[0]!.units[0]!.id;
    expect(draft.rows.map((r) => [r.unit_key, r.amountText])).toEqual([
      [cup, ''],
      [cup, ''],
      ['', '8'],
    ]);
  });

  it('shared foods of one name or barcode, not in the library: one new food, the first values', () => {
    const more = butter.replace('"amount":8', '"amount":5').replace('"fat_g":82', '"fat_g":80');
    const { draft } = sharedMealDraft(meal(butter, toast, more), [], MINUTE, ids());
    expect(draft.foods.map((f) => f.name)).toEqual(['масло сливочное', 'тост пшеничный']);
    expect(draft.foods[0]!.label.per_100.fat_g).toBe(82);
    const id = draft.foods[0]!.id;
    expect(draft.rows.map((r) => [r.food_id, r.amountText])).toEqual([
      [id, '8'],
      [draft.foods[1]!.id, '1'],
      [id, '5'],
    ]);
    const renamed = pudding.replace('"High Protein Hazelnut Pudding"', '"Pudding"');
    expect(sharedMealDraft(meal(pudding, renamed), [], MINUTE, ids()).draft.foods).toHaveLength(1);
  });

  it('two shared foods of one library food: one food, with the first values', () => {
    const more = sharedBread.replace('"calories_kcal":240', '"calories_kcal":260');
    const { draft } = sharedMealDraft(meal(sharedBread, more), [bread], MINUTE, ids());
    expect(draft.foods).toHaveLength(1);
    expect(draft.foods[0]!.label.per_100.kcal).toBe(240);
    expect(draft.rows.map((r) => r.food_id)).toEqual([bread.id, bread.id]);
  });

  it('names the foods left out', () => {
    const { draft, bad } = sharedMealDraft(meal(toast, beer), [], MINUTE, ids());
    expect(bad).toEqual(['пиво светлое']);
    expect(draft.rows).toHaveLength(1);
  });
});
