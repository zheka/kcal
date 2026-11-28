import type { Food, Ingredient } from '../core/types';
import { navigate, paths } from './router';

/**
 * Unsaved forms, kept while the user leaves them for another screen (e.g. to make a new food
 * for a meal) and dropped on save or close.
 */
const drafts = new Map<string, unknown>();

export function loadDraft<T>(key: string): T | undefined {
  return drafts.get(key) as T | undefined;
}

export function keepDraft(key: string, draft: unknown): void {
  drafts.set(key, draft);
}

export function dropDraft(key: string): void {
  drafts.delete(key);
}

/**
 * How a new meal starts, before its composer opens (docs/ui-0.3.md, Routes): the draft of its
 * path, until the composer makes its own draft of it.
 */
export interface MealStart {
  kind: 'meal-start';
  ingredients: Ingredient[];
}

/** Opens a new meal on `date`, with these ingredients (a quick button's). */
export function startMeal(date: string, ingredients: Ingredient[]): void {
  const path = paths.newMeal(date);
  keepDraft(path, { kind: 'meal-start', ingredients } satisfies MealStart);
  navigate(path);
}

/**
 * How a new food starts (docs/ui-0.3.md, Routes): a scanned barcode to fill it from, or the
 * typed name of a search. The draft of `/new-food` until its form makes its own.
 */
export interface FoodStart {
  kind: 'food-start';
  name?: string;
  barcode?: string;
  /**
   * The path of the meal that the food is for: the form says Done, and hands the food back to
   * that meal's draft instead of saving it.
   */
  meal?: string;
  /** A new food of that meal, not stored yet, to edit again (its "new" badge). */
  food?: Food;
}

/** Opens a new food form, started so. */
export function startFood(start: Omit<FoodStart, 'kind'>): void {
  const path = paths.newFood();
  keepDraft(path, { kind: 'food-start', ...start } satisfies FoodStart);
  navigate(path);
}

/** Forgets every draft (tests). */
export function clearDrafts(): void {
  drafts.clear();
}
