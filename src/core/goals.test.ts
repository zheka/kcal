import { describe, expect, it } from 'vitest';
import { goalLabel, goalNutrients, goalOf, hasGoals } from './goals';
import type { Goals } from './types';

const goals: Goals = {
  at_least: { protein_g: 120, fiber_g: 30, water_ml: 1500 },
  at_most: { kcal: 2000, water_ml: 2500 },
};

describe('goals', () => {
  it('give a minimum, a maximum, or both for a nutrient', () => {
    expect(goalOf(goals, 'water_ml')).toEqual({ min: 1500, max: 2500 });
    expect(goalOf(goals, 'fat_g')).toEqual({ min: undefined, max: undefined });
  });

  it('list the nutrients that have one, in display order', () => {
    expect(goalNutrients(goals)).toEqual(['kcal', 'protein_g', 'fiber_g', 'water_ml']);
    expect(hasGoals(goals)).toBe(true);
    expect(hasGoals({ at_least: {}, at_most: {} })).toBe(false);
  });

  it('show their numbers in the label, kcal without a unit', () => {
    expect(goalLabel(goals, 'protein_g')).toBe('≥ 120 g');
    expect(goalLabel(goals, 'kcal')).toBe('≤ 2000');
    expect(goalLabel(goals, 'water_ml')).toBe('1500–2500 ml');
    expect(goalLabel(goals, 'fat_g')).toBe('no goal');
    // 0 is a goal too
    expect(goalLabel({ at_least: {}, at_most: { fat_g: 0 } }, 'fat_g')).toBe('≤ 0 g');
  });
});
