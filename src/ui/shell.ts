import { signal } from '@preact/signals';
import type { Failure } from '../data/store';

/**
 * What the app shell shows instead of the screens (docs/ui-0.3.md, Failures): a failure for
 * the app, not for one call. Only UI state: the data stays in the database.
 */

/** A failure after which the app cannot go on: `App` shows its full screen. */
export type AppFailure =
  | { ok: false; reason: 'newer' | 'damaged' }
  | { ok: false; reason: 'unavailable'; message: string };

/** The first failure for the app, or nothing. */
export const fatal = signal<AppFailure | undefined>(undefined);

export function isAppFailure(failure: Failure): failure is AppFailure {
  return (
    failure.reason === 'newer' || failure.reason === 'unavailable' || failure.reason === 'damaged'
  );
}

/**
 * Gives a failure of a store call to the shell. A failure for the app goes to `fatal`, if it is
 * the first. Returns true for a failure for the app: the caller then shows nothing of it.
 */
export function report(failure: Failure): boolean {
  if (!isAppFailure(failure)) return false;
  fatal.value ??= failure;
  return true;
}
