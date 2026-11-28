import { cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshot } from '../core/testData';
import { clearDrafts, loadDraft } from './drafts';
import { route } from './router';
import { startApp, storedData } from './testApp';

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.input(input(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  history.replaceState(null, '', '#/');
  clearDrafts();
});
afterEach(cleanup);

describe('goals', () => {
  it('shows at least and at most for each nutrient, and saves them', async () => {
    // at least 100 g protein; at most 2000 kcal and 180 g protein
    const store = await startApp(snapshot(), '/goals');
    await screen.findByLabelText('kcal, at most');
    expect(input('kcal, at most').value).toBe('2000');
    expect(input('Protein (g), at least').value).toBe('100');
    expect(input('Fiber (g), at least').value).toBe('');
    type('kcal, at most', '2200');
    type('Protein (g), at most', '');
    type('Fiber (g), at least', '30');
    type('Water (ml), at least', '1500.5');
    click('Save');
    await waitFor(() => expect(route.value.path).toBe('/'));
    expect((await storedData(store)).goals).toEqual({
      at_least: { protein_g: 100, fiber_g: 30, water_ml: 1500.5 },
      at_most: { kcal: 2200 },
    });
    expect(loadDraft('/goals')).toBeUndefined();
  });

  it('refuses a text that is not a number, and at most below at least', async () => {
    const store = await startApp(snapshot(), '/goals');
    await screen.findByLabelText('kcal, at most');
    type('Fat (g), at least', 'x');
    type('Protein (g), at most', '90');
    click('Save');
    expect(screen.getByText('Not a number')).toBeTruthy();
    expect(screen.getByText('Less than at least')).toBeTruthy();
    expect((await storedData(store)).goals.at_most.protein_g).toBe(180);
  });

  it('keeps its draft while the user is on another screen', async () => {
    await startApp(snapshot(), '/goals');
    await screen.findByLabelText('kcal, at most');
    type('kcal, at most', '1900');
    cleanup();
    await startApp(snapshot(), '/goals');
    expect((await screen.findByLabelText('kcal, at most')) as HTMLInputElement).toHaveProperty(
      'value',
      '1900',
    );
  });

  it('on a conflict, merges and shows the form again with the other window’s change', async () => {
    const store = await startApp(snapshot(), '/goals');
    await screen.findByLabelText('kcal, at most');
    // another window sets a fiber goal
    const now = await storedData(store);
    await store.apply(
      { goals: now.goals },
      { goals: { ...now.goals, at_least: { ...now.goals.at_least, fiber_g: 25 } } },
    );
    type('kcal, at most', '2100');
    click('Save');
    click(
      await screen
        .findByRole('button', { name: 'Merge and continue editing' })
        .then(() => 'Merge and continue editing'),
    );
    expect(input('kcal, at most').value).toBe('2100');
    expect(input('Fiber (g), at least').value).toBe('25');
    click('Save');
    await waitFor(() => expect(route.value.path).toBe('/'));
    expect((await storedData(store)).goals).toEqual({
      at_least: { protein_g: 100, fiber_g: 25 },
      at_most: { kcal: 2100, protein_g: 180 },
    });
  });
});
