import type { Nutrients } from './types';

/**
 * The checks of a food's values per 100 (docs/food-data.md, Checks), the same for every food:
 * typed in the form, shared, or stored. An error stops a save; a warning does not.
 */

/** Two numbers agree within the larger of this share of the larger one and this amount. */
export interface Tolerance {
  share: number;
  kcal: number;
}

/** 10 % or 15 kcal: every food of the real data passes (2026-11-30: at most 8.8 %, 11.4 kcal apart). */
export const TOLERANCE: Tolerance = { share: 0.1, kcal: 15 };

/** Energy factors of the EU label, kcal per gram. */
export const KCAL_PER_G = { protein_g: 4, carbs_g: 4, fat_g: 9, fiber_g: 2, alcohol_g: 7 } as const;

/** Grams of ethanol in 1 ml of it: % vol × this = g per 100 ml of a drink. */
export const ALCOHOL_G_PER_ML = 0.789;

/** % vol as grams per 100 ml (per 100 g of a drink, about the same). */
export const alcoholGrams = (vol: number): number => vol * ALCOHOL_G_PER_ML;

/** Grams per 100 ml as % vol. */
export const alcoholVol = (grams: number): number => grams / ALCOHOL_G_PER_ML;

/**
 * kcal from protein, carbs and fat (and fiber and alcohol, 0 if not given); none if one of the
 * three is missing.
 */
export function kcalFromMacros(v: Nutrients): number | undefined {
  const { protein_g, carbs_g, fat_g, fiber_g = 0, alcohol_g = 0 } = v;
  if (protein_g === undefined || carbs_g === undefined || fat_g === undefined) return undefined;
  return (
    KCAL_PER_G.protein_g * protein_g +
    KCAL_PER_G.carbs_g * carbs_g +
    KCAL_PER_G.fat_g * fat_g +
    KCAL_PER_G.fiber_g * fiber_g +
    KCAL_PER_G.alcohol_g * alcohol_g
  );
}

/** The grams of a label that are not water: 0 if nothing is given. */
export function solids(v: Nutrients): number {
  return (
    (v.protein_g ?? 0) +
    (v.fat_g ?? 0) +
    (v.carbs_g ?? 0) +
    (v.fiber_g ?? 0) +
    (v.salt_g ?? 0) +
    (v.alcohol_g ?? 0)
  );
}

/** Whether `a` and `b` agree: apart by no more than `share` of the larger or `floor`, whichever is more. */
export function agree(a: number, b: number, share: number, floor: number): boolean {
  return Math.abs(a - b) <= Math.max(share * Math.max(Math.abs(a), Math.abs(b)), floor);
}

export type Check =
  | { kind: 'no-kcal'; level: 'error' }
  | { kind: 'mass'; level: 'error'; solids: number }
  | { kind: 'kcal-vs-macros'; level: 'warning'; kcal: number; fromMacros: number }
  | { kind: 'alcohol'; level: 'error'; vol: number }
  | { kind: 'salt'; level: 'warning'; salt: number };

/** Salt above this per 100 is plausible only for salt, stock, soy sauce, cured fish or ham. */
export const SALT_LIMIT = 5;

/** The failed checks of a food's values per 100 of its base. */
export function checkValues(per100: Nutrients, isMl: boolean, t: Tolerance = TOLERANCE): Check[] {
  const out: Check[] = [];
  const { kcal } = per100;
  if (kcal === undefined) out.push({ kind: 'no-kcal', level: 'error' });

  // Per 100 ml the solids can weigh more than 100 g (syrups, honey): only grams are checked.
  const s = solids(per100);
  if (!isMl && s > 100 * (1 + t.share)) out.push({ kind: 'mass', level: 'error', solids: s });

  // Per 100 ml, more than 100 % vol is a typo (per 100 g, the mass check covers it).
  const alcohol = per100.alcohol_g;
  if (isMl && alcohol !== undefined && alcoholVol(alcohol) > 100) {
    out.push({ kind: 'alcohol', level: 'error', vol: alcoholVol(alcohol) });
  }

  const fromMacros = kcalFromMacros(per100);
  if (kcal !== undefined && fromMacros !== undefined && !agree(kcal, fromMacros, t.share, t.kcal)) {
    out.push({ kind: 'kcal-vs-macros', level: 'warning', kcal, fromMacros });
  }

  const salt = per100.salt_g;
  if (salt !== undefined && salt > SALT_LIMIT) out.push({ kind: 'salt', level: 'warning', salt });
  return out;
}
