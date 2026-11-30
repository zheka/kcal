import { describe, expect, it } from 'vitest';
import { goalLines, goalNutrients, goalOf, hasGoals } from './goals';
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
    expect(goalLines(goals, 'protein_g')).toEqual({ atMost: '', atLeast: '≥ 120' });
    expect(goalLines(goals, 'kcal')).toEqual({ atMost: '≤ 2000', atLeast: '' });
    expect(goalLines(goals, 'water_ml')).toEqual({ atMost: '≤ 2500', atLeast: '≥ 1500' });
    expect(goalLines(goals, 'fat_g')).toEqual({ atMost: '', atLeast: '' });
    expect(goalLines({ at_least: {}, at_most: { fat_g: 0 } }, 'fat_g').atMost).toBe('≤ 0');
  });
});
