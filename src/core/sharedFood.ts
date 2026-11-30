import { NUTRIENTS, type Nutrient } from '../config';
import { newFoodDraft, type FoodDraft } from './foodDraft';
import { formatNumber } from './format';

/**
 * A food shared as YAML (docs/share-target.md, A shared food), e.g. from the Gemini app:
 *
 *     name: торт «Птичье молоко»
 *     basis: per_100g          # per_100ml, per_30g, per_100g_cooked…
 *     piece_size: 110g         # optional: a unit with no name
 *     calories_kcal: 445
 *     protein_g: 3.5           # and fat_g, carbs_g, fiber_g, salt_g, water_ml
 *     notes: …                 # any other key is ignored
 *
 * It opens as a new food's draft: nothing is stored until Save, and the form checks the values.
 */

/** The key of each nutrient in a shared food. */
const KEYS: Readonly<Record<Nutrient, string>> = {
  kcal: 'calories_kcal',
  protein_g: 'protein_g',
  fat_g: 'fat_g',
  carbs_g: 'carbs_g',
  fiber_g: 'fiber_g',
  salt_g: 'salt_g',
  water_ml: 'water_ml',
};

/** The YAML in a shared text: its first ``` block if it has one, else all of it. */
export function yamlOf(text: string): string {
  const block = /```[a-z]*[^\S\n]*\n([\s\S]*?)```/i.exec(text);
  return block ? block[1]! : text;
}

/** A number as the form shows it; a text as it came (the form checks it). */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(value, 3);
  if (typeof value === 'string') return value.trim();
  return undefined;
}

/** `per_100g`, `per_30g`, `per_100ml`, `per_100g_cooked`: the amount and the base. */
function readBasis(value: unknown): { amount: string; isMl: boolean } | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^per[_\s]*(\d+(?:[.,]\d+)?)[_\s]*(g|ml)(?![a-z])/i.exec(value.trim());
  return m ? { amount: m[1]!, isMl: m[2]!.toLowerCase() === 'ml' } : undefined;
}

/** `110g`, `110 g`, `110`: the size, and the base if it says one. */
function readSize(value: unknown): { size: string; base?: 'g' | 'ml' } | undefined {
  if (typeof value === 'number') return { size: formatNumber(value, 3) };
  if (typeof value !== 'string') return undefined;
  const m = /^(\d+(?:[.,]\d+)?)\s*(g|ml)?$/i.exec(value.trim());
  if (!m) return undefined;
  return { size: m[1]!, ...(m[2] && { base: m[2].toLowerCase() as 'g' | 'ml' }) };
}

export type SharedFood = { ok: true; draft: FoodDraft } | { ok: false; problem: string };

/** The new food's draft of a shared food (the parsed YAML); `newId` gives the ids it needs. */
export function sharedFoodDraft(data: unknown, newId: () => string): SharedFood {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, problem: 'This is not a food: expected keys such as name and basis.' };
  }
  const fields = data as Record<string, unknown>;

  const basis = readBasis(fields.basis);
  if (!basis) {
    const got = fields.basis === undefined ? 'none' : JSON.stringify(fields.basis);
    return { ok: false, problem: `basis: expected per_100g or per_100ml, got ${got}.` };
  }

  const draft = newFoodDraft(newId(), { name: textOf(fields.name) ?? '' });
  draft.isMl = basis.isMl;
  draft.basis = basis.amount;
  for (const n of NUTRIENTS) draft.values[n] = textOf(fields[KEYS[n]]) ?? '';
  if (NUTRIENTS.every((n) => draft.values[n] === '')) {
    return { ok: false, problem: 'No values: expected calories_kcal, protein_g, fat_g…' };
  }

  if (fields.piece_size !== undefined) {
    const piece = readSize(fields.piece_size);
    const base = basis.isMl ? 'ml' : 'g';
    if (!piece || (piece.base !== undefined && piece.base !== base)) {
      return {
        ok: false,
        problem: `piece_size: expected a size in ${base}, got ${JSON.stringify(fields.piece_size)}.`,
      };
    }
    draft.units = [{ id: newId(), name: '', sizeText: piece.size }];
  }
  return { ok: true, draft };
}
