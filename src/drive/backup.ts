import { computed, signal, type ReadonlySignal } from '@preact/signals';
import { backupJson } from '../data/backup';
import type { Settings } from '../data/settings';
import type { Result, Store } from '../data/store';
import type { DriveApi, DriveFailure, DriveFile } from './api';
import type { DriveAuth } from './auth';

/**
 * The Drive backup (docs/drive-backup.md): after each write to the store, the backup file
 * (the same bytes as Export) overwrites one file in the user's Google Drive. One way only: the
 * file is never read back.
 *
 * Working means no tap is needed: a backup went or goes by itself (also offline, or after a
 * passing Drive error). Whatever needs a tap is Stopped, with Resume: Stop, a change while
 * signed out, a file gone, another account, Drive access not allowed. The setup is a device
 * setting (`drive-backup`), never in a backup; the token is in memory only.
 */

export const SETTING = 'drive-backup';
/** The name a new file is offered with. */
export const FILE_NAME = 'kcal-backup.json';
/** Writes close together make one backup: it waits this long after the last. */
export const DELAY_MS = 2000;

/** Why kcal stopped the backup itself, kept until Resume or Reset. */
export type StopReason = 'gone' | 'wrong_account' | 'access';

/** The setup, as kept in the settings. No setup: not set. */
export interface Setup {
  account: string;
  changed_since_last_backup: boolean;
  file: { id: string; name: string };
  last_backup_at?: number;
  on: boolean;
  /** Missing when the user stopped it, or while on. */
  stopped_because?: StopReason;
}

export type WorkingStatus = 'ok' | 'waiting' | 'uploading' | 'offline' | 'failed';
/** Why it is stopped: the user's Stop, a change while signed out, or kcal's own reason. */
export type StoppedWhy = 'you' | 'sign-in' | StopReason;

/** What the screens show. */
export type DriveView =
  | { kind: 'loading' }
  | { kind: 'not-set' }
  | { kind: 'working'; setup: Setup; status: WorkingStatus; message?: string }
  | { kind: 'stopped'; setup: Setup; why: StoppedWhy };

/** What Set up found: the account signed in to, and kcal's files there. */
export type Found =
  { ok: true; account: string; files: DriveFile[] } | { ok: false; message: string };

export interface DriveBackup {
  view: ReadonlySignal<DriveView>;
  /** Why the last tap (Set up, Resume, Create) failed; cleared by the next. */
  message: ReadonlySignal<string | undefined>;
  /** Reads the setup and backs up what is owed. Once, when the app starts. */
  start(): Promise<void>;
  /** The store wrote. */
  noteWrite(): void;
  /** Loads Google's sign-in ahead, so a tap opens its popup at once (Settings). */
  preload(): void;
  /** From a tap: signs in with the account chooser and finds kcal's files. Saves nothing. */
  setUp(): Promise<Found>;
  /** The setup with an existing file, which the backup overwrites at once. */
  choose(account: string, file: DriveFile): Promise<void>;
  /** The setup with a new file `name`, the backup in it. Gives why it failed. */
  create(account: string, name: string): Promise<string | undefined>;
  /** From a tap: signs in if needed, and backs up. */
  resume(): Promise<void>;
  /** The user's Stop: the setup stays. */
  stop(): Promise<void>;
  /** Forgets the setup; the file stays in Drive. */
  reset(): Promise<void>;
}

export interface DriveBackupOptions {
  store: Store;
  settings: Settings;
  api: DriveApi;
  auth: DriveAuth;
  now?: () => number;
  delayMs?: number;
  /** Default: the browser's `window`, for `online` and `visibilitychange`. */
  events?: Pick<Window, 'addEventListener'>;
  online?: () => boolean;
}

/** The name of a new file: trimmed, with `.json` at the end. */
export function fileName(typed: string): string {
  const name = typed.trim();
  return !name || /\.json$/i.test(name) ? name : `${name}.json`;
}

/** The setup without kcal's reason to stop: on again, or stopped by the user. */
function withoutReason(setup: Setup): Setup {
  const copy = { ...setup };
  delete copy.stopped_because;
  return copy;
}

const sameAccount = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const STOP_REASONS: readonly string[] = ['gone', 'wrong_account', 'access'];

/** The setup kept in the settings, if it is one. */
function parseSetup(text: string | undefined): Setup | undefined {
  if (!text) return undefined;
  let v: Partial<Setup>;
  try {
    v = JSON.parse(text) as Partial<Setup>;
  } catch {
    return undefined;
  }
  if (
    typeof v.account !== 'string' ||
    typeof v.on !== 'boolean' ||
    typeof v.file?.id !== 'string' ||
    typeof v.file.name !== 'string'
  ) {
    return undefined;
  }
  return {
    account: v.account,
    changed_since_last_backup: v.changed_since_last_backup !== false,
    file: { id: v.file.id, name: v.file.name },
    ...(Number.isFinite(v.last_backup_at) && { last_backup_at: v.last_backup_at! }),
    on: v.on,
    ...(v.stopped_because &&
      STOP_REASONS.includes(v.stopped_because) && { stopped_because: v.stopped_because }),
  };
}

/** A store failure in words. On damaged data the export fails: no backup goes (the last stays). */
const storeMessage = (failure: Exclude<Result, { ok: true }>) =>
  'message' in failure
    ? failure.message
    : failure.reason === 'damaged'
      ? 'the data is damaged'
      : failure.reason;

/** A Drive failure, for a tap's message. */
function driveMessage(failure: DriveFailure): string {
  switch (failure.reason) {
    case 'auth':
      return 'Google refused the sign-in: try again';
    case 'access':
      return 'Drive access was not allowed';
    case 'missing':
      return 'Drive did not answer';
    case 'offline':
      return 'Offline: try again when online';
    case 'error':
      return failure.message;
  }
}

interface State {
  loaded: boolean;
  setup?: Setup | undefined;
  /** A backup is owed and found no token: it needs Resume. */
  needsSignIn: boolean;
  activity: 'idle' | 'waiting' | 'uploading';
  /** Why the last backup didn't go, while working. */
  problem?: { kind: 'offline' } | { kind: 'failed'; message: string } | undefined;
}

export function createDriveBackup(options: DriveBackupOptions): DriveBackup {
  const { store, settings, api, auth } = options;
  const now = options.now ?? Date.now;
  const delayMs = options.delayMs ?? DELAY_MS;
  const online = options.online ?? (() => navigator.onLine);

  const state = signal<State>({ loaded: false, needsSignIn: false, activity: 'idle' });
  const message = signal<string | undefined>(undefined);
  const set = (patch: Partial<State>) => (state.value = { ...state.value, ...patch });

  /** Writes noted so far: a backup clears "changed" only if none came while it ran. */
  let writes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let again = false;
  let started: Promise<void> | undefined;
  /** A write before the setup was read: it changes the setup once read. */
  let earlyWrite = false;

  /** Keeps `setup` (none: forgets it), in memory and in the settings. */
  async function keep(setup: Setup | undefined): Promise<void> {
    set({ setup });
    const result = await settings.set(SETTING, setup ? JSON.stringify(setup) : '');
    if (!result.ok) {
      console.error(`kcal: could not keep the Drive backup setup: ${storeMessage(result)}`);
    }
  }

  /** kcal stops the backup itself, for a reason that waiting doesn't fix. */
  async function stopFor(reason: StopReason): Promise<void> {
    clearTimeout(timer);
    const { setup } = state.value;
    if (setup) await keep({ ...setup, on: false, stopped_because: reason });
  }

  /** One backup of what is owed, if it can go now; with `force`, also when nothing is owed. */
  async function upload(force: boolean): Promise<void> {
    const setup = state.value.setup;
    if (!setup?.on || !(setup.changed_since_last_backup || force)) return;
    const token = auth.token();
    if (!token) return void set({ needsSignIn: true, activity: 'idle' });
    if (!online()) return void set({ problem: { kind: 'offline' }, activity: 'idle' });

    set({ activity: 'uploading' });
    const seen = writes;
    const records = await store.exportAll();
    if (!records.ok) {
      const failed = `could not read the data: ${storeMessage(records)}`;
      return void set({ problem: { kind: 'failed', message: failed }, activity: 'idle' });
    }
    const result = await api.update(
      token,
      setup.file.id,
      backupJson(records.value, new Date(now())),
    );
    set({ activity: 'idle' });
    const current = state.value.setup;
    if (!current?.on || current.file.id !== setup.file.id) return; // stopped or reset meanwhile
    if (!result.ok) {
      switch (result.reason) {
        case 'auth':
          auth.drop();
          return void set({ needsSignIn: true });
        case 'missing':
          return stopFor('gone');
        case 'access':
          auth.drop();
          return stopFor('access');
        case 'offline':
          return void set({ problem: { kind: 'offline' } });
        case 'error':
          return void set({ problem: { kind: 'failed', message: result.message } });
      }
    }
    set({ problem: undefined });
    await keep({
      ...current,
      file: { id: current.file.id, name: result.value.name || current.file.name },
      last_backup_at: now(),
      changed_since_last_backup: writes !== seen,
    });
  }

  /** Backs up, one at a time: a call while one runs makes it run once more. */
  function flush(force = false): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await upload(force);
          force = false;
        } while (again);
      } finally {
        running = undefined;
      }
    })();
    return running;
  }

  /** Whether a backup is owed and could go without a tap. */
  const owed = () => {
    const { setup, needsSignIn } = state.value;
    return !!setup?.on && setup.changed_since_last_backup && !needsSignIn;
  };

  /** A token for the setup's account, signing in to it if needed; gives why it failed. */
  async function tokenFor(account: string): Promise<string | undefined> {
    const valid = auth.token();
    if (valid) return valid;
    if (!online()) {
      message.value = 'Offline: try again when online';
      return undefined;
    }
    const signIn = await auth.signIn({ account });
    if (!signIn.ok) {
      if (signIn.reason === 'access') await stopFor('access');
      else message.value = signIn.message;
      return undefined;
    }
    const who = await api.account(signIn.token);
    if (!who.ok) {
      if (who.reason === 'access') await stopFor('access');
      else message.value = driveMessage(who);
      return undefined;
    }
    if (!sameAccount(who.value, account)) {
      auth.drop();
      await stopFor('wrong_account');
      return undefined;
    }
    return signIn.token;
  }

  const view = computed<DriveView>(() => {
    const { loaded, setup, needsSignIn, activity, problem } = state.value;
    if (!loaded) return { kind: 'loading' };
    if (!setup) return { kind: 'not-set' };
    if (!setup.on) return { kind: 'stopped', setup, why: setup.stopped_because ?? 'you' };
    if (needsSignIn && setup.changed_since_last_backup) {
      return { kind: 'stopped', setup, why: 'sign-in' };
    }
    if (activity !== 'idle') return { kind: 'working', setup, status: activity };
    if (problem?.kind === 'offline') return { kind: 'working', setup, status: 'offline' };
    if (problem?.kind === 'failed') {
      return { kind: 'working', setup, status: 'failed', message: problem.message };
    }
    return { kind: 'working', setup, status: 'ok' };
  });

  return {
    view,
    message: computed(() => message.value),

    start() {
      return (started ??= (async () => {
        const result = await settings.get(SETTING);
        if (!result.ok) {
          message.value = `Could not read the setup: ${storeMessage(result)}`;
        }
        set({ loaded: true, setup: result.ok ? parseSetup(result.value) : undefined });
        const read = state.value.setup;
        if (earlyWrite && read && !read.changed_since_last_backup) {
          await keep({ ...read, changed_since_last_backup: true });
        }
        const events = options.events ?? window;
        const retry = () => {
          if (owed()) void flush();
        };
        events.addEventListener('online', retry);
        events.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') retry();
        });
        if (state.value.setup) auth.preload();
        if (owed()) await flush();
      })());
    },

    preload: () => auth.preload(),

    noteWrite() {
      writes++;
      if (!state.value.loaded) earlyWrite = true;
      const { setup } = state.value;
      if (!setup) return;
      if (!setup.changed_since_last_backup)
        void keep({ ...setup, changed_since_last_backup: true });
      if (!setup.on) return;
      if (state.value.activity === 'idle') set({ activity: 'waiting' });
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (state.value.activity === 'waiting') set({ activity: 'idle' });
        void flush();
      }, delayMs);
    },

    async setUp() {
      message.value = undefined;
      const signIn = await auth.signIn({ chooseAccount: true });
      if (!signIn.ok) {
        return {
          ok: false,
          message: signIn.reason === 'access' ? 'Drive access was not allowed' : signIn.message,
        };
      }
      const [who, files] = await Promise.all([api.account(signIn.token), api.list(signIn.token)]);
      if (!who.ok) return { ok: false, message: driveMessage(who) };
      if (!files.ok) return { ok: false, message: driveMessage(files) };
      return { ok: true, account: who.value, files: files.value };
    },

    async choose(account, file) {
      message.value = undefined;
      set({ needsSignIn: false, problem: undefined });
      await keep({
        account,
        changed_since_last_backup: true,
        file: { id: file.id, name: file.name },
        on: true,
      });
      await flush(true);
    },

    async create(account, typed) {
      message.value = undefined;
      const name = fileName(typed);
      if (!name) return 'The file needs a name';
      const token = auth.token();
      if (!token) return 'The sign-in has expired: set up again';
      const seen = writes; // before the read: a write after it stays changed
      const records = await store.exportAll();
      if (!records.ok) return `Could not read the data: ${storeMessage(records)}`;
      const result = await api.create(token, name, backupJson(records.value, new Date(now())));
      if (!result.ok) return `Could not create the file: ${driveMessage(result)}`;
      set({ needsSignIn: false, problem: undefined });
      await keep({
        account,
        changed_since_last_backup: writes !== seen,
        file: { id: result.value.id, name: result.value.name || name },
        last_backup_at: now(),
        on: true,
      });
      return undefined;
    },

    async resume() {
      message.value = undefined;
      const { setup } = state.value;
      if (!setup) return;
      const token = await tokenFor(setup.account);
      if (!token) return;
      set({ needsSignIn: false, problem: undefined });
      const current = state.value.setup;
      if (!current) return;
      await keep({ ...withoutReason(current), on: true });
      await flush(true);
    },

    async stop() {
      clearTimeout(timer);
      message.value = undefined;
      const { setup } = state.value;
      if (!setup) return;
      await keep({ ...withoutReason(setup), on: false });
    },

    async reset() {
      clearTimeout(timer);
      message.value = undefined;
      auth.drop();
      set({ needsSignIn: false, problem: undefined, activity: 'idle' });
      await keep(undefined);
    },
  };
}

/** The store, with each write that succeeds noted by `onWrite`. */
export function watchWrites(store: Store, onWrite: () => void): Store {
  const after = async <T>(call: Promise<Result<T>>): Promise<Result<T>> => {
    const result = await call;
    if (result.ok) onWrite();
    return result;
  };
  return {
    ...store,
    apply: (old, next) => after(store.apply(old, next)),
    importAll: (all) => after(store.importAll(all)),
    reset: () => after(store.reset()),
  };
}
