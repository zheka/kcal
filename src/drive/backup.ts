import { computed, signal, type ReadonlySignal } from '@preact/signals';
import { backupJson } from '../data/backup';
import type { Settings } from '../data/settings';
import type { Result, Store } from '../data/store';
import type { DriveApi, DriveFailure, DriveFile } from './api';
import type { DriveAuth } from './auth';

/**
 * The Drive backup (docs/drive-backup.md): after each write to the store, the backup file
 * (the same bytes as Export) overwrites one file in the user's Google Drive. One way only: the
 * file is never read back. The file and whether a backup is owed are device settings
 * (`drive-backup`), never in a backup; the token is in memory only.
 */

export const SETTING = 'drive-backup';
/** The name of a new backup file. */
export const FILE_NAME = 'kcal-backup.json';
/** Writes close together make one backup: it waits this long after the last. */
export const DELAY_MS = 2000;

export type DriveStatus =
  /** No file chosen: the backup is off. */
  | 'off'
  /** Backed up, nothing owed. */
  | 'idle'
  /** A backup is owed and comes after the delay. */
  | 'waiting'
  | 'uploading'
  /** A backup is owed and needs a tap on Sign in. */
  | 'sign-in'
  | 'offline'
  /** The file is deleted or in the trash: choose another. */
  | 'missing'
  | 'failed';

export interface DriveState {
  /** Settings read: until then the state says nothing. */
  loaded: boolean;
  file?: { id: string; name: string } | undefined;
  /** A write since the last backup. */
  pending: boolean;
  /** When the last backup went to Drive. */
  lastAt?: number | undefined;
  status: DriveStatus;
  /** Why the last backup or sign-in failed. */
  message?: string | undefined;
}

/** What is kept in the settings. */
interface Saved {
  file: { id: string; name: string };
  pending: boolean;
  last_at?: number;
}

export type Choice = { ok: true; files: DriveFile[] } | { ok: false; message: string };

export interface DriveBackup {
  state: ReadonlySignal<DriveState>;
  /** Reads the settings and backs up what is owed. Once, when the app starts. */
  start(): Promise<void>;
  /** The store wrote: a backup is owed. */
  noteWrite(): void;
  /** From a tap: signs in, then backs up what is owed. */
  signIn(): Promise<void>;
  /** From a tap: a backup now, also when nothing is owed. */
  backUpNow(): Promise<void>;
  /** From a tap: signs in if needed and lists kcal's backup files to choose from. */
  files(): Promise<Choice>;
  /** A new file, with the backup in it, becomes the file. Gives why it failed. */
  create(): Promise<string | undefined>;
  /** An existing file becomes the file; the backup overwrites it at once. */
  use(file: DriveFile): Promise<void>;
  /** No file: the backup is off. The file stays in Drive. */
  stop(): Promise<void>;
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

const failureText = (failure: Exclude<DriveFailure, { reason: 'auth' | 'missing' }>) =>
  failure.reason === 'offline' ? 'offline' : failure.message;

const storeMessage = (failure: Exclude<Result, { ok: true }>) =>
  'message' in failure ? failure.message : failure.reason;

export function createDriveBackup(options: DriveBackupOptions): DriveBackup {
  const { store, settings, api, auth } = options;
  const now = options.now ?? Date.now;
  const delayMs = options.delayMs ?? DELAY_MS;
  const online = options.online ?? (() => navigator.onLine);

  const state = signal<DriveState>({ loaded: false, pending: false, status: 'off' });
  const set = (patch: Partial<DriveState>) => (state.value = { ...state.value, ...patch });

  /** Writes noted so far; a backup clears what is owed only if none came while it ran. */
  let writes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let again = false;
  let started: Promise<void> | undefined;

  async function save(): Promise<void> {
    const { file, pending, lastAt } = state.value;
    const value = file
      ? JSON.stringify({ file, pending, ...(lastAt !== undefined && { last_at: lastAt }) })
      : '';
    const result = await settings.set(SETTING, value);
    if (!result.ok)
      console.error(`kcal: could not keep the Drive backup setting: ${storeMessage(result)}`);
  }

  async function load(): Promise<void> {
    const result = await settings.get(SETTING);
    if (!result.ok) {
      set({ loaded: true, message: `Could not read the setting: ${storeMessage(result)}` });
      return;
    }
    let saved: Saved | undefined;
    try {
      saved = result.value ? (JSON.parse(result.value) as Saved) : undefined;
    } catch {
      saved = undefined;
    }
    if (saved?.file) {
      set({
        loaded: true,
        file: saved.file,
        pending: saved.pending === true,
        lastAt: saved.last_at,
        status: 'idle',
      });
    } else {
      set({ loaded: true });
    }
  }

  /** The state when nothing runs: what is owed and why it waits. */
  function rest(patch: Partial<DriveState> = {}) {
    set({
      ...patch,
      status: state.value.file ? (state.value.pending ? 'waiting' : 'idle') : 'off',
    });
  }

  /** One backup of what is owed, if it can go now; with `force`, also when nothing is owed. */
  async function upload(force = false): Promise<void> {
    const { file } = state.value;
    if (!file || !(state.value.pending || force)) return;
    const token = auth.token();
    if (!token) return void set({ status: 'sign-in', message: undefined });
    if (!online()) return void set({ status: 'offline', message: undefined });

    set({ status: 'uploading', message: undefined });
    const seen = writes;
    const records = await store.exportAll();
    if (!records.ok) {
      return void set({
        status: 'failed',
        message: `Could not read the data: ${storeMessage(records)}`,
      });
    }
    const result = await api.update(token, file.id, backupJson(records.value, now()));
    if (state.value.file?.id !== file.id) return; // stopped or changed meanwhile
    if (!result.ok) {
      if (result.reason === 'auth') {
        auth.drop();
        return void set({ status: 'sign-in' });
      }
      if (result.reason === 'missing') return void set({ status: 'missing' });
      return void set({
        status: result.reason === 'offline' ? 'offline' : 'failed',
        message: failureText(result),
      });
    }
    set({
      file: { id: file.id, name: result.value.name || file.name },
      lastAt: now(),
      pending: writes !== seen,
    });
    await save();
    rest();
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

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delayMs);
  }

  /** A token, signing in if there is none (from a tap). */
  async function token(): Promise<{ ok: true; token: string } | { ok: false; message: string }> {
    const valid = auth.token();
    if (valid) return { ok: true, token: valid };
    return auth.signIn();
  }

  return {
    state: computed(() => state.value),

    start() {
      return (started ??= (async () => {
        await load();
        const events = options.events ?? window;
        const retry = () => {
          if (state.value.pending) void flush();
        };
        events.addEventListener('online', retry);
        events.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') retry();
        });
        if (state.value.file) auth.preload();
        if (state.value.pending) await flush();
      })());
    },

    noteWrite() {
      writes++;
      if (!state.value.file) return;
      if (!state.value.pending) {
        set({ pending: true });
        void save();
      }
      if (!running) set({ status: 'waiting' });
      schedule();
    },

    async signIn() {
      const result = await auth.signIn();
      if (!result.ok) return void set({ message: result.message });
      set({ message: undefined });
      if (state.value.pending) await flush();
    },

    async backUpNow() {
      clearTimeout(timer);
      if (!auth.token()) {
        const result = await auth.signIn();
        if (!result.ok) return void set({ message: result.message });
      }
      await flush(true);
    },

    async files() {
      const t = await token();
      if (!t.ok) return t;
      const result = await api.list(t.token);
      if (result.ok) return { ok: true, files: result.value };
      if (result.reason === 'auth') auth.drop();
      return {
        ok: false,
        message:
          result.reason === 'auth'
            ? 'Google refused the sign-in: try again'
            : result.reason === 'missing'
              ? 'Drive did not answer'
              : failureText(result),
      };
    },

    async create() {
      const t = await token();
      if (!t.ok) return t.message;
      const records = await store.exportAll();
      if (!records.ok) return `Could not read the data: ${storeMessage(records)}`;
      const seen = writes;
      const result = await api.create(t.token, FILE_NAME, backupJson(records.value, now()));
      if (!result.ok) {
        if (result.reason === 'auth') auth.drop();
        return result.reason === 'auth'
          ? 'Google refused the sign-in: try again'
          : result.reason === 'missing'
            ? 'Drive did not answer'
            : `Could not create the file: ${failureText(result)}`;
      }
      set({
        file: { id: result.value.id, name: result.value.name || FILE_NAME },
        lastAt: now(),
        pending: writes !== seen,
        message: undefined,
      });
      await save();
      rest();
      if (state.value.pending) schedule();
      return undefined;
    },

    async use(file) {
      set({
        file: { id: file.id, name: file.name },
        pending: true,
        lastAt: undefined,
        message: undefined,
      });
      await save();
      await flush();
    },

    async stop() {
      clearTimeout(timer);
      set({
        file: undefined,
        pending: false,
        lastAt: undefined,
        message: undefined,
        status: 'off',
      });
      await save();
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
