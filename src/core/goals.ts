import { NUTRIENTS, type Nutrient } from '../config';
import { formatNutrientValue } from './format';
import type { Goals } from './types';

/**
 * The goals: one record for every day (docs/storage.md). A nutrient can have a minimum
 * (`at_least`), a maximum (`at_most`), both (a range), or neither.
 */

export interface GoalRange {
  min?: number | undefined;
  max?: number | undefined;
}

export function goalOf(goals: Goals, n: Nutrient): GoalRange {
  return { min: goals.at_least[n], max: goals.at_most[n] };
}

/** The nutrients that have a minimum or a maximum, in display order. */
export function goalNutrients(goals: Goals): Nutrient[] {
  return NUTRIENTS.filter((n) => goals.at_least[n] !== undefined || goals.at_most[n] !== undefined);
}

export function hasGoals(goals: Goals): boolean {
  return goalNutrients(goals).length > 0;
}

/**
 * A goal for the chart, numbers only (the bar's label names the nutrient): `≥ 120`, `≤ 2000`,
 * `150–250`; none: ``.
 */
export function goalLabel(goals: Goals, n: Nutrient): string {
  const { min, max } = goalOf(goals, n);
  const value = (v: number) => formatNutrientValue(v, n);
  if (min !== undefined && max !== undefined) return `${value(min)}–${value(max)}`;
  if (min !== undefined) return `≥ ${value(min)}`;
  if (max !== undefined) return `≤ ${value(max)}`;
  return '';
}
