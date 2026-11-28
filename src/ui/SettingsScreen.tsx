import { useState } from 'preact/hooks';
import { liveMeals } from '../core/nutrition';
import { localDate } from '../core/time';
import type { Snapshot } from '../core/types';
import { backupJson, readBackup } from '../data/backup';
import { FORMAT_VERSION, type Store } from '../data/store';
import { ConfirmButton } from './ConfirmButton';
import { downloadText } from './download';
import { DriveSection } from './DriveBackup';
import { GeminiKeys } from './GeminiKeys';
import { failureMessage, ReadFailed } from './ReadFailed';
import { isAppFailure, report } from './shell';
import { useSnapshot, useStore } from './snapshot';

/** All meals: the summary counts them. */
const ALL = {};

/**
 * The app itself: its data as a whole (the backup: export, import; delete all data; what is
 * saved, the format), and the keys of the providers the app asks (each the user's own, kept on
 * this device only, never in a backup).
 */
export function SettingsScreen() {
  return (
    <div class="form">
      <Backup />
      <DriveSection />
      <GeminiKeys />
    </div>
  );
}

type ImportState =
  | { step: 'idle' }
  | { step: 'refused'; message: string }
  | { step: 'confirm'; data: Snapshot; fileName: string }
  | { step: 'done' };

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** What is saved: live foods and meals. */
function summary(data: Snapshot): string {
  const foods = data.foods.filter((f) => f.deleted_at === undefined).length;
  return `${plural(foods, 'food')}, ${plural(liveMeals(data.meals).length, 'meal')}`;
}

/** Export, import and delete all data, and what is saved. */
function Backup() {
  const store = useStore();
  const { snapshot, failure, reload } = useSnapshot(ALL);
  const [importing, setImporting] = useState<ImportState>({ step: 'idle' });
  const [busy, setBusy] = useState(false);
  /** Why the last action failed. */
  const [message, setMessage] = useState<string>();

  /** Runs one action at a time; a failure for the app goes to the shell, another shows here. */
  async function run(action: (store: Store) => Promise<string | undefined>) {
    if (busy) return;
    setBusy(true);
    setMessage(undefined);
    const problem = await action(store);
    setBusy(false);
    setMessage(problem);
    reload();
  }

  const exportAll = () =>
    run(async (s) => {
      const result = await s.exportAll();
      if (!result.ok)
        return report(result) ? undefined : `Could not export: ${failureMessage(result)}`;
      const now = new Date();
      downloadText(`kcal-backup-${localDate(now)}.json`, backupJson(result.value, now.getTime()));
      return undefined;
    });

  async function readFile(file: File) {
    const read = readBackup(await file.text());
    setMessage(undefined);
    setImporting(
      read.ok
        ? { step: 'confirm', data: read.value, fileName: file.name }
        : { step: 'refused', message: failureMessage(read) },
    );
  }

  const importAll = (data: Snapshot) =>
    run(async (s) => {
      const result = await s.importAll(data);
      if (!result.ok) {
        return report(result)
          ? undefined
          : `Could not import: ${failureMessage(result)}. Your data is unchanged.`;
      }
      setImporting({ step: 'done' });
      return undefined;
    });

  const deleteAll = () =>
    run(async (s) => {
      const result = await s.reset();
      if (!result.ok)
        return report(result) ? undefined : `Could not delete the data: ${failureMessage(result)}`;
      setImporting({ step: 'idle' });
      return undefined;
    });

  return (
    <section class="section">
      <h2 class="label">Backup</h2>
      <div class="actions backup-actions">
        <button type="button" class="button" disabled={busy} onClick={() => void exportAll()}>
          Export
        </button>
        <label class="button file">
          Import
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Import backup"
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void readFile(file);
            }}
          />
        </label>
      </div>
      {importing.step === 'refused' && <p class="notice">Import refused: {importing.message}</p>}
      {importing.step === 'confirm' && (
        <div class="notice">
          <p>
            {importing.fileName}: {summary(importing.data)}. Importing replaces all data in this app
            {snapshot && ` (${summary(snapshot)})`}.
          </p>
          <div class="actions">
            <ConfirmButton
              label="Replace my data"
              confirmLabel="Tap again to replace"
              onConfirm={() => void importAll(importing.data)}
            />
            <button type="button" class="button" onClick={() => setImporting({ step: 'idle' })}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {importing.step === 'done' && <p class="notice">Imported.</p>}
      {message && <p class="error">{message}</p>}
      <div class="about">
        {failure && !isAppFailure(failure) ? (
          <ReadFailed failure={failure} reload={reload} />
        ) : (
          snapshot && <p>Saved: {summary(snapshot)}</p>
        )}
        <p>Data format kcal {FORMAT_VERSION}</p>
      </div>
      <div class="actions">
        <ConfirmButton
          label="Delete all data"
          confirmLabel="Tap again to delete all data"
          onConfirm={() => void deleteAll()}
        />
      </div>
    </section>
  );
}
