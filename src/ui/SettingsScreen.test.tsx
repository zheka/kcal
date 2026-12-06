import { cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import { deleteDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot, water } from '../core/testData';
import type { Snapshot } from '../core/types';
import { backupJson } from '../data/backup';
import { FORMAT_VERSION } from '../data/store';
import { downloadText } from './download';
import { startApp, storedData } from './testApp';

vi.mock('./download', () => ({ downloadText: vi.fn() }));

beforeEach(() => history.replaceState(null, '', '#/'));
afterEach(async () => {
  cleanup();
  vi.mocked(downloadText).mockClear();
  await deleteDB('kcal-settings');
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Backup', () => {
  /** Picks `data`, as a backup file, in the import field. */
  function pick(text: string) {
    const file = new File([text], 'backup.json');
    const input = screen.getByLabelText<HTMLInputElement>('Import backup');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
  }

  const fileOf = (data: Snapshot) =>
    backupJson(
      {
        version: `kcal ${FORMAT_VERSION}`,
        stores: {
          foods: data.foods,
          meals: data.meals,
          goals: [data.goals],
          preferences: [data.preferences],
        },
      },
      Date.now(),
    );

  it('comes first, and says what is saved and in which format', async () => {
    await startApp(snapshot(), '/settings');
    expect(await screen.findByText('Saved: 3 foods, 2 meals')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Backup',
    ]);
    expect(screen.getByText(`Data format kcal ${FORMAT_VERSION}`)).toBeTruthy();
  });

  it('exports the data as stored, as kcal-backup-<date>.json', async () => {
    await startApp(snapshot(), '/settings');
    await screen.findByText('Saved: 3 foods, 2 meals');
    click('Export');
    await waitFor(() => expect(downloadText).toHaveBeenCalledTimes(1));
    const [name, text] = vi.mocked(downloadText).mock.calls[0]!;
    expect(name).toMatch(/^kcal-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(text).toContain('"m:2"');
  });

  it('imports a backup after two taps, in place of all data', async () => {
    const store = await startApp(snapshot(), '/settings');
    await screen.findByText('Saved: 3 foods, 2 meals');
    const other: Snapshot = { ...snapshot(), foods: [water], meals: [] };
    other.preferences = { quick_buttons: [] };
    pick(fileOf(other));
    expect(
      await screen.findByText(
        'backup.json: 1 food, 0 meals. Importing replaces all data in this app (3 foods, 2 meals).',
      ),
    ).toBeTruthy();
    click('Replace my data');
    click('Tap again to replace');
    expect(await screen.findByText('Imported.')).toBeTruthy();
    expect(await screen.findByText('Saved: 1 food, 0 meals')).toBeTruthy();
    expect((await storedData(store)).foods).toEqual([water]);
  });

  it('refuses a bad file with its problems, and imports nothing', async () => {
    const store = await startApp(snapshot(), '/settings');
    await screen.findByText('Saved: 3 foods, 2 meals');
    pick('{"not": "a backup"}');
    expect(await screen.findByText(/^Import refused: /)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Replace my data' })).toBeNull();
    expect((await storedData(store)).meals).toHaveLength(2);
  });

  it('deletes all data after two taps: fresh data', async () => {
    const store = await startApp(snapshot(), '/settings');
    await screen.findByText('Saved: 3 foods, 2 meals');
    click('Delete all data');
    expect((await storedData(store)).meals).toHaveLength(2);
    click('Tap again to delete all data');
    expect(await screen.findByText('Saved: 1 food, 0 meals')).toBeTruthy();
    expect((await storedData(store)).foods.map((f) => f.name)).toEqual(['water']);
  });
});
