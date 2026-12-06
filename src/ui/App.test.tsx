// IndexedDB (jsdom has none) from fake-indexeddb: a new factory for each test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from '../core/testData';
import { backupJson, readBackup } from '../data/backup';
import { createStore, type Result, type Store } from '../data/store';
import { updateApp } from '../pwa';
import { App } from './App';
import { downloadText } from './download';
import { keepDraft, loadDraft } from './drafts';
import { ProblemScreen } from './ProblemScreen';
import { navigate, route } from './router';
import { fatal } from './shell';
import { StoreContext } from './snapshot';

vi.mock('../pwa', async (original) => ({
  ...(await original<typeof import('../pwa')>()),
  updateApp: vi.fn(() => Promise.resolve()),
}));
vi.mock('./download', () => ({ downloadText: vi.fn(), downloadBlob: vi.fn() }));

beforeEach(() => {
  history.replaceState(null, '', '#/');
  fatal.value = undefined;
  vi.mocked(updateApp).mockClear();
  vi.mocked(downloadText).mockClear();
});
afterEach(cleanup);

const OK: Result = { ok: true, value: undefined };

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`not ok: ${result.reason}`);
  return result.value;
}

/** A store on a new fake-indexeddb, with some calls replaced. */
function storeWith(calls: Partial<Store> = {}): Store {
  return { ...createStore({ factory: new IDBFactory() }), ...calls };
}

function start(store: Store, path = '/') {
  navigate(path);
  render(
    <StoreContext.Provider value={store}>
      <App />
    </StoreContext.Provider>,
  );
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const title = () => screen.getByRole('heading', { level: 1 }).textContent;

describe('routes', () => {
  it('shows the screen of the route', async () => {
    start(storeWith(), '/meal/m1');
    expect(title()).toBe('Meal');
    expect(await screen.findByText('This meal is gone.')).toBeTruthy();
  });

  it('shows the menu, and opens a screen from it', () => {
    start(storeWith(), '/menu');
    click('Goals');
    expect(route.value.path).toBe('/goals');
    expect(title()).toBe('Goals');
  });

  it('a screen opened from the menu closes to where the menu was opened from', async () => {
    start(storeWith(), '/day/2020-11-28');
    click('Menu');
    click('Settings');
    expect(title()).toBe('Settings');
    click('Close');
    await waitFor(() => expect(route.value.path).toBe('/day/2020-11-28'));
  });

  it('opens the menu from the day', () => {
    start(storeWith(), '/day/2020-11-28');
    expect(title()).toBe('Sat, Nov 28');
    click('Menu');
    expect(route.value.screen).toEqual({ kind: 'menu' });
  });

  it('says that a path is not a screen', () => {
    start(storeWith(), '/meal/m1/other');
    expect(title()).toBe('Not found');
    expect(screen.getByText('Nothing here.')).toBeTruthy();
  });

  it('Close drops the draft of the screen, and goes back', async () => {
    keepDraft('/new-food', { name: 'skyr' });
    keepDraft('/library', { other: true });
    start(storeWith(), '/new-food');
    click('Close');
    expect(loadDraft('/new-food')).toBeUndefined();
    expect(loadDraft('/library')).toEqual({ other: true });
    await waitFor(() => expect(route.value.path).toBe('/'));
  });

  it('shows a read failure that is not for the app on the screen, with Try again', async () => {
    const read = vi
      .fn<Store['read']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unexpected', message: 'a bug' })
      .mockResolvedValue({ ok: true, value: snapshot() });
    start(storeWith({ read }), '/goals');
    expect(await screen.findByText('Could not read the data: a bug')).toBeTruthy();
    click('Try again');
    expect(await screen.findByLabelText('kcal, at most')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    expect(fatal.value).toBeUndefined();
  });
});

describe('failures for the app', () => {
  it('newer: a full screen in place of the screens, with Update app', async () => {
    start(storeWith({ read: () => Promise.resolve({ ok: false, reason: 'newer' }) }), '/library');
    expect(
      await screen.findByRole('dialog', { name: 'Saved by a newer version of the app' }),
    ).toBeTruthy();
    expect(screen.queryByText('Library')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download data' })).toBeNull();
    click('Update app');
    expect(updateApp).toHaveBeenCalledOnce();
  });

  it('unavailable: the message and Try again, which starts the app again', () => {
    const reload = vi.fn();
    render(
      <ProblemScreen
        failure={{ ok: false, reason: 'unavailable', message: 'The database did not open.' }}
        store={storeWith()}
        reload={reload}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'The data can’t be opened' })).toBeTruthy();
    expect(screen.getByText('The database did not open.')).toBeTruthy();
    click('Try again');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('damaged: from a read of a screen, a full screen without the problems', async () => {
    start(storeWith({ read: () => Promise.resolve({ ok: false, reason: 'damaged' }) }), '/');
    expect(await screen.findByRole('dialog', { name: 'The data is damaged' })).toBeTruthy();
    for (const name of ['Download data', 'Delete all data', 'Try again']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByLabelText('Import a backup')).toBeTruthy();
  });
});

describe('damaged: the actions', () => {
  let reload: ReturnType<typeof vi.fn<() => void>>;
  const showDamaged = (store: Store) => {
    reload = vi.fn<() => void>();
    render(
      <ProblemScreen failure={{ ok: false, reason: 'damaged' }} store={store} reload={reload} />,
    );
  };
  const chooseFile = (text: string) =>
    act(() => {
      const input = screen.getByLabelText<HTMLInputElement>('Import a backup');
      Object.defineProperty(input, 'files', {
        value: [new File([text], 'backup.json')],
        configurable: true,
      });
      fireEvent.change(input);
    });

  it('Download data saves the data as stored, as kcal-backup-<date>.json', async () => {
    const records = { version: 'kcal 0.3.3', stores: { foods: [{ id: 1 }] } };
    const exportAll = vi.fn(() => Promise.resolve({ ok: true as const, value: records }));
    showDamaged(storeWith({ exportAll }));
    click('Download data');
    await waitFor(() => expect(downloadText).toHaveBeenCalledOnce());
    const [name, text] = vi.mocked(downloadText).mock.calls[0]!;
    expect(name).toMatch(/^kcal-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const exportedAt = (JSON.parse(text) as { exported_at: number }).exported_at;
    expect(text).toBe(backupJson(records, exportedAt));
    expect(reload).not.toHaveBeenCalled();
  });

  it('Download data shows why it failed', async () => {
    const exportAll = () =>
      Promise.resolve({ ok: false as const, reason: 'unexpected' as const, message: 'a bug' });
    showDamaged(storeWith({ exportAll }));
    click('Download data');
    expect(await screen.findByText('Could not download the data: a bug')).toBeTruthy();
  });

  it('Import a backup imports the file, then starts the app again', async () => {
    const importAll = vi.fn(() => Promise.resolve(OK));
    showDamaged(storeWith({ importAll }));
    const s = snapshot();
    const file = backupJson(
      {
        version: 'kcal 0.3.3',
        stores: {
          foods: s.foods,
          meals: s.meals,
          goals: [s.goals],
          preferences: [s.preferences],
        },
      },
      1,
    );
    await chooseFile(file);
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(importAll).toHaveBeenCalledWith(value(readBackup(file)));
  });

  it('Import a backup refuses a bad file with its problems, and imports nothing', async () => {
    const importAll = vi.fn(() => Promise.resolve(OK));
    showDamaged(storeWith({ importAll }));
    await chooseFile('{"version":"kcal 0.3.3"}');
    expect(await screen.findByText(/^Could not import the file: missing /)).toBeTruthy();
    expect(importAll).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('Delete all data asks a second tap, resets, then starts the app again', async () => {
    const reset = vi.fn(() => Promise.resolve(OK));
    showDamaged(storeWith({ reset }));
    click('Delete all data');
    expect(reset).not.toHaveBeenCalled();
    click('Tap again to delete all data');
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(reset).toHaveBeenCalledOnce();
  });

  it('Try again starts the app again', () => {
    showDamaged(storeWith());
    click('Try again');
    expect(reload).toHaveBeenCalledOnce();
  });
});
