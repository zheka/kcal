import { describe, expect, it } from 'vitest';
import {
  attachBarcode,
  fillDraft,
  foodDraft,
  isEmptyDraft,
  newFoodDraft,
  readDraft,
  removeUnit,
  type FoodDraft,
} from './foodDraft';
import { AT, bread, egg, food, unit, water } from './testData';

const values = (draft: FoodDraft, typed: Partial<FoodDraft['values']>): FoodDraft => ({
  ...draft,
  values: { ...draft.values, ...typed },
});

describe('the draft of a food', () => {
  it('reads back the stored food unchanged', () => {
    const jam = {
      ...food('jam', { kcal: 250, fiber_g: 0 }, { units: [unit('jam', 'tsp', 7)] }),
      units: [unit('jam', 'tsp', 7), { ...unit('jam', 'jar', 400.0001), deleted_at: AT }],
    };
    for (const f of [water, egg, bread, jam, { ...egg, deleted_at: AT }]) {
      expect(readDraft(foodDraft(f), [])).toEqual({
        food: f,
        errors: new Map(),
        warnings: new Map(),
      });
    }
  });

  it('changes values typed per another amount of the base to per 100, rounded to 3 decimals', () => {
    const draft = { ...foodDraft(egg), basis: '120' };
    const { food } = readDraft(values(draft, { kcal: '172', protein_g: '1', fat_g: '' }), []);
    expect(food!.label.per_100).toEqual({ kcal: 143.333, protein_g: 0.833 });
    const per30 = { ...foodDraft(egg), basis: '30' };
    expect(readDraft(values(per30, { kcal: '45' }), []).food!.label.per_100.kcal).toBe(150);
  });

  it('needs the kcal, numbers, and an amount for the basis', () => {
    const empty = newFoodDraft('f:new', { name: 'skyr' });
    expect(readDraft(empty, []).errors).toEqual(
      new Map([['value.kcal', 'Enter the kcal (0 counts)']]),
    );
    expect(readDraft(values(empty, { protein_g: '10' }), []).errors).toEqual(
      new Map([['value.kcal', 'Enter the kcal (0 counts)']]),
    );
    expect(readDraft(values(empty, { kcal: '0' }), []).food!.label.per_100).toEqual({ kcal: 0 });
    const bad = { ...values(empty, { kcal: 'x', fat_g: '-1' }), basis: '0' };
    expect(readDraft(bad, []).errors).toEqual(
      new Map([
        ['value.kcal', 'Not a number'],
        ['value.fat_g', 'Not a number'],
        ['basis', 'Check the amount'],
      ]),
    );
  });

  it('warns about an empty name or one that another live food has; saves all the same', () => {
    const live = { ...food('skyr', { kcal: 1 }), id: 'f:old' };
    const gone = { ...live, deleted_at: AT };
    const draft = values(newFoodDraft('f:new', { name: ' Skyr ' }), { kcal: '63' });
    expect(readDraft(draft, [gone]).warnings).toEqual(new Map());
    const check = readDraft(draft, [live]);
    expect(check.warnings).toEqual(new Map([['name', 'Another food has this name']]));
    expect(check.food!.name).toBe('Skyr');
    expect(readDraft({ ...draft, name: ' ' }, []).warnings.get('name')).toBe('The name is empty');
    // its own stored name does not repeat
    expect(readDraft(foodDraft(egg), [egg]).warnings).toEqual(new Map());
  });

  it('takes alcohol in % vol for a food of ml, the same per any amount; in g for a food of g', () => {
    const beer = { ...newFoodDraft('f:beer', { name: 'beer' }), isMl: true, basis: '500' };
    const typed = readDraft(values(beer, { kcal: '215', alcohol_g: '5' }), []).food!;
    expect(typed.label.per_100).toEqual({ kcal: 43, alcohol_g: 3.945 });
    expect(foodDraft(typed).values.alcohol_g).toBe('5');
    const cake = { ...newFoodDraft('f:cake', { name: 'rum cake' }), basis: '50' };
    const inG = readDraft(values(cake, { kcal: '200', alcohol_g: '1' }), []).food!;
    expect(inG.label.per_100).toEqual({ kcal: 400, alcohol_g: 2 });
    expect(foodDraft(inG).values.alcohol_g).toBe('2');
  });

  it('reads back any stored grams of alcohol unchanged through % vol', () => {
    for (let g = 0; g <= 78.9; g = Math.round((g + 0.137) * 1000) / 1000) {
      const f = food('drink', { kcal: 1, alcohol_g: g }, { is_base_in_ml: true });
      expect(readDraft(foodDraft(f), []).food!.label.per_100.alcohol_g).toBe(g);
    }
  });

  it('keeps g or ml as typed: the switch changes no number', () => {
    const { food } = readDraft({ ...foodDraft(egg), isMl: true }, []);
    expect(food!.label).toEqual({ is_base_in_ml: true, per_100: egg.label.per_100 });
    expect(food!.units).toEqual(egg.units);
  });
});

describe('units in the draft', () => {
  const added = (draft: FoodDraft, name: string, sizeText: string): FoodDraft => ({
    ...draft,
    units: [...draft.units, { id: `u:${name}`, name, sizeText }],
  });

  it('needs a size more than 0; warns about g or ml, or a name that repeats; an empty name is normal', () => {
    let draft = added(foodDraft(egg), 'M', '0');
    draft = added(draft, 'l', '70');
    draft = added(draft, '', '50');
    draft = added(draft, 'G', '1');
    draft = added(draft, ' ml ', '1');
    const check = readDraft(draft, []);
    expect(check.food).toBeUndefined();
    expect(check.errors).toEqual(new Map([['unit.u:M', 'Add the size in g: more than 0']]));
    expect(check.warnings).toEqual(
      new Map([
        ['unit.u:l', 'Another unit has this name'],
        ['unit.u:G', 'g and ml are the base units: use another name'],
        ['unit.u: ml ', 'g and ml are the base units: use another name'],
      ]),
    );
    const m = { ...draft.units[1]!, sizeText: '50,5' };
    const fixed = readDraft({ ...draft, units: [draft.units[0]!, m] }, []);
    expect(fixed.food!.units).toEqual([
      unit('egg', 'L', 60),
      { id: 'u:M', name: 'M', amount_in_base: 50.5 },
    ]);
  });

  it('× deletes a stored unit, and removes one that the draft added', () => {
    const draft = added(foodDraft(egg), 'M', '50');
    const once = removeUnit(draft, 'u:egg:L', AT);
    expect(once.units).toEqual([
      { id: 'u:egg:L', name: 'L', sizeText: '60', deleted_at: AT },
      { id: 'u:M', name: 'M', sizeText: '50' },
    ]);
    expect(removeUnit(once, 'u:M', AT).units).toEqual(once.units.slice(0, 1));
    expect(readDraft(values(once, { kcal: '1' }), []).food!.units[0]).toEqual({
      ...unit('egg', 'L', 60),
      deleted_at: AT,
    });
  });
});

describe('a fill from a barcode', () => {
  it('replaces the name, the base and each value; keeps units and barcodes', () => {
    const draft = attachBarcode({ ...foodDraft(bread), basis: '30' }, '1');
    const filled = fillDraft(draft, { name: 'Milk', isMl: true, per100: { kcal: 47, fat_g: 1.5 } });
    expect(filled).toEqual({
      ...draft,
      name: 'Milk',
      isMl: true,
      values: {
        kcal: '47',
        protein_g: '',
        fat_g: '1.5',
        carbs_g: '',
        fiber_g: '',
        salt_g: '',
        water_ml: '',
        alcohol_g: '',
      },
      basis: '100',
    });
    expect(filled.barcodes).toEqual(['4006040007017', '1']);
    expect(attachBarcode(filled, '1')).toBe(filled);
  });

  it('fills a new food with nothing typed but its name without a question', () => {
    const draft = newFoodDraft('f:new', { name: 'skyr', scan: '1' });
    expect(draft.scan).toBe('1');
    expect(isEmptyDraft(draft)).toBe(true);
    expect(isEmptyDraft(values(draft, { kcal: '1' }))).toBe(false);
    expect(isEmptyDraft(attachBarcode(draft, '2'))).toBe(false);
    expect(isEmptyDraft(foodDraft(water))).toBe(false);
  });
});

describe('the checks of the values', () => {
  const draft = newFoodDraft('f:new', { name: 'x' });
  const read = (typed: Partial<FoodDraft['values']>, isMl = false) =>
    readDraft({ ...values(draft, typed), isMl }, []);

  it('warns when the kcal and the macros disagree by more than 10 % and 15 kcal; saves all the same', () => {
    const typo = read({ kcal: '40', protein_g: '10', fat_g: '10', carbs_g: '60' });
    expect(typo.warnings).toEqual(
      new Map([['value.kcal', 'The macros give about 370 kcal per 100 g: check for a typo']]),
    );
    expect(typo.food).toBeDefined();
    // 5 % (21 kcal) apart, 9 % (7 kcal) apart, 14 kcal (32 %) apart: all agree.
    expect(
      read({ kcal: '400', protein_g: '10', fat_g: '10', carbs_g: '62.25' }).warnings.size,
    ).toBe(0);
    expect(read({ kcal: '80', protein_g: '10', fat_g: '1', carbs_g: '6' }).warnings.size).toBe(0);
    expect(read({ kcal: '30', protein_g: '11', fat_g: '0', carbs_g: '0' }).warnings.size).toBe(0);
    // Fiber counts 2 kcal a gram.
    expect(
      read({ kcal: '220', protein_g: '10', fat_g: '0', carbs_g: '40', fiber_g: '10' }).warnings
        .size,
    ).toBe(0);
  });

  it('does not save values that weigh more than 110 g per 100 g', () => {
    const heavy = read({ kcal: '900', protein_g: '50', fat_g: '62' });
    expect(heavy.errors).toEqual(
      new Map([['values', 'The values weigh 112 g per 100 g: check for a typo']]),
    );
    expect(read({ kcal: '900', protein_g: '50', fat_g: '62' }, true).errors.size).toBe(0);
  });

  it('counts alcohol 7 kcal a gram; does not save over 100 % vol', () => {
    // Lager: 43 kcal, 0.5 g protein, 3.6 g carbs, 5 % vol (3.945 g): 44 kcal from the macros.
    const lager = { kcal: '43', protein_g: '0.5', fat_g: '0', carbs_g: '3.6', alcohol_g: '5' };
    expect(read(lager, true).warnings.size).toBe(0);
    expect(read({ kcal: '250', alcohol_g: '100' }, true).errors.size).toBe(0);
    expect(read({ kcal: '250', alcohol_g: '400' }, true).errors).toEqual(
      new Map([['value.alcohol_g', 'Over 100 % vol: check for a typo']]),
    );
  });

  it('warns about salt over 5 g per 100', () => {
    expect([...read({ kcal: '50', salt_g: '15' }).warnings.keys()]).toEqual(['value.salt_g']);
  });
});
