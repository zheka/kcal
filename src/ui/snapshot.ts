import { createContext } from 'preact';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'preact/hooks';
import type { Snapshot } from '../core/types';
import type { Failure, MealQuery, Store } from '../data/store';
import { report } from './shell';

/**
 * How a screen gets its data (docs/ui-0.3.md): it reads a snapshot when it opens, holds it, and
 * reads again when the page becomes visible or when it calls `reload`. No cache: the database
 * is the truth.
 */

/** The store of the app. `App` gives it; tests give one on fake-indexeddb. */
export const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('no store: render the screen inside StoreContext');
  return store;
}

export interface SnapshotState {
  /** The last snapshot; none until the first read ends. */
  snapshot?: Snapshot;
  /** The failure of the last read, for the screen to show (with "Try again": `reload`). */
  failure?: Failure;
  /** Reads again; the snapshot stays until the read ends. */
  reload(): void;
}

/**
 * The snapshot of `query` for a screen. It keeps the last snapshot while it reads again (also
 * for a new query), so the screen does not flash. It ignores a read that ends after a newer one,
 * or after the screen closes. A failure for the app goes to the shell, too.
 */
export function useSnapshot(query: MealQuery): SnapshotState {
  const store = useStore();
  const [state, setState] = useState<{ snapshot?: Snapshot; failure?: Failure }>({});
  /** The number of the newest read: an older one that ends later is ignored. */
  const newestRef = useRef(0);
  const openRef = useRef(true);
  /** The query of the last render, for `reload`. */
  const queryRef = useRef(query);
  useLayoutEffect(() => {
    queryRef.current = query;
  });

  const reload = useCallback(() => {
    const number = ++newestRef.current;
    void store.read(queryRef.current).then((result) => {
      if (!openRef.current || number !== newestRef.current) return;
      if (result.ok) {
        setState({ snapshot: result.value });
      } else {
        report(result);
        setState((s) => ({ ...s, failure: result }));
      }
    });
  }, [store]);

  // A new query is a new read; the same query in a new object is not.
  const key = JSON.stringify([query.since, query.until, query.ids]);
  useEffect(() => reload(), [key, reload]);

  // A layout effect: its cleanup runs also if the screen closes before its effects run.
  useLayoutEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  return { ...state, reload };
}
