import type { Nutrients } from './core/types';

/**
 * What the app tracks, built into the code. Saved data that uses something removed from here
 * fails the check on load.
 */

/**
 * The app's name, written exactly so everywhere: lowercase, like the unit, even at the start of
 * a sentence.
 */
export const APP_NAME = 'kcal';

/** Nutrients, in display order: the fields of a label's values (docs/storage.md). */
export const NUTRIENTS = [
  'kcal',
  'protein_g',
  'fat_g',
  'carbs_g',
  'fiber_g',
  'salt_g',
  'water_ml',
  'alcohol_g',
] as const satisfies readonly (keyof Nutrients)[];
export type Nutrient = (typeof NUTRIENTS)[number];

/** How each nutrient's amount is shown. */
export const NUTRIENT_UNIT: Readonly<Record<Nutrient, string>> = {
  kcal: 'kcal',
  protein_g: 'g',
  fat_g: 'g',
  carbs_g: 'g',
  fiber_g: 'g',
  salt_g: 'g',
  water_ml: 'ml',
  alcohol_g: 'g',
};

export const NUTRIENT_LABEL: Readonly<Record<Nutrient, string>> = {
  kcal: 'kcal',
  protein_g: 'Protein',
  fat_g: 'Fat',
  carbs_g: 'Carbs',
  fiber_g: 'Fiber',
  salt_g: 'Salt',
  water_ml: 'Water',
  alcohol_g: 'Alcohol',
};

/** The nutrient's word after an amount: `48 g protein`. */
export const NUTRIENT_WORD: Readonly<Record<Nutrient, string>> = {
  kcal: 'kcal',
  protein_g: 'protein',
  fat_g: 'fat',
  carbs_g: 'carbs',
  fiber_g: 'fiber',
  salt_g: 'salt',
  water_ml: 'water',
  alcohol_g: 'alcohol',
};

/** The bases of a food: grams and millilitres (`is_base_in_ml`). */
export const GRAMS = 'g';
export const MILLILITRES = 'ml';
export const BASES = [GRAMS, MILLILITRES] as const;
export type Base = (typeof BASES)[number];

/** A quick button's label is at most this many characters as seen (grapheme clusters). */
export const LABEL_MAX_CHARS = 12;

/** Decimals every stored number may have at most. */
export const STORED_DECIMALS = 3;

/**
 * The Google OAuth client of the Drive backup (docs/drive-backup.md): a Web client of the
 * Google Cloud project "kcal", for the origins zheka.github.io and localhost:5280/4280. Public,
 * not a secret.
 */
export const GOOGLE_CLIENT_ID =
  '35244848388-beuhra6br3f02rufg8offk5400hlohh5.apps.googleusercontent.com';
