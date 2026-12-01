import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { bread, egg, ing, meal, snapshot, water } from '../core/testData';
import type { Snapshot } from '../core/types';
import { backupJson, readBackup } from './backup';
import { createStore, type Result, type StoredRecords } from './store';

const AT = 1795895103207;

/** The records that `exportAll` gives for a snapshot. */
const records = (s: Snapshot): StoredRecords => ({
  version: 'kcal 0.3.3',
  stores: { foods: s.foods, meals: s.meals, goals: [s.goals], preferences: [s.preferences] },
});

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`not ok: ${JSON.stringify(result)}`);
  return result.value;
}

describe('backupJson', () => {
  it('writes the document: fields in order, lists in order, 2 spaces, a final newline', () => {
    const s: Snapshot = {
      foods: [water],
      meals: [meal('m:1', 5, [ing(water, 250)])],
      goals: { at_least: {}, at_most: { kcal: 2000 } },
      preferences: { quick_buttons: [{ label: '🍽️' }] },
    };
    expect(backupJson(records(s), AT)).toBe(`{
  "exported_at": ${AT},
  "foods": [
    {
      "barcodes": [],
      "id": "f:water",
      "label": {
        "is_base_in_ml": true,
        "per_100": {
          "kcal": 0,
          "water_ml": 100
        }
      },
      "name": "water",
      "units": []
    }
  ],
  "goals": {
    "at_least": {},
    "at_most": {
      "kcal": 2000
    }
  },
  "meals": [
    {
      "consumed_at": 5,
      "id": "m:1",
      "ingredients": [
        {
          "amount": 250,
          "food_id": "f:water"
        }
      ]
    }
  ],
  "preferences": {
    "quick_buttons": [
      {
        "label": "🍽️"
      }
    ]
  },
  "version": "kcal 0.3.3"
}
`);
  });

  it('writes each list, also when empty', () => {
    const empty = {
      foods: [],
      meals: [],
      goals: { at_least: {}, at_most: {} },
      preferences: { quick_buttons: [] },
    };
    expect(JSON.parse(backupJson(records(empty), AT))).toEqual({
      ...empty,
      exported_at: AT,
      version: 'kcal 0.3.3',
    });
  });

  it('gives the same bytes for the same data in another order; keeps the order of user lists', () => {
    const s = snapshot();
    const shuffled: Snapshot = { ...s, foods: s.foods.toReversed(), meals: s.meals.toReversed() };
    expect(backupJson(records(shuffled), AT)).toBe(backupJson(records(s), AT));
    const doc = JSON.parse(backupJson(records(s), AT));
    expect(doc.foods.map((f: { id: string }) => f.id)).toEqual(['f:bread', 'f:egg', 'f:water']);
    expect(doc.meals[0].ingredients).toEqual(s.meals[0]!.ingredients);
  });

  it('orders meals by consumed_at, then id, by code unit', () => {
    const at = (id: string, t: number) => meal(id, t, []);
    const s = { ...snapshot(), meals: [at('m:b', 2), at('m:Z', 2), at('m:a', 1), at('m:c', 10)] };
    const ids = JSON.parse(backupJson(records(s), AT)).meals.map((m: { id: string }) => m.id);
    expect(ids).toEqual(['m:a', 'm:Z', 'm:b', 'm:c']);
  });

  it('writes damaged data as it is', () => {
    const stores = {
      foods: [{ name: 'no id' }, egg, 7],
      meals: [{ id: 'm:x' }, meal('m:1', 1, [])],
      goals: [],
      preferences: [],
    };
    const doc = JSON.parse(backupJson({ version: 'kcal 0.3.3', stores }, AT));
    expect(doc.foods).toEqual([egg, { name: 'no id' }, 7]);
    expect(doc.meals).toEqual([meal('m:1', 1, []), { id: 'm:x' }]);
    expect(doc).not.toHaveProperty('goals');
  });

  it('writes an older database as its stores, with its version', () => {
    const stores = { products: [{ id: 'p' }], settings: [{}] };
    expect(JSON.parse(backupJson({ version: 'kcal 0.2.0', stores }, AT))).toEqual({
      exported_at: AT,
      stores,
      version: 'kcal 0.2.0',
    });
  });
});

describe('readBackup', () => {
  const file = (patch: Record<string, unknown> = {}) =>
    JSON.stringify({ ...JSON.parse(backupJson(records(snapshot()), AT)), ...patch });

  it('gives the records of a file', () => {
    const { meals, goals, preferences } = snapshot();
    expect(value(readBackup(file()))).toEqual({
      foods: [bread, egg, water],
      meals,
      goals,
      preferences,
    });
  });

  it('refuses what is not a kcal file', () => {
    expect(readBackup('{')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(readBackup('[]')).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['the file must have a JSON object'],
    });
    expect(readBackup('{}')).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['no version: this is not a kcal file'],
    });
    expect(readBackup(file({ version: 'clog 0.3.0' }))).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['version "clog 0.3.0": this is not a kcal file'],
    });
  });

  it('gives newer for a newer file, also a compatible one', () => {
    expect(readBackup(file({ version: 'kcal 0.4.0' }))).toEqual({ ok: false, reason: 'newer' });
    expect(readBackup(file({ version: 'kcal 0.3.4' }))).toEqual({ ok: false, reason: 'newer' });
  });

  it('refuses an older file that is not compatible: its data moves by hand', () => {
    expect(readBackup('{"version":"kcal 0.2.0","exportedAt":"2026-11-17T07:30:41.512Z"}')).toEqual({
      ok: false,
      reason: 'invalid',
      problems: [
        'version "kcal 0.2.0" is older, and this app (kcal 0.3.3) does not read it: its data moves by hand',
      ],
    });
  });

  it('needs only the six fields, each present, and exported_at as a time', () => {
    const doc = JSON.parse(file());
    delete doc.meals;
    doc.extra = 1;
    doc.exported_at = '2026-11-17T07:30:41.512Z';
    expect(readBackup(JSON.stringify(doc))).toEqual({
      ok: false,
      reason: 'invalid',
      problems: [
        'unknown field "extra"',
        'missing meals',
        'exported_at must be a time (an integer of milliseconds)',
      ],
    });
  });

  it('does not check the records: the store does', () => {
    expect(value(readBackup(file({ foods: [{ id: '' }] }))).foods).toEqual([{ id: '' }]);
  });
});

describe('round trip', () => {
  it('export, write, read, import, export: the same file but exported_at', async () => {
    const factory = new IDBFactory();
    const a = createStore({ factory, name: 'a' });
    value(await a.importAll(snapshot()));
    const first = backupJson(value(await a.exportAll()), AT);

    const b = createStore({ factory, name: 'b' });
    const imported = await b.importAll(value(readBackup(first)));
    expect(imported).toEqual({ ok: true, value: undefined });
    const second = backupJson(value(await b.exportAll()), AT + 1);
    expect(second.replace(String(AT + 1), String(AT))).toBe(first);
  });
});
