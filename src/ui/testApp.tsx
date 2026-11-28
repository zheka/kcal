// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each app.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from '@testing-library/preact';
import type { Snapshot } from '../core/types';
import { createStore, type Store } from '../data/store';
import { App } from './App';
import { navigate } from './router';
import { StoreContext } from './snapshot';

/** A store on a new fake-indexeddb, with `data` in it. */
export async function storeWith(data: Snapshot): Promise<Store> {
  const store = createStore({ factory: new IDBFactory() });
  const result = await store.importAll(data);
  if (!result.ok) throw new Error(`import failed: ${JSON.stringify(result)}`);
  return store;
}

/** The app on `store`, at `path`. */
export function renderApp(store: Store, path = '/'): void {
  navigate(path);
  render(
    <StoreContext.Provider value={store}>
      <App />
    </StoreContext.Provider>,
  );
}

/** The app with `data` stored, at `path`; gives its store. */
export async function startApp(data: Snapshot, path = '/'): Promise<Store> {
  const store = await storeWith(data);
  renderApp(store, path);
  return store;
}

/** All of the store's data (meals of every day). */
export async function storedData(store: Store): Promise<Snapshot> {
  const result = await store.read({});
  if (!result.ok) throw new Error(`read failed: ${JSON.stringify(result)}`);
  return result.value;
}
