import { describe, expect, it } from 'vitest';
import { agree, checkValues, kcalFromMacros } from './checks';

describe('the checks of a food', () => {
  it('computes kcal from the macros, fiber 2 a gram and 0 if not given', () => {
    expect(kcalFromMacros({ protein_g: 10, fat_g: 1, carbs_g: 6 })).toBe(73);
    expect(kcalFromMacros({ protein_g: 10, fat_g: 1, carbs_g: 6, fiber_g: 2 })).toBe(77);
    expect(kcalFromMacros({ protein_g: 10, carbs_g: 6 })).toBeUndefined();
    expect(kcalFromMacros({ protein_g: 0, fat_g: 0, carbs_g: 0, alcohol_g: 10 })).toBe(70);
  });

  it('agrees within the larger of a share of the larger number and a floor', () => {
    expect(agree(100, 110, 0.1, 0)).toBe(true);
    expect(agree(100, 112, 0.1, 0)).toBe(false);
    expect(agree(20, 35, 0.1, 15)).toBe(true);
    expect(agree(20, 36, 0.1, 15)).toBe(false);
  });

  it('passes a label that is a little off, as real labels are', () => {
    // Ehrmann High Protein Hazelnut Pudding: 80 kcal printed, 73 from its macros.
    expect(
      checkValues({ kcal: 80, protein_g: 10, fat_g: 1, carbs_g: 6, salt_g: 0.12 }, false),
    ).toEqual([]);
  });

  it('fails no kcal and too much mass; warns about kcal against the macros and about salt', () => {
    expect(checkValues({ protein_g: 10 }, false)).toEqual([{ kind: 'no-kcal', level: 'error' }]);
    expect(checkValues({ kcal: 50, salt_g: 120 }, false).map((c) => c.kind)).toEqual([
      'mass',
      'salt',
    ]);
    expect(checkValues({ kcal: 50, salt_g: 120 }, true).map((c) => c.kind)).toEqual(['salt']);
    expect(checkValues({ kcal: 43, protein_g: 0.5, fat_g: 0, carbs_g: 3.6 }, true)).toEqual([
      { kind: 'kcal-vs-macros', level: 'warning', kcal: 43, fromMacros: 16.4 },
    ]);
    // With its alcohol, the lager agrees; alcohol weighs in the mass.
    const lager = { kcal: 43, protein_g: 0.5, fat_g: 0, carbs_g: 3.6, alcohol_g: 3.945 };
    expect(checkValues(lager, true)).toEqual([]);
    expect(checkValues({ kcal: 50, fat_g: 60, alcohol_g: 60 }, false).map((c) => c.kind)).toEqual([
      'mass',
    ]);
    expect(checkValues({ kcal: 50, alcohol_g: 80 }, true)).toMatchObject([{ kind: 'alcohol' }]);
  });
});
