import type { Result } from './store';

/**
 * Device settings (docs/storage.md, Settings): the database `kcal-settings`, store `settings`,
 * values by name, for example an API key. Never in a backup; import and reset do not touch
 * it. Its schema does not change (version 1). A failure is for its call: the next call opens
 * the database again. Nothing throws to the callers.
 */

export interface Settings {
  get(name: string): Promise<Result<string | undefined>>;
  /** "": remove the setting. */
  set(name: string, value: string): Promise<Result>;
}

export interface SettingsOptions {
  /** Default: the browser's `indexedDB`. */
  factory?: IDBFactory;
  /** Default: `kcal-settings`. */
  name?: string;
}

const STORE = 'settings';

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createSettings(options: SettingsOptions = {}): Settings {
  const factory = options.factory ?? indexedDB;
  const name = options.name ?? 'kcal-settings';
  let connection: Promise<IDBDatabase> | undefined;

  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = factory.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const db = request.result;
        const drop = () => {
          connection = undefined;
        };
        db.onversionchange = () => {
          db.close();
          drop();
        };
        db.onclose = drop;
        resolve(db);
      };
      request.onerror = (event) => {
        event.preventDefault();
        reject(request.error);
      };
    });
  }

  async function run<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
  ): Promise<Result<T>> {
    let db: IDBDatabase;
    try {
      db = await (connection ??= open());
    } catch (error) {
      connection = undefined; // the next call tries again
      return { ok: false, reason: 'unavailable', message: messageOf(error) };
    }
    try {
      const tx = db.transaction(STORE, mode);
      const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () =>
          reject(tx.error ?? new DOMException('The transaction was aborted', 'AbortError'));
      });
      finished.catch(() => {});
      const value = await work(tx.objectStore(STORE));
      await finished;
      return { ok: true, value };
    } catch (error) {
      if (connection === undefined) {
        return { ok: false, reason: 'unavailable', message: 'The browser closed the settings.' };
      }
      const reason =
        (error as { name?: string } | null)?.name === 'QuotaExceededError'
          ? 'storage'
          : 'unexpected';
      return { ok: false, reason, message: messageOf(error) };
    }
  }

  return {
    get: (key) =>
      run('readonly', async (store) => {
        const value: unknown = await done(store.get(key));
        if (value !== undefined && typeof value !== 'string') {
          throw new Error(`setting ${key} is not a string`);
        }
        return value;
      }),
    set: (key, value) =>
      run('readwrite', async (store) => {
        if (value === '') await done(store.delete(key));
        else await done(store.put(value, key));
      }),
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error || error instanceof DOMException ? error.message : String(error);
}
