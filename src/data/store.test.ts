// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each test.
import 'fake-indexeddb/auto';
import { IDBFactory, forceCloseDatabase } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bread, egg, food, ing, meal, prefs, snapshot, unit, water } from '../core/testData';
import type { Food, Snapshot } from '../core/types';
import { createStore, freshData, type Result, type StoreOptions } from './store';

let factory: IDBFactory;
/** Each connection that a store opened, for forceCloseDatabase. */
let connections: IDBDatabase[];

/** A factory that keeps the connections that it opens. */
function spied(f: IDBFactory): IDBFactory {
  return {
    open: (name: string, version?: number) => {
      const request = f.open(name, version);
      request.addEventListener('success', () => connections.push(request.result));
      return request;
    },
    deleteDatabase: (name: string) => f.deleteDatabase(name),
    cmp: (a: unknown, b: unknown) => f.cmp(a, b),
    databases: () => f.databases(),
  } as IDBFactory;
}

beforeEach(() => {
  factory = new IDBFactory();
  connections = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A window: a store on the database `kcal` of this test. */
const windowAt = (options: StoreOptions = {}) =>
  createStore({ factory: spied(factory), ...options });

/** Opens `kcal` directly, at a version, with `upgrade`; then closes it. */
function rawDb(
  version: number,
  upgrade: (db: IDBDatabase, tx: IDBTransaction) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.open('kcal', version);
    request.onupgradeneeded = () => upgrade(request.result, request.transaction!);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}

/** The records of a store of `kcal` and its version, read directly. */
function rawRead(
  store: string,
): Promise<{ version: number; records: unknown[]; keys: IDBValidKey[] }> {
  return new Promise((resolve, reject) => {
    const request = factory.open('kcal');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(store, 'readonly');
      const all = tx.objectStore(store).getAll();
      const keys = tx.objectStore(store).getAllKeys();
      tx.oncomplete = () => {
        db.close();
        resolve({ version: db.version, records: all.result, keys: keys.result });
      };
    };
    request.onerror = () => reject(request.error);
  });
}

/** Writes a record directly, as a bug or another app could. */
function rawPut(store: string, value: unknown, key?: IDBValidKey): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.open('kcal');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

/** Foods in id order: the order in which a read gives them. */
const byId = (foods: Food[]) => foods.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`not ok: ${JSON.stringify(result)}`);
  return result.value;
}

/** A store with the data of `snapshot()` in it. */
async function withData(options: StoreOptions = {}) {
  const store = windowAt(options);
  value(await store.importAll(snapshot()));
  return store;
}

/** Makes the database at 3000 (0.3.0), as a 0.3.0 app would, with the data of `snapshot()`. */
async function databaseOf030(): Promise<void> {
  const store = await withData({ version: '0.3.0' });
  for (const db of connections) db.close();
  void store;
}

describe('open', () => {
  it('makes a new database with fresh data', async () => {
    const store = windowAt();
    const s = value(await store.read({}));
    expect(s.foods).toHaveLength(1);
    const [w] = s.foods;
    expect(w).toMatchObject({
      name: 'water',
      label: { is_base_in_ml: true },
      units: [],
      barcodes: [],
    });
    expect(s.goals).toEqual({ at_least: {}, at_most: {} });
    expect(s.preferences.quick_buttons).toEqual([
      { label: '💧', ingredient: { food_id: w!.id, amount: 250 } },
      { label: '🍽️' },
    ]);
    expect(s.meals).toEqual([]);
    expect((await rawRead('foods')).version).toBe(3003);
  });

  it("opens 0.2's database (only secrets) as new, and keeps secrets as they are", async () => {
    await rawDb(1, (db) => db.createObjectStore('secrets'));
    await rawPut('secrets', 'key-123', 'gemini');
    const store = windowAt();
    expect(value(await store.read({})).foods.map((f) => f.name)).toEqual(['water']);
    const secrets = await rawRead('secrets');
    expect(secrets).toEqual({ version: 3003, records: ['key-123'], keys: ['gemini'] });
  });

  it('upgrades a compatible older database: adds what the schema needs, changes no record', async () => {
    // A 0.3.0 database without the meals index.
    const s = snapshot();
    await rawDb(3000, (db, tx) => {
      db.createObjectStore('foods', { keyPath: 'id' }).createIndex('barcodes', 'barcodes', {
        multiEntry: true,
      });
      db.createObjectStore('meals', { keyPath: 'id' });
      db.createObjectStore('goals');
      db.createObjectStore('preferences');
      for (const f of s.foods) tx.objectStore('foods').put(f);
      for (const m of s.meals) tx.objectStore('meals').put(m);
      tx.objectStore('goals').put(s.goals, 'record');
      tx.objectStore('preferences').put(s.preferences, 'record');
    });
    const store = windowAt({ version: '0.3.3' });
    expect(value(await store.read({ since: 1795899000000 })).meals).toEqual([s.meals[1]]);
    expect(value(await store.read({}))).toEqual({ ...s, foods: byId(s.foods) });
    expect((await rawRead('meals')).version).toBe(3003);
  });

  it('stops at an older database that is not compatible: damaged, and the database stays', async () => {
    await databaseOf030();
    const store = windowAt({ version: '0.4.0' });
    expect(await store.read({})).toEqual({ ok: false, reason: 'damaged' });
    expect(await store.apply({}, { foods: [egg] })).toEqual({ ok: false, reason: 'damaged' });
    const foods = await rawRead('foods');
    expect(foods.version).toBe(3000);
    expect(foods.records).toEqual(byId(snapshot().foods));
  });

  it('gives newer for a newer database, on each call', async () => {
    await withData({ version: '0.3.4' });
    for (const db of connections) db.close();
    const store = windowAt();
    expect(await store.read({})).toEqual({ ok: false, reason: 'newer' });
    expect(await store.apply({}, {})).toEqual({ ok: false, reason: 'newer' });
    expect(await store.exportAll()).toEqual({ ok: false, reason: 'newer' });
    expect(await store.importAll(snapshot())).toEqual({ ok: false, reason: 'newer' });
    expect(await store.reset()).toEqual({ ok: false, reason: 'newer' });
  });
});

describe('apply', () => {
  const s = snapshot();
  const m1 = s.meals[0]!;

  describe('1. the shape of new', () => {
    it('gives invalid for a bad shape, and writes nothing', async () => {
      const store = await withData();
      const bad = { ...egg, units: [...egg.units, egg.units[0]!] };
      const result = await store.apply({ foods: [egg] }, { foods: [bad] });
      expect(result).toMatchObject({ ok: false, reason: 'invalid' });
      expect(value(await store.read({})).foods.find((f) => f.id === egg.id)).toEqual(egg);
    });

    it('gives invalid, not conflict, for a stale change with a bad shape', async () => {
      const store = await withData();
      value(await store.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'egg!' }] }));
      const result = await store.apply({ foods: [egg] }, { foods: [{ ...egg, name: 3 as never }] });
      expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    });

    it('needs each id of old in new', async () => {
      const store = await withData();
      expect(await store.apply({ foods: [egg], goals: s.goals }, { foods: [] })).toEqual({
        ok: false,
        reason: 'invalid',
        problems: ['old.foods[f:egg]: not in new', 'old.goals: not in new'],
      });
    });
  });

  describe('2. the touched entities', () => {
    it('gives ok without a write when the change was written before', async () => {
      const store = await withData();
      const next = { meals: [{ ...m1, consumed_at: 5 }] };
      value(await store.apply({ meals: [m1] }, next));
      expect(await store.apply({ meals: [m1] }, next)).toEqual({ ok: true, value: undefined });
    });

    it('compares normalized JSON: key order and undefined fields do not matter', async () => {
      const store = await withData();
      const reordered = {
        ingredients: m1.ingredients,
        consumed_at: m1.consumed_at,
        id: m1.id,
        deleted_at: undefined,
      };
      expect(
        await store.apply({ meals: [reordered as never] }, { meals: [{ ...m1, deleted_at: 9 }] }),
      ).toEqual({
        ok: true,
        value: undefined,
      });
    });

    it('gives conflict, by kind, for each entity that is not as in old', async () => {
      const store = await withData();
      const otherWindow = windowAt();
      value(
        await otherWindow.apply(
          { foods: [egg], goals: s.goals },
          { foods: [{ ...egg, name: 'eggs' }], goals: { at_least: {}, at_most: {} } },
        ),
      );
      const result = await store.apply(
        { foods: [egg, bread], meals: [m1], goals: s.goals },
        {
          foods: [
            { ...egg, name: 'egg 2' },
            { ...bread, name: 'bread 2' },
          ],
          meals: [{ ...m1, consumed_at: 1 }],
          goals: { at_least: { kcal: 1 }, at_most: {} },
        },
      );
      expect(result).toEqual({
        ok: false,
        reason: 'conflict',
        conflicts: { foods: ['f:egg'], goals: true },
      });
    });

    it('gives conflict for an added entity that is stored', async () => {
      const store = await withData();
      const result = await store.apply({}, { meals: [{ ...m1, consumed_at: 7 }] });
      expect(result).toEqual({ ok: false, reason: 'conflict', conflicts: { meals: ['m:1'] } });
    });

    it('gives conflict for an edited entity that is not stored', async () => {
      const store = windowAt();
      const result = await store.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'x' }] });
      expect(result).toEqual({ ok: false, reason: 'conflict', conflicts: { foods: ['f:egg'] } });
    });

    it('gives invalid for a food that drops a stored unit', async () => {
      const store = await withData();
      const result = await store.apply({ foods: [egg] }, { foods: [{ ...egg, units: [] }] });
      expect(result).toEqual({
        ok: false,
        reason: 'invalid',
        problems: ['foods[f:egg]: unit u:egg:L is gone (a unit is deleted, never removed)'],
      });
    });
  });

  describe('3. the parents', () => {
    it('gives conflict on a food that is neither stored nor in new', async () => {
      const store = await withData();
      const ghost = food('ghost', { kcal: 1 });
      const result = await store.apply(
        {},
        { meals: [meal('m:3', 1, [ing(ghost, 1), ing(egg, 1)])] },
      );
      expect(result).toEqual({ ok: false, reason: 'conflict', conflicts: { foods: ['f:ghost'] } });
    });

    it('takes a parent from new: a new food and its meal in one change', async () => {
      const store = await withData();
      const jam = food('jam', { kcal: 250 }, { units: [unit('jam', 'spoon', 15)] });
      const m3 = meal('m:3', 1, [ing(jam, 2, 'u:jam:spoon')]);
      value(await store.apply({}, { foods: [jam], meals: [m3] }));
      expect(value(await store.read({})).meals[0]).toEqual(m3);
    });

    it('gives invalid for a unit that the food does not have', async () => {
      const store = await withData();
      const result = await store.apply(
        {},
        { meals: [meal('m:3', 1, [ing(egg, 1, 'u:bread:slice')])] },
      );
      expect(result).toEqual({
        ok: false,
        reason: 'invalid',
        problems: ['meals[m:3].ingredients[0]: food f:egg has no unit u:bread:slice'],
      });
    });

    it('checks the parents of quick buttons', async () => {
      const store = await withData();
      const p = { quick_buttons: [{ label: '?', ingredient: ing(water, 1, 'u:none') }] };
      expect(await store.apply({ preferences: prefs() }, { preferences: p })).toMatchObject({
        ok: false,
        reason: 'invalid',
      });
    });

    it('keeps the hidden nutrients of the preferences, apart from the goals', async () => {
      const store = await withData();
      const p = { ...prefs(), hidden_nutrients: ['fat_g' as const, 'alcohol_g' as const] };
      value(await store.apply({ preferences: prefs() }, { preferences: p }));
      const s = value(await store.read({}));
      expect(s.preferences).toEqual(p);
      expect(s.goals).toEqual(snapshot().goals);
      const bad = { ...prefs(), hidden_nutrients: ['sugar_g'] } as never;
      expect(await store.apply({ preferences: p }, { preferences: bad })).toMatchObject({
        ok: false,
        reason: 'invalid',
      });
    });

    it('accepts a deleted food and a deleted unit as parents', async () => {
      const store = await withData();
      const gone: Food = { ...egg, deleted_at: 3, units: [{ ...egg.units[0]!, deleted_at: 3 }] };
      value(await store.apply({ foods: [egg] }, { foods: [gone] }));
      value(await store.apply({}, { meals: [meal('m:3', 1, [ing(egg, 1, 'u:egg:L')])] }));
    });
  });

  describe('4. the write', () => {
    it('writes new; a new apply with a new snapshot as old writes over the stored state', async () => {
      const a = await withData();
      const b = windowAt();
      value(await b.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'theirs' }] }));
      const mine = { ...egg, name: 'mine' };
      expect(await a.apply({ foods: [egg] }, { foods: [mine] })).toMatchObject({
        reason: 'conflict',
      });
      const fresh = value(await a.read({}));
      value(
        await a.apply({ foods: fresh.foods.filter((f) => f.id === egg.id) }, { foods: [mine] }),
      );
      expect(value(await b.read({})).foods.find((f) => f.id === egg.id)).toEqual(mine);
    });

    it('keeps deleted records, and an undelete removes deleted_at', async () => {
      const store = await withData();
      const deleted = { ...m1, deleted_at: 10 };
      value(await store.apply({ meals: [m1] }, { meals: [deleted] }));
      expect(value(await store.read({})).meals[0]).toEqual(deleted);
      value(await store.apply({ meals: [deleted] }, { meals: [m1] }));
      expect(value(await store.read({})).meals[0]).toEqual(m1);
    });
  });
});

describe('read', () => {
  // Meals at 10, 20, 20, 30; m:b and m:a at the same time, in id order.
  async function withMeals() {
    const store = await withData();
    const at = (id: string, t: number) => meal(id, t, [ing(water, 100)]);
    value(
      await store.importAll({
        ...snapshot(),
        meals: [at('m:d', 30), at('m:b', 20), at('m:c', 10), at('m:a', 20)],
      }),
    );
    const ids = async (range: object) => value(await store.read(range)).meals.map((m) => m.id);
    return { store, ids };
  }

  it('gives the meals of the range in consumed_at order, then id: since included, until not', async () => {
    const { ids } = await withMeals();
    expect(await ids({})).toEqual(['m:c', 'm:a', 'm:b', 'm:d']);
    expect(await ids({ since: 20 })).toEqual(['m:a', 'm:b', 'm:d']);
    expect(await ids({ until: 20 })).toEqual(['m:c']);
    expect(await ids({ since: 10, until: 30 })).toEqual(['m:c', 'm:a', 'm:b']);
    expect(await ids({ since: 20, until: 20 })).toEqual([]);
    expect(await ids({ since: 30, until: 10 })).toEqual([]);
  });

  it('adds the meals with the ids, on any day, each once, in the same order', async () => {
    const { ids } = await withMeals();
    expect(await ids({ since: 20, until: 30, ids: ['m:d', 'm:c'] })).toEqual([
      'm:c',
      'm:a',
      'm:b',
      'm:d',
    ]);
    // In the range too, or named twice: once.
    expect(await ids({ since: 20, ids: ['m:b', 'm:b'] })).toEqual(['m:a', 'm:b', 'm:d']);
    // Only by id: an empty range.
    expect(await ids({ since: 0, until: 0, ids: ['m:b'] })).toEqual(['m:b']);
    // An id that is not stored is not in the snapshot.
    expect(await ids({ since: 0, until: 0, ids: ['m:x', 'm:c'] })).toEqual(['m:c']);
  });

  it('gives a deleted meal by id, as stored', async () => {
    const store = await withData();
    const m = meal('m:50', 50, [ing(water, 100)]);
    value(await store.apply({}, { meals: [m] }));
    const gone = { ...m, deleted_at: 60 };
    value(await store.apply({ meals: [m] }, { meals: [gone] }));
    expect(value(await store.read({ since: 0, until: 1, ids: ['m:50'] })).meals).toEqual([gone]);
  });

  it('gives the whole library with each range, deleted records too', async () => {
    const store = await withData();
    const gone = { ...bread, deleted_at: 1 };
    value(await store.apply({ foods: [bread] }, { foods: [gone] }));
    const s = value(await store.read({ since: 0, until: 1 }));
    expect(s.meals).toEqual([]);
    expect(s.foods.find((f) => f.id === bread.id)).toEqual(gone);
    expect(s.goals).toEqual(snapshot().goals);
  });

  it('gives invalid for a time that is not a safe integer', async () => {
    const store = windowAt();
    expect(await store.read({ since: 1.5, until: NaN })).toEqual({
      ok: false,
      reason: 'invalid',
      problems: [
        'since: must be a time (an integer of milliseconds)',
        'until: must be a time (an integer of milliseconds)',
      ],
    });
  });

  it('gives invalid for an id that is not a non-empty string, and for ids that are not a list', async () => {
    const store = windowAt();
    expect(await store.read({ ids: ['m:1', '', 7 as never] })).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['ids[1]: must be a non-empty string', 'ids[2]: must be a non-empty string'],
    });
    expect(await store.read({ ids: 'm:1' as never })).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['ids: must be a list'],
    });
  });

  it('gives damaged for a record that fails the check, and for a reference that does not resolve', async () => {
    const store = await withData();
    await rawPut('foods', { ...egg, units: 'none' });
    expect(await store.read({})).toEqual({ ok: false, reason: 'damaged' });
    await rawPut('foods', egg);
    value(await store.read({}));
    await rawPut('meals', meal('m:9', 5, [ing(food('ghost', { kcal: 1 }), 1)]));
    expect(await store.read({})).toEqual({ ok: false, reason: 'damaged' });
    // Only the snapshot is checked: the bad meal is not in this range.
    value(await store.read({ since: 6 }));
    // A meal by id is in the snapshot: it is checked too.
    expect(await store.read({ since: 6, ids: ['m:9'] })).toEqual({ ok: false, reason: 'damaged' });
  });

  it('gives damaged when goals or preferences are not stored', async () => {
    const store = await withData();
    await new Promise<void>((resolve) => {
      const r = factory.open('kcal');
      r.onsuccess = () => {
        const tx = r.result.transaction('goals', 'readwrite');
        tx.objectStore('goals').clear();
        tx.oncomplete = () => {
          r.result.close();
          resolve();
        };
      };
    });
    expect(await store.read({})).toEqual({ ok: false, reason: 'damaged' });
  });
});

describe('importAll', () => {
  it('replaces all data with the records', async () => {
    const store = windowAt();
    value(await store.read({}));
    value(await store.importAll(snapshot()));
    const s = value(await store.read({}));
    expect(s.foods).toEqual(byId(snapshot().foods));
    expect(s.meals).toEqual(snapshot().meals);
    expect(s.goals).toEqual(snapshot().goals);
    expect(s.preferences).toEqual(snapshot().preferences);
  });

  it('checks all records first: refuses with the problems, and changes nothing', async () => {
    const store = await withData();
    const bad = { ...snapshot(), foods: [egg, { ...bread, id: '' }] } as Snapshot;
    const result = await store.importAll(bad);
    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['foods[1]: id must be a non-empty string'],
    });
    expect(value(await store.read({}))).toMatchObject({ meals: snapshot().meals });
  });

  it('needs each reference to resolve in the records, and all four kinds', async () => {
    const store = windowAt();
    const noBread = { ...snapshot(), foods: [water, egg] };
    expect(await store.importAll(noBread)).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['food f:bread: used, but not in the data'],
    });
    const noGoals: Partial<Snapshot> = snapshot();
    delete noGoals.goals;
    expect(await store.importAll(noGoals as Snapshot)).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['data: missing goals'],
    });
  });

  it('on an older database: deletes it, and creates it at this version with the records', async () => {
    await databaseOf030();
    const store = windowAt({ version: '0.4.0' });
    expect(await store.read({})).toEqual({ ok: false, reason: 'damaged' });
    const data = { ...snapshot(), meals: [] };
    value(await store.importAll(data));
    expect(value(await store.read({})).meals).toEqual([]);
    expect((await rawRead('foods')).version).toBe(4000);
  });
});

describe('exportAll', () => {
  it('gives all data, checked, meals in consumed_at order', async () => {
    const store = await withData();
    const out = value(await store.exportAll());
    expect(out.goals).toEqual(snapshot().goals);
    expect(out.preferences).toEqual(snapshot().preferences);
    expect(out.meals).toEqual(snapshot().meals);
    expect(out.foods.map((f) => f.id).sort()).toEqual(
      snapshot()
        .foods.map((f) => f.id)
        .sort(),
    );
  });

  it('gives damaged on data that fails the check', async () => {
    const store = await withData();
    await rawPut('foods', { ...egg, units: 'none' });
    expect(await store.exportAll()).toEqual({ ok: false, reason: 'damaged' });
  });

  it('gives damaged on an older database', async () => {
    await databaseOf030();
    const store = windowAt({ version: '0.4.0' });
    expect(await store.exportAll()).toEqual({ ok: false, reason: 'damaged' });
  });
});

describe('exportRescue', () => {
  it('gives each data store as stored, with the version, and no problems', async () => {
    const store = await withData();
    const out = value(await store.exportRescue());
    expect(out.version).toBe('kcal 0.3.3');
    expect(Object.keys(out.stores)).toEqual(['foods', 'meals', 'goals', 'preferences']);
    expect(out.stores.goals).toEqual([snapshot().goals]);
    expect(out.stores.meals).toEqual(snapshot().meals);
    expect(out.problems).toEqual([]);
  });

  it('gives damaged data too, with its problems; never secrets', async () => {
    await rawDb(1, (db) => db.createObjectStore('secrets'));
    await rawPut('secrets', 'key-123', 'gemini');
    const store = await withData();
    const bad = { ...egg, units: 'none' };
    await rawPut('foods', bad);
    expect(await store.read({})).toEqual({ ok: false, reason: 'damaged' });
    const out = value(await store.exportRescue());
    expect(out.stores.foods).toContainEqual(bad);
    expect(out.stores).not.toHaveProperty('secrets');
    expect(out.problems.length).toBeGreaterThan(0);
  });

  it('on an older database: each store at its own version (but secrets), not checked', async () => {
    await rawDb(1, (db) => db.createObjectStore('secrets'));
    await rawPut('secrets', 'key-123', 'gemini');
    await databaseOf030();
    const store = windowAt({ version: '0.4.0' });
    const out = value(await store.exportRescue());
    expect(out.version).toBe('kcal 0.3.0');
    expect(Object.keys(out.stores).sort()).toEqual(['foods', 'goals', 'meals', 'preferences']);
    expect(out.stores.meals).toEqual(snapshot().meals);
    expect(out.problems).toEqual([
      'the format kcal 0.3.0 is older, and this app (kcal 0.4.0) does not read it',
    ]);
    expect((await rawRead('foods')).version).toBe(3000);
  });
});

describe('reset', () => {
  it('replaces all data with fresh data', async () => {
    const store = await withData();
    value(await store.reset());
    const s = value(await store.read({}));
    expect(s.foods.map((f) => f.name)).toEqual(['water']);
    expect(s.meals).toEqual([]);
    expect(s.goals).toEqual({ at_least: {}, at_most: {} });
  });

  it('on an older database: deletes it, and creates it with fresh data', async () => {
    await databaseOf030();
    const store = windowAt({ version: '0.4.0' });
    value(await store.reset());
    expect(value(await store.read({})).meals).toEqual([]);
    expect((await rawRead('foods')).version).toBe(4000);
  });
});

describe('newId', () => {
  it('gives a new id each time', () => {
    const store = windowAt();
    const ids = new Set(Array.from({ length: 100 }, () => store.newId()));
    expect(ids.size).toBe(100);
  });

  it('fresh data is valid, with a new id each time', async () => {
    const store = windowAt();
    const a = freshData(store.newId);
    expect(a.foods[0]!.id).not.toBe(freshData(store.newId).foods[0]!.id);
    value(await store.importAll(a));
  });
});

describe('windows and failures', () => {
  it("shows another window's write in the next read", async () => {
    const a = await withData();
    const b = windowAt();
    value(await b.read({}));
    value(
      await a.apply({ goals: snapshot().goals }, { goals: { at_least: {}, at_most: { kcal: 1 } } }),
    );
    expect(value(await b.read({})).goals.at_most).toEqual({ kcal: 1 });
  });

  it('closes at versionchange, so a newer window can upgrade; then gives newer', async () => {
    const old = await withData();
    const newer = windowAt({ version: '0.3.4' });
    value(await newer.read({}));
    expect(await old.read({})).toEqual({ ok: false, reason: 'newer' });
    expect(await old.exportAll()).toEqual({ ok: false, reason: 'newer' });
    expect(await old.exportRescue()).toEqual({ ok: false, reason: 'newer' });
  });

  it('gives unavailable after the browser closes the connection, on each call', async () => {
    const store = await withData();
    forceCloseDatabase(connections[0] as never); // its types want fake-indexeddb's class
    expect(await store.read({})).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(await store.reset()).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('gives unavailable when the database does not open', async () => {
    const broken = {
      ...spied(factory),
      open: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    } as IDBFactory;
    const store = createStore({ factory: broken });
    expect(await store.read({})).toEqual({
      ok: false,
      reason: 'unavailable',
      message: 'SecurityError: blocked',
    });
  });

  it('gives storage when a write fails, writes nothing, and the next call works', async () => {
    const store = await withData();
    const put = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      if (++calls === 2) throw new DOMException('The disk is full', 'QuotaExceededError');
      return put.apply(this, args);
    });
    const jam = food('jam', { kcal: 250 });
    const result = await store.apply({}, { foods: [jam], meals: [meal('m:3', 1, [ing(jam, 1)])] });
    expect(result).toEqual({ ok: false, reason: 'storage', message: 'The disk is full' });
    vi.restoreAllMocks();
    const s = value(await store.read({}));
    expect(s.foods.map((f) => f.id)).not.toContain('f:jam');
    value(await store.apply({}, { foods: [jam] }));
  });

  it('gives unexpected for any other error, for that call only', async () => {
    const store = await withData();
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementationOnce(() => {
      throw new TypeError('a bug');
    });
    expect(await store.read({})).toEqual({ ok: false, reason: 'unexpected', message: 'a bug' });
    value(await store.read({}));
  });

  it('runs each apply in one transaction: two windows with the same old, one wins', async () => {
    const a = await withData();
    const b = windowAt();
    const [ra, rb] = await Promise.all([
      a.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'a' }] }),
      b.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'b' }] }),
    ]);
    expect([ra.ok, rb.ok].sort()).toEqual([false, true]);
    expect([ra, rb].find((r) => !r.ok)).toEqual({
      ok: false,
      reason: 'conflict',
      conflicts: { foods: ['f:egg'] },
    });
  });
});
