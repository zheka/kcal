import { describe, expect, it } from 'vitest';
import { jsonOf, readSharedFood, sharedDraft } from './sharedFood';
import { bread, egg } from './testData';

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};

// The skill's examples (gemini/report-food-values/SKILL.md).
const pudding = `{"name":"High Protein Hazelnut Pudding","generic_name_ru":"пудинг","brand":"Ehrmann","barcode":"4002971244403","source":"label","basis_amount":100,"basis_unit":"g","calories_kcal":80,"energy_kj":309,"protein_g":10,"fat_g":1,"carbs_g":6,"salt_g":0.12,"units":[{"name_en":"cup","size":200}],"notes":"no fiber line on the label"}`;
const cola = `{"name":"Coca-Cola Original Taste","generic_name_ru":"кола","brand":"Coca-Cola","barcode":"5449000214911","source":"label","basis_amount":100,"basis_unit":"ml","calories_kcal":42,"energy_kj":180,"protein_g":0,"fat_g":0,"carbs_g":10.6,"salt_g":0,"hydration":true,"units":[{"name_en":"can","size":330}],"notes":"no fiber line on the label"}`;
const cups = `{"name":"Peanut Butter Cups","generic_name_ru":"конфеты","brand":"Reese's","source":"label","basis_amount":42,"basis_unit":"g","calories_kcal":210,"protein_g":5,"fat_g":13,"carbs_and_fiber_g":24,"fiber_g":1,"sodium_mg":150,"units":[{"size":21}],"notes":"serving = 2 cups"}`;
const boiledEgg = `{"name_ru":"яйцо куриное вареное","source":"reference","reference":"usda","reference_id":"173424","basis_amount":100,"basis_unit":"g","protein_g":12.58,"fat_g":10.61,"carbs_and_fiber_g":1.12,"fiber_g":0,"sodium_mg":124,"units":[{"name_en":"large","size":50}],"notes":"Egg, whole, cooked, hard-boiled"}`;

const answer = (json: string) =>
  `**Peanut Butter Cups** (Reese's), from the label, per 42 g:\n\n- 210 kcal\n\n\`\`\`json\n${json}\n\`\`\`\n`;

describe('a shared food', () => {
  it('takes the JSON block of an answer (a json one first), or all of the text', () => {
    expect(jsonOf(answer('{"a":1}'))).toBe('{"a":1}\n');
    expect(jsonOf('{"a":1}')).toBe('{"a":1}');
    expect(jsonOf('```\nnot it\n```\n```json\n{"a":1}\n```')).toBe('{"a":1}\n');
  });

  it('of an EU label: the name with its Russian generic name and brand; units; the barcode', () => {
    expect(readSharedFood(pudding)).toEqual({
      name: 'пудинг High Protein Hazelnut Pudding (Ehrmann)',
      isMl: false,
      per100: { kcal: 80, protein_g: 10, fat_g: 1, carbs_g: 6, salt_g: 0.12 },
      units: [{ name: 'cup', size: 200 }],
      barcode: '4002971244403',
    });
  });

  it('of a drink for its water: the water is what is left of the amount', () => {
    expect(readSharedFood(cola)!.per100).toEqual({
      kcal: 42,
      protein_g: 0,
      fat_g: 0,
      carbs_g: 10.6,
      salt_g: 0,
      water_ml: 89.4,
    });
  });

  it('of a drink with alcohol: g from % vol, its energy in kcal, no water', () => {
    const beer = `{"name_ru":"пиво светлое","hydration":true,"basis_unit":"ml","basis_amount":500,"source":"estimate","fat_g":0,"carbs_g":18,"protein_g":2.5,"alcohol_vol":5}`;
    expect(readSharedFood(beer)!.per100).toEqual({
      kcal: 44.015,
      protein_g: 0.5,
      fat_g: 0,
      carbs_g: 3.6,
      alcohol_g: 3.945,
    });
    const grams = beer.replace('"alcohol_vol":5', '"alcohol_g":20');
    expect(readSharedFood(grams)!.per100.alcohol_g).toBe(4);
    // Alcohol-free (0.5 % vol or less) is a drink for its water.
    const free = beer.replace('"alcohol_vol":5', '"alcohol_vol":0.5');
    expect(readSharedFood(free)!.per100.water_ml).toBe(95.506);
  });

  it('of a US label per serving: per 100 g, carbs without fiber, salt from sodium', () => {
    const food = readSharedFood(answer(cups))!;
    expect(food.name).toBe("конфеты Peanut Butter Cups (Reese's)");
    expect(food.per100).toEqual({
      kcal: 500,
      protein_g: 11.905,
      fat_g: 30.952,
      carbs_g: 54.762,
      fiber_g: 2.381,
      salt_g: 0.893,
    });
    expect(food.units).toEqual([{ name: '', size: 21 }]);
  });

  it('of a reference: kcal from the macros; name_ru as it is', () => {
    const food = readSharedFood(boiledEgg)!;
    expect(food.name).toBe('яйцо куриное вареное');
    expect(food.per100.kcal).toBe(150.29);
    expect(food.per100.carbs_g).toBe(1.12);
    expect(food.per100.salt_g).toBe(0.31);
  });

  it('kcal from kJ when no kcal is given', () => {
    const kj = pudding.replace('"calories_kcal":80,', '');
    expect(readSharedFood(kj)!.per100.kcal).toBe(73.853);
  });

  it('ignores keys it does not know', () => {
    const more = pudding.replace('"source"', '"sugars_g":4,"saturated_fat_g":1,"source"');
    expect(readSharedFood(more)).toEqual(readSharedFood(pudding));
  });

  it('is not a food without kcal, with a value not a number, or failing the checks', () => {
    const noKcal = boiledEgg.replace('"protein_g":12.58,', '');
    expect(readSharedFood(noKcal)).toBeUndefined();
    expect(readSharedFood(pudding.replace('"fat_g":1', '"fat_g":"1"'))).toBeUndefined();
    expect(readSharedFood(pudding.replace('"fat_g":1', '"fat_g":-1'))).toBeUndefined();
    expect(
      readSharedFood(pudding.replace('"basis_unit":"g"', '"basis_unit":"oz"')),
    ).toBeUndefined();
    expect(readSharedFood(pudding.replace('"basis_amount":100,', ''))).toBeUndefined();
    // More fiber than carbs with fiber; 160 g of protein in 100 g.
    expect(readSharedFood(cups.replace('"fiber_g":1', '"fiber_g":30'))).toBeUndefined();
    expect(readSharedFood(pudding.replace('"protein_g":10', '"protein_g":160'))).toBeUndefined();
    expect(readSharedFood('https://example.com/a-recipe')).toBeUndefined();
    expect(readSharedFood('[1, 2]')).toBeUndefined();
  });

  it('ignores a barcode that is not digits', () => {
    const code = pudding.replace('"4002971244403"', '4002971244403');
    expect(readSharedFood(code)!.barcode).toBeUndefined();
  });
});

describe("a shared food's draft", () => {
  it('of a new food: the name, the values per 100, the units and the barcode', () => {
    const draft = sharedDraft(readSharedFood(pudding)!, undefined, ids());
    expect(draft).toMatchObject({
      id: 'id1',
      name: 'пудинг High Protein Hazelnut Pudding (Ehrmann)',
      isMl: false,
      basis: '100',
      units: [{ id: 'id2', name: 'cup', sizeText: '200' }],
      barcodes: ['4002971244403'],
    });
    expect(draft.old).toBeUndefined();
    expect(draft.values).toMatchObject({ kcal: '80', salt_g: '0.12', fiber_g: '' });
  });

  it('of a stored food: its name, units and barcodes stay; the shared values replace its own', () => {
    const shared = { ...readSharedFood(boiledEgg)!, barcode: '123456789' };
    const draft = sharedDraft(shared, egg, ids());
    expect(draft.old).toBe(egg);
    expect(draft.name).toBe('egg');
    expect(draft.values).toMatchObject({ kcal: '150.29', protein_g: '12.58', fat_g: '10.61' });
    expect(draft.units.map((u) => [u.name, u.sizeText])).toEqual([
      ['L', '60'],
      ['large', '50'],
    ]);
    expect(draft.barcodes).toEqual(['123456789']);
  });

  it("of a stored food: a value the share doesn't give stays, unless the base changes", () => {
    const shared = readSharedFood(pudding)!;
    expect(sharedDraft(shared, bread, ids()).values.fiber_g).toBe('3');
    expect(sharedDraft({ ...shared, isMl: true }, bread, ids()).values.fiber_g).toBe('');
  });

  it('adds no unit of a name the food has', () => {
    const shared = { ...readSharedFood(pudding)!, units: [{ name: 'Slice', size: 25 }] };
    expect(sharedDraft(shared, bread, ids()).units.map((u) => u.name)).toEqual(['slice']);
  });
});
