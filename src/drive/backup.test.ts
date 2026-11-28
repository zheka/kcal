// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { egg, snapshot } from '../core/testData';
import type { Settings } from '../data/settings';
import { createStore, type Store } from '../data/store';
import type { DriveApi, DriveFile, DriveResult } from './api';
import type { DriveAuth } from './auth';
import { createDriveBackup, SETTING, watchWrites, type DriveBackup } from './backup';

const FILE: DriveFile = { id: 'f1', name: 'kcal-backup.json', modifiedAt: 0 };
const NOW = 1_795_895_103_207;

/** Settings in memory. */
function memorySettings(
  initial: Record<string, string> = {},
): Settings & { values: typeof initial } {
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

function fakeAuth(token?: string): DriveAuth & { current?: string | undefined } {
  const auth = {
    current: token,
    token: () => auth.current,
    signIn: vi.fn(async () => {
      auth.current = 'fresh';
      return { ok: true as const, token: 'fresh' };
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
    list: vi.fn(async () => ({ ok: true as const, value: [FILE] })),
    create: vi.fn<DriveApi['create']>(() => written()),
    update: vi.fn<DriveApi['update']>(() => written()),
  } satisfies DriveApi;
}

let raw: Store;
beforeEach(async () => {
  raw = createStore({ factory: new IDBFactory() });
  await raw.importAll(snapshot());
});

function setup(opts: { token?: string; saved?: object; online?: boolean } = {}) {
  const settings = memorySettings(opts.saved ? { [SETTING]: JSON.stringify(opts.saved) } : {});
  const auth = fakeAuth(opts.token);
  const api = fakeApi();
  const drive: DriveBackup = createDriveBackup({
    store: raw,
    settings,
    api,
    auth,
    now: () => NOW,
    delayMs: 5,
    events: { addEventListener: () => undefined },
    online: () => opts.online ?? true,
  });
  const store = watchWrites(raw, () => drive.noteWrite());
  const saved = () => JSON.parse(settings.values[SETTING] ?? 'null') as unknown;
  return { drive, store, api, auth, saved };
}

/** A write through the watched store. */
const write = (store: Store) =>
  store.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'Eggs' }] });

describe('Drive backup', () => {
  it('is off without a file: writes owe nothing', async () => {
    const { drive, store, api } = setup({ token: 't' });
    await drive.start();
    await write(store);
    await new Promise((r) => setTimeout(r, 20));
    expect(drive.state.value.status).toBe('off');
    expect(api.update).not.toHaveBeenCalled();
  });

  it('creates a file with the backup in it, signing in first', async () => {
    const { drive, api, auth, saved } = setup();
    await drive.start();
    expect(await drive.create()).toBeUndefined();
    expect(auth.signIn).toHaveBeenCalledOnce();
    const [token, name, text] = api.create.mock.calls[0]!;
    expect([token, name]).toEqual(['fresh', 'kcal-backup.json']);
    expect(JSON.parse(text)).toMatchObject({ exported_at: NOW, version: 'kcal 0.3.0' });
    expect(drive.state.value).toMatchObject({ status: 'idle', file: { id: 'f1' }, lastAt: NOW });
    expect(saved()).toEqual({
      file: { id: 'f1', name: 'kcal-backup.json' },
      pending: false,
      last_at: NOW,
    });
  });

  it('backs up once after writes close together', async () => {
    const { drive, store, api, saved } = setup({
      token: 't',
      saved: { file: FILE, pending: false },
    });
    await drive.start();
    await write(store);
    await write(store);
    expect(drive.state.value.status).toBe('waiting');
    expect(saved()).toMatchObject({ pending: true }); // kept before the upload: survives a close
    await vi.waitFor(() => expect(drive.state.value.status).toBe('idle'));
    expect(api.update).toHaveBeenCalledOnce();
    const [token, id, text] = api.update.mock.calls[0]!;
    expect([token, id]).toEqual(['t', 'f1']);
    expect(JSON.parse(text).foods.find((f: { id: string }) => f.id === egg.id).name).toBe('Eggs');
    expect(saved()).toMatchObject({ pending: false, last_at: NOW });
  });

  it('waits for a sign-in without a token, then backs up', async () => {
    const { drive, store, api, saved } = setup({ saved: { file: FILE, pending: false } });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(drive.state.value.status).toBe('sign-in'));
    expect(api.update).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ pending: true });
    await drive.signIn();
    expect(api.update).toHaveBeenCalledOnce();
    expect(drive.state.value).toMatchObject({ status: 'idle', pending: false });
  });

  it('owes the backup of the last session when it starts', async () => {
    const { drive, api } = setup({ token: 't', saved: { file: FILE, pending: true } });
    await drive.start();
    expect(api.update).toHaveBeenCalledOnce();
    expect(drive.state.value.status).toBe('idle');
  });

  it('asks for a sign-in when Drive refuses the token', async () => {
    const { drive, store, api, auth } = setup({
      token: 't',
      saved: { file: FILE, pending: false },
    });
    api.update.mockResolvedValueOnce({ ok: false, reason: 'auth' });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(drive.state.value.status).toBe('sign-in'));
    expect(auth.drop).toHaveBeenCalled();
    expect(drive.state.value.pending).toBe(true);
  });

  it('says when the file is gone, and backs up to another one chosen', async () => {
    const { drive, store, api } = setup({ token: 't', saved: { file: FILE, pending: false } });
    api.update.mockResolvedValueOnce({ ok: false, reason: 'missing' });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(drive.state.value.status).toBe('missing'));
    const other = { id: 'f2', name: 'kcal-backup.json', modifiedAt: 0 };
    api.update.mockImplementationOnce(() => written(other));
    await drive.use(other);
    expect(api.update.mock.calls.at(-1)![1]).toBe('f2');
    expect(drive.state.value).toMatchObject({ status: 'idle', file: { id: 'f2' } });
  });

  it('waits while offline', async () => {
    const { drive, store, api } = setup({
      token: 't',
      saved: { file: FILE, pending: false },
      online: false,
    });
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(drive.state.value.status).toBe('offline'));
    expect(api.update).not.toHaveBeenCalled();
  });

  it('backs up a write that came during an upload', async () => {
    const { drive, store, api } = setup({ token: 't', saved: { file: FILE, pending: false } });
    let release!: () => void;
    api.update.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ ok: true, value: FILE }))),
    );
    await drive.start();
    await write(store);
    await vi.waitFor(() => expect(drive.state.value.status).toBe('uploading'));
    await write(store);
    release();
    await vi.waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(drive.state.value).toMatchObject({ status: 'idle', pending: false }),
    );
  });

  it('stops: no file, nothing kept', async () => {
    const { drive, saved } = setup({
      token: 't',
      saved: { file: FILE, pending: true, last_at: 1 },
    });
    await drive.start();
    await drive.stop();
    expect(drive.state.value.status).toBe('off');
    expect(saved()).toBeNull();
  });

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
