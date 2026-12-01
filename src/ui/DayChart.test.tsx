import { cleanup, render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { NUTRIENTS } from '../config';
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
  it('shares one scale among nutrients of the same unit; water, kcal, fiber, salt and alcohol have their own', () => {
    const total = totalsOf({
      carbs_g: 160,
      fat_g: 40,
      kcal: 1500,
      protein_g: 100,
      salt_g: 4,
      water_ml: 900,
    });
    const scales = chartScales({ ...goals, at_most: { ...goals.at_most, salt_g: 5 } }, total);
    // the least height: salt 20 g, above its goal × 1.15 and the day; more if the day is
    expect(scales.get('salt')).toBe(20);
    expect(chartScales(goals, totalsOf({ salt_g: 25 })).get('salt')).toBe(25);
    // alcohol: 50 g, or the day
    expect(scales.get('alcohol')).toBe(50);
    expect(chartScales(goals, totalsOf({ alcohol_g: 80 })).get('alcohol')).toBe(80);
    // fiber: 50 g, or its goal × 1.15
    expect(scales.get('fiber')).toBe(50);
    expect(chartScales({ ...goals, at_least: { fiber_g: 70 } }, total).get('fiber')).toBeCloseTo(
      80.5,
    );
    // the goal × 1.15 (2300), above the day and the least height
    expect(scales.get('kcal')).toBeCloseTo(2300);
    // carbs (160 g, no goal) is above the protein goal × 1.15 (138 g)
    expect(scales.get('g')).toBe(160);
    // the maximum, not the minimum
    expect(scales.get('ml')).toBeCloseTo(2300);
  });

  it('draws equal amounts of the same unit equally high; without goals, on the least heights', () => {
    const { container } = render(
      <DayChart
        goals={none}
        taken={totalsOf({
          carbs_g: 60,
          fat_g: 30,
          kcal: 500,
          protein_g: 30,
          fiber_g: 15,
          salt_g: 2,
          water_ml: 500,
          alcohol_g: 20,
        })}
      />,
    );
    expect(takenHeights(container)).toEqual({
      kcal: '25%',
      protein_g: '30%',
      fat_g: '30%',
      carbs_g: '60%',
      fiber_g: '30%',
      salt_g: '10%',
      water_ml: '25%',
      alcohol_g: '40%',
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
    // one line per bar, empty without a goal
    expect(labels).toEqual(['≤ 2000', '≥ 120', '', '', '', '', '1500–2000', '']);
  });

  it('hides the bars of hidden nutrients; the shown bars alone size the scales', () => {
    const taken = totalsOf({ protein_g: 30, carbs_g: 200, fat_g: 10 });
    const { container } = render(
      <DayChart goals={goals} taken={taken} hidden={['carbs_g', 'alcohol_g']} />,
    );
    const heights = takenHeights(container);
    expect(Object.keys(heights)).toEqual([
      'kcal',
      'protein_g',
      'fat_g',
      'fiber_g',
      'salt_g',
      'water_ml',
    ]);
    // without carbs (200 g), the g scale is the protein goal × 1.15 = 138 g
    expect(chartScales(goals, taken, ['protein_g', 'fat_g']).get('g')).toBeCloseTo(138);
    expect(parseFloat(heights.protein_g!)).toBeCloseTo((100 * 30) / 138);
    // the gap marks a change of scale between the shown bars: fat, then fiber
    const gaps = [...container.querySelectorAll('.bar-column.new-scale')].map((c) =>
      [...c.classList].find((x) => x.startsWith('nutrient-'))!,
    );
    expect(gaps).toEqual([
      'nutrient-protein_g',
      'nutrient-fiber_g',
      'nutrient-salt_g',
      'nutrient-water_ml',
    ]);
  });

  it('shows no chart with every bar hidden, not even the meal', () => {
    const { container } = render(
      <DayChart
        goals={goals}
        taken={totalsOf({ kcal: 100 })}
        meal={totalsOf({ kcal: 50 })}
        hidden={NUTRIENTS}
      />,
    );
    expect(container.querySelector('.chart')).toBeNull();
  });

  it('keeps an empty day flat', () => {
    const { container } = render(<DayChart goals={none} taken={totalsOf({})} />);
    expect(Object.values(takenHeights(container))).toEqual(Array(8).fill('0%'));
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
