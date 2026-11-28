import { BASES, GRAMS, MILLILITRES, NUTRIENTS, type Base, type Nutrient } from '../config';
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

/** What the values are typed per: 100 of the base, or an amount of a unit (`1 bar`). */
export interface Basis {
  amount: string;
  /** `""`: the base; else the id of a unit. */
  unit: string;
}

export interface FoodDraft {
  kind: 'food-draft';
  /** The food as the form opened it (or as the last merge gave it); none for a new food. */
  old?: Food;
  id: string;
  name: string;
  isMl: boolean;
  values: Record<Nutrient, string>;
  basis: Basis;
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

const BASE_BASIS: Basis = { amount: '100', unit: '' };

const textOf = (n: number | undefined) => (n === undefined ? '' : formatNumber(n, 3));

function valueTexts(values: Nutrients = {}): Record<Nutrient, string> {
  return Object.fromEntries(NUTRIENTS.map((n) => [n, textOf(values[n])])) as Record<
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
    values: valueTexts(food.label.per_100),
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
    values: valueTexts(),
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
    values: valueTexts(fill.per100),
    basis: BASE_BASIS,
  };
}

export function attachBarcode(draft: FoodDraft, code: string): FoodDraft {
  return draft.barcodes.includes(code) ? draft : { ...draft, barcodes: [...draft.barcodes, code] };
}

/**
 * × on a unit: a stored unit gets `deleted_at` (`now`); a unit that this draft added goes. The
 * values typed per that unit go back to per 100 of the base.
 */
export function removeUnit(draft: FoodDraft, id: string, now: number): FoodDraft {
  const stored = draft.old?.units.some((u) => u.id === id) ?? false;
  const units = stored
    ? draft.units.map((u) => (u.id === id ? { ...u, deleted_at: now } : u))
    : draft.units.filter((u) => u.id !== id);
  return { ...draft, units, basis: draft.basis.unit === id ? BASE_BASIS : draft.basis };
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

/** What the values can be typed per: the base, then each live unit with a size. */
export function basisChoices(draft: FoodDraft): { key: string; label: string; size: number }[] {
  const units = liveUnits(draft).flatMap((u) => {
    const size = sizeOf(u);
    return size === undefined ? [] : [{ key: u.id, label: cleanText(u.name) || draft.name, size }];
  });
  return [{ key: '', label: baseName(draft.isMl), size: 1 }, ...units];
}

/** How many of the base the values are about (`100`, or 1 bar of 45 g: `45`). */
function basisSize(draft: FoodDraft): number | undefined {
  const amount = parseNumber(draft.basis.amount);
  const unit = basisChoices(draft).find((c) => c.key === draft.basis.unit);
  return amount === null || amount <= 0 || !unit ? undefined : amount * unit.size;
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
  if (Object.keys(typed).length === 0 && errors.size === 0) {
    errors.set('values', 'Enter at least one value (0 counts)');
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
      if (!unitName) warnings.set(key, 'No name: it shows as the food’s name');
      else if (BASES.some((b) => nameKey(b) === nameKey(unitName)))
        warnings.set(key, 'g and ml are the base units: use another name');
      else if (names.has(nameKey(unitName))) warnings.set(key, 'Another unit has this name');
      names.add(nameKey(unitName));
    }
    units.push({
      id: u.id,
      name: unitName,
      amount_in_base: size ?? 0,
      ...(u.deleted_at !== undefined && { deleted_at: u.deleted_at }),
    });
  }

  if (errors.size > 0 || per === undefined) return { errors, warnings };
  const per_100: Nutrients = {};
  for (const n of NUTRIENTS) {
    const x = typed[n];
    if (x !== undefined) per_100[n] = roundStored((x * 100) / per);
  }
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

/** A hint when the kcal and the macros disagree by more than 15%: likely a typo. */
export function macroHint(draft: FoodDraft): string {
  const v = (n: Nutrient) => parseNumber(draft.values[n]);
  const kcal = v('kcal');
  const protein = v('protein_g');
  const fat = v('fat_g');
  const carbs = v('carbs_g');
  if (kcal === null || protein === null || fat === null || carbs === null) return '';
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  const larger = Math.max(kcal, fromMacros);
  if (larger < 20 || Math.abs(kcal - fromMacros) <= 0.15 * larger) return '';
  return `The macros give about ${formatNumber(fromMacros, 0)} kcal: check for a typo.`;
}
