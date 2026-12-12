import { normalizedJson } from '../core/canonical';
import { byTime } from '../core/nutrition';
import { isValidDate } from '../core/time';
import type { Entities, Food, Ingredient, Meal, Snapshot } from '../core/types';
import { checkEntities, checkParents, checkUnitsKept } from '../core/validate';
import { fromDbVersion, isCompatible, parseSemver, toDbVersion, versionTag } from '../core/version';
import { converterFor, type Converter } from './convert';

/**
 * The store: the only user of the IndexedDB database `kcal` (docs/storage.md). One function for
 * each transaction. It opens the database at the first call, and turns each error into a
 * result: nothing throws to the callers. It keeps no data and has no signals.
 */

/** The format version of the stored data and of the backup. */
export const FORMAT_VERSION = '0.4.0';

/**
 * The meals of a read: those of the range of local dates (`from` included, `to` not: each meal
 * whose `consumed_at` starts with a date in it), and those with the ids.
 */
export type MealQuery = { from?: string; to?: string; ids?: string[] };
export type Conflicts = { foods?: string[]; meals?: string[]; goals?: true; preferences?: true };
export type Failure =
  | { ok: false; reason: 'conflict'; conflicts: Conflicts }
  | { ok: false; reason: 'invalid'; problems: string[] }
  | { ok: false; reason: 'storage' | 'unavailable' | 'unexpected'; message: string }
  | { ok: false; reason: 'newer' | 'damaged' };
export type Result<T = void> = { ok: true; value: T } | Failure;
/** A rescue export: each store as stored, at the database's version, and the check's problems. */
export type RescueData = { version: string; stores: Record<string, unknown[]>; problems: string[] };

export interface Store {
  newId(): string;
  read(query: MealQuery): Promise<Result<Snapshot>>;
  apply(old: Entities, next: Entities): Promise<Result>;
  importAll(all: Snapshot): Promise<Result>;
  exportAll(): Promise<Result<Snapshot>>;
  exportRescue(): Promise<Result<RescueData>>;
  reset(): Promise<Result>;
}

export interface StoreOptions {
  /** Default: the browser's `indexedDB`. */
  factory?: IDBFactory;
  /** Default: `kcal`. */
  name?: string;
  /** The format version of this app. Default: `FORMAT_VERSION`. */
  version?: string;
}

/** The data stores: the global operations touch only these. */
const DATA_STORES = ['foods', 'meals', 'goals', 'preferences'] as const;
/** The key of the one record of `goals` and of `preferences`. */
const ONE = 'record';
/** 0.2's API keys: kept in `kcal`, never read or exported. */
const SECRETS = 'secrets';

/** The data of a new database and of a reset: water, no goals, two quick buttons. */
export function freshData(newId: () => string): Snapshot {
  const water: Food = {
    id: newId(),
    name: 'water',
    barcodes: [],
    label: {
      is_base_in_ml: true,
      per_100: {
        kcal: 0,
        protein_g: 0,
        fat_g: 0,
        carbs_g: 0,
        fiber_g: 0,
        salt_g: 0,
        water_ml: 100,
        alcohol_g: 0,
      },
    },
    units: [],
  };
  return {
    foods: [water],
    meals: [],
    goals: { at_least: {}, at_most: {} },
    preferences: {
      quick_buttons: [
        { label: '💧', ingredient: { food_id: water.id, amount: 250 } },
        { label: '🍽️' },
      ],
    },
  };
}

/** The result of a request. Code after `await` runs while the transaction is still active. */
function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Runs `work` in one transaction on the data stores. `work` waits only for IndexedDB requests
 * (rule 2). If it throws, the transaction aborts: nothing is written.
 */
async function inTransaction<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(DATA_STORES, mode);
  const finished = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? new DOMException('The transaction was aborted', 'AbortError'));
  });
  finished.catch(() => {}); // awaited below; a failure of `work` comes first
  try {
    const value = await work(tx);
    await finished;
    return value;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // already finished or aborted
    }
    throw error;
  }
}

function writeAll(tx: IDBTransaction, data: Snapshot): void {
  for (const food of data.foods) tx.objectStore('foods').put(food);
  for (const meal of data.meals) tx.objectStore('meals').put(meal);
  tx.objectStore('goals').put(data.goals, ONE);
  tx.objectStore('preferences').put(data.preferences, ONE);
}

/** Creates what the schema needs and is not there yet. Never changes records. */
function createSchema(db: IDBDatabase, tx: IDBTransaction): void {
  const has = (name: string) => db.objectStoreNames.contains(name);
  if (!has('foods')) db.createObjectStore('foods', { keyPath: 'id' });
  if (!has('meals')) db.createObjectStore('meals', { keyPath: 'id' });
  if (!has('goals')) db.createObjectStore('goals');
  if (!has('preferences')) db.createObjectStore('preferences');
  const foods = tx.objectStore('foods');
  if (!foods.indexNames.contains('barcodes')) {
    foods.createIndex('barcodes', 'barcodes', { multiEntry: true });
  }
  const meals = tx.objectStore('meals');
  if (!meals.indexNames.contains('consumed_at')) meals.createIndex('consumed_at', 'consumed_at');
}

/** The ids of the foods that the ingredients of `entities` use. */
function usedFoodIds(entities: Entities): Set<string> {
  const ingredients: Ingredient[] = [
    ...(entities.meals ?? []).flatMap((m) => m.ingredients),
    ...(entities.preferences?.quick_buttons ?? []).flatMap((b) =>
      b.ingredient ? [b.ingredient] : [],
    ),
  ];
  return new Set(ingredients.map((i) => i.food_id));
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** That `old` names entities, and that `next` has each of them. */
function checkOld(old: unknown, next: Entities): string[] {
  if (!isRecord(old)) return ['old: must be an object'];
  const problems: string[] = [];
  for (const kind of ['foods', 'meals'] as const) {
    const list = old[kind];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      problems.push(`old.${kind}: must be a list`);
      continue;
    }
    const ids = new Set((next[kind] ?? []).map((e) => e.id));
    list.forEach((e: unknown, i) => {
      const id = isRecord(e) ? e.id : undefined;
      if (typeof id !== 'string') problems.push(`old.${kind}[${i}]: id must be a string`);
      else if (!ids.has(id)) problems.push(`old.${kind}[${id}]: not in new`);
    });
  }
  for (const kind of ['goals', 'preferences'] as const) {
    if (old[kind] !== undefined && next[kind] === undefined)
      problems.push(`old.${kind}: not in new`);
  }
  for (const key of Object.keys(old)) {
    if (old[key] !== undefined && !DATA_STORES.includes(key as never)) {
      problems.push(`old: unknown field "${key}"`);
    }
  }
  return problems;
}

/** That the query's dates are real dates, and its ids non-empty strings. */
function checkQuery(query: MealQuery): string[] {
  const problems = (['from', 'to'] as const)
    .filter((k) => query[k] !== undefined && !isValidDate(query[k]!))
    .map((k) => `${k}: must be a date (YYYY-MM-DD)`);
  const { ids } = query as { ids?: unknown };
  if (ids === undefined) return problems;
  if (!Array.isArray(ids)) return [...problems, 'ids: must be a list'];
  ids.forEach((id: unknown, i) => {
    if (typeof id !== 'string' || id === '') problems.push(`ids[${i}]: must be a non-empty string`);
  });
  return problems;
}

/** The checks of a whole snapshot (read, import): shapes, then references. */
function checkSnapshot(data: unknown, where: string): string[] {
  if (!isRecord(data)) return [`${where}: must be an object`];
  const missing = DATA_STORES.filter((k) => data[k] === undefined).map(
    (k) => `${where}: missing ${k}`,
  );
  const problems = [...missing, ...checkEntities(data)];
  if (problems.length > 0) return problems;
  const snapshot = data as unknown as Snapshot;
  const foods = new Map(snapshot.foods.map((f) => [f.id, f]));
  const parents = checkParents(snapshot, (id) => foods.get(id));
  return [
    ...parents.missing.map((id) => `food ${id}: used, but not in the data`),
    ...parents.problems,
  ];
}

/** All data of the stores, in snapshot order. Not checked: the shapes are those stored. */
async function readAll(tx: IDBTransaction): Promise<Snapshot> {
  const [foods, meals, goals, preferences] = await Promise.all([
    done(tx.objectStore('foods').getAll()),
    done(tx.objectStore('meals').getAll()),
    done(tx.objectStore('goals').get(ONE)),
    done(tx.objectStore('preferences').get(ONE)),
  ]);
  return { foods, meals, goals, preferences };
}

const failure = {
  newer: { ok: false, reason: 'newer' } as const,
  damaged: { ok: false, reason: 'damaged' } as const,
  unavailable: (message: string) => ({ ok: false, reason: 'unavailable', message }) as const,
  invalid: (problems: string[]) => ({ ok: false, reason: 'invalid', problems }) as const,
};
const OK: Result = { ok: true, value: undefined };

/**
 * What the start gave: an open database, an older one whose upgrade failed (with why), or a
 * failure.
 */
type State =
  | { kind: 'open'; db: IDBDatabase }
  | { kind: 'older'; problems: string[] }
  | { kind: 'failed'; failure: Failure };

/**
 * The upgrade of an older database that is not compatible, in its versionchange transaction:
 * converts all records, checks them as import does, and writes them. Gives the problems that
 * stop it; then the caller aborts the upgrade, and the database stays as it was.
 */
async function convertAll(tx: IDBTransaction, converter: Converter): Promise<string[]> {
  const converted = converter(await readAll(tx));
  if (!converted.ok) return converted.problems;
  const problems = checkSnapshot(converted.value, 'data');
  if (problems.length > 0) return problems;
  for (const store of DATA_STORES) tx.objectStore(store).clear();
  writeAll(tx, converted.value as Snapshot);
  return [];
}

export function createStore(options: StoreOptions = {}): Store {
  const factory = options.factory ?? indexedDB;
  const name = options.name ?? 'kcal';
  const parsed = parseSemver(options.version ?? FORMAT_VERSION);
  if (!parsed) throw new Error(`not a format version: ${options.version}`);
  const semver = parsed;
  const version = toDbVersion(semver);
  const ownTag = versionTag(semver);
  const newId = () => crypto.randomUUID();

  let state: Promise<State> | undefined;
  const fail = (f: Failure) => {
    state = Promise.resolve({ kind: 'failed', failure: f });
  };

  /** Opens `kcal` at this version. A new database gets `initial`, or fresh data. */
  function open(initial?: Snapshot): Promise<State> {
    return new Promise((resolve) => {
      /** Why the upgrade of an older database stopped. */
      let older: string[] | undefined;
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(name, version);
      } catch (error) {
        resolve({ kind: 'failed', failure: failure.unavailable(String(error)) });
        return;
      }
      request.onupgradeneeded = (event) => {
        const db = request.result;
        const tx = request.transaction!;
        if (!DATA_STORES.some((s) => db.objectStoreNames.contains(s))) {
          // A new database, or 0.2's (only `secrets`, which stays as it is).
          createSchema(db, tx);
          writeAll(tx, initial ?? freshData(newId));
        } else if (isCompatible(fromDbVersion(event.oldVersion), semver)) {
          createSchema(db, tx);
        } else {
          const oldTag = versionTag(fromDbVersion(event.oldVersion));
          const stop = (problems: string[]) => {
            older = [
              `the format ${oldTag} is older, and this app (${ownTag}) did not convert it`,
              ...problems,
            ];
            try {
              tx.abort();
            } catch {
              // already finished or aborted
            }
          };
          const converter = converterFor(fromDbVersion(event.oldVersion));
          if (!converter) {
            stop(['this app has no converter for it']);
            return;
          }
          createSchema(db, tx);
          convertAll(tx, converter).then(
            (problems) => problems.length > 0 && stop(problems),
            (error: unknown) => stop([`the upgrade failed: ${String(error)}`]),
          );
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close(); // so that the newer tab can upgrade
          fail(failure.newer);
        };
        db.onclose = () => fail(failure.unavailable('The browser closed the database.'));
        resolve({ kind: 'open', db });
      };
      request.onerror = (event) => {
        event.preventDefault();
        const error = request.error;
        if (older) resolve({ kind: 'older', problems: older });
        else if (error?.name === 'VersionError')
          resolve({ kind: 'failed', failure: failure.newer });
        else
          resolve({
            kind: 'failed',
            failure: failure.unavailable(error?.message ?? 'The database did not open.'),
          });
      };
    });
  }

  function deleteDatabase(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = factory.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  const current = (): Promise<State> => (state ??= open());

  /** Runs `call`, and turns an error into a failure: a closed connection gives the state. */
  async function guarded<T>(call: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await call();
    } catch (error) {
      const now = await current();
      if (now.kind === 'failed') return now.failure;
      const e = error as { name?: string; message?: string } | null;
      const message = e?.message ?? String(error);
      if (e?.name === 'QuotaExceededError') return { ok: false, reason: 'storage', message };
      return { ok: false, reason: 'unexpected', message };
    }
  }

  /** On an older database: deletes it, and creates it at this version with `data`. */
  async function replaceOlder(data: Snapshot): Promise<Result> {
    await deleteDatabase();
    const opened = await open(data);
    state = Promise.resolve(opened);
    return opened.kind === 'failed' ? opened.failure : OK;
  }

  async function replaceAll(data: Snapshot): Promise<Result> {
    const s = await current();
    if (s.kind === 'failed') return s.failure;
    if (s.kind === 'older') return replaceOlder(data);
    return inTransaction(s.db, 'readwrite', async (tx) => {
      for (const store of DATA_STORES) tx.objectStore(store).clear();
      writeAll(tx, data);
      return OK;
    });
  }

  return {
    newId,

    read: (query) =>
      guarded(async () => {
        const problems = checkQuery(query);
        if (problems.length > 0) return failure.invalid(problems);
        const s = await current();
        if (s.kind === 'failed') return s.failure;
        if (s.kind === 'older') return failure.damaged;

        // The index is by the string: a time on a date sorts after the date itself and before
        // the next date, so the dates bound the range.
        const { from, to } = query;
        const ids = [...new Set(query.ids ?? [])];
        const empty = from !== undefined && to !== undefined && from >= to;
        const keys = empty
          ? undefined
          : from !== undefined && to !== undefined
            ? IDBKeyRange.bound(from, to, false, true)
            : from !== undefined
              ? IDBKeyRange.lowerBound(from)
              : to !== undefined
                ? IDBKeyRange.upperBound(to, true)
                : undefined;
        const data = await inTransaction(s.db, 'readonly', async (tx) => {
          const meals = tx.objectStore('meals');
          const [foods, goals, preferences, inRange, named] = await Promise.all([
            done(tx.objectStore('foods').getAll()),
            done(tx.objectStore('goals').get(ONE)),
            done(tx.objectStore('preferences').get(ONE)),
            empty ? [] : done<Meal[]>(meals.index('consumed_at').getAll(keys)),
            Promise.all(ids.map((id) => done<Meal | undefined>(meals.get(id)))),
          ]);
          // The index gives the range in consumed_at order, then id. A meal by id that is not
          // in the range is added; then the order is made again.
          const inRangeIds = new Set(inRange.map((m) => m.id));
          const added = named.filter((m): m is Meal => m !== undefined && !inRangeIds.has(m.id));
          return {
            foods,
            goals,
            preferences,
            meals: [...inRange, ...added],
            sort: added.length > 0,
          };
        });
        const { sort, ...snapshot } = data;
        if (checkSnapshot(snapshot, 'snapshot').length > 0) return failure.damaged;
        if (sort) snapshot.meals.sort(byTime);
        return { ok: true, value: snapshot as Snapshot };
      }),

    apply: (old, next) =>
      guarded(async () => {
        // 1. The shape of `new`: it reads nothing.
        const shape = checkEntities(next);
        const problems = shape.length > 0 ? shape : checkOld(old, next);
        if (problems.length > 0) return failure.invalid(problems);
        const s = await current();
        if (s.kind === 'failed') return s.failure;
        if (s.kind === 'older') return failure.damaged;

        return inTransaction(s.db, 'readwrite', async (tx): Promise<Result> => {
          // 2. The touched entities: as in `new` (written before), or as in `old`.
          const foods = tx.objectStore('foods');
          const meals = tx.objectStore('meals');
          const nextFoods = next.foods ?? [];
          const nextMeals = next.meals ?? [];
          const [storedFoods, storedMeals, storedGoals, storedPreferences] = await Promise.all([
            Promise.all(nextFoods.map((f) => done<Food | undefined>(foods.get(f.id)))),
            Promise.all(nextMeals.map((m) => done(meals.get(m.id)))),
            next.goals ? done(tx.objectStore('goals').get(ONE)) : undefined,
            next.preferences ? done(tx.objectStore('preferences').get(ONE)) : undefined,
          ]);
          const same = (a: unknown, b: unknown) => normalizedJson(a) === normalizedJson(b);
          const pairs = [
            ...nextFoods.map((f, i) => [storedFoods[i], f] as const),
            ...nextMeals.map((m, i) => [storedMeals[i], m] as const),
            ...(next.goals ? [[storedGoals, next.goals] as const] : []),
            ...(next.preferences ? [[storedPreferences, next.preferences] as const] : []),
          ];
          if (pairs.every(([stored, n]) => same(stored, n))) return OK;

          const byId = <T extends { id: string }>(list: T[] | undefined) =>
            new Map((list ?? []).map((e) => [e.id, e]));
          const oldFoods = byId(old.foods);
          const oldMeals = byId(old.meals);
          const conflicts: Conflicts = {};
          const foodConflicts = nextFoods
            .filter((f, i) => !same(storedFoods[i], oldFoods.get(f.id)))
            .map((f) => f.id);
          const mealConflicts = nextMeals
            .filter((m, i) => !same(storedMeals[i], oldMeals.get(m.id)))
            .map((m) => m.id);
          if (foodConflicts.length > 0) conflicts.foods = foodConflicts;
          if (mealConflicts.length > 0) conflicts.meals = mealConflicts;
          if (next.goals && !same(storedGoals, old.goals)) conflicts.goals = true;
          if (next.preferences && !same(storedPreferences, old.preferences))
            conflicts.preferences = true;
          if (Object.keys(conflicts).length > 0)
            return { ok: false, reason: 'conflict', conflicts };

          const unitsGone = nextFoods.flatMap((f, i) => {
            const stored = storedFoods[i];
            return stored ? checkUnitsKept(stored, f) : [];
          });
          if (unitsGone.length > 0) return failure.invalid(unitsGone);

          // 3. The parents: in `new`, else stored.
          const parents = new Map(nextFoods.map((f) => [f.id, f]));
          const toRead = [...usedFoodIds(next)].filter((id) => !parents.has(id));
          const read = await Promise.all(toRead.map((id) => done<Food | undefined>(foods.get(id))));
          read.forEach((f) => f && parents.set(f.id, f));
          const { missing, problems: units } = checkParents(next, (id) => parents.get(id));
          if (missing.length > 0)
            return { ok: false, reason: 'conflict', conflicts: { foods: missing } };
          if (units.length > 0) return failure.invalid(units);

          // 4. The write.
          for (const f of nextFoods) foods.put(f);
          for (const m of nextMeals) meals.put(m);
          if (next.goals) tx.objectStore('goals').put(next.goals, ONE);
          if (next.preferences) tx.objectStore('preferences').put(next.preferences, ONE);
          return OK;
        });
      }),

    importAll: (all) =>
      guarded(async () => {
        const problems = checkSnapshot(all, 'data');
        if (problems.length > 0) return failure.invalid(problems);
        return replaceAll(all);
      }),

    reset: () => guarded(() => replaceAll(freshData(newId))),

    exportAll: () =>
      guarded(async () => {
        const s = await current();
        if (s.kind === 'failed') return s.failure;
        if (s.kind === 'older') return failure.damaged;
        const all = await inTransaction(s.db, 'readonly', readAll);
        if (checkSnapshot(all, 'data').length > 0) return failure.damaged;
        all.meals.sort(byTime);
        return { ok: true, value: all };
      }),

    exportRescue: () =>
      guarded(async () => {
        const s = await current();
        if (s.kind === 'failed') return s.failure;
        if (s.kind === 'open') {
          const { stores, all } = await inTransaction(s.db, 'readonly', async (tx) => {
            const lists = await Promise.all(
              DATA_STORES.map((n) => done(tx.objectStore(n).getAll())),
            );
            return {
              stores: Object.fromEntries(DATA_STORES.map((n, i) => [n, lists[i]!])),
              all: await readAll(tx),
            };
          });
          const problems = checkSnapshot(all, 'data');
          return { ok: true, value: { version: ownTag, stores, problems } };
        }
        // An older database: at its own version, each store as stored (but `secrets`).
        const db = await done(factory.open(name));
        try {
          const names = [...db.objectStoreNames].filter((n) => n !== SECRETS);
          const tx = db.transaction(names, 'readonly');
          const lists = await Promise.all(names.map((n) => done(tx.objectStore(n).getAll())));
          const stores = Object.fromEntries(names.map((n, i) => [n, lists[i]!]));
          const old = versionTag(fromDbVersion(db.version));
          return { ok: true, value: { version: old, stores, problems: s.problems } };
        } finally {
          db.close();
        }
      }),
  };
}
