import { createContext } from 'preact';
import { useContext, useState } from 'preact/hooks';
import { localDate, localMinuteOf } from '../core/time';
import type { DriveFile } from '../drive/api';
import type { DriveBackup, DriveState } from '../drive/backup';
import { navigate, paths } from './router';

/** The Drive backup of the app; none in tests that don't give one (then nothing shows). */
export const DriveContext = createContext<DriveBackup | null>(null);

/** When a backup was: "today 14:03", or "2026-11-27 14:03". */
export function when(ms: number, now = new Date()): string {
  const [date, time] = localMinuteOf(ms).split('T') as [string, string];
  return date === localDate(now) ? `today ${time}` : `${date} ${time}`;
}

/** What the backup is doing, in a line. */
function statusLine(s: DriveState): string {
  const last = s.lastAt === undefined ? 'not yet' : when(s.lastAt);
  switch (s.status) {
    case 'off':
      return '';
    case 'idle':
      return `Backed up ${last}.`;
    case 'waiting':
      return 'Backing up soon…';
    case 'uploading':
      return 'Backing up…';
    case 'sign-in':
      return `Waiting for sign-in. Last backup: ${last}.`;
    case 'offline':
      return `Offline: backs up when online. Last backup: ${last}.`;
    case 'missing':
      return 'The file is gone from Drive (deleted or in the trash): choose another.';
    case 'failed':
      return `Could not back up${s.message ? `: ${s.message}` : ''}. Last backup: ${last}.`;
  }
}

type Choosing =
  | { step: 'no' }
  | { step: 'looking' }
  | { step: 'list'; files: DriveFile[] }
  | { step: 'creating' };

/** Settings: the file in Drive the backup goes to, after each change. */
export function DriveSection() {
  const drive = useContext(DriveContext);
  const [choosing, setChoosing] = useState<Choosing>({ step: 'no' });
  const [error, setError] = useState<string>();
  if (!drive) return null;
  const s = drive.state.value;
  if (!s.loaded) return null;

  async function look() {
    setError(undefined);
    setChoosing({ step: 'looking' });
    const choice = await drive!.files();
    if (choice.ok) {
      setChoosing({ step: 'list', files: choice.files });
    } else {
      setError(choice.message);
      setChoosing({ step: 'no' });
    }
  }

  async function create() {
    setError(undefined);
    setChoosing({ step: 'creating' });
    const problem = await drive!.create();
    setError(problem);
    setChoosing(problem ? { step: 'list', files: [] } : { step: 'no' });
  }

  async function use(file: DriveFile) {
    setError(undefined);
    setChoosing({ step: 'no' });
    await drive!.use(file);
  }

  const busy = choosing.step === 'looking' || choosing.step === 'creating';

  return (
    <section class="section">
      <h2 class="label">Google Drive</h2>
      {s.file && choosing.step === 'no' ? (
        <>
          <p>
            Backs up to <b class="drive-file">{s.file.name}</b> after each change.
          </p>
          <p class={s.status === 'failed' || s.status === 'missing' ? 'error' : 'hint'}>
            {statusLine(s)}
          </p>
          <div class="actions">
            {s.status === 'missing' ? null : s.status === 'sign-in' ? (
              <button type="button" class="button primary" onClick={() => void drive.signIn()}>
                Sign in
              </button>
            ) : (
              <button
                type="button"
                class="button"
                disabled={s.status === 'uploading'}
                onClick={() => void drive.backUpNow()}
              >
                Back up now
              </button>
            )}
            <button
              type="button"
              class={`button ${s.status === 'missing' ? 'primary' : ''}`}
              onClick={() => void look()}
            >
              Change file
            </button>
            <button type="button" class="button" onClick={() => void drive.stop()}>
              Stop
            </button>
          </div>
        </>
      ) : choosing.step === 'no' ? (
        <>
          <p class="hint">
            Keep a copy of the backup in your Google Drive, updated after each change.
          </p>
          <div class="actions">
            <button type="button" class="button" onClick={() => void look()}>
              Choose a Drive file
            </button>
          </div>
        </>
      ) : (
        <>
          {choosing.step === 'looking' && <p class="hint">Looking for kcal's files…</p>}
          {choosing.step === 'creating' && <p class="hint">Creating the file…</p>}
          {choosing.step === 'list' && choosing.files.length > 0 && (
            <>
              <p class="hint">
                kcal's backup files in your Drive. The one you choose is replaced by this app's
                data.
              </p>
              <ul class="drive-files">
                {choosing.files.map((f) => (
                  <li key={f.id}>
                    <button type="button" class="button drive-choice" onClick={() => void use(f)}>
                      <span class="drive-file">{f.name}</span>
                      {f.modifiedAt > 0 && <span class="hint">changed {when(f.modifiedAt)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {choosing.step === 'list' && choosing.files.length === 0 && (
            <p class="hint">kcal has no backup files in your Drive yet.</p>
          )}
          <div class="actions">
            <button
              type="button"
              class="button primary"
              disabled={busy}
              onClick={() => void create()}
            >
              Create new file
            </button>
            <button
              type="button"
              class="button"
              disabled={busy}
              onClick={() => setChoosing({ step: 'no' })}
            >
              Cancel
            </button>
          </div>
        </>
      )}
      {(error ?? (choosing.step === 'no' && s.status !== 'failed' && s.message)) && (
        <p class="error">{error ?? s.message}</p>
      )}
    </section>
  );
}

/**
 * The shell's line while a backup waits for a tap (sign-in) or a new file; on every screen but
 * Settings, which says it in its own section.
 */
export function DriveBanner(props: { onSettings: boolean }) {
  const drive = useContext(DriveContext);
  if (!drive || props.onSettings) return null;
  const { status, message } = drive.state.value;
  if (status === 'sign-in') {
    return (
      <div class="drive-banner">
        <span>{message ? `Drive backup: ${message}` : 'Drive backup is waiting.'}</span>
        <button type="button" class="button link" onClick={() => void drive.signIn()}>
          Sign in
        </button>
      </div>
    );
  }
  if (status === 'missing') {
    return (
      <div class="drive-banner">
        <span>The Drive backup file is gone.</span>
        <button type="button" class="button link" onClick={() => navigate(paths.settings())}>
          Settings
        </button>
      </div>
    );
  }
  return null;
}
