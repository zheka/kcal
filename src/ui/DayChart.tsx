import { NUTRIENT_LABEL, NUTRIENT_UNIT, NUTRIENTS, type Nutrient } from '../config';
import { formatNumber, formatNutrientValue } from '../core/format';
import { goalLabel, goalOf } from '../core/goals';
import { macroSplit } from '../core/meals';
import { addTotals, type Totals } from '../core/nutrition';
import type { Goals } from '../core/types';

interface Props {
  goals: Goals;
  /** Eaten that day, apart from the meal being composed. */
  taken: Totals;
  /** The meal being composed, if any. */
  meal?: Totals | undefined;
}

/**
 * The day, one bar per nutrient, filled from the bottom with what was taken (faded), then the
 * meal being composed (bright); a line at the minimum and one at the maximum, if given
 * (docs/ui-0.3.md, Goals in the chart). Bars of the same unit share one scale, so equal
 * amounts are equally high: 10 g of protein and 10 g of fat; fiber and salt have scales of their own. The macro split is listed below.
 */
export function DayChart({ goals, taken, meal }: Props) {
  const total = meal ? addTotals(taken, meal) : taken;
  const split = macroSplit(total);
  const scales = chartScales(goals, total);

  return (
    // Taken is faded only next to a meal being composed; on its own, the day is shown bright.
    <section class={meal ? 'chart composing' : 'chart'} aria-label="Day chart">
      <div class="bars">
        {NUTRIENTS.map((n, i) => (
          <Bar
            key={n}
            nutrient={n}
            goals={goals}
            taken={taken[n]}
            meal={meal?.[n]}
            scale={scales.get(scaleOf(n)) ?? 0}
            // A gap where the scale changes.
            newScale={i > 0 && scaleOf(n) !== scaleOf(NUTRIENTS[i - 1]!)}
          />
        ))}
      </div>
      {split && (
        <p class="chart-line">
          P {formatNumber(split.protein, 0)}% · F {formatNumber(split.fat, 0)}% · C{' '}
          {formatNumber(split.carbs, 0)}% of energy
        </p>
      )}
    </section>
  );
}

/**
 * The scale a nutrient's bar shares: its unit's, but fiber and salt have their own. A day's
 * fiber is tens of grams and its salt a few; on the scale of 150 g of protein their bars would
 * be nearly empty.
 */
export function scaleOf(n: Nutrient): string {
  if (n === 'fiber_g') return 'fiber';
  if (n === 'salt_g') return 'salt';
  return NUTRIENT_UNIT[n];
}

/**
 * The least full height of a scale: fiber's bar shows 60 g and salt's 20 g until a goal or the
 * day goes higher, so a usual day fills part of the bar, not all.
 */
const LEAST_SCALE: Readonly<Record<string, number>> = { fiber: 60, salt: 20 };

/**
 * The full height of the bars of each scale: the largest goal or total among its nutrients, at
 * least its least height.
 */
export function chartScales(goals: Goals, total: Totals): Map<string, number> {
  const scales = new Map<string, number>(Object.entries(LEAST_SCALE));
  for (const n of NUTRIENTS) {
    const scale = scaleOf(n);
    const { min, max } = goalOf(goals, n);
    const highest = Math.max(min ?? 0, max ?? 0, total[n]);
    scales.set(scale, Math.max(scales.get(scale) ?? 0, highest));
  }
  return scales;
}

function Bar({
  nutrient,
  goals,
  taken,
  meal,
  scale,
  newScale,
}: {
  nutrient: Nutrient;
  goals: Goals;
  taken: number;
  meal: number | undefined;
  /** The amount at the full height of the bar. */
  scale: number;
  newScale: boolean;
}) {
  const { min, max } = goalOf(goals, nutrient);
  const lines = [min, max].filter((v) => v !== undefined);
  const mealValue = meal ?? 0;
  const pct = (v: number) => (scale > 0 ? `${(100 * v) / scale}%` : '0%');
  const unit = nutrient === 'kcal' ? '' : ` ${NUTRIENT_UNIT[nutrient]}`;
  const value = (v: number) => formatNutrientValue(v, nutrient);
  const goal = goalLabel(goals, nutrient);
  const label =
    `${NUTRIENT_LABEL[nutrient]}: ${value(taken)}${unit} taken` +
    (meal === undefined ? '' : `, ${value(mealValue)}${unit} this meal`) +
    (lines.length === 0 ? ', no goal' : `, goal ${goal}`);
  const classes = [
    'bar-column',
    `nutrient-${nutrient}`,
    lines.length === 0 ? 'no-goal' : '',
    newScale ? 'new-scale' : '',
  ];

  return (
    <div class={classes.join(' ')}>
      <span class="bar-label">{NUTRIENT_LABEL[nutrient]}</span>
      <div class="bar-track" role="img" aria-label={label}>
        <div class="bar-taken" style={{ height: pct(taken) }} />
        <div class="bar-meal" style={{ bottom: pct(taken), height: pct(mealValue) }} />
        {lines.map((v, i) => (
          <div key={i} class="bar-goal" style={{ bottom: pct(v) }} />
        ))}
      </div>
      <span class={['bar-numbers', takenState(taken, nutrient, min, max)].join(' ')}>
        {value(taken)}
      </span>
      {meal !== undefined && <span class="bar-meal-value">+ {value(mealValue)}</span>}
      <span class="bar-goal-text">{goal}</span>
    </div>
  );
}

/**
 * How the taken number stands against the goal, as shown (both rounded as on screen): `over`
 * above the maximum (red; above the minimum too, then), `met` above the minimum (green), else
 * nothing.
 */
export function takenState(
  taken: number,
  n: Nutrient,
  min: number | undefined,
  max: number | undefined,
): '' | 'over' | 'met' {
  const shown = (v: number) => Number(formatNutrientValue(v, n));
  if (max !== undefined && shown(taken) > shown(max)) return 'over';
  if (min !== undefined && shown(taken) > shown(min)) return 'met';
  return '';
}
