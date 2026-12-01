import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bread, egg, food, ing, meal, prefs, water } from '../core/testData';
import type { Meal, Snapshot } from '../core/types';
import { lookUpBarcode, type LookupResult } from '../data/openFoodFacts';
import type { Store } from '../data/store';
import { clearDrafts } from './drafts';
import { navigate, paths, route, today } from './router';
import { startApp, storedData } from './testApp';

// The camera and Open Food Facts are replaced: scanning "reads" `code` at once.
let code = '';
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

// Tests run in Europe/Berlin (UTC+1 in November). "Now" is 19:45:12.345 local on Nov 17.
const NOW = '2026-11-17T18:45:12.345Z';
const at = (utc: string) => Date.parse(utc);
const breakfast = meal('m:breakfast', at('2026-11-17T07:30:41.512Z'), [
  ing(egg, 2, 'u:egg:L'),
  ing(bread, 1, 'u:bread:slice'),
]);
const old = meal('m:old', at('2026-09-01T10:00:00.000Z'), [ing(bread, 50)]);

function data(meals: Meal[] = [breakfast, old]): Snapshot {
  return {
    foods: [water, egg, bread],
    goals: { at_least: {}, at_most: { kcal: 2000 } },
    preferences: prefs(),
    meals,
  };
}

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.input(input(label), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const at_ = (path: string) => waitFor(() => expect(route.value.path).toBe(path));
const storedMeals = async (store: Store) => (await storedData(store)).meals;
const newMeal = (meals: Meal[], before: Meal[]) =>
  meals.find((m) => !before.some((b) => b.id === m.id))!;

async function compose(path: string, snapshot = data()) {
  const store = await startApp(snapshot, path);
  await screen.findByLabelText('Find food');
  return store;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  today.value = '2026-11-17';
  history.replaceState(null, '', '#/');
  clearDrafts();
  code = '';
  vi.mocked(lookUpBarcode).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a new meal', () => {
  it('starts from a quick button, at now, and saves it on that day', async () => {
    const store = await startApp(data());
    fireEvent.click(await screen.findByRole('button', { name: '💧: water · 250 ml' }));
    await screen.findByLabelText('Amount of water');
    expect(input('Amount of water').value).toBe('250');
    expect(input('Consumed at').value).toBe('2026-11-17T19:45');
    click('Save');
    await at_('/');
    const saved = newMeal(await storedMeals(store), [breakfast, old]);
    expect(saved).toEqual({
      id: saved.id,
      consumed_at: at(NOW),
      ingredients: [{ food_id: water.id, amount: 250 }],
    });
  });

  it('adds a food from its chip with its last amount, and shows the meal in the chart', async () => {
    await compose('/new-meal');
    fireEvent.click(within(screen.getByLabelText('Foods')).getByText('egg'));
    expect(input('Amount of egg').value).toBe('2');
    expect((screen.getByLabelText('Unit of egg') as HTMLSelectElement).value).toBe('u:egg:L');
    // the breakfast (246.6 kcal) taken, 2 eggs (171.6 kcal) this meal
    expect(screen.getByRole('img', { name: /^kcal/ }).getAttribute('aria-label')).toBe(
      'kcal: 247 taken, goal ≤ 2000, 172 this meal',
    );
    expect(screen.queryByText(/^This meal/)).toBeNull();
    // the food's line: the goal nutrients, as a meal row shows them (only kcal has a goal)
    expect(document.querySelector('.ingredient-values')!.textContent).toBe('172 kcal');
  });

  it('does not save without food, or with a bad amount', async () => {
    const store = await compose('/new-meal');
    click('Save');
    expect(screen.getByText('Add food')).toBeTruthy();
    fireEvent.click(within(screen.getByLabelText('Foods')).getByText('water'));
    type('Amount of water', '0');
    click('Save');
    expect(screen.getByText('Check the amounts')).toBeTruthy();
    expect(await storedMeals(store)).toHaveLength(2);
  });

  it('on another day: a minute after its last meal', async () => {
    await compose('/new-meal/2026-09-01');
    // 10:00 UTC is 12:00 in Berlin in summer
    expect(input('Consumed at').value).toBe('2026-09-01T12:01');
  });
});

describe('a stored meal', () => {
  it('saves an edit with the seconds it had', async () => {
    const store = await compose('/meal/m%3Abreakfast');
    type('Amount of egg', '3');
    type('Consumed at', '2026-11-17T09:00');
    click('Save');
    await at_('/');
    const saved = (await storedMeals(store)).find((m) => m.id === breakfast.id)!;
    expect(saved.consumed_at).toBe(at('2026-11-17T08:00:41.512Z'));
    expect(saved.ingredients[0]).toEqual(ing(egg, 3, 'u:egg:L'));
  });

  it('opens a meal of an older day, with that day in the chart', async () => {
    await compose('/meal/m%3Aold');
    await waitFor(() =>
      expect(screen.getByRole('img', { name: /^kcal/ }).getAttribute('aria-label')).toBe(
        'kcal: 0 taken, goal ≤ 2000, 125 this meal',
      ),
    );
  });

  it('deletes it with two taps', async () => {
    const store = await compose('/meal/m%3Abreakfast');
    click('Delete');
    click('Tap again to delete');
    await at_('/');
    const saved = (await storedMeals(store)).find((m) => m.id === breakfast.id)!;
    expect(saved.deleted_at).toBe(at(NOW));
  });

  it('Eat again: a new meal now, with its ingredients', async () => {
    const store = await compose('/meal/m%3Abreakfast');
    click('Eat again');
    await at_('/meal/m%3Abreakfast/again');
    await screen.findByLabelText('Amount of egg');
    expect(input('Consumed at').value).toBe('2026-11-17T19:45');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    click('Save');
    await at_('/');
    const saved = newMeal(await storedMeals(store), [breakfast, old]);
    expect(saved.ingredients).toEqual(breakfast.ingredients);
    expect(saved.consumed_at).toBe(at(NOW));
  });

  it('says that a meal is gone: not stored, or deleted', async () => {
    await startApp(data([{ ...breakfast, deleted_at: 1 }]), '/meal/m%3Abreakfast');
    expect(await screen.findByText('This meal is gone.')).toBeTruthy();
    cleanup();
    await startApp(data(), '/meal/m%3Anope/again');
    expect(await screen.findByText('This meal is gone.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
  });

  it('on a conflict: merges, and saves again with both changes', async () => {
    const store = await compose('/meal/m%3Abreakfast');
    // another window moves the meal
    const other = { ...breakfast, consumed_at: at('2026-11-17T06:00:41.512Z') };
    expect((await store.apply({ meals: [breakfast] }, { meals: [other] })).ok).toBe(true);
    type('Amount of egg', '3');
    click('Save');
    fireEvent.click(await screen.findByRole('button', { name: 'Merge and continue editing' }));
    expect(input('Consumed at').value).toBe('2026-11-17T07:00');
    expect(input('Amount of egg').value).toBe('3');
    click('Save');
    await at_('/');
    const saved = (await storedMeals(store)).find((m) => m.id === breakfast.id)!;
    expect(saved.consumed_at).toBe(other.consumed_at);
    expect(saved.ingredients[0]).toEqual(ing(egg, 3, 'u:egg:L'));
  });
});

describe('foods made for the meal', () => {
  it('＋ create opens the food form; Done puts the new food in the meal, saved with it', async () => {
    const store = await compose('/new-meal');
    type('Find food', 'pumpkin soup');
    click('＋ create “pumpkin soup”');
    await at_('/new-food');
    await screen.findByLabelText('Name');
    expect(input('Name').value).toBe('pumpkin soup');
    type('kcal', '45');
    click('Done');
    await at_('/new-meal');
    await screen.findByLabelText('Amount of pumpkin soup');
    expect(input('Amount of pumpkin soup').value).toBe('100');
    expect((await storedData(store)).foods).toHaveLength(3);

    // its name opens it again; Done keeps one row
    expect(screen.getByText('new ·')).toBeTruthy();
    click('Edit food pumpkin soup');
    await at_('/new-food');
    await screen.findByLabelText('Name');
    expect(input('kcal').value).toBe('45');
    type('Name', 'pumpkin soup at the café');
    click('Done');
    await screen.findByLabelText('Amount of pumpkin soup at the café');
    expect(screen.getAllByLabelText(/^Amount of/)).toHaveLength(1);

    click('Save (+1)');
    await at_('/');
    const after = await storedData(store);
    const soup = after.foods.find((f) => f.name === 'pumpkin soup at the café')!;
    expect(soup.label).toEqual({ is_base_in_ml: false, per_100: { kcal: 45 } });
    expect(newMeal(after.meals, [breakfast, old]).ingredients).toEqual([
      { food_id: soup.id, amount: 100 },
    ]);
  });

  it('a new food that the meal no longer uses is not saved', async () => {
    const store = await compose('/new-meal');
    type('Find food', 'soup');
    click('＋ create “soup”');
    await at_('/new-food');
    await screen.findByLabelText('Name');
    type('kcal', '45');
    click('Done');
    await screen.findByLabelText('Amount of soup');
    click('Remove soup');
    fireEvent.click(within(screen.getByLabelText('Foods')).getByText('water'));
    click('Save');
    await at_('/');
    expect((await storedData(store)).foods).toHaveLength(3);
  });
});

describe('stored foods edited from the meal', () => {
  it('a unit added in the food form is saved with the meal; the form has no Delete', async () => {
    const store = await compose('/new-meal');
    fireEvent.click(within(screen.getByLabelText('Foods')).getByText('egg'));
    click('Edit food egg');
    await at_(paths.food(egg.id));
    await screen.findByLabelText('Name');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    click('＋ Add unit');
    fireEvent.input(screen.getAllByLabelText('Unit name').at(-1)!, { target: { value: 'cup' } });
    type('Size of 1 cup', '250');
    click('Done');
    await at_('/new-meal');
    await screen.findByLabelText('Amount of egg');
    expect(screen.getByText('changed ·')).toBeTruthy();
    const cup = screen.getByRole('option', { name: 'cup' }) as HTMLOptionElement;
    fireEvent.change(screen.getByLabelText('Unit of egg'), { target: { value: cup.value } });
    type('Amount of egg', '1');
    expect((await storedData(store)).foods.find((f) => f.id === egg.id)).toEqual(egg);

    click('Save (+1)');
    await at_('/');
    const after = await storedData(store);
    const units = after.foods.find((f) => f.id === egg.id)!.units;
    expect(units.map((u) => [u.name, u.amount_in_base])).toEqual([
      ['L', 60],
      ['cup', 250],
    ]);
    expect(newMeal(after.meals, [breakfast, old]).ingredients).toEqual([
      { food_id: egg.id, unit_id: cup.value, amount: 1 },
    ]);
  });

  it('opens again as the meal has it; edited back to as stored, it is not changed', async () => {
    await compose('/new-meal');
    fireEvent.click(within(screen.getByLabelText('Foods')).getByText('egg'));
    click('Edit food egg');
    await screen.findByLabelText('Name');
    type('Name', 'egg, boiled');
    click('Done');
    await screen.findByLabelText('Amount of egg, boiled');
    expect(screen.getByRole('button', { name: 'Save (+1)' })).toBeTruthy();

    click('Edit food egg, boiled');
    await screen.findByLabelText('Name');
    expect(input('Name').value).toBe('egg, boiled');
    type('Name', 'egg');
    click('Done');
    await screen.findByLabelText('Amount of egg');
    expect(screen.queryByText('changed ·')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('left without Done, the food opens from the library as stored, with Save', async () => {
    await compose('/new-meal');
    fireEvent.click(within(screen.getByLabelText('Foods')).getByText('egg'));
    click('Edit food egg');
    await screen.findByLabelText('Name');
    type('Name', 'egg, boiled');
    navigate(paths.library());
    fireEvent.click(await screen.findByText('egg'));
    await at_(paths.food(egg.id));
    await screen.findByLabelText('Name');
    expect(input('Name').value).toBe('egg');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });
});

describe('a scan in the meal', () => {
  it('adds the one live food that has the barcode', async () => {
    code = bread.barcodes[0]!;
    await compose('/new-meal');
    click('Scan barcode');
    await screen.findByLabelText('Amount of bread');
    expect(input('Amount of bread').value).toBe('1');
  });

  it('with no match: a new food filled from Open Food Facts; Done puts it in the meal', async () => {
    code = '4006040002093';
    vi.mocked(lookUpBarcode).mockResolvedValue(skyr);
    const store = await compose('/new-meal');
    click('Scan barcode');
    await at_('/new-food');
    await screen.findByLabelText('Name');
    await waitFor(() => expect(input('Name').value).toBe('Skyr Natur (Arla)'));
    click('Done');
    await screen.findByLabelText('Amount of Skyr Natur (Arla)');
    click('Save (+1)');
    await at_('/');
    const skyrFood = (await storedData(store)).foods.find((f) => f.barcodes.includes(code))!;
    expect(skyrFood.label.per_100.kcal).toBe(63);
  });

  it('in the food form for the meal, a scan of a stored food puts that food in the meal', async () => {
    code = bread.barcodes[0]!;
    await compose('/new-meal');
    type('Find food', 'toast');
    click('＋ create “toast”');
    await at_('/new-food');
    await screen.findByLabelText('Name');
    // a name only: the form is still empty, so the scan does not ask
    click('Scan barcode');
    await at_('/new-meal');
    await screen.findByLabelText('Amount of bread');
    expect(screen.getAllByLabelText(/^Amount of/)).toHaveLength(1);
  });

  it('with only a deleted food: a choice, then the chosen food goes in', async () => {
    const gone = { ...food('old skyr', { kcal: 60 }, { barcodes: ['111'] }), deleted_at: 1 };
    code = '111';
    await compose('/new-meal', { ...data(), foods: [water, egg, bread, gone] });
    click('Scan barcode');
    const popup = await screen.findByRole('dialog', { name: 'Foods with 111' });
    fireEvent.click(within(popup).getByRole('button', { name: /\(deleted\) old skyr/ }));
    expect(input('Amount of old skyr').value).toBe('100');
  });
});

describe('a meal eaten now from elsewhere', () => {
  it('Eat again on a meal of another day: Save goes to the day of the new meal', async () => {
    const store = await startApp(data(), paths.day('2026-11-10'));
    navigate(paths.meal(breakfast.id));
    await screen.findByLabelText('Amount of egg');
    click('Eat again');
    await at_(paths.mealAgain(breakfast.id));
    await screen.findByLabelText('Amount of egg');
    click('Save');
    await at_('/');
    expect(newMeal(await storedMeals(store), [breakfast, old]).consumed_at).toBe(at(NOW));
  });

  it("a food's Eat: a new meal now with it, at its last amount; Save goes to that day", async () => {
    const store = await startApp(data(), paths.library());
    navigate(paths.food(egg.id));
    await screen.findByLabelText('Name');
    click('Eat');
    await at_(paths.newMeal('2026-11-17'));
    await screen.findByLabelText('Amount of egg');
    expect(input('Amount of egg').value).toBe('2');
    expect(input('Consumed at').value).toBe('2026-11-17T19:45');
    click('Save');
    await at_('/');
    const saved = newMeal(await storedMeals(store), [breakfast, old]);
    expect(saved.ingredients).toEqual([ing(egg, 2, 'u:egg:L')]);
    expect((await storedData(store)).foods.find((f) => f.id === egg.id)).toEqual(egg);
  });

  it("a stored food's Eat: its warnings do not stop it; an edit's do, once", async () => {
    const odd = food('odd', { kcal: 10, protein_g: 20, fat_g: 0, carbs_g: 0 });
    await startApp({ ...data(), foods: [water, egg, bread, odd] }, paths.food(odd.id));
    await screen.findByLabelText('Name');
    click('Eat');
    await screen.findByLabelText('Amount of odd');
    cleanup();
    await startApp({ ...data(), foods: [water, egg, bread, odd] }, paths.food(odd.id));
    await screen.findByLabelText('Name');
    type('Protein (g)', '21');
    click('Eat');
    expect(await screen.findByText(/check for a typo/)).toBeTruthy();
    expect(route.value.path).toBe(paths.food(odd.id));
    click('Eat');
    await screen.findByLabelText('Amount of odd');
    expect(screen.getByRole('button', { name: 'Save (+1)' })).toBeTruthy();
  });

  it("a new food's Eat: the meal saves it with the meal", async () => {
    const store = await startApp(data(), paths.library());
    navigate(paths.newFood());
    await screen.findByLabelText('Name');
    type('Name', 'skyr');
    type('kcal', '63');
    click('Eat');
    await screen.findByLabelText('Amount of skyr');
    click('Save (+1)');
    await at_('/');
    const foods = (await storedData(store)).foods;
    const skyrFood = foods.find((f) => f.name === 'skyr')!;
    expect(skyrFood.label.per_100.kcal).toBe(63);
    const saved = newMeal(await storedMeals(store), [breakfast, old]);
    expect(saved.ingredients).toEqual([{ food_id: skyrFood.id, amount: 100 }]);
  });
});
