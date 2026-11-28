import type { Failure } from '../data/store';

/** Why a call of the store failed, in words, after "Could not …: ". */
export function failureMessage(failure: Failure): string {
  switch (failure.reason) {
    case 'invalid':
      return failure.problems.join('; ');
    case 'newer':
      return 'it is from a newer version of the app. Update the app first.';
    case 'damaged':
      return 'the data is damaged.';
    case 'conflict':
      return 'another window changed the data. Try again.';
    default:
      return failure.message;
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
