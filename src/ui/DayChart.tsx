import { NUTRIENT_LABEL, NUTRIENT_UNIT, NUTRIENTS, type Nutrient } from '../config';
import { formatNutrientValue } from '../core/format';
import { goalLabel, goalOf } from '../core/goals';
import { addTotals, type Totals } from '../core/nutrition';
import type { Goals } from '../core/types';

interface Props {
  goals: Goals;
  /** Eaten that day, apart from the meal being composed. */
  taken: Totals;
  /** The meal being composed, if any. */
  meal?: Totals | undefined;
  /** The nutrients whose bars are hidden (preferences); default: none. */
  hidden?: readonly Nutrient[] | undefined;
}

/**
 * The day, one bar per nutrient, filled from the bottom with what was taken (faded), then the
 * meal being composed (bright); a line at the minimum and one at the maximum, if given
 * (docs/ui-0.3.md, Goals in the chart). Bars of the same unit share one scale, so equal
 * amounts are equally high: 10 g of protein and 10 g of fat; fiber, salt and alcohol
 * have scales of their own. Hidden bars are not drawn and do not size the scales; with every
 * bar hidden, there is no chart.
 */
export function DayChart({ goals, taken, meal, hidden = [] }: Props) {
  const shown = shownNutrients(hidden);
  if (shown.length === 0) return null;
  const total = meal ? addTotals(taken, meal) : taken;
  const scales = chartScales(goals, total, shown);

  return (
    // Taken is faded only next to a meal being composed; on its own, the day is shown bright.
    <section class={meal ? 'chart composing' : 'chart'} aria-label="Day chart">
      <div class="bars">
        {shown.map((n, i) => (
          <Bar
            key={n}
            nutrient={n}
            goals={goals}
            taken={taken[n]}
            meal={meal?.[n]}
            scale={scales.get(scaleOf(n)) ?? 0}
            // A gap where the scale changes.
            newScale={i > 0 && scaleOf(n) !== scaleOf(shown[i - 1]!)}
          />
        ))}
      </div>
    </section>
  );
}

/** The nutrients whose bars show, in display order. */
export function shownNutrients(hidden: readonly Nutrient[]): Nutrient[] {
  return NUTRIENTS.filter((n) => !hidden.includes(n));
}

/**
 * The scale a nutrient's bar shares: its unit's, but fiber, salt and alcohol have their own. A
 * day's fiber is tens of grams, its salt a few, its alcohol from none to tens; on the scale of
 * 150 g of protein their bars would be nearly empty.
 */
export function scaleOf(n: Nutrient): string {
  if (n === 'fiber_g') return 'fiber';
  if (n === 'salt_g') return 'salt';
  if (n === 'alcohol_g') return 'alcohol';
  return NUTRIENT_UNIT[n];
}

/**
 * The least full height of each nutrient's bar, without a goal: a usual day fills part of it.
 */
const LEAST_HEIGHT: Readonly<Record<Nutrient, number>> = {
  kcal: 2000,
  protein_g: 100,
  fat_g: 100,
  carbs_g: 100,
  fiber_g: 50,
  salt_g: 20,
  water_ml: 2000,
  // About two 0.5 l beers.
  alcohol_g: 50,
};

/** Room above the largest goal, so its line stands clear of the bar's top. */
const GOAL_ROOM = 1.15;

/**
 * The full height of the bars of each scale: the largest, among its shown nutrients, of the
 * day's total, the largest goal × 1.15 and the least height. A day above it grows the bar to
 * fit.
 */
export function chartScales(
  goals: Goals,
  total: Totals,
  shown: readonly Nutrient[] = NUTRIENTS,
): Map<string, number> {
  const scales = new Map<string, number>();
  for (const n of shown) {
    const scale = scaleOf(n);
    const { min, max } = goalOf(goals, n);
    const highest = Math.max(total[n], GOAL_ROOM * Math.max(min ?? 0, max ?? 0), LEAST_HEIGHT[n]);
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
    (goal ? `, goal ${goal}${unit}` : ', no goal') +
    (meal === undefined ? '' : `, ${value(mealValue)}${unit} this meal`);
  const classes = [
    'bar-column',
    `nutrient-${nutrient}`,
    lines.length === 0 ? 'no-goal' : '',
    newScale ? 'new-scale' : '',
  ];

  return (
    <div class={classes.join(' ')}>
      <span class="bar-label">{NUTRIENT_LABEL[nutrient]}</span>
      {/* The goal under the name, above the bar: taken and this meal stay together below it. */}
      <span class="bar-goal-text">{goal}</span>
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
      {/* Read top to bottom: taken, and what this meal adds; one line each. */}
      {meal !== undefined && <span class="bar-meal-value">+ {value(mealValue)}</span>}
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
