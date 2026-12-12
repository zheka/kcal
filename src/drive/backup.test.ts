// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { egg, snapshot } from '../core/testData';
import type { Settings } from '../data/settings';
import { createStore, type Store } from '../data/store';
import type { DriveApi, DriveFile, DriveResult } from './api';
import type { DriveAuth, SignIn } from './auth';
import {
  createDriveBackup,
  fileName,
  SETTING,
  watchWrites,
  type DriveBackup,
  type Setup,
} from './backup';

const FILE: DriveFile = { id: 'f1', name: 'kcal-backup.json', modifiedAt: 0 };
const ME = 'me@example.com';
const NOW = 1_795_895_103_207;

/** A setup as kept, working, nothing changed. */
const setup = (patch: Partial<Setup> = {}): Setup => ({
  account: ME,
  changed_since_last_backup: false,
  file: { id: 'f1', name: 'kcal-backup.json' },
  on: true,
  ...patch,
});

/** Settings in memory. */
function memorySettings(initial: Record<string, string>): Settings & {
  values: Record<string, string>;
} {
  const values = { ...initial };
  return {
    values,
    get: async (name) => ({ ok: true, value: values[name] }),
    set: async (name, value) => {
      if (value) values[name] = value;
      else delete values[name];
      return { ok: true, value: undefined };
    },
  };
}

/** Sign-in: gives `fresh`, unless told otherwise. */
function fakeAuth(token?: string) {
  const auth = {
    current: token,
    token: () => auth.current,
    signIn: vi.fn<DriveAuth['signIn']>(async (): Promise<SignIn> => {
      auth.current = 'fresh';
      return { ok: true, token: 'fresh' };
    }),
    drop: vi.fn(() => {
      auth.current = undefined;
    }),
    preload: vi.fn(),
  };
  return auth;
}

const written = (file = FILE): Promise<DriveResult<DriveFile>> =>
  Promise.resolve({ ok: true, value: file });

function fakeApi() {
  return {
    account: vi.fn<DriveApi['account']>(async () => ({ ok: true, value: ME })),
    list: vi.fn<DriveApi['list']>(async () => ({ ok: true, value: [FILE] })),
    create: vi.fn<DriveApi['create']>(() => written()),
    update: vi.fn<DriveApi['update']>(() => written()),
  } satisfies DriveApi;
}

let raw: Store;
beforeEach(async () => {
  raw = createStore({ factory: new IDBFactory() });
  await raw.importAll(snapshot());
});

/** `delayMs`: the wait after a write; short, but longer where writes must land within it. */
function setupWith(
  opts: { token?: string; saved?: Setup; online?: boolean; delayMs?: number } = {},
) {
  const settings = memorySettings(opts.saved ? { [SETTING]: JSON.stringify(opts.saved) } : {});
  const auth = fakeAuth(opts.token);
  const api = fakeApi();
  let isOnline = opts.online ?? true;
  const drive: DriveBackup = createDriveBackup({
    store: raw,
    settings,
    api,
    auth,
    now: () => NOW,
    delayMs: opts.delayMs ?? 5,
    events: { addEventListener: () => undefined },
    online: () => isOnline,
  });
  const store = watchWrites(raw, () => drive.noteWrite());
  const kept = () => JSON.parse(settings.values[SETTING] ?? 'null') as Setup | null;
  const goOnline = (v: boolean) => (isOnline = v);
  return { drive, store, api, auth, kept, goOnline };
}

/** A write through the watched store. */
const write = (store: Store) =>
  store.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'Eggs' }] });

const view = (drive: DriveBackup) => drive.view.value;

describe('fileName', () => {
  it('trims and ends in .json', () => {
    expect(fileName('  my backup ')).toBe('my backup.json');
    expect(fileName('kcal.JSON')).toBe('kcal.JSON');
    expect(fileName('   ')).toBe('');
  });
});

describe('Drive backup: set up', () => {
  it('is not set without a setup, and writes owe nothing', async () => {
    const { drive, store, api, kept } = setupWith({ token: 't' });
    await drive.start();
    expect(view(drive).kind).toBe('not-set');
    await write(store);
    await new Promise((r) => setTimeout(r, 20));
    expect(api.update).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
  });

  it("signs in with the account chooser and finds the account and kcal's files", async () => {
    const { drive, auth } = setupWith();
    await drive.start();
    expect(await drive.setUp()).toEqual({ ok: true, account: ME, files: [FILE] });
    expect(auth.signIn).toHaveBeenCalledWith({ chooseAccount: true });
  });

  it('creates a new file with the backup in it', async () => {
    const { drive, api, kept } = setupWith();
    await drive.start();
    await drive.setUp();
    expect(await drive.create(ME, ' mine ')).toBeUndefined();
    const [token, name, text] = api.create.mock.calls[0]!;
    expect([token, name]).toEqual(['fresh', 'mine.json']);
    expect(JSON.parse(text)).toMatchObject({
      exported_at: '2026-11-28T20:45:03.207+01:00', // NOW, in Europe/Berlin
      version: 'kcal 0.4.0',
    });
    expect(kept()).toEqual(setup({ last_backup_at: NOW }));
    expect(view(drive)).toMatchObject({ kind: 'working', status: 'ok' });
  });

  it('an existing file chosen is overwritten at once', async () => {
    const { drive, api, kept } = setupWith();
    await drive.start();
    await drive.setUp();
    await drive.choose(ME, FILE);
    expect(api.update).toHaveBeenCalledOnce();
    expect(api.update.mock.calls[0]![1]).toBe('f1');
    expect(kept()).toEqual(setup({ last_backup_at: NOW }));
  });
});

describe('Drive backup: working', () => {
  it('backs up once after writes close together', async () => {
    // Two writes take more than 5 ms on a busy machine.
    const { drive, store, api, kept } = setupWith({ token: 't', saved: setup(), delayMs: 300 });
    await drive.start();
    await write(store);
    await write(store);
    expect(view(drive)).toMatchObject({ kind: 'working', status: 'waiting' });
    expect(kept()!.changed_since_last_backup).toBe(true); // kept before the upload
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ status: 'ok' }));
    expect(api.update).toHaveBeenCalledOnce();
    const text = api.update.mock.calls[0]![2];
    expect(JSON.parse(text).foods.find((f: { id: string }) => f.id === egg.id).name).toBe('Eggs');
    expect(kept()).toMatchObject({ changed_since_last_backup: false, last_backup_at: NOW });
  });

  it('a write before the setup is read still owes a backup', async () => {
    const { drive, api, kept } = setupWith({ token: 't', saved: setup() });
    const starting = drive.start();
    drive.noteWrite(); // before the setup is read
    await starting;
    await vi.waitFor(() => expect(api.update).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(kept()).toMatchObject({ changed_since_last_backup: false }));
  });

  it('signed out with nothing changed is still working', async () => {
    const { drive } = setupWith({ saved: setup() });
    await drive.start();
    expect(view(drive)).toMatchObject({ kind: 'working', status: 'ok' });
  });

  it('stays working offline, and backs up when online', async () => {
    const { drive, store, api, goOnline } = setupWith({
      token: 't',
      saved: setup(),
      online: false,
    });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ status: 'offline' }));
    expect(api.update).not.toHaveBeenCalled();
    goOnline(true);
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ status: 'ok' }));
  });

  it('stays working after a passing Drive error, and tries again on the next change', async () => {
    const { drive, store, api } = setupWith({ token: 't', saved: setup() });
    api.update.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Rate limit' });
    await drive.start();
    await write(store);
    await vi.waitFor(() =>
      expect(view(drive)).toMatchObject({
        kind: 'working',
        status: 'failed',
        message: 'Rate limit',
      }),
    );
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ status: 'ok' }));
  });

  it('on damaged data: nothing goes up, the Drive file stays, the backup stays owed', async () => {
    raw = { ...raw, exportAll: async () => ({ ok: false, reason: 'damaged' }) };
    const { drive, api, kept } = setupWith({
      token: 't',
      saved: setup({ changed_since_last_backup: true }),
    });
    await drive.start();
    await vi.waitFor(() =>
      expect(view(drive)).toMatchObject({
        status: 'failed',
        message: 'could not read the data: the data is damaged',
      }),
    );
    expect(api.update).not.toHaveBeenCalled();
    expect(kept()?.changed_since_last_backup).toBe(true);
  });

  it('backs up a write that came during an upload', async () => {
    const { drive, store, api } = setupWith({ token: 't', saved: setup() });
    let release!: () => void;
    api.update.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ ok: true, value: FILE }))),
    );
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ status: 'uploading' }));
    await write(store);
    release();
    await vi.waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ status: 'ok' }));
  });
});

describe('Drive backup: stopped', () => {
  it('a change while signed out stops it; Resume signs in to the account and backs up', async () => {
    const { drive, store, api, auth } = setupWith({ saved: setup() });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'sign-in' }));
    expect(api.update).not.toHaveBeenCalled();
    await drive.resume();
    expect(auth.signIn).toHaveBeenCalledWith({ account: ME });
    expect(api.update).toHaveBeenCalledOnce();
    expect(view(drive)).toMatchObject({ kind: 'working', status: 'ok' });
  });

  it('a change owed from the last session, signed out: stopped at start', async () => {
    const { drive } = setupWith({ saved: setup({ changed_since_last_backup: true }) });
    await drive.start();
    expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'sign-in' });
  });

  it('a token Drive refuses: stopped, to sign in', async () => {
    const { drive, store, api, auth } = setupWith({ token: 't', saved: setup() });
    api.update.mockResolvedValueOnce({ ok: false, reason: 'auth' });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'sign-in' }));
    expect(auth.drop).toHaveBeenCalled();
  });

  it('the file gone: stopped for it, kept over a restart', async () => {
    const { drive, store, api, kept } = setupWith({ token: 't', saved: setup() });
    api.update.mockResolvedValueOnce({ ok: false, reason: 'missing' });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'gone' }));
    expect(kept()).toMatchObject({ on: false, stopped_because: 'gone' });
    // Restored from the trash: Resume backs up again.
    await drive.resume();
    expect(view(drive)).toMatchObject({ kind: 'working', status: 'ok' });
    expect(kept()).not.toHaveProperty('stopped_because');
  });

  it('another account signed in to on Resume: stopped for it, the token dropped', async () => {
    const { drive, api, auth } = setupWith({ saved: setup({ on: false }) });
    api.account.mockResolvedValueOnce({ ok: true, value: 'other@example.com' });
    await drive.start();
    await drive.resume();
    expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'wrong_account' });
    expect(auth.drop).toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it('Drive access not allowed on Resume: stopped for it', async () => {
    const { drive, auth } = setupWith({ saved: setup({ on: false }) });
    auth.signIn.mockResolvedValueOnce({ ok: false, reason: 'access' });
    await drive.start();
    await drive.resume();
    expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'access' });
  });

  it('a closed sign-in on Resume says why and stays stopped', async () => {
    const { drive, auth } = setupWith({ saved: setup({ on: false }) });
    auth.signIn.mockResolvedValueOnce({
      ok: false,
      reason: 'failed',
      message: 'Sign-in was closed',
    });
    await drive.start();
    await drive.resume();
    expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'you' });
    expect(drive.message.value).toBe('Sign-in was closed');
  });

  it('Resume offline says so, without a sign-in', async () => {
    const { drive, auth } = setupWith({ saved: setup({ on: false }), online: false });
    await drive.start();
    await drive.resume();
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(drive.message.value).toBe('Offline: try again when online');
  });

  it('Stop keeps the setup and tracks changes; nothing goes up', async () => {
    const { drive, store, api, kept } = setupWith({ token: 't', saved: setup() });
    await drive.start();
    await drive.stop();
    await write(store);
    await new Promise((r) => setTimeout(r, 20));
    expect(api.update).not.toHaveBeenCalled();
    expect(view(drive)).toMatchObject({ kind: 'stopped', why: 'you' });
    expect(kept()).toMatchObject({ on: false, changed_since_last_backup: true });
  });

  it('Reset forgets the setup and the token', async () => {
    const { drive, auth, kept } = setupWith({ token: 't', saved: setup({ on: false }) });
    await drive.start();
    await drive.reset();
    expect(view(drive).kind).toBe('not-set');
    expect(kept()).toBeNull();
    expect(auth.drop).toHaveBeenCalled();
  });
});

describe('watchWrites', () => {
  it('notes only the writes that succeed', async () => {
    const onWrite = vi.fn();
    const refused = { ok: false as const, reason: 'conflict' as const, conflicts: {} };
    const failing: Store = {
      ...raw,
      apply: async () => refused,
      importAll: async () => refused,
      reset: async () => refused,
    };
    const store = watchWrites(failing, onWrite);
    await store.apply({}, {});
    await store.importAll(snapshot());
    await store.reset();
    expect(onWrite).not.toHaveBeenCalled();
    await write(watchWrites(raw, onWrite));
    expect(onWrite).toHaveBeenCalledOnce();
  });
});
