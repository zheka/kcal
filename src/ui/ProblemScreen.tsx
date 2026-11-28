import { useState } from 'preact/hooks';
import { localDate } from '../core/time';
import { backupJson, readBackup } from '../data/backup';
import type { Failure, Store } from '../data/store';
import { updateApp } from '../pwa';
import { ConfirmButton } from './ConfirmButton';
import { downloadText } from './download';
import { NoticeScreen } from './NoticeScreen';
import type { AppFailure } from './shell';

interface Props {
  failure: AppFailure;
  store: Store;
  /** Starts the app again. Default: reloads the page. */
  reload?: () => void;
  /** Gets the newest version of the app (reloads). */
  onUpdate?: () => Promise<void>;
}

/**
 * The full screen of a failure for the app (docs/ui-0.3.md, Failures), in place of the screens.
 * Newer: update the app; the data is not touched. Unavailable: the message, and try again.
 * Damaged: download the data, import a backup, delete all data, or try again.
 */
export function ProblemScreen({
  failure,
  store,
  reload = () => location.reload(),
  onUpdate = updateApp,
}: Props) {
  switch (failure.reason) {
    case 'newer':
      return <Newer onUpdate={onUpdate} />;
    case 'unavailable':
      return (
        <NoticeScreen title="The data can’t be opened">
          <p>{failure.message}</p>
          <div class="actions column">
            <button type="button" class="button primary" onClick={reload}>
              Try again
            </button>
          </div>
        </NoticeScreen>
      );
    case 'damaged':
      return <Damaged store={store} reload={reload} />;
  }
}

function Newer({ onUpdate }: { onUpdate: () => Promise<void> }) {
  const [updating, setUpdating] = useState(false);
  return (
    <NoticeScreen title="Saved by a newer version of the app">
      <p>
        The data is fine, but this version of the app can’t read it. Update the app to keep going.
        Updating needs a connection, unless the app was already updated in another window.
      </p>
      <div class="actions column">
        <button
          type="button"
          class="button primary"
          disabled={updating}
          onClick={() => {
            setUpdating(true);
            void onUpdate().finally(() => setUpdating(false));
          }}
        >
          {updating ? 'Updating…' : 'Update app'}
        </button>
      </div>
    </NoticeScreen>
  );
}

function Damaged({ store, reload }: { store: Store; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  /** Runs one action at a time; a failure shows its message. */
  const run = async (action: () => Promise<string | undefined>) => {
    if (busy) return;
    setBusy(true);
    setMessage(undefined);
    const problem = await action();
    setBusy(false);
    setMessage(problem);
  };

  const download = () =>
    run(async () => {
      const result = await store.exportAll();
      if (!result.ok) return `Could not download the data: ${messageOf(result)}`;
      const now = new Date();
      downloadText(`kcal-backup-${localDate(now)}.json`, backupJson(result.value, now.getTime()));
      return undefined;
    });

  const importFile = (file: File) =>
    run(async () => {
      const read = readBackup(await file.text());
      if (!read.ok) return `Could not import the file: ${messageOf(read)}`;
      const result = await store.importAll(read.value);
      if (!result.ok) return `Could not import the file: ${messageOf(result)}`;
      reload();
      return undefined;
    });

  const deleteAll = () =>
    run(async () => {
      const result = await store.reset();
      if (!result.ok) return `Could not delete the data: ${messageOf(result)}`;
      reload();
      return undefined;
    });

  return (
    <NoticeScreen title="The data is damaged">
      <p>
        Some saved data failed its check, so the app can’t use it. Nothing has been changed.
        Download the data to keep a copy, then import a backup, or delete all data to start again.
      </p>
      <div class="actions column">
        <button
          type="button"
          class="button primary"
          disabled={busy}
          onClick={() => void download()}
        >
          Download data
        </button>
        <label class="button file">
          Import a backup
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void importFile(file);
            }}
          />
        </label>
        <ConfirmButton
          label="Delete all data"
          confirmLabel="Tap again to delete all data"
          onConfirm={() => void deleteAll()}
        />
        <button type="button" class="button" disabled={busy} onClick={reload}>
          Try again
        </button>
      </div>
      {message && <p class="error">{message}</p>}
    </NoticeScreen>
  );
}

function messageOf(failure: Failure): string {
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
