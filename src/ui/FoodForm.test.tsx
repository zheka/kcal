import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canScan } from '../barcode';
import { bread, egg, food, snapshot, unit, water } from '../core/testData';
import type { Food, Snapshot } from '../core/types';
import { lookUpBarcode, type LookupResult } from '../data/openFoodFacts';
import type { Store } from '../data/store';
import { clearDrafts, keepDraft, loadDraft } from './drafts';
import { route } from './router';
import { startApp, storedData } from './testApp';

// The camera and Open Food Facts are replaced: scanning "reads" `code` at once.
let code = '4006040002093';
vi.mock('../barcode', () => ({
  canScan: vi.fn(() => true),
  startScan: vi.fn((_video: HTMLVideoElement, onCode: (code: string) => void) => {
    queueMicrotask(() => onCode(code));
    return { stop: vi.fn() };
  }),
}));
vi.mock('../data/openFoodFacts', async (original) => ({
  ...(await original<typeof import('../data/openFoodFacts')>()),
  lookUpBarcode: vi.fn(),
}));

const skyr: LookupResult = {
  kind: 'found',
  data: {
    code: '4006040002093',
    names: { de: 'Skyr Natur' },
    language: 'de',
    brands: ['Arla'],
    categories: [],
    per100: { kcal: 63, protein_g: 11, fat_g: 0.2, carbs_g: 4 },
    liquid: false,
  },
};

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.input(input(label), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const scan = () => click('Scan barcode');
/** The form closed after its save: back to the screen that opened it. */
const closed = () => waitFor(() => expect(route.value.path).toBe('/'));
const stored = async (store: Store, id: string): Promise<Food | undefined> =>
  (await storedData(store)).foods.find((f) => f.id === id);
const data = (foods: Food[] = [water, egg, bread]): Snapshot => ({ ...snapshot(), foods });

async function newFood(foods?: Food[]) {
  const store = await startApp(data(foods), '/new-food');
  await screen.findByLabelText('Name');
  return store;
}

async function openFood(f: Food, foods?: Food[]) {
  const store = await startApp(data(foods), `/food/${encodeURIComponent(f.id)}`);
  await screen.findByLabelText('Name');
  return store;
}

/** The one food that the store has and `before` does not. */
async function added(store: Store, before: Food[] = [water, egg, bread]) {
  const ids = new Set(before.map((f) => f.id));
  const foods = (await storedData(store)).foods.filter((f) => !ids.has(f.id));
  expect(foods).toHaveLength(1);
  return foods[0]!;
}

beforeEach(() => {
  history.replaceState(null, '', '#/');
  clearDrafts();
  code = '4006040002093';
  vi.mocked(canScan).mockReturnValue(true);
  vi.mocked(lookUpBarcode).mockReset();
});
afterEach(cleanup);

describe('a new food', () => {
  it('saves the name, the values per 100 g and its units', async () => {
    const store = await newFood();
    type('Name', '  Skyr  natural ');
    type('kcal', '63');
    type('Protein (g)', '11,5');
    type('Fiber (g)', '0');
    click('＋ Add unit');
    type('Unit name', 'cup');
    type('Size of 1 cup', '150');
    click('Save');
    await closed();
    const food = await added(store);
    expect(food).toEqual({
      id: food.id,
      name: 'Skyr natural',
      barcodes: [],
      label: { is_base_in_ml: false, per_100: { kcal: 63, protein_g: 11.5, fiber_g: 0 } },
      units: [{ id: food.units[0]!.id, name: 'cup', amount_in_base: 150 }],
    });
    expect(loadDraft('/new-food')).toBeUndefined();
  });

  it('changes values typed per a unit to per 100 of the base', async () => {
    const store = await newFood();
    type('Name', 'bar');
    click('＋ Add unit');
    type('Unit name', 'bar');
    type('Size of 1 bar', '45');
    fireEvent.change(input('Per unit'), { target: { value: unitKey() } });
    expect(input('Per amount').value).toBe('1');
    type('kcal', '200');
    click('Save');
    await closed();
    expect((await added(store)).label.per_100).toEqual({ kcal: 444.444 });
  });

  it('starts with the name typed in a search', async () => {
    keepDraft('/new-food', { kind: 'food-start', name: 'skyr' });
    await newFood();
    expect(input('Name').value).toBe('skyr');
  });

  it('does not save without a value, or with a unit of no size', async () => {
    const store = await newFood();
    type('Name', 'x');
    click('Save');
    expect(await screen.findByText('Enter at least one value (0 counts)')).toBeTruthy();
    type('kcal', '1');
    click('＋ Add unit');
    type('Unit name', 'cup');
    click('Save');
    expect(await screen.findByText('Add the size in g: more than 0')).toBeTruthy();
    expect(route.value.path).toBe('/new-food');
    expect((await storedData(store)).foods).toHaveLength(3);
  });

  it('warns about a name that another food has: the second Save saves', async () => {
    const store = await newFood();
    type('Name', 'Egg');
    type('kcal', '1');
    click('Save');
    expect(await screen.findByText('Another food has this name')).toBeTruthy();
    expect(route.value.path).toBe('/new-food');
    click('Save');
    await closed();
    expect((await added(store)).name).toBe('Egg');
  });
});

/** The key of the one unit, from the Per unit options. */
function unitKey(): string {
  const options = [...input('Per unit').querySelectorAll('option')].map((o) => o.value);
  return options.find((v) => v !== '')!;
}

describe('a stored food', () => {
  it('shows it; g | ml changes no number', async () => {
    const store = await openFood(egg);
    expect(input('Name').value).toBe('egg');
    expect(input('kcal').value).toBe('143');
    expect(input('Size of 1 L').value).toBe('60');
    click('ml');
    expect(screen.getByRole('button', { name: 'ml' }).getAttribute('aria-pressed')).toBe('true');
    expect(input('kcal').value).toBe('143');
    expect(screen.getByText('the values stay as typed', { exact: false })).toBeTruthy();
    click('Save');
    await closed();
    expect(await stored(store, egg.id)).toEqual({
      ...egg,
      label: { ...egg.label, is_base_in_ml: true },
    });
  });

  it('× deletes a stored unit (a line of text after), and removes an added one', async () => {
    const store = await openFood(egg);
    click('＋ Add unit');
    fireEvent.input(screen.getAllByLabelText('Unit name')[1]!, { target: { value: 'M' } });
    click('Delete unit M');
    click('Delete unit L');
    expect(screen.queryByLabelText('Unit name')).toBeNull();
    expect(screen.getByText('(deleted) L · 60 g')).toBeTruthy();
    click('Save');
    await closed();
    const units = (await stored(store, egg.id))!.units;
    expect(units).toEqual([{ ...unit('egg', 'L', 60), deleted_at: units[0]!.deleted_at }]);
    expect(units[0]!.deleted_at).toBeGreaterThan(0);
  });

  it('deletes the food with two taps, and undeletes it with two taps', async () => {
    const store = await openFood(egg);
    click('Delete');
    expect(route.value.path).toBe('/food/f%3Aegg');
    click('Tap again to delete');
    await closed();
    expect((await stored(store, egg.id))!.deleted_at).toBeGreaterThan(0);
    cleanup();

    const gone = { ...egg, deleted_at: 5 };
    const again = await openFood(gone, [water, gone, bread]);
    expect(screen.getByText(/This food is deleted/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    click('Undelete');
    click('Tap again to undelete');
    await closed();
    expect(await stored(again, egg.id)).toEqual(egg);
  });

  it('shows its barcodes as links to Open Food Facts, each with × to detach it', async () => {
    const store = await openFood(bread);
    const link = screen.getByRole('link', { name: '4006040007017 ↗' });
    expect(link.getAttribute('href')).toBe('https://world.openfoodfacts.org/product/4006040007017');
    click('Detach barcode 4006040007017');
    expect(screen.queryByRole('link')).toBeNull();
    click('Save');
    await closed();
    expect((await stored(store, bread.id))!.barcodes).toEqual([]);
  });

  it('on a conflict, merges: their new unit comes after mine, their name stays', async () => {
    const store = await openFood(egg);
    // another window renames the egg and adds a unit
    const theirs = { ...egg, name: 'egg (raw)', units: [...egg.units, unit('egg', 'M', 50)] };
    await store.apply({ foods: [egg] }, { foods: [theirs] });
    type('kcal', '150');
    click('＋ Add unit');
    fireEvent.input(screen.getAllByLabelText('Unit name')[1]!, { target: { value: 'S' } });
    fireEvent.input(screen.getAllByLabelText(/Size of 1/)[1]!, { target: { value: '40' } });
    click('Save');
    await screen.findByRole('button', { name: 'Merge and continue editing' });
    click('Merge and continue editing');
    expect(input('Name').value).toBe('egg (raw)');
    expect(input('kcal').value).toBe('150');
    expect(screen.getAllByLabelText('Unit name').map((i) => (i as HTMLInputElement).value)).toEqual(
      ['L', 'S', 'M'],
    );
    click('Save');
    await closed();
    const saved = (await stored(store, egg.id))!;
    expect(saved.name).toBe('egg (raw)');
    expect(saved.label.per_100.kcal).toBe(150);
    expect(saved.units.map((u) => u.name)).toEqual(['L', 'S', 'M']);
  });

  it('says so when the food is not stored', async () => {
    await startApp(data(), '/food/nope');
    expect(await screen.findByText('This food does not exist.')).toBeTruthy();
  });
});

describe('a scan in a new, empty food form', () => {
  it('fills the form and attaches the barcode when no food has it', async () => {
    vi.mocked(lookUpBarcode).mockResolvedValue(skyr);
    const store = await newFood();
    scan();
    expect(await screen.findByText(/Filled from Open Food Facts, per 100 g/)).toBeTruthy();
    expect(lookUpBarcode).toHaveBeenCalledWith(code);
    expect(input('Name').value).toBe('Skyr Natur (Arla)');
    expect(input('Fat (g)').value).toBe('0.2');
    expect(input('Fiber (g)').value).toBe('');
    click('Save');
    await closed();
    expect(await added(store)).toMatchObject({
      barcodes: [code],
      label: { is_base_in_ml: false, per_100: { kcal: 63, protein_g: 11, fat_g: 0.2, carbs_g: 4 } },
    });
  });

  it('fills a drink per 100 ml', async () => {
    vi.mocked(lookUpBarcode).mockResolvedValue({
      kind: 'found',
      data: { ...(skyr.kind === 'found' && skyr.data), liquid: true, per100: { kcal: 47 } },
    } as LookupResult);
    await newFood();
    scan();
    expect(await screen.findByText(/per 100 ml/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ml' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('attaches nothing when Open Food Facts does not know the code, or is offline', async () => {
    vi.mocked(lookUpBarcode).mockResolvedValue({ kind: 'not-found' });
    await newFood();
    scan();
    expect(
      await screen.findByText(`${code} is not in Open Food Facts. The barcode is not attached.`),
    ).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    vi.mocked(lookUpBarcode).mockResolvedValue({ kind: 'offline' });
    scan();
    expect(await screen.findByText(/Offline: could not look up/)).toBeTruthy();
  });

  it('goes to the one live food that has it, without a question', async () => {
    code = '4006040007017';
    await newFood();
    scan();
    await waitFor(() => expect(route.value.path).toBe('/food/f%3Abread'));
    expect(loadDraft('/new-food')).toBeUndefined();
    expect(lookUpBarcode).not.toHaveBeenCalled();
  });

  it('asks which food when more foods have it, or only deleted ones', async () => {
    code = '4006040007017';
    const granola = { ...food('granola', { kcal: 450 }, { barcodes: [code] }), deleted_at: 1 };
    await newFood([water, egg, bread, granola]);
    scan();
    const popup = await screen.findByRole('dialog', { name: `Foods with ${code}` });
    fireEvent.click(within(popup).getByRole('button', { name: /granola/ }));
    expect(route.value.path).toBe('/food/f%3Agranola');
  });

  it('fills the form from a scan in a search', async () => {
    vi.mocked(lookUpBarcode).mockResolvedValue(skyr);
    keepDraft('/new-food', { kind: 'food-start', barcode: code });
    await newFood();
    await waitFor(() => expect(input('Name').value).toBe('Skyr Natur (Arla)'));
    expect(screen.getByRole('link', { name: `${code} ↗` })).toBeTruthy();
  });
});

describe('a scan in a food form with data', () => {
  it('asks: fill this food from it, open a food that has it, or ignore it', async () => {
    code = '4006040007017';
    vi.mocked(lookUpBarcode).mockResolvedValue(skyr);
    const store = await openFood(egg);
    scan();
    let popup = await screen.findByRole('dialog', { name: `Barcode ${code}` });
    expect(
      within(popup)
        .getAllByRole('button')
        .map((b) => b.textContent!.split(/\d/)[0]),
    ).toEqual(['Fill this food from it', 'bread', 'Ignore']);
    fireEvent.click(within(popup).getByRole('button', { name: 'Ignore' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(lookUpBarcode).not.toHaveBeenCalled();

    scan();
    popup = await screen.findByRole('dialog', { name: `Barcode ${code}` });
    fireEvent.click(within(popup).getByRole('button', { name: 'Fill this food from it' }));
    await waitFor(() => expect(input('Name').value).toBe('Skyr Natur (Arla)'));
    expect(input('Size of 1 L').value).toBe('60');
    click('Save');
    await closed();
    expect((await stored(store, egg.id))!.barcodes).toEqual([code]);
  });

  it('opens a food that has the barcode, and drops this form', async () => {
    code = '4006040007017';
    await openFood(egg);
    type('kcal', '1');
    scan();
    const popup = await screen.findByRole('dialog', { name: `Barcode ${code}` });
    fireEvent.click(within(popup).getByRole('button', { name: /^bread/ }));
    expect(route.value.path).toBe('/food/f%3Abread');
    expect(loadDraft('/food/f%3Aegg')).toBeUndefined();
  });
});

it('offers no scan where the browser cannot scan', async () => {
  vi.mocked(canScan).mockReturnValue(false);
  await newFood();
  expect(screen.queryByRole('button', { name: 'Scan barcode' })).toBeNull();
});
