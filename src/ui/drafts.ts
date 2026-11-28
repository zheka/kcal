import type { AppData, Ingredient, Product } from '../core/types';
import { navigate, paths } from './router';

/**
 * Unsaved forms, kept while the user leaves them for another screen (e.g. to create a
 * product for a recipe) and dropped on save or cancel.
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
}

/** Opens a new food form, started so. */
export function startFood(start: Omit<FoodStart, 'kind'>): void {
  const path = paths.newFood();
  keepDraft(path, { kind: 'food-start', ...start } satisfies FoodStart);
  navigate(path);
}

/**
 * A product form opened from a meal or recipe: it works on the data as that draft sees it
 * (with its pending foods), edits `product` if given (a pending one) and hands its result
 * back instead of saving it.
 */
export interface ProductRequest {
  data: AppData;
  product?: Product;
  /** A barcode scanned in the draft's food picker that isn't in the library: look it up. */
  barcode?: string;
}

/** What a product form opened from a draft hands back: a product, or a food to add. */
export type HandOver = { product: Product } | { food: string };

let request: ProductRequest | null = null;
let handedOver: HandOver | null = null;

export function requestProduct(r: ProductRequest): void {
  request = r;
}

export function productRequest(): ProductRequest | null {
  return request;
}

export function handOver(h: HandOver): void {
  handedOver = h;
  request = null;
}

export function takeHandOver(): HandOver | null {
  const h = handedOver;
  handedOver = null;
  return h;
}

/** Forgets every draft (tests). */
export function clearDrafts(): void {
  drafts.clear();
  request = null;
  handedOver = null;
}
