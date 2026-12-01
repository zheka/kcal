import type { Food, Ingredient } from '../core/types';
import { navigate, paths, replaceRoute } from './router';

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
  /** A food to eat (a food form's Eat): it goes into the meal as a food form hands it back. */
  eat?: MealFood;
}

/** A food for a meal: its id; the food if the form made or changed it, and `old`, if stored. */
export interface MealFood {
  id: string;
  food?: Food;
  old?: Food;
}

/** Opens a new meal on `date`, with these ingredients (a quick button's). */
export function startMeal(date: string, ingredients: Ingredient[]): void {
  const path = paths.newMeal(date);
  keepDraft(path, { kind: 'meal-start', ingredients } satisfies MealStart);
  navigate(path);
}

/**
 * Opens a new meal on `date` with this food, in place of the food form (Eat): a new food, or
 * a changed stored one, is saved with the meal.
 */
export function eatFood(date: string, eat: MealFood): void {
  const path = paths.newMeal(date);
  keepDraft(path, { kind: 'meal-start', ingredients: [], eat } satisfies MealStart);
  replaceRoute(path);
}

/**
 * How a food form starts (docs/ui-0.3.md, Routes): a new food from a scanned barcode or the
 * typed name of a search; a food for a meal. The draft of its path until its form makes its own.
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
  /**
   * The food as that meal has it: a new food, not stored yet, to edit again; or a stored food
   * that the meal changed.
   */
  food?: Food;
}

/** Opens a new food form, started so. */
export function startFood(start: Omit<FoodStart, 'kind'>): void {
  const path = paths.newFood();
  keepDraft(path, { kind: 'food-start', ...start } satisfies FoodStart);
  navigate(path);
}

/**
 * Opens a food of a meal, for that meal (`meal`, its path): a new food of its draft as a new
 * food; a stored one at its own path, as the meal has it (`food`, if changed).
 */
export function openFoodForMeal(meal: string, id: string, food: Food | undefined, isNew: boolean) {
  const path = isNew ? paths.newFood() : paths.food(id);
  keepDraft(path, { kind: 'food-start', meal, ...(food && { food }) } satisfies FoodStart);
  navigate(path);
}

/**
 * The path of a stored food, for a form that is not for a meal: a draft left there for a meal
 * (its form closed without Done) is dropped.
 */
export function foodPath(id: string): string {
  const path = paths.food(id);
  if (loadDraft<{ meal?: string }>(path)?.meal !== undefined) dropDraft(path);
  return path;
}

/** Forgets every draft (tests). */
export function clearDrafts(): void {
  drafts.clear();
}
