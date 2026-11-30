import { Fragment } from 'preact';
import { NUTRIENT_UNIT, NUTRIENTS, type Nutrient } from '../config';
import { formatNutrient, formatNutrientValue } from '../core/format';
import { goalNutrients, hasGoals } from '../core/goals';
import type { Totals } from '../core/nutrition';
import type { Goals } from '../core/types';

/**
 * What a meal row shows: the nutrients that have goals and that the meal has (not 0 as shown),
 * so the row says how the meal moves the goals; kcal without goals, or when the meal has none
 * of them.
 */
export function mealNutrients(n: Totals, goals: Goals): Nutrient[] {
  const withGoals: Nutrient[] = hasGoals(goals) ? goalNutrients(goals) : ['kcal'];
  const has = (x: Nutrient) => formatNutrientValue(n[x], x) !== '0';
  const shown = NUTRIENTS.filter((x) => withGoals.includes(x) && has(x));
  return shown.length > 0 ? shown : ['kcal'];
}

/** A meal row's values in words, for screen readers: `306 kcal · 26 g protein`. */
export function mealSummary(n: Totals, goals: Goals): string {
  return mealNutrients(n, goals)
    .map((x) => formatNutrient(n[x], x))
    .join(' · ');
}

/**
 * Values as seen (a meal row, a food in the meal): each in its bar's colour, without the nutrient's word (the
 * chart above names them), so the row stays on one line: `306 kcal · 26 g · 0.2 g`.
 */
export function MealValues({ n, goals }: { n: Totals; goals: Goals }) {
  return (
    <span class="meal-totals" aria-hidden="true">
      {mealNutrients(n, goals).map((x, i) => (
        <Fragment key={x}>
          {i > 0 && ' · '}
          <span class={`meal-value nutrient-${x}`}>
            {formatNutrientValue(n[x], x)} {NUTRIENT_UNIT[x]}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
