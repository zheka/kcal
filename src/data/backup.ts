import { canonicalJson, compareCodeUnits } from '../core/canonical';
import type { Food, Meal, Snapshot } from '../core/types';
import { compareSemver, isCompatible, parseSemver, parseVersionTag } from '../core/version';
import { FORMAT_VERSION, type RescueData, type Result } from './store';

/**
 * The backup file (docs/backup-format.md): written from the records that `exportAll` gives,
 * and read into the records that `importAll` takes. The records themselves are checked by the
 * store, not here. Also the rescue file of damaged data, which is never read.
 */

const OWN = parseSemver(FORMAT_VERSION)!;

/** The fields of a backup document, each present. */
const FIELDS = ['exported_at', 'foods', 'goals', 'meals', 'preferences', 'version'] as const;

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

const byId = (a: Food, b: Food) => compareCodeUnits(a.id, b.id);
const byTime = (a: Meal, b: Meal) => a.consumed_at - b.consumed_at || compareCodeUnits(a.id, b.id);

/**
 * The backup file of checked data (`exportAll`): canonical JSON, the same bytes for the same
 * data but `exported_at`. Damaged data never gets here: it goes to `rescueJson`.
 */
export function backupJson(data: Snapshot, exportedAt: number): string {
  return canonicalJson({
    exported_at: exportedAt,
    foods: data.foods.toSorted(byId),
    goals: data.goals,
    meals: data.meals.toSorted(byTime),
    preferences: data.preferences,
    version: `kcal ${FORMAT_VERSION}`,
  });
}

/**
 * The rescue file of a rescue export (docs/backup-format.md, The rescue file): each store as
 * stored, at the database's version, and the check's problems. Import refuses it.
 */
export function rescueJson(rescue: RescueData, exportedAt: number): string {
  const { problems, stores, version } = rescue;
  return canonicalJson({ exported_at: exportedAt, problems, stores, version });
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
  if (doc.stores !== undefined) {
    return invalid(['this file is not a backup: it is a rescue file of damaged data']);
  }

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
