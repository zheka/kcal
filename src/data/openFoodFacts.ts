import { alcoholGrams } from '../core/checks.ts';
import type { Nutrients } from '../core/types.ts';
import { cleanText, nameKey } from '../core/text.ts';
import { withRetries } from './retry.ts';

/**
 * Looking up a scanned barcode on Open Food Facts (https://world.openfoodfacts.org), the free
 * open database of food products. Only the barcode is sent. The result fills the food form
 * (nothing is stored until the user saves).
 */

/** What Open Food Facts says about a product, as far as the food form uses it. */
export interface ScannedProductData {
  /** The product's name as printed. */
  name?: string;
  /** All its brands, in the database's order (`Danone, Activia`). */
  brands: string[];
  /** A drink: values per 100 ml. */
  liquid: boolean;
  /** Label values per 100 g (or 100 ml); only those the database gives. */
  per100: Nutrients;
}

export type LookupResult =
  | { kind: 'found'; data: ScannedProductData }
  | { kind: 'not-found' }
  /** No connection. */
  | { kind: 'offline' }
  | { kind: 'error' };

const FIELDS = ['product_name', 'brands', 'quantity', 'product_quantity_unit', 'nutriments'];

/** Waits before each new try of a busy or unreachable Open Food Facts. */
export const LOOKUP_RETRY_DELAYS_MS = [1_000, 3_000];
/** How long one try may take. */
export const LOOKUP_TIMEOUT_MS = 8_000;

/** Statuses of a busy or failing server: worth another try. */
const BUSY = [429, 500, 502, 503, 504];

export interface LookupOptions {
  timeoutMs?: number;
  wait?: (ms: number) => Promise<void>;
}

class Retriable extends Error {}

export async function lookUpBarcode(
  barcode: string,
  options: LookupOptions = {},
): Promise<LookupResult> {
  const { timeoutMs = LOOKUP_TIMEOUT_MS, wait } = options;
  if (!navigator.onLine) return { kind: 'offline' };
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS.join(',')}`;

  const once = async (): Promise<LookupResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (response.status === 404) return { kind: 'not-found' };
      if (BUSY.includes(response.status)) throw new Retriable(`HTTP ${response.status}`);
      if (!response.ok) return { kind: 'error' };
      return parseProduct(await response.json());
    } catch (err) {
      if (err instanceof Retriable) throw err;
      // timed out, or the network failed while online: worth another try
      if (navigator.onLine) throw new Retriable(String(err));
      return { kind: 'offline' };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await withRetries(once, {
      delays: LOOKUP_RETRY_DELAYS_MS,
      retriable: (err) => err instanceof Retriable && navigator.onLine,
      ...(wait && { wait }),
    });
  } catch {
    return navigator.onLine ? { kind: 'error' } : { kind: 'offline' };
  }
}

/** Reads the API's answer: `{ status: 1, product: { … } }`, or status 0 when unknown. */
export function parseProduct(json: unknown): LookupResult {
  const answer = json as { status?: number; product?: Record<string, unknown> };
  if (answer?.status !== 1 || !answer.product) return { kind: 'not-found' };
  const p = answer.product;
  const name = typeof p.product_name === 'string' ? cleanText(p.product_name) : '';
  const brands = typeof p.brands === 'string' ? p.brands : '';
  const data: ScannedProductData = {
    ...(name && { name }),
    brands: brands
      .split(',')
      .map((b) => cleanText(b))
      .filter(Boolean),
    liquid: isLiquid(p),
    per100: per100((p.nutriments ?? {}) as Record<string, unknown>),
  };
  return { kind: 'found', data };
}

/**
 * The label values we track, per 100 g or ml: kcal (from kJ when only that is given), the
 * macros, fiber, salt (from sodium when only that is given: salt = sodium × 2.5) and alcohol
 * (Open Food Facts gives it as % vol). Open Food Facts gives no water.
 */
function per100(nutriments: Record<string, unknown>): Nutrients {
  const get = (key: string) => number(nutriments[key]);
  const values: Nutrients = {};
  const kcal = get('energy-kcal_100g');
  const kj = get('energy-kj_100g') ?? get('energy_100g');
  if (kcal !== undefined) values.kcal = kcal;
  else if (kj !== undefined) values.kcal = kj / 4.184;
  const protein = get('proteins_100g');
  const fat = get('fat_100g');
  const carbs = get('carbohydrates_100g');
  const fiber = get('fiber_100g');
  if (protein !== undefined) values.protein_g = protein;
  if (fat !== undefined) values.fat_g = fat;
  if (carbs !== undefined) values.carbs_g = carbs;
  if (fiber !== undefined) values.fiber_g = fiber;
  const salt = get('salt_100g');
  const sodium = get('sodium_100g');
  if (salt !== undefined) values.salt_g = salt;
  else if (sodium !== undefined) values.salt_g = sodium * 2.5;
  const alcohol = get('alcohol_100g');
  if (alcohol !== undefined) values.alcohol_g = alcoholGrams(alcohol);
  return values;
}

function number(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * A name for the food form: the product's name with its first brand, e.g. "Skyr Natur (Arla)";
 * empty when the database has neither.
 */
export function formName(data: ScannedProductData): string {
  const name = data.name ?? '';
  const brand = data.brands[0] ?? '';
  if (!brand) return name;
  if (!name) return brand;
  return nameKey(name).includes(nameKey(brand)) ? name : `${name} (${brand})`;
}

/** Drinks are sold by volume: their values are per 100 ml. */
function isLiquid(p: Record<string, unknown>): boolean {
  if (typeof p.product_quantity_unit === 'string') {
    return p.product_quantity_unit.trim().toLowerCase() === 'ml';
  }
  return typeof p.quantity === 'string' && /\d\s*(ml|cl|dl|l)\b/i.test(p.quantity);
}
