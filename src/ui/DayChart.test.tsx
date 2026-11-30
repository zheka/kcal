import { cleanup, render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { totalsOf } from '../core/nutrition';
import type { Goals } from '../core/types';
import { chartScales, DayChart, takenState } from './DayChart';

/** Height of each bar's "taken" part, by nutrient. */
function takenHeights(container: Element): Record<string, string> {
  const heights: Record<string, string> = {};
  for (const column of container.querySelectorAll<HTMLElement>('.bar-column')) {
    const nutrient = [...column.classList].find((c) => c.startsWith('nutrient-'))!.slice(9);
    heights[nutrient] = column.querySelector<HTMLElement>('.bar-taken')!.style.height;
  }
  return heights;
}

const goals: Goals = {
  at_least: { protein_g: 120, water_ml: 1500 },
  at_most: { kcal: 2000, water_ml: 2000 },
};
const none: Goals = { at_least: {}, at_most: {} };

afterEach(cleanup);

describe('the day chart', () => {
  it('shares one scale among nutrients of the same unit; water, kcal, fiber and salt have their own', () => {
    const total = totalsOf({
      carbs_g: 160,
      fat_g: 40,
      kcal: 1500,
      protein_g: 100,
      salt_g: 4,
      water_ml: 900,
    });
    const scales = chartScales({ ...goals, at_most: { ...goals.at_most, salt_g: 5 } }, total);
    // salt (a few g) is not on the scale of the macros: 20 g, unless a goal or the day is higher
    expect(scales.get('salt')).toBe(20);
    expect(chartScales(goals, totalsOf({ salt_g: 25 })).get('salt')).toBe(25);
    // fiber: 60 g, unless a goal or the day is higher
    expect(scales.get('fiber')).toBe(60);
    expect(chartScales({ ...goals, at_least: { fiber_g: 70 } }, total).get('fiber')).toBe(70);
    expect(scales.get('kcal')).toBe(2000);
    // carbs (160 g, no goal) is above the protein goal (120 g)
    expect(scales.get('g')).toBe(160);
    // the maximum, not the minimum
    expect(scales.get('ml')).toBe(2000);
  });

  it('draws equal amounts of the same unit equally high', () => {
    const { container } = render(
      <DayChart
        goals={goals}
        taken={totalsOf({
          carbs_g: 60,
          fat_g: 30,
          kcal: 500,
          protein_g: 30,
          fiber_g: 15,
          salt_g: 2,
          water_ml: 500,
        })}
      />,
    );
    expect(takenHeights(container)).toEqual({
      kcal: '25%',
      protein_g: '25%',
      fat_g: '25%',
      carbs_g: '50%',
      fiber_g: '25%',
      salt_g: '10%',
      water_ml: '25%',
    });
  });

  it('draws a line at the minimum and one at the maximum, and labels them', () => {
    const { container } = render(<DayChart goals={goals} taken={totalsOf({})} />);
    const column = (n: string) => container.querySelector(`.nutrient-${n}`)!;
    expect(column('water_ml').querySelectorAll('.bar-goal')).toHaveLength(2);
    expect(column('protein_g').querySelectorAll('.bar-goal')).toHaveLength(1);
    expect(column('fat_g').querySelectorAll('.bar-goal')).toHaveLength(0);
    const labels = [...container.querySelectorAll('.bar-goal-text')].map((e) => e.textContent);
    // no text for a nutrient without a goal: its bar has no line
    // two lines per bar: the maximum, then the minimum; empty for a bound not set
    expect(labels).toEqual([
      ...['≤ 2000', ''],
      ...['', '≥ 120'],
      ...['', ''],
      ...['', ''],
      ...['', ''],
      ...['', ''],
      ...['≤ 2000', '≥ 1500'],
    ]);
  });

  it('keeps an empty day flat', () => {
    const { container } = render(<DayChart goals={none} taken={totalsOf({})} />);
    expect(Object.values(takenHeights(container))).toEqual(Array(7).fill('0%'));
  });

  it('shows the taken number red above the maximum, green above the minimum, as rounded', () => {
    expect(takenState(2100, 'kcal', undefined, 2000)).toBe('over');
    expect(takenState(2000.4, 'kcal', undefined, 2000)).toBe('');
    expect(takenState(151, 'protein_g', 150, undefined)).toBe('met');
    expect(takenState(150, 'protein_g', 150, undefined)).toBe('');
    expect(takenState(150.4, 'protein_g', 150, undefined)).toBe('');
    expect(takenState(1800, 'water_ml', 1500, 2000)).toBe('met');
    expect(takenState(2001, 'water_ml', 1500, 2000)).toBe('over');
    expect(takenState(10, 'fat_g', undefined, undefined)).toBe('');
  });
});
