import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from '../core/testData';
import type { Settings } from '../data/settings';
import { createStore } from '../data/store';
import type { DriveApi, DriveFile } from '../drive/api';
import type { DriveAuth } from '../drive/auth';
import { createDriveBackup, SETTING, watchWrites } from '../drive/backup';
import { App } from './App';
import { DriveContext, when } from './DriveBackup';
import { navigate } from './router';
import { StoreContext } from './snapshot';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '#/');
});

const OLD: DriveFile = {
  id: 'old',
  name: 'kcal-backup.json',
  modifiedAt: Date.parse('2026-11-20T09:30:00'),
};

async function start(path: string, saved?: object, token?: string) {
  const values: Record<string, string> = saved ? { [SETTING]: JSON.stringify(saved) } : {};
  const settings: Settings = {
    get: async (n) => ({ ok: true, value: values[n] }),
    set: async (n, v) => {
      values[n] = v;
      return { ok: true, value: undefined };
    },
  };
  let current = token;
  const auth: DriveAuth = {
    token: () => current,
    signIn: vi.fn(async () => {
      current = 'tok';
      return { ok: true as const, token: 'tok' };
    }),
    drop: () => (current = undefined),
    preload: () => undefined,
  };
  const api = {
    list: vi.fn(async () => ({ ok: true as const, value: [OLD] })),
    create: vi.fn(async () => ({
      ok: true as const,
      value: { id: 'new', name: 'kcal-backup.json', modifiedAt: 0 },
    })),
    update: vi.fn(async (_t: string, id: string) => ({ ok: true as const, value: { ...OLD, id } })),
  } satisfies DriveApi;
  const raw = createStore({ factory: new IDBFactory() });
  await raw.importAll(snapshot());
  const drive = createDriveBackup({
    store: raw,
    settings,
    api,
    auth,
    delayMs: 5,
    events: { addEventListener: () => undefined },
    online: () => true,
  });
  const store = watchWrites(raw, () => drive.noteWrite());
  await drive.start();
  navigate(path);
  render(
    <StoreContext.Provider value={store}>
      <DriveContext.Provider value={drive}>
        <App />
      </DriveContext.Provider>
    </StoreContext.Provider>,
  );
  return { api, auth, values, store };
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Drive backup in Settings', () => {
  it('lists kcal’s files, and creating one turns the backup on', async () => {
    const { api, auth, values } = await start('/settings');
    click('Choose a Drive file');
    await screen.findByText('kcal-backup.json');
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(screen.getByText(`changed ${when(OLD.modifiedAt)}`)).toBeTruthy();
    click('Create new file');
    await screen.findByText(/^Backed up today/);
    expect(api.create).toHaveBeenCalledOnce();
    expect(JSON.parse(values[SETTING]!)).toMatchObject({ file: { id: 'new' }, pending: false });
  });

  it('choosing an existing file backs up to it at once', async () => {
    const { api } = await start('/settings');
    click('Choose a Drive file');
    fireEvent.click(await screen.findByRole('button', { name: /kcal-backup\.json/ }));
    await screen.findByText(/^Backed up today/);
    expect(api.update.mock.calls[0]![1]).toBe('old');
  });

  it('stops: the section offers to choose a file again', async () => {
    await start('/settings', { file: OLD, pending: false, last_at: OLD.modifiedAt });
    expect(screen.getByText(`Backed up ${when(OLD.modifiedAt)}.`)).toBeTruthy();
    click('Stop');
    await screen.findByRole('button', { name: 'Choose a Drive file' });
  });
});

describe('Drive backup line', () => {
  it('shows on the day while a backup waits for sign-in; Sign in backs it up', async () => {
    const { api } = await start('/', { file: OLD, pending: true });
    expect(screen.getByText('Drive backup is waiting.')).toBeTruthy();
    click('Sign in');
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
    expect(screen.queryByText('Drive backup is waiting.')).toBeNull();
  });

  it('does not show without a file', async () => {
    await start('/');
    expect(screen.queryByText('Drive backup is waiting.')).toBeNull();
  });
});
