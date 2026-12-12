import { isValidTime, toTime } from '../core/time';
import type { Semver } from '../core/version';

/**
 * The converters (docs/storage.md, Converters; docs/convert.md): one for each older minor,
 * straight to the current format. Each is a pure, synchronous function on the records of each
 * store, so it runs in the upgrade transaction and in import alike. It fails, with its
 * problems, on a value that it cannot convert; it does not check the rest: the check of this
 * version does, after it. At each new minor, each converter changes to give the new format.
 */

/** The records of each data store, as stored or as in a backup file: not checked. */
export type Records = { foods: unknown; meals: unknown; goals: unknown; preferences: unknown };
export type Converted = { ok: true; value: Records } | { ok: false; problems: string[] };
export type Converter = (records: Records) => Converted;

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Where a record of a list is: by its id, if it has one, else by its index. */
function at(list: string, value: unknown, index: number): string {
  const id = isRecord(value) ? value.id : undefined;
  return typeof id === 'string' && id !== '' ? `${list}[${id}]` : `${list}[${index}]`;
}

/**
 * A 0.3 time (Unix milliseconds) as a time string, in the device's zone at that moment; null
 * if it is not a safe integer or the string falls outside years 0 to 9999.
 */
function timeOfMs(value: unknown): string | null {
  if (!Number.isSafeInteger(value)) return null;
  const date = new Date(value as number);
  if (Number.isNaN(date.getTime())) return null;
  const time = toTime(date);
  return isValidTime(time) ? time : null;
}

/** `rec` with its time fields converted; a time that does not convert is a problem. */
function withTimes(rec: Rec, keys: readonly string[], where: string, problems: string[]): Rec {
  const next = { ...rec };
  for (const key of keys) {
    if (rec[key] === undefined) continue;
    const time = timeOfMs(rec[key]);
    if (time === null)
      problems.push(`${where}: ${key} is not a time of 0.3 (an integer of milliseconds)`);
    else next[key] = time;
  }
  return next;
}

/**
 * 0.3 (each 0.3.x) → 0.4.0: each Unix millisecond time becomes a time string, in the device's
 * zone at that moment: `consumed_at` and `deleted_at` of meals, `deleted_at` of foods and of
 * their units. Everything else is copied as it is.
 */
const from03: Converter = (records) => {
  const problems: string[] = [];
  const foods = Array.isArray(records.foods)
    ? records.foods.map((food: unknown, i) => {
        if (!isRecord(food)) return food;
        const where = at('foods', food, i);
        const next = withTimes(food, ['deleted_at'], where, problems);
        if (Array.isArray(food.units)) {
          next.units = food.units.map((unit: unknown, j) =>
            isRecord(unit)
              ? withTimes(unit, ['deleted_at'], `${where}.units[${j}]`, problems)
              : unit,
          );
        }
        return next;
      })
    : records.foods;
  const meals = Array.isArray(records.meals)
    ? records.meals.map((meal: unknown, i) =>
        isRecord(meal)
          ? withTimes(meal, ['consumed_at', 'deleted_at'], at('meals', meal, i), problems)
          : meal,
      )
    : records.meals;
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { ...records, foods, meals } };
};

/** The converter of an older format, straight to the current one; none if there is none. */
export function converterFor([major, minor]: Semver): Converter | undefined {
  if (major === 0 && minor === 3) return from03;
  return undefined;
}
