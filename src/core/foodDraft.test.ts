import { describe, expect, it } from 'vitest';
import {
  attachBarcode,
  basisChoices,
  fillDraft,
  foodDraft,
  isEmptyDraft,
  macroHint,
  newFoodDraft,
  readDraft,
  removeUnit,
  type FoodDraft,
} from './foodDraft';
import { bread, egg, food, unit, water } from './testData';

const values = (draft: FoodDraft, typed: Partial<FoodDraft['values']>): FoodDraft => ({
  ...draft,
  values: { ...draft.values, ...typed },
});

describe('the draft of a food', () => {
  it('reads back the stored food unchanged', () => {
    const jam = {
      ...food('jam', { kcal: 250, fiber_g: 0 }, { units: [unit('jam', 'tsp', 7)] }),
      units: [unit('jam', 'tsp', 7), { ...unit('jam', 'jar', 400.0001), deleted_at: 5 }],
    };
    for (const f of [water, egg, bread, jam, { ...egg, deleted_at: 9 }]) {
      expect(readDraft(foodDraft(f), [])).toEqual({
        food: f,
        errors: new Map(),
        warnings: new Map(),
      });
    }
  });

  it('changes values typed per a unit to per 100 of the base, rounded to 3 decimals', () => {
    const draft = { ...foodDraft(egg), basis: { amount: '2', unit: 'u:egg:L' } };
    const { food } = readDraft(values(draft, { kcal: '172', protein_g: '1', fat_g: '' }), []);
    expect(food!.label.per_100).toEqual({ kcal: 143.333, protein_g: 0.833 });
    const per30 = { ...foodDraft(egg), basis: { amount: '30', unit: '' } };
    expect(readDraft(values(per30, { kcal: '45' }), []).food!.label.per_100.kcal).toBe(150);
  });

  it('needs one value at least, numbers, and an amount for the basis', () => {
    const empty = newFoodDraft('f:new', { name: 'skyr' });
    expect(readDraft(empty, []).errors).toEqual(
      new Map([['values', 'Enter at least one value (0 counts)']]),
    );
    expect(readDraft(values(empty, { kcal: '0' }), []).food!.label.per_100).toEqual({ kcal: 0 });
    const bad = { ...values(empty, { kcal: 'x', fat_g: '-1' }), basis: { amount: '0', unit: '' } };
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
    const gone = { ...live, deleted_at: 1 };
    const draft = values(newFoodDraft('f:new', { name: ' Skyr ' }), { kcal: '63' });
    expect(readDraft(draft, [gone]).warnings).toEqual(new Map());
    const check = readDraft(draft, [live]);
    expect(check.warnings).toEqual(new Map([['name', 'Another food has this name']]));
    expect(check.food!.name).toBe('Skyr');
    expect(readDraft({ ...draft, name: ' ' }, []).warnings.get('name')).toBe('The name is empty');
    // its own stored name does not repeat
    expect(readDraft(foodDraft(egg), [egg]).warnings).toEqual(new Map());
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

  it('needs a size more than 0; warns about an empty name, g or ml, or one that repeats', () => {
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
        ['unit.u:', 'No name: it shows as the food’s name'],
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
    const draft = added({ ...foodDraft(egg), basis: { amount: '1', unit: 'u:egg:L' } }, 'M', '50');
    const once = removeUnit(draft, 'u:egg:L', 7);
    expect(once.units).toEqual([
      { id: 'u:egg:L', name: 'L', sizeText: '60', deleted_at: 7 },
      { id: 'u:M', name: 'M', sizeText: '50' },
    ]);
    expect(once.basis).toEqual({ amount: '100', unit: '' });
    expect(removeUnit(once, 'u:M', 8).units).toEqual(once.units.slice(0, 1));
    expect(readDraft(values(once, { kcal: '1' }), []).food!.units[0]).toEqual({
      ...unit('egg', 'L', 60),
      deleted_at: 7,
    });
  });

  it('offers the base and each live unit with a size as the basis', () => {
    const draft = added(added(removeUnit(foodDraft(bread), 'u:bread:slice', 1), '', '40'), 'x', '');
    expect(basisChoices(draft)).toEqual([
      { key: '', label: 'g', size: 1 },
      { key: 'u:', label: 'bread', size: 40 },
    ]);
  });
});

describe('a fill from a barcode', () => {
  it('replaces the name, the base and each value; keeps units and barcodes', () => {
    const draft = attachBarcode(
      { ...foodDraft(bread), basis: { amount: '1', unit: 'u:bread:slice' } },
      '1',
    );
    const filled = fillDraft(draft, { name: 'Milk', isMl: true, per100: { kcal: 47, fat_g: 1.5 } });
    expect(filled).toEqual({
      ...draft,
      name: 'Milk',
      isMl: true,
      values: { kcal: '47', protein_g: '', fat_g: '1.5', carbs_g: '', fiber_g: '', water_ml: '' },
      basis: { amount: '100', unit: '' },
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

it('hints at a typo when the kcal and the macros disagree', () => {
  const draft = newFoodDraft('f:new');
  expect(
    macroHint(values(draft, { kcal: '400', protein_g: '10', fat_g: '10', carbs_g: '60' })),
  ).toBe('');
  expect(
    macroHint(values(draft, { kcal: '40', protein_g: '10', fat_g: '10', carbs_g: '60' })),
  ).toBe('The macros give about 370 kcal: check for a typo.');
});
