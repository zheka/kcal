import { NUTRIENTS } from '../config';
import { alcoholGrams, checkValues, kcalFromMacros, solids } from './checks';
import { roundStored } from './decimal';
import { foodDraft, newFoodDraft, valueText, type FoodDraft } from './foodDraft';
import { foodsWithBarcode, liveFirst } from './foods';
import { formatNumber } from './format';
import type { FoodEntry, FoodTable } from './nutrition';
import { cleanText, nameKey } from './text';
import type { Food, Nutrients } from './types';

/**
 * Food shared as JSON (docs/share-target.md): one food record, or a meal, `{"foods":[…]}`, whose
 * records may also say how much was eaten (`amount`, `amount_unit`). A record has the values as
 * its source gives them. Here they become the app's: per 100 of the base, EU
 * carbs (without fiber), salt, and kcal, by these priorities:
 *
 * - kcal: `calories_kcal`, else `energy_kj` / 4.184, else from the macros (fiber 0 if not given)
 * - carbs: `carbs_g`, else `carbs_and_fiber_g` − `fiber_g`, else `carbs_and_fiber_g`
 * - salt: `salt_g`, else `sodium_mg` × 2.5 / 1000
 * - alcohol: `alcohol_g`, else `alcohol_vol` (% vol) × 0.789 g per 100 ml (per 100 g of a
 *   drink, the same)
 * - water: for `hydration: true`, the amount less protein, fat, carbs, fiber and salt; none for
 *   a drink with alcohol (over 0.5 % vol)
 *
 * Keys it doesn't know are ignored. The food then passes the checks of every food (checks.ts);
 * if it doesn't, or a value is not a number, or there is no kcal, it is not a food.
 */

const KJ_PER_KCAL = 4.184;
const SALT_PER_SODIUM = 2.5;

/** A shared food as the app takes it: values per 100 of the base. */
export interface SharedFood {
  name: string;
  isMl: boolean;
  per100: Nutrients;
  /** Sizes in the base; name "" for one whole item. */
  units: { name: string; size: number }[];
  barcode?: string;
}

/**
 * The JSON in a shared text: its first ```json block, else its first ``` block, else all of
 * it.
 */
export function jsonOf(text: string): string {
  const block =
    /```json[^\S\n]*\n([\s\S]*?)```/i.exec(text) ?? /```[a-z]*[^\S\n]*\n([\s\S]*?)```/i.exec(text);
  return block ? block[1]! : text;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** A value: a number 0 or more, or none if not given; `null` if it is something else. */
function amount(fields: Record<string, unknown>, key: string): number | undefined | null {
  const x = fields[key];
  if (x === undefined) return undefined;
  return typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
}

const text = (x: unknown): string => (typeof x === 'string' ? cleanText(x) : '');

/** The stored name: «generic name (brand)» for a fixed name, «name_ru (brand)» otherwise. */
function nameOf(fields: Record<string, unknown>): string {
  const brand = text(fields.brand);
  const name = text(fields.name) || text(fields.name_ru);
  const generic = text(fields.name) ? text(fields.generic_name_ru) : '';
  const full = [generic, name].filter(Boolean).join(' ');
  return brand ? `${full} (${brand})` : full;
}

/** What a shared text is: one food, or a meal; none if neither. */
export type Shared = { kind: 'food'; food: SharedFood } | { kind: 'meal'; meal: SharedMeal };

/** A shared food of a meal, with how much was eaten if the share says. */
export interface SharedMealFood extends SharedFood {
  amount?: number;
  /** `g`, `ml`, or the name of one of its units. */
  amountUnit?: string;
}

export interface SharedMeal {
  /** The foods that can be used, in their order. */
  foods: SharedMealFood[];
  /** The names of the records that are not foods the app can use. */
  bad: string[];
}

function parse(shared: string): unknown {
  try {
    return JSON.parse(jsonOf(shared));
  } catch {
    return undefined;
  }
}

/** The shared food of a shared text (one record); none if it is not one. */
export function readSharedFood(shared: string): SharedFood | undefined {
  return readRecord(parse(shared));
}

/** A shared text: a meal if it has a `foods` list, else one food. */
export function readShared(shared: string): Shared | undefined {
  const data = parse(shared);
  if (isObject(data) && data.foods !== undefined) {
    if (!Array.isArray(data.foods)) return undefined;
    const meal: SharedMeal = { foods: [], bad: [] };
    (data.foods as unknown[]).forEach((record, i) => {
      const food = readRecord(record);
      if (!food) {
        meal.bad.push((isObject(record) && nameOf(record)) || `Food ${i + 1}`);
        return;
      }
      const fields = record as Record<string, unknown>;
      const eaten = amount(fields, 'amount');
      const unit = text(fields.amount_unit);
      meal.foods.push({
        ...food,
        ...(eaten && { amount: eaten }),
        ...(eaten && unit && { amountUnit: unit }),
      });
    });
    return meal.foods.length + meal.bad.length > 0 ? { kind: 'meal', meal } : undefined;
  }
  const food = readRecord(data);
  return food && { kind: 'food', food };
}

/** A drink above this % vol is alcoholic: it gives no water (docs/food-data.md). */
const ALCOHOL_FREE_VOL = 0.5;

/** One shared record as a food; none if it is not one. */
function readRecord(data: unknown): SharedFood | undefined {
  if (!isObject(data)) return undefined;

  const basis = amount(data, 'basis_amount');
  const unit = data.basis_unit;
  if (!basis || (unit !== 'g' && unit !== 'ml')) return undefined;

  const keys = [
    'calories_kcal',
    'energy_kj',
    'protein_g',
    'fat_g',
    'carbs_g',
    'carbs_and_fiber_g',
    'fiber_g',
    'salt_g',
    'sodium_mg',
    'alcohol_g',
    'alcohol_vol',
  ] as const;
  const v: Partial<Record<(typeof keys)[number], number>> = {};
  for (const key of keys) {
    const x = amount(data, key);
    if (x === null) return undefined;
    if (x !== undefined) v[key] = x;
  }

  // Per the basis, in the app's terms.
  const given: Nutrients = {};
  if (v.protein_g !== undefined) given.protein_g = v.protein_g;
  if (v.fat_g !== undefined) given.fat_g = v.fat_g;
  if (v.fiber_g !== undefined) given.fiber_g = v.fiber_g;
  if (v.carbs_g !== undefined) given.carbs_g = v.carbs_g;
  else if (v.carbs_and_fiber_g !== undefined) {
    const carbs = v.carbs_and_fiber_g - (v.fiber_g ?? 0);
    if (carbs < 0) return undefined;
    given.carbs_g = carbs;
  }
  if (v.salt_g !== undefined) given.salt_g = v.salt_g;
  else if (v.sodium_mg !== undefined) given.salt_g = (v.sodium_mg * SALT_PER_SODIUM) / 1000;
  if (v.alcohol_g !== undefined) given.alcohol_g = v.alcohol_g;
  else if (v.alcohol_vol !== undefined)
    given.alcohol_g = (alcoholGrams(v.alcohol_vol) * basis) / 100;
  const kcal =
    v.calories_kcal ?? (v.energy_kj !== undefined ? v.energy_kj / KJ_PER_KCAL : undefined);
  const scale = 100 / basis;
  const fromMacros = kcalFromMacros(given);
  if (kcal !== undefined) given.kcal = kcal;
  else if (fromMacros !== undefined) given.kcal = fromMacros;
  const alcoholic = ((given.alcohol_g ?? 0) * 100) / basis > alcoholGrams(ALCOHOL_FREE_VOL);
  if (data.hydration === true && !alcoholic) {
    const water = basis - solids(given);
    if (water >= 0) given.water_ml = water;
  }

  const per100: Nutrients = {};
  for (const n of NUTRIENTS) {
    const x = given[n];
    if (x !== undefined) per100[n] = roundStored(x * scale);
  }
  const isMl = unit === 'ml';
  if (checkValues(per100, isMl).some((c) => c.level === 'error')) return undefined;

  const units: SharedFood['units'] = [];
  if (data.units !== undefined) {
    if (!Array.isArray(data.units)) return undefined;
    for (const u of data.units as unknown[]) {
      if (!isObject(u)) return undefined;
      const size = amount(u, 'size');
      if (!size) return undefined;
      units.push({ name: text(u.name_en), size });
    }
  }

  const barcode = typeof data.barcode === 'string' ? data.barcode.trim() : '';
  return {
    name: nameOf(data),
    isMl,
    per100,
    units,
    ...(/^\d{8,14}$/.test(barcode) && { barcode }),
  };
}

const sizeText = (x: number) => formatNumber(x, 3);

/**
 * The form's draft of a shared food: a new food (`stored` none), or a stored one with the shared
 * values, which keeps its name, its units and barcodes, and its values that the share doesn't
 * give if the base is the same. Units of a name it lacks and the barcode are added.
 */
export function sharedDraft(
  shared: SharedFood,
  stored: Food | undefined,
  newId: () => string,
): FoodDraft {
  const draft = stored ? foodDraft(stored) : newFoodDraft(newId(), { name: shared.name });
  const keep = stored !== undefined && stored.label.is_base_in_ml === shared.isMl;
  draft.isMl = shared.isMl;
  for (const n of NUTRIENTS) {
    const x = shared.per100[n];
    if (x !== undefined) draft.values[n] = valueText(n, x, shared.isMl);
    else if (!keep) draft.values[n] = '';
  }
  const names = new Set(
    draft.units.filter((u) => u.deleted_at === undefined).map((u) => nameKey(u.name)),
  );
  for (const u of shared.units) {
    if (names.has(nameKey(u.name))) continue;
    names.add(nameKey(u.name));
    draft.units.push({ id: newId(), name: u.name, sizeText: sizeText(u.size) });
  }
  if (shared.barcode && !draft.barcodes.includes(shared.barcode)) {
    draft.barcodes = [...draft.barcodes, shared.barcode];
  }
  return draft;
}

/** The library foods that a shared food may be: those with its barcode, else those of its name. */
export function libraryMatches(table: FoodTable, shared: SharedFood): FoodEntry[] {
  const byCode = shared.barcode ? foodsWithBarcode(table, shared.barcode) : [];
  if (byCode.length > 0) return byCode;
  const key = nameKey(shared.name);
  return liveFirst([...table.values()].filter((f) => nameKey(f.food.name) === key));
}
