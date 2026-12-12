import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { bread, egg, ing, meal, snapshot, water } from '../core/testData';
import type { Snapshot } from '../core/types';
import { backupJson, readBackup, rescueJson } from './backup';
import { createStore, type Result } from './store';

/** When the file is written, and its `exported_at` (tests run in Europe/Berlin). */
const AT = new Date('2026-11-28T16:25:03.207Z');
const AT_TIME = '2026-11-28T17:25:03.207+01:00';

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`not ok: ${JSON.stringify(result)}`);
  return result.value;
}

describe('backupJson', () => {
  it('writes the document: fields in order, lists in order, 2 spaces, a final newline', () => {
    const s: Snapshot = {
      foods: [water],
      meals: [meal('m:1', '2026-11-28T08:00:00.000+01:00', [ing(water, 250)])],
      goals: { at_least: {}, at_most: { kcal: 2000 } },
      preferences: { quick_buttons: [{ label: '🍽️' }] },
    };
    expect(backupJson(s, AT)).toBe(`{
  "exported_at": "${AT_TIME}",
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
      "consumed_at": "2026-11-28T08:00:00.000+01:00",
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
  "version": "kcal 0.4.0"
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
    expect(JSON.parse(backupJson(empty, AT))).toEqual({
      ...empty,
      exported_at: AT_TIME,
      version: 'kcal 0.4.0',
    });
  });

  it('gives the same bytes for the same data in another order; keeps the order of user lists', () => {
    const s = snapshot();
    const shuffled: Snapshot = { ...s, foods: s.foods.toReversed(), meals: s.meals.toReversed() };
    expect(backupJson(shuffled, AT)).toBe(backupJson(s, AT));
    const doc = JSON.parse(backupJson(s, AT));
    expect(doc.foods.map((f: { id: string }) => f.id)).toEqual(['f:bread', 'f:egg', 'f:water']);
    expect(doc.meals[0].ingredients).toEqual(s.meals[0]!.ingredients);
  });

  it('orders meals by consumed_at as a string (local date, then local time), then id, by code unit', () => {
    const at = (id: string, t: string) => meal(id, t, []);
    const s = {
      ...snapshot(),
      meals: [
        at('m:b', '2026-11-28T09:00:00.000+01:00'),
        at('m:Z', '2026-11-28T09:00:00.000+01:00'),
        at('m:a', '2026-11-28T08:00:00.000+01:00'),
        // later as a moment, earlier on the clock: in the order of the clock
        at('m:t', '2026-11-28T08:30:00.000-05:00'),
        at('m:c', '2026-11-29T07:00:00.000+09:00'),
      ],
    };
    const ids = JSON.parse(backupJson(s, AT)).meals.map((m: { id: string }) => m.id);
    expect(ids).toEqual(['m:a', 'm:t', 'm:Z', 'm:b', 'm:c']);
  });
});

describe('rescueJson', () => {
  it('writes the stores as stored, the problems and the version, in canonical JSON', () => {
    const stores = { foods: [{ name: 'no id' }, egg, 7], meals: [], goals: [], preferences: [] };
    const rescue = { version: 'kcal 0.3.3', stores, problems: ['food 7: bad'] };
    const text = rescueJson(rescue, AT);
    expect(text.endsWith('}\n')).toBe(true);
    expect(Object.keys(JSON.parse(text))).toEqual(['exported_at', 'problems', 'stores', 'version']);
    expect(JSON.parse(text)).toEqual({ exported_at: AT_TIME, ...rescue });
  });

  it('is refused by import', () => {
    const stores = { foods: [], meals: [], goals: [], preferences: [] };
    const text = rescueJson({ version: 'kcal 0.3.3', stores, problems: [] }, AT);
    expect(readBackup(text)).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['this file is not a backup: it is a rescue file of damaged data'],
    });
  });
});

describe('readBackup', () => {
  const file = (patch: Record<string, unknown> = {}) =>
    JSON.stringify({ ...JSON.parse(backupJson(snapshot(), AT)), ...patch });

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
    expect(readBackup(file({ version: 'kcal 0.5.0' }))).toEqual({ ok: false, reason: 'newer' });
    expect(readBackup(file({ version: 'kcal 0.4.1' }))).toEqual({ ok: false, reason: 'newer' });
  });

  it('refuses an older file with no converter', () => {
    expect(readBackup('{"version":"kcal 0.2.0","exportedAt":"2026-11-17T07:30:41.512Z"}')).toEqual({
      ok: false,
      reason: 'invalid',
      problems: ['version "kcal 0.2.0" is older, and this app (kcal 0.4.0) does not read it'],
    });
  });

  /** A 0.3 file: times in Unix milliseconds. */
  const file03 = (meals: unknown[], version = 'kcal 0.3.3') =>
    JSON.stringify({
      exported_at: 1795895103207,
      foods: [{ ...water, deleted_at: 1795000000000 }],
      goals: { at_least: {}, at_most: {} },
      meals,
      preferences: { quick_buttons: [] },
      version,
    });

  it('converts an older file of 0.3.x: times in the zone of their moment', () => {
    const meals = [
      { id: 'm:w', consumed_at: Date.parse('2026-01-10T07:00:00.000Z'), ingredients: [] },
      {
        id: 'm:s',
        consumed_at: Date.parse('2026-07-10T07:00:00.000Z'),
        ingredients: [{ food_id: 'f:water', amount: 250 }],
        deleted_at: Date.parse('2026-07-11T07:00:00.000Z'),
      },
    ];
    for (const version of ['kcal 0.3.0', 'kcal 0.3.3']) {
      expect(value(readBackup(file03(meals, version)))).toEqual({
        foods: [{ ...water, deleted_at: '2026-11-18T12:06:40.000+01:00' }],
        goals: { at_least: {}, at_most: {} },
        meals: [
          { id: 'm:w', consumed_at: '2026-01-10T08:00:00.000+01:00', ingredients: [] },
          {
            id: 'm:s',
            consumed_at: '2026-07-10T09:00:00.000+02:00',
            ingredients: [{ food_id: 'f:water', amount: 250 }],
            deleted_at: '2026-07-11T09:00:00.000+02:00',
          },
        ],
        preferences: { quick_buttons: [] },
      });
    }
  });

  it('refuses an older file whose times do not convert, with the problems', () => {
    const meals = [
      { id: 'm:1', consumed_at: 1.5, ingredients: [] },
      { id: 'm:2', consumed_at: '2026-01-10T08:00:00.000+01:00', ingredients: [] },
      { id: 'm:3', consumed_at: 2 ** 53, ingredients: [] },
    ];
    expect(readBackup(file03(meals))).toEqual({
      ok: false,
      reason: 'invalid',
      problems: [
        'meals[m:1]: consumed_at is not a time of 0.3 (an integer of milliseconds)',
        'meals[m:2]: consumed_at is not a time of 0.3 (an integer of milliseconds)',
        'meals[m:3]: consumed_at is not a time of 0.3 (an integer of milliseconds)',
      ],
    });
  });

  it('needs only the six fields, each present, and exported_at as a time', () => {
    const doc = JSON.parse(file());
    delete doc.meals;
    doc.extra = 1;
    doc.exported_at = 1795895103207;
    expect(readBackup(JSON.stringify(doc))).toEqual({
      ok: false,
      reason: 'invalid',
      problems: [
        'unknown field "extra"',
        'missing meals',
        'exported_at must be a time (YYYY-MM-DDTHH:mm:ss.sss±HH:MM)',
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
    const second = backupJson(value(await b.exportAll()), new Date(AT.getTime() + 1));
    expect(second.replace('17:25:03.208', '17:25:03.207')).toBe(first);
  });
});
