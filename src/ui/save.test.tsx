// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { egg, snapshot } from '../core/testData';
import type { Entities, Food, Snapshot } from '../core/types';
import { createStore, type Result, type Store } from '../data/store';
import { fatal } from './shell';
import { StoreContext } from './snapshot';
import { useSave } from './save';

let factory: IDBFactory;
beforeEach(() => {
  factory = new IDBFactory();
  fatal.value = undefined;
});
afterEach(cleanup);

/** A store on this test's database, with the data of `snapshot()`. */
async function withData(): Promise<Store> {
  const store = createStore({ factory });
  const result = await store.importAll(snapshot());
  if (!result.ok) throw new Error(JSON.stringify(result));
  return store;
}

const query = { ids: [] };

/** A form that saves `next` from `old` on each tap of Save. */
function Form(props: {
  old: Entities;
  next: Entities;
  onSaved: () => void;
  onMerge: (snapshot: Snapshot, merged: Entities) => void;
}) {
  const { save, busy, message, notice } = useSave({
    query,
    onSaved: props.onSaved,
    onMerge: props.onMerge,
  });
  return (
    <>
      <button type="button" disabled={busy} onClick={() => save(props.old, props.next)}>
        Save
      </button>
      {message && <p class="error">{message}</p>}
      {notice}
    </>
  );
}

function show(store: Store, old: Entities, next: Entities) {
  const onSaved = vi.fn();
  const onMerge = vi.fn();
  const view = render(
    <StoreContext.Provider value={store}>
      <Form old={old} next={next} onSaved={onSaved} onMerge={onMerge} />
    </StoreContext.Provider>,
  );
  return { ...view, onSaved, onMerge };
}

const tapSave = () => fireEvent.click(screen.getByText('Save'));
const storedEgg = async (store: Store) => {
  const r = await store.read({});
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.value.foods.find((f) => f.id === egg.id);
};

/** A store whose `apply` gives `result`; reads give `snapshot()`. */
function fakeStore(result: Result, apply = vi.fn(() => Promise.resolve(result))) {
  const store = {
    apply,
    read: () => Promise.resolve({ ok: true, value: snapshot() }),
  } as unknown as Store;
  return { store, apply };
}

const mine: Food = { ...egg, name: 'egg (raw)' };

describe('useSave', () => {
  it('writes, then goes on with onSaved', async () => {
    const store = await withData();
    const { onSaved, onMerge } = show(store, { foods: [egg] }, { foods: [mine] });
    tapSave();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(await storedEgg(store)).toEqual(mine);
    expect(onMerge).not.toHaveBeenCalled();
  });

  it("on a conflict: the conflict screen; its button gives the merge with the other window's data", async () => {
    const store = await withData();
    const theirs: Food = { ...egg, barcodes: ['123'] };
    const other = createStore({ factory });
    expect(await other.apply({ foods: [egg] }, { foods: [theirs] })).toEqual({
      ok: true,
      value: undefined,
    });
    const { onSaved, onMerge } = show(store, { foods: [egg] }, { foods: [mine] });
    tapSave();
    const button = await screen.findByText('Merge and continue editing');
    expect(screen.getByRole('dialog', { name: 'Changed in another window' })).toBeTruthy();
    expect(screen.queryByText('Use theirs')).toBeNull();
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onMerge).toHaveBeenCalledTimes(1);
    const [snap, merged] = onMerge.mock.calls[0]! as [Snapshot, Entities];
    expect(snap.foods.find((f) => f.id === egg.id)).toEqual(theirs);
    expect(merged).toEqual({ foods: [{ ...mine, barcodes: ['123'] }] });
    expect(onSaved).not.toHaveBeenCalled();
    expect(await storedEgg(store)).toEqual(theirs);
  });

  it('after the merge, a save from the new snapshot writes', async () => {
    const store = await withData();
    await createStore({ factory }).apply(
      { foods: [egg] },
      { foods: [{ ...egg, barcodes: ['1'] }] },
    );
    const first = show(store, { foods: [egg] }, { foods: [mine] });
    tapSave();
    fireEvent.click(await screen.findByText('Merge and continue editing'));
    const [snap, merged] = first.onMerge.mock.calls[0]! as [Snapshot, Entities];
    cleanup();
    const old = { foods: snap.foods.filter((f) => f.id === egg.id) };
    const second = show(store, old, merged);
    tapSave();
    await waitFor(() => expect(second.onSaved).toHaveBeenCalledTimes(1));
    expect(await storedEgg(store)).toEqual({ ...mine, barcodes: ['1'] });
  });

  it('storage or unexpected: the message; Save works again', async () => {
    const { store, apply } = fakeStore({ ok: false, reason: 'storage', message: 'disk full' });
    const { onSaved } = show(store, {}, { foods: [mine] });
    tapSave();
    expect(await screen.findByText('Could not save: disk full')).toBeTruthy();
    expect(fatal.value).toBeUndefined();
    expect(onSaved).not.toHaveBeenCalled();
    tapSave();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
  });

  it('invalid: the problems as the message', async () => {
    const { store } = fakeStore({ ok: false, reason: 'invalid', problems: ['a', 'b'] });
    show(store, {}, { foods: [mine] });
    tapSave();
    expect(await screen.findByText('Could not save: a; b')).toBeTruthy();
  });

  it('a failure for the app goes to the shell, without a message', async () => {
    const { store } = fakeStore({ ok: false, reason: 'damaged' });
    show(store, {}, { foods: [mine] });
    tapSave();
    await waitFor(() => expect(fatal.value).toEqual({ ok: false, reason: 'damaged' }));
    expect(screen.queryByText(/Could not save/)).toBeNull();
  });

  it('a second tap during a save does nothing', async () => {
    let end!: (r: Result) => void;
    const { store, apply } = fakeStore(
      { ok: true, value: undefined },
      vi.fn(() => new Promise<Result>((resolve) => (end = resolve))),
    );
    const { onSaved } = show(store, {}, { foods: [mine] });
    tapSave();
    tapSave();
    expect(apply).toHaveBeenCalledTimes(1);
    end({ ok: true, value: undefined });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('a save that ends after the form closes does nothing', async () => {
    let end!: (r: Result) => void;
    const { store } = fakeStore(
      { ok: true, value: undefined },
      vi.fn(() => new Promise<Result>((resolve) => (end = resolve))),
    );
    const { onSaved, unmount } = show(store, {}, { foods: [mine] });
    tapSave();
    unmount();
    end({ ok: true, value: undefined });
    await new Promise((r) => setTimeout(r, 10));
    expect(onSaved).not.toHaveBeenCalled();
  });
});
