// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, cleanup, render, screen, waitFor } from '@testing-library/preact';
import { useEffect } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ing, meal, snapshot, water } from '../core/testData';
import type { Snapshot } from '../core/types';
import { createStore, type MealQuery, type Result, type Store } from '../data/store';
import { fatal } from './shell';
import { StoreContext, useSnapshot, type SnapshotState } from './snapshot';

let factory: IDBFactory;
/** What the probe got at its last render. */
let seen: SnapshotState;
/** The number of renders of the probe. */
let renders: number;

beforeEach(() => {
  factory = new IDBFactory();
  fatal.value = undefined;
  renders = 0;
});
afterEach(cleanup);

/** A screen that shows the ids of its meals: "nothing" before the first read. */
function Probe({ query }: { query: MealQuery }) {
  const state = useSnapshot(query);
  useEffect(() => {
    seen = state;
    renders++;
  });
  const { snapshot: s } = state;
  return (
    <p data-testid="probe">{s ? s.meals.map((m) => m.id).join(',') || 'no meals' : 'nothing'}</p>
  );
}

function show(store: Store, query: MealQuery = {}) {
  const view = render(
    <StoreContext.Provider value={store}>
      <Probe query={query} />
    </StoreContext.Provider>,
  );
  const rerender = (q: MealQuery) =>
    view.rerender(
      <StoreContext.Provider value={store}>
        <Probe query={q} />
      </StoreContext.Provider>,
    );
  return { ...view, rerender };
}

const shown = () => screen.getByTestId('probe').textContent;

/** A store on this test's database, with the data of `snapshot()`. */
async function withData(): Promise<Store> {
  const store = createStore({ factory });
  const result = await store.importAll(snapshot());
  if (!result.ok) throw new Error(JSON.stringify(result));
  return store;
}

/** A store whose reads end when the test says: `ends[i](result)` ends the i-th read. */
function slowStore() {
  const queries: MealQuery[] = [];
  const ends: ((r: Result<Snapshot>) => void)[] = [];
  const store = {
    read: (query: MealQuery) => {
      queries.push(query);
      return new Promise<Result<Snapshot>>((resolve) => ends.push(resolve));
    },
  } as unknown as Store;
  return { store, queries, ends };
}

const withMeals = (...ids: string[]): Result<Snapshot> => ({
  ok: true,
  value: {
    ...snapshot(),
    meals: ids.map((id, i) => meal(id, `2026-11-20T10:00:0${i}.000+01:00`, [ing(water, 1)])),
  },
});

/** Ends a read of the slow store, and lets the probe render. */
const end = (resolve: (r: Result<Snapshot>) => void, r: Result<Snapshot>) =>
  act(async () => resolve(r));

describe('useSnapshot', () => {
  it('shows nothing until the first read ends, then the snapshot', async () => {
    const { store, ends } = slowStore();
    show(store);
    expect(shown()).toBe('nothing');
    await end(ends[0]!, withMeals('m:1'));
    expect(shown()).toBe('m:1');
  });

  it("reads the database: another window's write shows after reload", async () => {
    const store = await withData();
    show(store, { from: '2026-01-01' });
    await waitFor(() => expect(shown()).toBe('m:1,m:2'));
    const other = createStore({ factory });
    const added = meal('m:3', '2030-03-17T18:46:40.000+01:00', [ing(water, 250)]);
    expect((await other.apply({}, { meals: [added] })).ok).toBe(true);
    act(() => seen.reload());
    await waitFor(() => expect(shown()).toBe('m:1,m:2,m:3'));
  });

  it('keeps the last snapshot while it reads again', async () => {
    const { store, ends } = slowStore();
    show(store);
    await end(ends[0]!, withMeals('m:1'));
    act(() => seen.reload());
    expect(ends).toHaveLength(2);
    expect(shown()).toBe('m:1');
    await end(ends[1]!, withMeals('m:1', 'm:2'));
    expect(shown()).toBe('m:1,m:2');
  });

  it('reads again when the page becomes visible', async () => {
    const { store, ends } = slowStore();
    show(store);
    await end(ends[0]!, withMeals('m:1'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(document.visibilityState).toBe('visible');
    expect(ends).toHaveLength(2);
    await end(ends[1]!, withMeals('m:2'));
    expect(shown()).toBe('m:2');
  });

  it('ignores a read that ends after a newer one', async () => {
    const { store, ends } = slowStore();
    show(store);
    act(() => seen.reload());
    await end(ends[1]!, withMeals('new'));
    await end(ends[0]!, withMeals('old'));
    expect(shown()).toBe('new');
  });

  it('ignores a read that ends after the screen closes', async () => {
    const { store, ends } = slowStore();
    const { unmount } = show(store);
    unmount();
    const before = renders;
    await end(ends[0]!, withMeals('m:1'));
    expect(renders).toBe(before);
  });

  it('ignores a read that ends after the screen closes, also before its effects ran', async () => {
    const { store, ends } = slowStore();
    const { unmount } = show(store);
    unmount();
    await end(ends[0]!, { ok: false, reason: 'damaged' });
    expect(fatal.value).toBeUndefined();
  });

  it('reads again for a new query, keeping the snapshot meanwhile; not for the same query in a new object', async () => {
    const { store, queries, ends } = slowStore();
    const { rerender } = show(store, { from: '2026-01-01', ids: ['m:1'] });
    await end(ends[0]!, withMeals('m:1'));
    rerender({ from: '2026-01-01', ids: ['m:1'] });
    expect(queries).toHaveLength(1);
    rerender({ from: '2025-12-31', ids: ['m:1'] });
    expect(queries).toEqual([
      { from: '2026-01-01', ids: ['m:1'] },
      { from: '2025-12-31', ids: ['m:1'] },
    ]);
    expect(shown()).toBe('m:1');
    await end(ends[1]!, withMeals('m:0', 'm:1'));
    expect(shown()).toBe('m:0,m:1');
  });

  it('gives a failure for the screen, keeps the snapshot, and the shell shows nothing', async () => {
    const { store, ends } = slowStore();
    show(store);
    await end(ends[0]!, withMeals('m:1'));
    act(() => seen.reload());
    const failure = { ok: false, reason: 'unexpected', message: 'a bug' } as const;
    await end(ends[1]!, failure);
    expect(seen.failure).toEqual(failure);
    expect(shown()).toBe('m:1');
    expect(fatal.value).toBeUndefined();
    // The next read that works clears the failure.
    act(() => seen.reload());
    await end(ends[2]!, withMeals('m:1'));
    expect(seen.failure).toBeUndefined();
  });
});

describe('failures for the app', () => {
  it('newer: a newer window upgrades the database', async () => {
    const store = await withData();
    show(store);
    await waitFor(() => expect(shown()).toBe('m:1,m:2'));
    // The newer window's open closes this window's connection (versionchange).
    expect((await createStore({ factory, version: '0.4.1' }).read({})).ok).toBe(true);
    act(() => seen.reload());
    await waitFor(() => {
      expect(fatal.value).toEqual({ ok: false, reason: 'newer' });
      expect(seen.failure).toEqual({ ok: false, reason: 'newer' });
    });
  });

  it('unavailable: the database does not open', async () => {
    const blocked = {
      open: () => {
        throw new DOMException('IndexedDB is blocked', 'SecurityError');
      },
    } as unknown as IDBFactory;
    show(createStore({ factory: blocked }));
    await waitFor(() =>
      expect(fatal.value).toEqual({
        ok: false,
        reason: 'unavailable',
        message: 'SecurityError: IndexedDB is blocked',
      }),
    );
    expect(shown()).toBe('nothing');
  });

  it('damaged: a record fails the check; only the first failure for the app stays', async () => {
    const store = await withData();
    await new Promise<void>((resolve) => {
      const r = factory.open('kcal');
      r.onsuccess = () => {
        const tx = r.result.transaction('foods', 'readwrite');
        tx.objectStore('foods').put({ id: 'bad', units: 'none' });
        tx.oncomplete = () => {
          r.result.close();
          resolve();
        };
      };
    });
    show(store);
    await waitFor(() => expect(fatal.value).toEqual({ ok: false, reason: 'damaged' }));
    const { store: slow, ends } = slowStore();
    cleanup();
    show(slow);
    await end(ends[0]!, { ok: false, reason: 'unavailable', message: 'closed' });
    expect(fatal.value).toEqual({ ok: false, reason: 'damaged' });
  });
});
