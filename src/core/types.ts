/**
 * The stored data of kcal 0.4: the records of docs/storage.md (The data), field for field.
 * Times are ISO 8601 strings with an offset (`Time`). A record has only these fields; an
 * optional field that is `undefined` is not given.
 */

/** Nutrient values: omitted is "nothing here", 0 is a value. Each value is 0 or more. */
export interface Nutrients {
  kcal?: number;
  protein_g?: number;
  fat_g?: number;
  carbs_g?: number;
  fiber_g?: number;
  salt_g?: number;
  water_ml?: number;
  /** Grams of ethanol (docs/food-data.md: from % vol × 0.789). */
  alcohol_g?: number;
}

/** The fields of `Nutrients`, for the shape check. */
export const NUTRIENT_FIELDS = [
  'kcal',
  'protein_g',
  'fat_g',
  'carbs_g',
  'fiber_g',
  'salt_g',
  'water_ml',
  'alcohol_g',
] as const satisfies readonly (keyof Nutrients)[];

// Fails to compile if NUTRIENT_FIELDS misses a field of Nutrients.
type MissingNutrient = Exclude<keyof Nutrients, (typeof NUTRIENT_FIELDS)[number]>;
const allNutrientsListed: [MissingNutrient] extends [never] ? true : never = true;
void allNutrientsListed;

export interface NutritionLabel {
  /** The base of the food: ml if true, else g. */
  is_base_in_ml: boolean;
  /** Values for 100 of the base: 1 value or more. */
  per_100: Nutrients;
}

/**
 * A stored time: an ISO 8601 string with milliseconds and an offset,
 * `YYYY-MM-DDTHH:mm:ss.sss±HH:MM` (docs/storage.md, The data; src/core/time.ts).
 */
export type Time = string;

export interface FoodUnit {
  id: string;
  /** "": no word ("1 cannoli"). */
  name: string;
  /** The size of one of it in the food's base; more than 0. */
  amount_in_base: number;
  deleted_at?: Time;
}

export interface Food {
  id: string;
  name: string;
  barcodes: string[];
  label: NutritionLabel;
  /** Named units, in their order (the order is data). A unit stays: never removed. */
  units: FoodUnit[];
  deleted_at?: Time;
}

export interface Ingredient {
  food_id: string;
  /** One of this food's units; omitted: the base unit. */
  unit_id?: string;
  /** In that unit; more than 0. */
  amount: number;
}

export interface Meal {
  id: string;
  consumed_at: Time;
  ingredients: Ingredient[];
  deleted_at?: Time;
}

/** One record, for every day. Both `{}`: no goals. */
export interface Goals {
  at_least: Nutrients;
  at_most: Nutrients;
}

export interface QuickButton {
  label: string;
  /** Omitted: an empty meal. */
  ingredient?: Ingredient;
}

/** One record. */
export interface Preferences {
  quick_buttons: QuickButton[];
  /**
   * The nutrients whose bars the day chart hides, in display order, each once. Omitted:
   * none (the chart shows every bar).
   */
  hidden_nutrients?: (typeof NUTRIENT_FIELDS)[number][];
}

/** The whole library: foods with their units, the goals and the preferences. */
export interface Library {
  foods: Food[];
  goals: Goals;
  preferences: Preferences;
}

/** The library and the meals of a range, in `consumed_at` order (as strings), then id. */
export interface Snapshot extends Library {
  meals: Meal[];
}

/** Some entities: what a local change touches. */
export type Entities = Partial<Snapshot>;
