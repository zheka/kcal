import type { Failure } from '../data/store';

/** Why a read or a write failed, in words. */
export function failureMessage(failure: Failure): string {
  switch (failure.reason) {
    case 'invalid':
      return failure.problems.join('; ');
    case 'storage':
    case 'unavailable':
    case 'unexpected':
      return failure.message;
    default:
      return failure.reason;
  }
}

/**
 * A read failed for this screen only (not for the app: the shell shows those): the message and
 * "Try again" (docs/ui-0.3.md, How a screen gets its data).
 */
export function ReadFailed({ failure, reload }: { failure: Failure; reload: () => void }) {
  return (
    <div class="actions column">
      <p class="error">Could not read the data: {failureMessage(failure)}</p>
      <button type="button" class="button" onClick={reload}>
        Try again
      </button>
    </div>
  );
}
