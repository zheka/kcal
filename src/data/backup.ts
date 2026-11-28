import { canonicalJson, compareCodeUnits } from '../core/canonical';
import type { Snapshot } from '../core/types';
import { compareSemver, isCompatible, parseSemver, parseVersionTag } from '../core/version';
import { FORMAT_VERSION, type Result, type StoredRecords } from './store';

/**
 * The backup file (docs/backup-format.md): written from the records that `exportAll` gives,
 * and read into the records that `importAll` takes. The records themselves are checked by the
 * store, not here.
 */

const OWN = parseSemver(FORMAT_VERSION)!;

/** The fields of a backup document, each present. */
const FIELDS = ['exported_at', 'foods', 'goals', 'meals', 'preferences', 'version'] as const;

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The list in a fixed order: by `key`, then by id, by code unit. A record without a key (only
 * in damaged data) goes after the others, in its stored order.
 */
function ordered(list: unknown[], key: (r: Rec) => number | string | undefined): unknown[] {
  const id = (r: unknown) => (isRecord(r) && typeof r.id === 'string' ? r.id : undefined);
  const keyOf = (r: unknown) => (isRecord(r) ? key(r) : undefined);
  const compare = (a: unknown, b: unknown): number => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka === undefined || kb === undefined)
      return (ka === undefined ? 1 : 0) - (kb === undefined ? 1 : 0);
    const byKey =
      typeof ka === 'number' && typeof kb === 'number'
        ? ka - kb
        : compareCodeUnits(String(ka), String(kb));
    return byKey || compareCodeUnits(id(a) ?? '', id(b) ?? '');
  };
  return list.toSorted(compare);
}

const byId = (r: Rec) => (typeof r.id === 'string' ? r.id : undefined);
const byTime = (r: Rec) => (Number.isFinite(r.consumed_at) ? (r.consumed_at as number) : undefined);

/**
 * The backup file of the records: canonical JSON, the same bytes for the same data but
 * `exported_at`. Damaged data is written as it is. An older database (another version) is
 * written as `{ exported_at, stores, version }`, each store as stored: the start of a move by
 * hand.
 */
export function backupJson(records: StoredRecords, exportedAt: number): string {
  const version = parseVersionTag(records.version);
  const { stores } = records;
  if (!version || compareSemver(version, OWN) !== 0) {
    return canonicalJson({ exported_at: exportedAt, stores, version: records.version });
  }
  return canonicalJson({
    exported_at: exportedAt,
    foods: ordered(stores.foods ?? [], byId),
    goals: stores.goals?.[0],
    meals: ordered(stores.meals ?? [], byTime),
    preferences: stores.preferences?.[0],
    version: records.version,
  });
}

const invalid = (problems: string[]): Result<never> => ({ ok: false, reason: 'invalid', problems });

/**
 * The records of a backup file, for `importAll`. All or nothing: a file with a problem is
 * refused with its problems; a newer file gives `newer` (update the app). Order is not data.
 */
export function readBackup(text: string): Result<Snapshot> {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    return invalid([`not JSON: ${(error as Error).message}`]);
  }
  if (!isRecord(doc)) return invalid(['the file must have a JSON object']);

  if (doc.version === undefined) return invalid(['no version: this is not a kcal file']);
  const version = parseVersionTag(doc.version);
  if (!version) return invalid([`version ${JSON.stringify(doc.version)}: this is not a kcal file`]);
  if (compareSemver(version, OWN) > 0) return { ok: false, reason: 'newer' };
  if (!isCompatible(version, OWN)) {
    return invalid([
      `version "${String(doc.version)}" is older, and this app (kcal ${FORMAT_VERSION}) does not read it: its data moves by hand`,
    ]);
  }

  const problems: string[] = [];
  for (const key of Object.keys(doc)) {
    if (!FIELDS.includes(key as never)) problems.push(`unknown field "${key}"`);
  }
  for (const key of FIELDS) {
    if (doc[key] === undefined) problems.push(`missing ${key}`);
  }
  if (doc.exported_at !== undefined && !Number.isSafeInteger(doc.exported_at)) {
    problems.push('exported_at must be a time (an integer of milliseconds)');
  }
  if (problems.length > 0) return invalid(problems);

  const { foods, goals, meals, preferences } = doc;
  return { ok: true, value: { foods, goals, meals, preferences } as Snapshot };
}
