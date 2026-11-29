import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { egg, snapshot } from '../core/testData';
import type { Settings } from '../data/settings';
import { createStore, type Store } from '../data/store';
import type { DriveApi, DriveFile } from '../drive/api';
import type { DriveAuth } from '../drive/auth';
import { createDriveBackup, SETTING, watchWrites, type Setup } from '../drive/backup';
import { App } from './App';
import { DriveContext, when } from './DriveBackup';
import { navigate } from './router';
import { StoreContext } from './snapshot';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '#/');
});

const ME = 'me@example.com';
const OLD: DriveFile = {
  id: 'old',
  name: 'kcal-backup.json',
  modifiedAt: Date.parse('2026-11-20T09:30:00'),
};
const setup = (patch: Partial<Setup> = {}): Setup => ({
  account: ME,
  changed_since_last_backup: false,
  file: { id: 'old', name: 'kcal-backup.json' },
  last_backup_at: OLD.modifiedAt,
  on: true,
  ...patch,
});

async function start(path: string, opts: { saved?: Setup; token?: string; files?: DriveFile[] }) {
  const values: Record<string, string> = opts.saved
    ? { [SETTING]: JSON.stringify(opts.saved) }
    : {};
  const settings: Settings = {
    get: async (n) => ({ ok: true, value: values[n] }),
    set: async (n, v) => {
      if (v) values[n] = v;
      else delete values[n];
      return { ok: true, value: undefined };
    },
  };
  let current = opts.token;
  const auth: DriveAuth = {
    token: () => current,
    signIn: vi.fn<DriveAuth['signIn']>(async () => {
      current = 'tok';
      return { ok: true, token: 'tok' };
    }),
    drop: () => (current = undefined),
    preload: () => undefined,
  };
  const api = {
    account: vi.fn<DriveApi['account']>(async () => ({ ok: true, value: ME })),
    list: vi.fn<DriveApi['list']>(async () => ({ ok: true, value: opts.files ?? [OLD] })),
    create: vi.fn<DriveApi['create']>(async (_t, name) => ({
      ok: true,
      value: { id: 'new', name, modifiedAt: 0 },
    })),
    update: vi.fn<DriveApi['update']>(async (_t, id) => ({ ok: true, value: { ...OLD, id } })),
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
  const kept = () => JSON.parse(values[SETTING] ?? 'null') as Setup | null;
  return { api, auth, kept, store };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const write = (store: Store) =>
  store.apply({ foods: [egg] }, { foods: [{ ...egg, name: 'Eggs' }] });

describe('Drive backup: set up', () => {
  it("Set up signs in and shows kcal's files and a new file in a popup", async () => {
    const { auth } = await start('/settings', {});
    click('Set up');
    const popup = await screen.findByRole('dialog', { name: 'Back up to' });
    expect(auth.signIn).toHaveBeenCalledWith({ chooseAccount: true });
    expect(within(popup).getByText(`Account: ${ME}`)).toBeTruthy();
    expect(within(popup).getByText(`changed ${when(OLD.modifiedAt)}`)).toBeTruthy();
    // The offered name is taken: the popup says so.
    expect(within(popup).getByText(/already exists/)).toBeTruthy();
  });

  it('a new file, named: the backup goes there and the setup is working', async () => {
    const { api, kept } = await start('/settings', { files: [] });
    click('Set up');
    const popup = await screen.findByRole('dialog', { name: 'Back up to' });
    expect(within(popup).getByText('No kcal backup files in this account yet.')).toBeTruthy();
    fireEvent.input(within(popup).getByLabelText('New file'), { target: { value: 'food log' } });
    fireEvent.click(within(popup).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.create.mock.calls[0]![1]).toBe('food log.json');
    expect(screen.getByText('food log.json')).toBeTruthy();
    expect(screen.getByText(/^Backed up today/)).toBeTruthy();
    expect(kept()).toMatchObject({ account: ME, on: true, file: { id: 'new' } });
  });

  it('an existing file: overwritten at once', async () => {
    const { api } = await start('/settings', {});
    click('Set up');
    const popup = await screen.findByRole('dialog', { name: 'Back up to' });
    fireEvent.click(within(popup).getByRole('button', { name: /kcal-backup\.json/ }));
    await screen.findByText(/^Backed up today/);
    expect(api.update.mock.calls[0]![1]).toBe('old');
  });

  it('a sign-in Google never answers does not hold Set up', async () => {
    const { auth } = await start('/settings', {});
    vi.mocked(auth.signIn).mockImplementationOnce(() => new Promise(() => undefined));
    click('Set up');
    await screen.findByText("Looking for kcal's files…");
    click('Set up'); // again: a new sign-in
    await screen.findByRole('dialog', { name: 'Back up to' });
    expect(auth.signIn).toHaveBeenCalledTimes(2);
  });

  it('Cancel saves nothing', async () => {
    const { kept } = await start('/settings', {});
    click('Set up');
    await screen.findByRole('dialog', { name: 'Back up to' });
    click('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Set up' })).toBeTruthy();
    expect(kept()).toBeNull();
  });
});

describe('Drive backup: working and stopped', () => {
  it('working shows the file, the account, the last backup and Stop (double tap)', async () => {
    await start('/settings', { saved: setup() });
    expect(screen.getByText('kcal-backup.json')).toBeTruthy();
    expect(screen.getByText(ME)).toBeTruthy();
    expect(screen.getByText(`Backed up ${when(OLD.modifiedAt)}.`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull();
    click('Stop the Drive backup');
    click('Tap again to stop');
    await screen.findByText(`Stopped. Last backup: ${when(OLD.modifiedAt)}.`);
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    // Reset is not armed by Stop's second tap.
    expect(screen.getByRole('button', { name: 'Reset the Drive backup' }).textContent).toBe(
      'Reset',
    );
  });

  it('Reset (double tap) goes back to Set up', async () => {
    const { kept } = await start('/settings', { saved: setup({ on: false }) });
    click('Reset the Drive backup');
    click('Tap again to reset');
    await screen.findByRole('button', { name: 'Set up' });
    expect(kept()).toBeNull();
  });
});

describe('Drive backup dot', () => {
  const menu = () => screen.getByRole('button', { name: /^Menu/ });
  const dots = () => document.querySelectorAll('.dot').length;

  it('shows on the menu button, Settings and Google Drive when a change waits for a sign-in; Resume clears it', async () => {
    const { api, store } = await start('/', { saved: setup() });
    expect(dots()).toBe(0); // nothing changed: working
    await write(store);
    await waitFor(() =>
      expect(menu().getAttribute('aria-label')).toBe('Menu, Drive backup stopped'),
    );
    expect(menu().querySelector('.dot')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull(); // no line under the header
    fireEvent.click(menu());
    await screen.findByRole('button', { name: 'Settings, Drive backup stopped' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings, Drive backup stopped' }));
    const heading = await screen.findByRole('heading', { name: 'Google Drive' });
    expect(heading.querySelector('.dot')).toBeTruthy();
    click('Resume');
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
    await waitFor(() => expect(dots()).toBe(0));
  });

  it('does not show when the user stopped it', async () => {
    await start('/', { saved: setup({ on: false, changed_since_last_backup: true }) });
    expect(menu().getAttribute('aria-label')).toBe('Menu');
    expect(dots()).toBe(0);
  });

  it('shows when kcal stopped it', async () => {
    await start('/', { saved: setup({ on: false, stopped_because: 'gone' }) });
    expect(menu().getAttribute('aria-label')).toBe('Menu, Drive backup stopped');
  });
});
