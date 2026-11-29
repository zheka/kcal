import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { localDate, localMinuteOf } from '../core/time';
import type { DriveFile } from '../drive/api';
import {
  FILE_NAME,
  fileName,
  type DriveBackup,
  type Setup,
  type StoppedWhy,
  type WorkingStatus,
} from '../drive/backup';
import { ConfirmButton } from './ConfirmButton';
import { Popup } from './Popup';

/** The Drive backup of the app; none in tests that don't give one (then nothing shows). */
export const DriveContext = createContext<DriveBackup | null>(null);

/** When a backup was: "today 14:03", or "2026-11-27 14:03". */
export function when(ms: number, now = new Date()): string {
  const [date, time] = localMinuteOf(ms).split('T') as [string, string];
  return date === localDate(now) ? `today ${time}` : `${date} ${time}`;
}

const lastBackup = (setup: Setup) =>
  setup.last_backup_at === undefined
    ? 'No backup yet.'
    : `Last backup: ${when(setup.last_backup_at)}.`;

/** Why it is stopped, as the end of "Stopped: …". */
export function stoppedReason(why: StoppedWhy, setup: Setup): string | undefined {
  switch (why) {
    case 'you':
      return undefined;
    case 'sign-in':
      return 'sign in to back up';
    case 'gone':
      return 'the file is gone from Drive (deleted or in the trash)';
    case 'wrong_account':
      return `you signed in to another account, not ${setup.account}`;
    case 'access':
      return 'Drive access was not allowed';
  }
}

function workingLine(status: WorkingStatus, setup: Setup, message?: string): string {
  switch (status) {
    case 'ok':
      return setup.last_backup_at === undefined
        ? 'No backup yet.'
        : `Backed up ${when(setup.last_backup_at)}.`;
    case 'waiting':
    case 'uploading':
      return 'Backing up…';
    case 'offline':
      return `Offline: backs up when online. ${lastBackup(setup)}`;
    case 'failed':
      return `Could not back up: ${message ?? 'unknown'}. Tries again on the next change. ${lastBackup(setup)}`;
  }
}

/** Set up's popup: kcal's files in the account, or a new file. */
type Choosing = { account: string; files: DriveFile[] };

/** Settings: the file in Drive the backup goes to, after each change. */
export function DriveSection() {
  const drive = useContext(DriveContext);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState<Choosing>();
  const [error, setError] = useState<string>();
  /** The number of the newest Set up: an older one that answers late is ignored. */
  const newestRef = useRef(0);
  useEffect(() => drive?.preload(), [drive]);
  if (!drive) return null;
  const view = drive.view.value;
  if (view.kind === 'loading') return null;

  // Set up stays enabled while it waits: a sign-in Google never answers must not hold it.
  async function setUp() {
    const number = ++newestRef.current;
    setBusy(true);
    setError(undefined);
    const found = await drive!.setUp();
    if (number !== newestRef.current) return;
    setBusy(false);
    if (found.ok) setChoosing({ account: found.account, files: found.files });
    else setError(found.message);
  }

  const shown = error ?? drive.message.value;

  return (
    <section class="section drive-section">
      <h2 class="label">Google Drive</h2>
      {view.kind === 'not-set' ? (
        <>
          <p class="hint">
            Keep a copy of the backup in your Google Drive, updated after each change.
          </p>
          <div class="actions">
            <button type="button" class="button primary" onClick={() => void setUp()}>
              Set up
            </button>
          </div>
          {busy && <p class="hint">Looking for kcal's files…</p>}
        </>
      ) : (
        <>
          <div class="drive-setup">
            <span class="drive-file">{view.setup.file.name}</span>
            <span class="hint">{view.setup.account}</span>
          </div>
          {view.kind === 'working' ? (
            <>
              <p class={view.status === 'failed' ? 'error' : 'hint'}>
                {workingLine(view.status, view.setup, view.message)}
              </p>
              <div class="actions">
                {/* Keyed: Stop and Reset are different buttons, never one reused. */}
                <ConfirmButton
                  key="stop"
                  label="Stop"
                  confirmLabel="Tap again to stop"
                  ariaLabel="Stop the Drive backup"
                  onConfirm={() => void drive.stop()}
                />
              </div>
            </>
          ) : (
            <>
              <p class={view.why === 'you' ? 'hint' : 'warning'}>
                {stoppedLine(view.why, view.setup)}
              </p>
              <div class="actions">
                <button type="button" class="button primary" onClick={() => void drive.resume()}>
                  Resume
                </button>
                <ConfirmButton
                  key="reset"
                  label="Reset"
                  confirmLabel="Tap again to reset"
                  ariaLabel="Reset the Drive backup"
                  class="push-right"
                  onConfirm={() => void drive.reset()}
                />
              </div>
              <p class="hint">Reset forgets this setup. The file stays in Drive.</p>
            </>
          )}
        </>
      )}
      {shown && <p class="error">{shown}</p>}
      {choosing && (
        <ChooseFile
          choosing={choosing}
          onChoose={(file) => {
            setChoosing(undefined);
            void drive.choose(choosing.account, file);
          }}
          onCreate={async (name) => {
            const problem = await drive.create(choosing.account, name);
            if (!problem) setChoosing(undefined);
            return problem;
          }}
          onCancel={() => setChoosing(undefined)}
        />
      )}
    </section>
  );
}

function stoppedLine(why: StoppedWhy, setup: Setup): string {
  const reason = stoppedReason(why, setup);
  const changed = setup.changed_since_last_backup && setup.last_backup_at !== undefined;
  return [
    reason ? `Stopped: ${reason}.` : 'Stopped.',
    lastBackup(setup),
    changed ? 'Changed since then.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The popup of Set up: an existing file of kcal's in the account, or a new one. */
function ChooseFile(props: {
  choosing: Choosing;
  onChoose: (file: DriveFile) => void;
  onCreate: (name: string) => Promise<string | undefined>;
  onCancel: () => void;
}) {
  const { account, files } = props.choosing;
  const [name, setName] = useState(FILE_NAME);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const final = fileName(name);
  const exists = files.some((f) => f.name === final);

  async function create() {
    setCreating(true);
    setError(undefined);
    const problem = await props.onCreate(final);
    setCreating(false);
    setError(problem);
  }

  return (
    <Popup title="Back up to">
      <p class="hint">Account: {account}</p>
      {files.length > 0 ? (
        <>
          <p class="hint">kcal's files. The one you choose is replaced by this phone's data.</p>
          <ul class="drive-files">
            {files.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  class="button drive-choice"
                  disabled={creating}
                  onClick={() => props.onChoose(f)}
                >
                  <span class="drive-file">{f.name}</span>
                  {f.modifiedAt > 0 && <span class="hint">changed {when(f.modifiedAt)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p class="hint">No kcal backup files in this account yet.</p>
      )}
      <form
        class="drive-new"
        onSubmit={(e) => {
          e.preventDefault();
          if (final && !creating) void create();
        }}
      >
        <label class="label" for="drive-new-name">
          New file
        </label>
        <div class="actions key-field">
          <input
            id="drive-new-name"
            class="input"
            autoComplete="off"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
          />
          <button type="submit" class="button primary" disabled={!final || creating}>
            Create
          </button>
        </div>
        {exists && <p class="warning">{final} already exists: tap it above to use it.</p>}
        {creating && <p class="hint">Creating the file…</p>}
        {error && <p class="error">{error}</p>}
      </form>
      <div class="actions">
        <button type="button" class="button" disabled={creating} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </Popup>
  );
}

/**
 * The shell's line while kcal stopped the backup for a reason (not the user's Stop), with
 * Resume; on every screen but Settings, which says it in its own section.
 */
export function DriveBanner(props: { onSettings: boolean }) {
  const drive = useContext(DriveContext);
  if (!drive || props.onSettings) return null;
  const view = drive.view.value;
  if (view.kind !== 'stopped' || view.why === 'you') return null;
  const message = drive.message.value;
  return (
    <div class="drive-banner" role="status">
      <span>
        {message
          ? `Drive backup: ${message}`
          : `Drive backup stopped: ${stoppedReason(view.why, view.setup)}.`}
      </span>
      <button type="button" class="button link" onClick={() => void drive.resume()}>
        Resume
      </button>
    </div>
  );
}
