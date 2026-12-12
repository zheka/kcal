import { describe, expect, it } from 'vitest';
import {
  foodsByName,
  foodsByRecency,
  foodsWithBarcode,
  matchFoods,
  pickIngredient,
  scanMatch,
} from './foods';
import { buildFoodTable } from './nutrition';
import { AT, bread, egg, food, ing, meal, unit, water } from './testData';

const honey = food('honey', { kcal: 304 }, { units: [unit('honey', 'tsp', 7)] });
const oats = food('oats with honey', { kcal: 114 }, { units: [unit('oats', 'bowl', 320)] });
const granola = {
  ...food('granola', { kcal: 450 }, { barcodes: ['4006040007017'] }),
  deleted_at: AT,
};
const jam = food(
  'jam',
  { kcal: 250 },
  {
    units: [{ ...unit('jam', 'jar', 400), deleted_at: AT }, unit('jam', 'tsp', 7)],
  },
);
const table = buildFoodTable([water, egg, bread, honey, oats, granola, jam]);
const entry = (id: string) => table.get(id)!;
const meals = [
  meal('m1', '2026-11-20T09:00:00.000+01:00', [ing(egg, 3, 'u:egg:L'), ing(water, 330)]),
  meal('m2', '2026-11-20T08:00:00.000+01:00', [
    ing(egg, 2, 'u:egg:L'),
    ing(honey, 2, 'u:honey:tsp'),
    ing(jam, 1, 'u:jam:jar'),
  ]),
  {
    ...meal('m3', '2026-11-20T10:00:00.000+01:00', [ing(egg, 9, 'u:egg:L'), ing(bread, 1)]),
    deleted_at: AT,
  },
];
const names = (foods: { label: string }[]) => foods.map((f) => f.label);

describe('picking a food', () => {
  it('repeats the most recent use in a live meal', () => {
    expect(pickIngredient(meals, entry(egg.id))).toEqual(ing(egg, 3, 'u:egg:L'));
    expect(pickIngredient(meals, entry(water.id))).toEqual(ing(water, 330));
  });

  it('defaults to 1 of the first live unit, else 100 of the base', () => {
    expect(pickIngredient([], entry(egg.id))).toEqual(ing(egg, 1, 'u:egg:L'));
    expect(pickIngredient([], entry(water.id))).toEqual(ing(water, 100));
    // the last use was in a deleted unit: not again
    expect(pickIngredient(meals, entry(jam.id))).toEqual(ing(jam, 1, 'u:jam:tsp'));
  });

  it('offers recent foods first, then the rest by name; deleted foods last', () => {
    expect(names(foodsByRecency(meals, table))).toEqual([
      'egg',
      'water',
      'honey',
      'jam',
      'bread',
      'oats with honey',
      '(deleted) granola',
    ]);
  });

  it('matches typed text: starting with it first, then containing it, deleted last', () => {
    const foods = foodsByRecency(meals, table);
    expect(names(matchFoods(foods, 'HON'))).toEqual(['honey', 'oats with honey']);
    expect(names(matchFoods(foods, 'a'))).toEqual([
      'water',
      'jam',
      'bread',
      'oats with honey',
      '(deleted) granola',
    ]);
  });

  it('lists the library by name, deleted foods last', () => {
    expect(names(foodsByName(table))).toEqual([
      'bread',
      'egg',
      'honey',
      'jam',
      'oats with honey',
      'water',
      '(deleted) granola',
    ]);
  });
});

describe('barcodes', () => {
  it('find each food that has one, live first', () => {
    expect(names(foodsWithBarcode(table, '4006040007017'))).toEqual(['bread', '(deleted) granola']);
    expect(foodsWithBarcode(table, '1')).toEqual([]);
  });

  it('give what a scan does: a new food, the one live food, or a choice', () => {
    expect(scanMatch(table, '1')).toEqual({ kind: 'none' });
    const one = buildFoodTable([bread]);
    expect(scanMatch(one, '4006040007017')).toEqual({ kind: 'one', food: one.get(bread.id) });
    const deletedOnly = buildFoodTable([granola]);
    expect(scanMatch(deletedOnly, '4006040007017').kind).toBe('choose');
    const both = scanMatch(table, '4006040007017');
    expect(both.kind === 'choose' && names(both.foods)).toEqual(['bread', '(deleted) granola']);
  });
});
