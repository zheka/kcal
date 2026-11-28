import { openDB, type DBSchema } from 'idb';

/**
 * The share inbox (docs/storage.md, The inbox): the IndexedDB database `kcal-share`, apart from
 * `kcal`, so the service worker that writes it does not depend on the app's schema. The worker
 * only adds; the app takes all shares at once.
 */

export type Taken = { ok: true; value: Share[] } | { ok: false; message: string };

/** What another app shared, as the share sheet's POST gave it. */
export interface Share {
  /** When it came (ms). */
  at: number;
  title: string;
  text: string;
  url: string;
  files: File[];
}

interface InboxSchema extends DBSchema {
  inbox: { key: number; value: Share };
}

// Not `kcal-lab-…`: the lab's "Clear all lab data" deletes those.
const DB_NAME = 'kcal-share';
const DB_VERSION = 1;

function open() {
  return openDB<InboxSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('inbox', { autoIncrement: true });
    },
  });
}

/** Keeps a share until the app takes it (the service worker). */
export async function addShare(share: Share): Promise<void> {
  const db = await open();
  try {
    await db.add('inbox', share);
  } finally {
    db.close();
  }
}

/** All the shares that came, oldest first; they leave the inbox (one transaction). */
export async function takeShares(): Promise<Taken> {
  try {
    const db = await open();
    try {
      const tx = db.transaction('inbox', 'readwrite');
      const [shares] = await Promise.all([tx.store.getAll(), tx.store.clear(), tx.done]);
      return { ok: true, value: shares };
    } finally {
      db.close();
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
