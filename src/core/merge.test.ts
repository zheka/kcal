import { describe, expect, it } from 'vitest';
import { merge } from './merge';
import { AT, egg, ing, meal, snapshot, unit, water } from './testData';
import type { Food, Snapshot } from './types';

const theirsWith = (patch: Partial<Snapshot>): Snapshot => ({ ...snapshot(), ...patch });
const others = snapshot().foods.filter((f) => f.id !== egg.id);

describe('merge', () => {
  it('takes a field that only theirs changed, and keeps a field that mine changed', () => {
    const mine: Food = { ...egg, name: 'egg (raw)' };
    const theirs: Food = { ...egg, barcodes: ['123'] };
    const merged = merge({ foods: [egg] }, { foods: [mine] }, theirsWith({ foods: [theirs] }));
    expect(merged).toEqual({ foods: [{ ...egg, name: 'egg (raw)', barcodes: ['123'] }] });
  });

  it('keeps mine if both changed a field', () => {
    const merged = merge(
      { foods: [egg] },
      { foods: [{ ...egg, name: 'mine' }] },
      theirsWith({ foods: [{ ...egg, name: 'theirs' }] }),
    );
    expect(merged.foods?.[0]?.name).toBe('mine');
  });

  it('merges an object field by field: nutrients of the label, goals', () => {
    const mine: Food = {
      ...egg,
      label: { ...egg.label, per_100: { ...egg.label.per_100, kcal: 150 } },
    };
    const theirs: Food = {
      ...egg,
      label: { ...egg.label, per_100: { ...egg.label.per_100, fiber_g: 0 } },
    };
    const merged = merge({ foods: [egg] }, { foods: [mine] }, theirsWith({ foods: [theirs] }));
    expect(merged.foods?.[0]?.label.per_100).toEqual({
      ...egg.label.per_100,
      kcal: 150,
      fiber_g: 0,
    });

    const old = snapshot().goals;
    const goals = merge(
      { goals: old },
      { goals: { ...old, at_least: { ...old.at_least, fiber_g: 30 } } },
      theirsWith({ goals: { ...old, at_most: { kcal: 2200, protein_g: 180 } } }),
    ).goals;
    expect(goals).toEqual({
      at_least: { protein_g: 100, fiber_g: 30 },
      at_most: { kcal: 2200, protein_g: 180 },
    });
  });

  it('removes a value that mine removed, and one that theirs removed', () => {
    const noFat = { ...egg.label.per_100 };
    delete noFat.fat_g;
    const noKcal = { ...egg.label.per_100 };
    delete noKcal.kcal;
    const merged = merge(
      { foods: [egg] },
      { foods: [{ ...egg, label: { ...egg.label, per_100: noFat } }] },
      theirsWith({ foods: [{ ...egg, label: { ...egg.label, per_100: noKcal } }] }),
    );
    expect(merged.foods?.[0]?.label.per_100).toEqual({ protein_g: 12.6 });
  });

  it('merges units by id: mine in their order, then the units only theirs has; nothing goes', () => {
    const [l] = egg.units;
    const m = unit('egg', 'M', 50);
    const s = unit('egg', 'S', 40);
    const mine: Food = { ...egg, units: [{ ...l!, name: 'large' }, m] };
    const theirs: Food = { ...egg, units: [{ ...l!, amount_in_base: 62 }, s] };
    const merged = merge({ foods: [egg] }, { foods: [mine] }, theirsWith({ foods: [theirs] }));
    expect(merged.foods?.[0]?.units).toEqual([{ ...l!, name: 'large', amount_in_base: 62 }, m, s]);
  });

  it('two windows that add the same unit give two units: the user deletes one', () => {
    const mine: Food = { ...egg, units: [...egg.units, unit('egg', 'M', 50)] };
    const theirs: Food = {
      ...egg,
      units: [...egg.units, { ...unit('egg', 'M', 50), id: 'u:other' }],
    };
    const merged = merge({ foods: [egg] }, { foods: [mine] }, theirsWith({ foods: [theirs] }));
    expect(merged.foods?.[0]?.units.map((u) => u.id)).toEqual(['u:egg:L', 'u:egg:M', 'u:other']);
  });

  it('a list without ids is one field: ingredients, barcodes', () => {
    const old = meal('m:1', AT, [ing(water, 100)]);
    const merged = merge(
      { meals: [old] },
      { meals: [{ ...old, ingredients: [ing(water, 200)] }] },
      theirsWith({ meals: [{ ...old, ingredients: [ing(water, 100), ing(egg, 1)] }] }),
    );
    expect(merged.meals?.[0]?.ingredients).toEqual([ing(water, 200)]);

    const barcodes = merge(
      { foods: [egg] },
      { foods: [{ ...egg, barcodes: ['1'] }] },
      theirsWith({ foods: [{ ...egg, barcodes: ['2'] }] }),
    ).foods?.[0]?.barcodes;
    expect(barcodes).toEqual(['1']);
  });

  it('takes a delete by theirs', () => {
    const merged = merge(
      { foods: [egg] },
      { foods: [{ ...egg, name: 'mine' }] },
      theirsWith({ foods: [...others, { ...egg, deleted_at: AT }] }),
    );
    expect(merged.foods).toEqual([{ ...egg, name: 'mine', deleted_at: AT }]);
  });

  it('keeps mine for an entity that the snapshot does not have: added, or gone', () => {
    const added = meal('m:new', AT, [ing(egg, 1)]);
    const gone = meal('m:gone', AT, []);
    const merged = merge({ meals: [gone] }, { meals: [added, gone] }, theirsWith({ meals: [] }));
    expect(merged.meals).toEqual([added, gone]);
  });

  it('gives only the entities of mine', () => {
    const merged = merge({}, { preferences: snapshot().preferences }, snapshot());
    expect(merged).toEqual({ preferences: snapshot().preferences });
  });
});
