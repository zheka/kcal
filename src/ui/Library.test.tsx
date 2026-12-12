import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AT, bread, egg, food, snapshot, water } from '../core/testData';
import type { Snapshot } from '../core/types';
import { clearDrafts, loadDraft } from './drafts';
import { route } from './router';
import { startApp } from './testApp';

// The camera is replaced: scanning "reads" `code` at once.
let code = '4006040007017';
vi.mock('../barcode', () => ({
  canScan: vi.fn(() => true),
  startScan: vi.fn((_video: HTMLVideoElement, onCode: (code: string) => void) => {
    queueMicrotask(() => onCode(code));
    return { stop: vi.fn() };
  }),
}));

const granola = {
  ...food('granola', { kcal: 450, protein_g: 10 }, { barcodes: ['4006040007017'] }),
  deleted_at: AT,
};
const data = (foods = [water, egg, bread, granola]): Snapshot => ({ ...snapshot(), foods });
const rows = () => screen.getAllByRole('button', { name: /\/ 100/ }).map((b) => b.textContent);
const scan = () => fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));

beforeEach(() => {
  history.replaceState(null, '', '#/');
  clearDrafts();
  code = '4006040007017';
});
afterEach(cleanup);

describe('library', () => {
  it('lists the foods by name, deleted ones last, with their values per 100', async () => {
    await startApp(data(), '/library');
    await screen.findByLabelText('Search foods');
    expect(rows()).toEqual([
      'bread250 kcal · 0 g protein / 100 g',
      'egg143 kcal · 13 g protein / 100 g',
      'water0 kcal · 0 g protein · 100 ml water / 100 ml',
      '(deleted) granola450 kcal · 10 g protein / 100 g',
    ]);
    fireEvent.input(screen.getByLabelText('Search foods'), { target: { value: 'RA' } });
    expect(rows().map((r) => r!.split(/\d/)[0])).toEqual(['(deleted) granola']);
    fireEvent.input(screen.getByLabelText('Search foods'), { target: { value: 'e' } });
    expect(rows().map((r) => r!.split(/\d/)[0])).toEqual(['egg', 'bread', 'water']);
  });

  it('opens a food', async () => {
    await startApp(data(), '/library');
    fireEvent.click(await screen.findByRole('button', { name: /^egg/ }));
    expect(route.value.path).toBe('/food/f%3Aegg');
  });

  it('＋ Food starts a new food, with the typed name', async () => {
    await startApp(data(), '/library');
    fireEvent.input(await screen.findByLabelText('Search foods'), {
      target: { value: ' skyr ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '＋ Food' }));
    expect(route.value.path).toBe('/new-food');
    expect(loadDraft('/new-food')).toEqual({ kind: 'food-start', name: 'skyr' });
  });
});

describe('a scan in the library', () => {
  it('opens the one live food with the barcode, without a question', async () => {
    await startApp(
      data([
        water,
        egg,
        { ...bread, barcodes: ['4006040007017', '1'] },
        { ...granola, barcodes: [] },
      ]),
      '/library',
    );
    await screen.findByLabelText('Search foods');
    scan();
    await waitFor(() => expect(route.value.path).toBe('/food/f%3Abread'));
  });

  it('asks which food, live first, when more foods have it (or only deleted ones)', async () => {
    await startApp(data(), '/library');
    await screen.findByLabelText('Search foods');
    scan();
    const popup = await screen.findByRole('dialog', { name: 'Foods with 4006040007017' });
    expect(
      within(popup)
        .getAllByRole('button')
        .map((b) => b.textContent!.split(/\d/)[0]),
    ).toEqual(['bread', '(deleted) granola', 'Cancel']);
    fireEvent.click(within(popup).getByRole('button', { name: /granola/ }));
    expect(route.value.path).toBe('/food/f%3Agranola');
  });

  it('starts a new food with the barcode when no food has it', async () => {
    code = '5000000000001';
    await startApp(data(), '/library');
    await screen.findByLabelText('Search foods');
    scan();
    await waitFor(() => expect(route.value.path).toBe('/new-food'));
    expect(loadDraft('/new-food')).toEqual({ kind: 'food-start', barcode: '5000000000001' });
  });
});
