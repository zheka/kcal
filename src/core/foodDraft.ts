import { BASES, GRAMS, MILLILITRES, NUTRIENTS, type Base, type Nutrient } from '../config';
import { alcoholGrams, alcoholVol, checkValues } from './checks';
import { roundStored } from './decimal';
import { formatNumber, parseNumber } from './format';
import { cleanText, nameKey } from './text';
import type { Food, FoodUnit, Nutrients } from './types';

/**
 * The food form's draft (docs/ui-0.3.md, The food form): the food as typed, kept in memory
 * until Save. Numbers are texts until the form reads them.
 */

/** A unit as typed: `1 [name] = [size] g`. A deleted unit is a line of text, not edited. */
export interface UnitDraft {
  id: string;
  name: string;
  sizeText: string;
  deleted_at?: number;
}

export interface FoodDraft {
  kind: 'food-draft';
  /** The food as the form opened it (or as the last merge gave it); none for a new food. */
  old?: Food;
  id: string;
  name: string;
  isMl: boolean;
  values: Record<Nutrient, string>;
  /** The amount of the base that the values are typed per (`100`, or `30`). */
  basis: string;
  /** In their order, live and deleted. */
  units: UnitDraft[];
  barcodes: string[];
  deleted_at?: number;
  /** A barcode that a search scanned: the form scans it in when it opens. */
  scan?: string;
  /** The path of the meal that this food is for: Done hands it back to that meal's draft. */
  meal?: string;
}

/** The values of a label as a fill gives them: the base and each value per 100 of it. */
export interface LabelFill {
  name: string;
  isMl: boolean;
  per100: Nutrients;
}

const BASE_BASIS = '100';

const textOf = (n: number | undefined) => (n === undefined ? '' : formatNumber(n, 3));

/**
 * Alcohol in a food of ml is typed as % vol, as a bottle gives it (docs/food-data.md), and
 * stored as g per 100 ml; in a food of g, as g like every other value.
 */
export const isAlcoholVol = (n: Nutrient, isMl: boolean) => isMl && n === 'alcohol_g';

/**
 * A value per 100 as the form shows it. % vol has 3 decimals: read back, it gives the same
 * stored grams (3.9 g → 4.943 % vol → 3.9 g); a label's 5 % vol shows as 5.
 */
export function valueText(n: Nutrient, x: number | undefined, isMl: boolean): string {
  return x !== undefined && isAlcoholVol(n, isMl) ? textOf(alcoholVol(x)) : textOf(x);
}

function valueTexts(values: Nutrients, isMl: boolean): Record<Nutrient, string> {
  return Object.fromEntries(NUTRIENTS.map((n) => [n, valueText(n, values[n], isMl)])) as Record<
    Nutrient,
    string
  >;
}

export function baseName(isMl: boolean): Base {
  return isMl ? MILLILITRES : GRAMS;
}

function unitDraft(unit: FoodUnit): UnitDraft {
  return {
    id: unit.id,
    name: unit.name,
    sizeText: textOf(unit.amount_in_base),
    ...(unit.deleted_at !== undefined && { deleted_at: unit.deleted_at }),
  };
}

/** The draft of `food`, with `old` as the stored state that it comes from. */
export function foodDraft(food: Food, old: Food | undefined = food): FoodDraft {
  return {
    kind: 'food-draft',
    ...(old && { old }),
    id: food.id,
    name: food.name,
    isMl: food.label.is_base_in_ml,
    values: valueTexts(food.label.per_100, food.label.is_base_in_ml),
    basis: BASE_BASIS,
    units: food.units.map(unitDraft),
    barcodes: [...food.barcodes],
    ...(food.deleted_at !== undefined && { deleted_at: food.deleted_at }),
  };
}

/** The draft of a new food, with the id that it gets. */
export function newFoodDraft(id: string, { name = '', scan = '' } = {}): FoodDraft {
  return {
    kind: 'food-draft',
    id,
    name,
    isMl: false,
    values: valueTexts({}, false),
    basis: BASE_BASIS,
    units: [],
    barcodes: [],
    ...(scan && { scan }),
  };
}

/** A new food with nothing typed but its name: a scan fills it without a question. */
export function isEmptyDraft(draft: FoodDraft): boolean {
  return (
    draft.old === undefined &&
    draft.units.length === 0 &&
    draft.barcodes.length === 0 &&
    NUTRIENTS.every((n) => draft.values[n].trim() === '')
  );
}

/** A fill from a barcode: the name, the base and each value; a value not given is empty. */
export function fillDraft(draft: FoodDraft, fill: LabelFill): FoodDraft {
  return {
    ...draft,
    name: fill.name,
    isMl: fill.isMl,
    values: valueTexts(fill.per100, fill.isMl),
    basis: BASE_BASIS,
  };
}

export function attachBarcode(draft: FoodDraft, code: string): FoodDraft {
  return draft.barcodes.includes(code) ? draft : { ...draft, barcodes: [...draft.barcodes, code] };
}

/** × on a unit: a stored unit gets `deleted_at` (`now`); a unit that this draft added goes. */
export function removeUnit(draft: FoodDraft, id: string, now: number): FoodDraft {
  const stored = draft.old?.units.some((u) => u.id === id) ?? false;
  const units = stored
    ? draft.units.map((u) => (u.id === id ? { ...u, deleted_at: now } : u))
    : draft.units.filter((u) => u.id !== id);
  return { ...draft, units };
}

export const liveUnits = (draft: FoodDraft) =>
  draft.units.filter((u) => u.deleted_at === undefined);
export const deletedUnits = (draft: FoodDraft) =>
  draft.units.filter((u) => u.deleted_at !== undefined);

/** A unit's typed size, if it is a number more than 0, rounded as stored. */
function sizeOf(unit: UnitDraft): number | undefined {
  const x = parseNumber(unit.sizeText);
  const size = x === null ? undefined : roundStored(x);
  return size !== undefined && size > 0 ? size : undefined;
}

/** How many of the base the values are about (`100`, or `30`). */
function basisSize(draft: FoodDraft): number | undefined {
  const amount = parseNumber(draft.basis);
  return amount === null || amount <= 0 ? undefined : amount;
}

/**
 * Field keys: `name`, `values`, `basis`, `value.<nutrient>`, `unit.<id>`. An error stops the
 * save; a warning does not (the store takes any name).
 */
export interface DraftCheck {
  /** The food to save; none if there is an error. */
  food?: Food;
  errors: Map<string, string>;
  warnings: Map<string, string>;
}

/** Reads the draft. `others`: the other foods, for names that repeat. */
export function readDraft(draft: FoodDraft, others: readonly Food[]): DraftCheck {
  const errors = new Map<string, string>();
  const warnings = new Map<string, string>();

  const name = cleanText(draft.name);
  if (!name) warnings.set('name', 'The name is empty');
  else if (
    others.some(
      (f) => f.id !== draft.id && f.deleted_at === undefined && nameKey(f.name) === nameKey(name),
    )
  ) {
    warnings.set('name', 'Another food has this name');
  }

  const typed: Nutrients = {};
  for (const n of NUTRIENTS) {
    const text = draft.values[n].trim();
    if (text === '') continue;
    const x = parseNumber(text);
    if (x === null) errors.set(`value.${n}`, 'Not a number');
    else typed[n] = x;
  }
  const per = basisSize(draft);
  if (per === undefined) errors.set('basis', 'Check the amount');

  const base = baseName(draft.isMl);
  const names = new Set<string>();
  const units: FoodUnit[] = [];
  for (const u of draft.units) {
    const stored = draft.old?.units.find((s) => s.id === u.id);
    if (u.deleted_at !== undefined && stored) {
      // Not edited: as stored.
      units.push({ ...stored, deleted_at: u.deleted_at });
      continue;
    }
    const unitName = cleanText(u.name);
    const size = sizeOf(u);
    if (u.deleted_at === undefined) {
      const key = `unit.${u.id}`;
      if (size === undefined) errors.set(key, `Add the size in ${base}: more than 0`);
      // An empty name is a unit with no word: no warning.
      if (unitName) {
        if (BASES.some((b) => nameKey(b) === nameKey(unitName)))
          warnings.set(key, 'g and ml are the base units: use another name');
        else if (names.has(nameKey(unitName))) warnings.set(key, 'Another unit has this name');
        names.add(nameKey(unitName));
      }
    }
    units.push({
      id: u.id,
      name: unitName,
      amount_in_base: size ?? 0,
      ...(u.deleted_at !== undefined && { deleted_at: u.deleted_at }),
    });
  }

  if (per === undefined) return { errors, warnings };
  const per_100: Nutrients = {};
  for (const n of NUTRIENTS) {
    const x = typed[n];
    if (x === undefined) continue;
    // % vol is a share of the drink, the same per any amount of it.
    per_100[n] = roundStored(isAlcoholVol(n, draft.isMl) ? alcoholGrams(x) : (x * 100) / per);
  }
  // The values' checks, once every typed value is a number.
  if (![...errors.keys()].some((k) => k.startsWith('value.'))) {
    for (const c of checkValues(per_100, draft.isMl)) {
      if (c.kind === 'no-kcal') errors.set('value.kcal', 'Enter the kcal (0 counts)');
      else if (c.kind === 'mass') {
        errors.set(
          'values',
          `The values weigh ${formatNumber(c.solids, 0)} g per 100 g: check for a typo`,
        );
      } else if (c.kind === 'kcal-vs-macros') {
        warnings.set(
          'value.kcal',
          `The macros give about ${formatNumber(c.fromMacros, 0)} kcal per 100 ${baseName(draft.isMl)}: check for a typo`,
        );
      } else if (c.kind === 'alcohol') {
        errors.set('value.alcohol_g', 'Over 100 % vol: check for a typo');
      } else
        warnings.set(
          'value.salt_g',
          `Salt over 5 g per 100: right for salt, stock, soy sauce, cured fish or ham`,
        );
    }
  }
  if (errors.size > 0) return { errors, warnings };
  const food: Food = {
    id: draft.id,
    name,
    barcodes: draft.barcodes,
    label: { is_base_in_ml: draft.isMl, per_100 },
    units,
    ...(draft.deleted_at !== undefined && { deleted_at: draft.deleted_at }),
  };
  return { food, errors, warnings };
}
