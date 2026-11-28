import type { VNode } from 'preact';
import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { merge } from '../core/merge';
import type { Entities, Snapshot } from '../core/types';
import type { Failure, MealQuery } from '../data/store';
import { ConflictScreen } from './ConflictScreen';
import { report } from './shell';
import { useStore } from './snapshot';

/**
 * The save of each form (docs/ui-0.3.md): it waits for `apply`, then goes on with `onSaved` on
 * `ok`, merges and shows the conflict screen on `conflict`, and shows the message on another
 * failure (the form keeps its draft). A failure for the app goes to the shell.
 */
export interface SaveOptions {
  /** The form's query: on a conflict, the helper reads it again for the new snapshot. */
  query: MealQuery;
  /** After the write: usually `goBack(...)`; a screen that stays calls `reload`. */
  onSaved(): void;
  /**
   * "Merge and continue editing": the form opens again with `merged` as its draft and
   * `snapshot` as its `old` (and shows it around the draft).
   */
  onMerge(snapshot: Snapshot, merged: Entities): void;
}

export interface SaveState {
  /** Sends `apply(old, next)`. Does nothing while a save or the conflict screen is open. */
  save(old: Entities, next: Entities): void;
  /** A save is in progress: the form disables Save. */
  busy: boolean;
  /** Why the last save failed, for the form to show. */
  message?: string | undefined;
  /** The conflict screen, for the form to show; null if there is no conflict. */
  notice: VNode | null;
}

interface Conflict {
  snapshot: Snapshot;
  merged: Entities;
}

export function useSave(options: SaveOptions): SaveState {
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [conflict, setConflict] = useState<Conflict>();
  /** Busy or conflict screen open, at once (state shows only at the next render). */
  const lockedRef = useRef(false);
  const openRef = useRef(true);
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });
  // A layout effect: its cleanup runs also if the form closes before its effects run.
  useLayoutEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  const fail = useCallback((failure: Failure) => {
    lockedRef.current = false;
    setBusy(false);
    if (!report(failure)) setMessage(messageOf(failure));
  }, []);

  const run = useCallback(
    async (old: Entities, next: Entities) => {
      lockedRef.current = true;
      setBusy(true);
      setMessage(undefined);
      const result = await store.apply(old, next);
      if (!openRef.current) return;
      if (result.ok) {
        lockedRef.current = false;
        setBusy(false);
        optionsRef.current.onSaved();
        return;
      }
      if (result.reason !== 'conflict') return fail(result);
      const read = await store.read(optionsRef.current.query);
      if (!openRef.current) return;
      if (!read.ok) return fail(read);
      setBusy(false);
      setConflict({ snapshot: read.value, merged: merge(old, next, read.value) });
    },
    [store, fail],
  );

  const save = useCallback(
    (old: Entities, next: Entities) => {
      if (!lockedRef.current) void run(old, next);
    },
    [run],
  );

  let notice: VNode | null = null;
  if (conflict) {
    const { snapshot, merged } = conflict;
    const onMerge = () => {
      setConflict(undefined);
      lockedRef.current = false;
      optionsRef.current.onMerge(snapshot, merged);
    };
    notice = <ConflictScreen onMerge={onMerge} />;
  }

  return { save, busy, message, notice };
}

function messageOf(failure: Failure): string {
  switch (failure.reason) {
    case 'invalid':
      return `Could not save: ${failure.problems.join('; ')}`;
    case 'storage':
    case 'unavailable':
    case 'unexpected':
      return `Could not save: ${failure.message}`;
    default:
      return 'Could not save.';
  }
}
