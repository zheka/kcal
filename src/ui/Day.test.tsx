import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AT, bread, egg, ing, meal, prefs, water } from '../core/testData';
import { totalsOf } from '../core/nutrition';
import type { Snapshot } from '../core/types';
import { mealSummary } from './MealValues';
import { clearDrafts, loadDraft } from './drafts';
import { today } from './router';
import { startApp } from './testApp';
import { toTime } from '../core/time';

// Tests run in Europe/Berlin (UTC+1 in November). "Now" is 19:45:12.345 local on Nov 17.
const NOW = '2026-11-17T18:45:12.345Z';
const at = (utc: string) => toTime(new Date(utc));

const breakfast = meal('m:breakfast', at('2026-11-17T07:30:41.512Z'), [ing(egg, 2, 'u:egg:L')]);
const lunch = meal('m:lunch', at('2026-11-17T12:00:00.000Z'), [ing(bread, 100), ing(water, 300)]);
const yesterday = meal('m:yesterday', at('2026-11-16T08:00:00.000Z'), [ing(egg, 3, 'u:egg:L')]);
const deleted = {
  ...meal('m:deleted', at('2026-11-17T09:00:00.000Z'), [ing(bread, 500)]),
  deleted_at: AT,
};

function data(changes: Partial<Snapshot> = {}): Snapshot {
  return {
    foods: [water, egg, bread],
    goals: { at_least: { protein_g: 150, water_ml: 2000 }, at_most: { kcal: 2000 } },
    preferences: prefs(),
    meals: [breakfast, lunch, yesterday, deleted],
    ...changes,
  };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const bar = (name: RegExp) => screen.getByRole('img', { name }).getAttribute('aria-label');
const mealRows = () =>
  [...document.querySelectorAll('.meal-row')].map((r) => r.getAttribute('aria-label'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  today.value = '2026-11-17';
  history.replaceState(null, '', '#/');
  clearDrafts();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('day screen', () => {
  it('shows the day against its goals, and its live meals newest first with the goal nutrients', async () => {
    await startApp(data());
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
    await screen.findByRole('img', { name: /^kcal/ });
    // 2 eggs (171.6 kcal, 15.12 g protein) + 100 g bread (250 kcal) + 300 ml water
    expect(bar(/^kcal/)).toBe('kcal: 422 taken, goal ≤ 2000');
    expect(bar(/^Water/)).toBe('Water: 300 ml taken, goal ≥ 2000 ml');
    expect(bar(/^Fiber/)).toBe('Fiber: 3 g taken, no goal');
    expect(mealRows()).toEqual([
      '13:00, 250 kcal · 300 ml water',
      '08:30, 172 kcal · 15 g protein',
    ]);
  });

  it('moves between days with the arrows, and reads each day', async () => {
    await startApp(data());
    await screen.findByRole('img', { name: /^kcal/ });
    click('Previous day');
    expect(location.hash).toBe('#/day/2026-11-16');
    await vi.waitFor(() => expect(mealRows()).toEqual(['09:00, 257 kcal · 23 g protein']));
    click('Next day');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
    await vi.waitFor(() => expect(mealRows()).toHaveLength(2));
  });

  it('goes back to today from another day, and is off on today', async () => {
    await startApp(data());
    await screen.findByRole('img', { name: /^kcal/ });
    const goToday = () => screen.getByRole('button', { name: 'Go to today' }) as HTMLButtonElement;
    expect(goToday().disabled).toBe(true);
    click('Previous day');
    click('Previous day');
    expect(goToday().disabled).toBe(false);
    click('Go to today');
    expect(location.hash).toBe('#/');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(goToday().disabled).toBe(true);
  });

  it('shows kcal per meal without goals, and offers to set them', async () => {
    await startApp(data({ goals: { at_least: {}, at_most: {} } }));
    await screen.findByRole('img', { name: /^kcal/ });
    expect(bar(/^kcal/)).toBe('kcal: 422 taken, no goal');
    expect(mealRows()).toContain('13:00, 250 kcal');
    click('Set daily goals');
    expect(screen.getByRole('heading', { name: 'Goals' })).toBeTruthy();
  });

  it('opens a meal from its row', async () => {
    await startApp(data());
    fireEvent.click(await screen.findByRole('button', { name: /^08:30/ }));
    expect(location.hash).toBe('#/meal/m%3Abreakfast');
  });
});

describe('quick buttons', () => {
  it('show the preferences, in their order, round or pill-shaped, with their own labels', async () => {
    await startApp(
      data({
        foods: [water, egg, { ...bread, deleted_at: AT }],
        preferences: {
          quick_buttons: [
            { label: '💧', ingredient: ing(water, 250) },
            { label: 'eggs', ingredient: ing(egg, 2, 'u:egg:L') },
            { label: '🍞', ingredient: ing(bread, 1, 'u:bread:slice') },
            { label: '🍽️' },
          ],
        },
      }),
    );
    const nav = await screen.findByRole('navigation', { name: 'Quick buttons' });
    const buttons = within(nav)
      .getAllByRole('button')
      .map((b) => [b.textContent, b.getAttribute('aria-label'), b.className]);
    expect(buttons).toEqual([
      ['💧', '💧: water · 250 ml', 'quick-button round'],
      ['eggs', 'eggs: egg · 2 L', 'quick-button pill'],
      ['🍞', '🍞: (deleted) bread · 1 slice', 'quick-button round'],
      ['🍽️', '🍽️: New meal', 'quick-button round'],
    ]);
  });

  it('open a new meal on the day on screen, its draft started with the button’s food', async () => {
    await startApp(data(), '/day/2026-11-16');
    click(
      await screen
        .findByRole('button', { name: '💧: water · 250 ml' })
        .then((b) => b.getAttribute('aria-label')!),
    );
    expect(location.hash).toBe('#/new-meal/2026-11-16');
    expect(loadDraft('/new-meal/2026-11-16')).toEqual({
      kind: 'meal-start',
      ingredients: [ing(water, 250)],
    });
  });

  it('are not there when the preferences have none', async () => {
    await startApp(data({ preferences: { quick_buttons: [] } }));
    await screen.findByRole('img', { name: /^kcal/ });
    expect(screen.queryByRole('navigation', { name: 'Quick buttons' })).toBeNull();
  });
});

describe('a meal row', () => {
  const goals = {
    at_least: { protein_g: 100, water_ml: 2000 },
    at_most: { kcal: 2000, salt_g: 5 },
  };
  it('shows the goal nutrients the meal has, not 0 as shown', () => {
    expect(mealSummary(totalsOf({ kcal: 306, protein_g: 26, salt_g: 0.2 }), goals)).toBe(
      '306 kcal · 26 g protein · 0.2 g salt',
    );
    expect(mealSummary(totalsOf({ water_ml: 500, salt_g: 0.01 }), goals)).toBe('500 ml water');
  });

  it('shows kcal without goals, or when the meal has none of them', () => {
    expect(mealSummary(totalsOf({ kcal: 90, protein_g: 3 }), { at_least: {}, at_most: {} })).toBe(
      '90 kcal',
    );
    expect(mealSummary(totalsOf({}), goals)).toBe('0 kcal');
  });
});
