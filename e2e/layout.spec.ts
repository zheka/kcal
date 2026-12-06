import type { Page } from '@playwright/test';
import { expect, expectNoHorizontalScroll, expectOnScreen, test } from './fixtures';

/** The sample's quick buttons, by their accessible names: 💧 water, then 🍽️ an empty meal. */
const QUICK = ['💧: water · 250 ml', '🍽️: New meal'] as const;

test.describe('day screen', () => {
  test('fits the chart, all meals and the quick buttons on one screen', async ({
    seeded: page,
  }) => {
    await page.goto('#/');
    await expectNoHorizontalScroll(page);
    for (const name of ['Previous day', 'Next day', 'Go to today', 'Menu']) {
      const button = page.getByRole('button', { name });
      await expectOnScreen(button);
      const box = (await button.boundingBox())!;
      expect(box.width, `${name} is too small to tap`).toBeGreaterThanOrEqual(48);
    }
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(page.getByRole('img')).toHaveCount(8);
    const rows = page.locator('.meal-row');
    await expect(rows).toHaveCount(7);
    for (const row of await rows.all()) await expectOnScreen(row);
    for (const name of QUICK) {
      const button = page.getByRole('button', { name });
      await expectOnScreen(button);
      const box = (await button.boundingBox())!;
      expect(box.width, `${name} is too small to tap`).toBeGreaterThanOrEqual(48);
      expect(box.height, `${name} is too small to tap`).toBeGreaterThanOrEqual(48);
    }
  });

  test('stacks the quick buttons round in the bottom-right corner, in their order', async ({
    seeded: page,
  }) => {
    await page.goto('#/day/2020-01-01');
    const [water, eat] = await Promise.all(
      QUICK.map(async (name) => (await page.getByRole('button', { name }).boundingBox())!),
    );
    // the last one at the bottom, within thumb reach, on the right edge
    const screen = page.viewportSize()!;
    expect(screen.height - (eat!.y + eat!.height)).toBeLessThan(40);
    expect(screen.width - (eat!.x + eat!.width)).toBeLessThan(24);
    expect(water!.y + water!.height).toBeLessThan(eat!.y);
    expect(water!.x + water!.width).toBeCloseTo(eat!.x + eat!.width, 0);
    // round
    expect(eat!.width).toBeCloseTo(eat!.height, 0);
  });

  test('lets the last meal scroll clear of the quick buttons', async ({ seeded: page }) => {
    await page.goto('#/');
    // Scrolls once the day is there: on a short screen, earlier is not the bottom.
    await expect(page.locator('.meal-row')).toHaveCount(7);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = (await page.locator('.meal-row').last().boundingBox())!;
    const top = (await page.getByRole('button', { name: QUICK[0] }).boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(top.y);
  });

  test('gives each bar an equal column, its bar as wide, and its name and number room', async ({
    seeded: page,
  }) => {
    await page.goto('#/');
    await expectChartFits(page);
  });

  test('shows meal rows on one line each', async ({ seeded: page }) => {
    await page.goto('#/');
    for (const row of await page.locator('.meal-totals').all()) {
      const box = (await row.boundingBox())!;
      expect(box.height, `wraps: ${await row.textContent()}`).toBeLessThan(40);
    }
  });
});

/**
 * The chart's columns are equal, and each bar fills its column (none wider: no overlap). The
 * names, the numbers and what the meal adds don't touch their neighbours' and stay on screen:
 * a name too long, or one bar too many, fails here.
 */
async function expectChartFits(page: Page) {
  const columns = page.locator('.bar-column');
  // The chart draws after the screen reads its data: wait for it before measuring.
  await expect(page.locator('.bar-track').first()).toBeVisible();
  const boxes = async (selector: string) =>
    Promise.all((await page.locator(selector).all()).map(async (e) => (await e.boundingBox())!));
  const tracks = await boxes('.bar-track');
  expect(tracks).toHaveLength(await columns.count());
  for (const t of tracks) expect(t.width).toBeCloseTo(tracks[0]!.width, 1);
  for (let i = 1; i < tracks.length; i++) {
    expect(tracks[i]!.x, 'bars overlap').toBeGreaterThanOrEqual(
      tracks[i - 1]!.x + tracks[i - 1]!.width + 4,
    );
  }
  const width = page.viewportSize()!.width;
  for (const selector of ['.bar-label', '.bar-numbers', '.bar-meal-value']) {
    // .bar-goal-text: not yet (a range such as 1500–2000 is wider than a column).
    const texts = await boxes(selector);
    for (let i = 0; i < texts.length; i++) {
      const b = texts[i]!;
      expect(b.x, `${selector} ${i} off screen`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${selector} ${i} off screen`).toBeLessThanOrEqual(width);
      if (i > 0) {
        const a = texts[i - 1]!;
        expect(b.x, `${selector} ${i - 1} and ${i} touch`).toBeGreaterThanOrEqual(
          a.x + a.width + 2,
        );
      }
    }
  }
}

test.describe('meal composer', () => {
  test('shows the chart, every ingredient with its amount and unit, and Save', async ({
    seeded: page,
  }) => {
    await page.goto('#/meal/m4');
    await expectNoHorizontalScroll(page);
    await expectChartFits(page);
    for (const food of ['chicken breast', 'basmati rice, cooked', 'olive oil']) {
      await expectOnScreen(page.getByLabel(`Amount of ${food}`));
      await expectOnScreen(page.getByLabel(`Unit of ${food}`));
      await expectOnScreen(page.getByRole('button', { name: `Remove ${food}` }));
    }
    await expectOnScreen(page.getByRole('button', { name: 'Save' }));
  });

  test('keeps Save on screen with many ingredients', async ({ seeded: page }) => {
    await page.goto('#/new-meal');
    for (const food of [
      'egg',
      'banana',
      'skyr natural',
      'honey',
      'oats with honey',
      'coffee',
      'water',
    ]) {
      await page.getByLabel('Find food').fill(food);
      await page.getByLabel('Foods').getByText(food, { exact: true }).click();
    }
    await expectNoHorizontalScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Save' }));
  });

  test('logs a glass of water with the 💧 quick button', async ({ seeded: page }) => {
    await page.goto('#/');
    await page.getByRole('button', { name: QUICK[0] }).click();
    await expect(page.getByRole('heading', { name: 'New meal' })).toBeVisible();
    await expect(page.getByLabel('Amount of water')).toHaveValue('250');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(page.locator('.meal-row')).toHaveCount(8);
    // saved: still there after a reload
    await page.reload();
    await expect(page.locator('.meal-row')).toHaveCount(8);
  });

  test('fades the chip row’s edges where there are more chips to swipe to', async ({
    seeded: page,
  }) => {
    await page.goto('#/new-meal');
    const chips = page.getByLabel('Foods');
    await expect(chips).toHaveClass(/fade-right/);
    await expect(chips).not.toHaveClass(/fade-left/);
    if (process.env.SHOT) await page.locator('.picker').screenshot({ path: process.env.SHOT });
    await chips.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    await expect(chips).toHaveClass(/fade-left/);
    await expect(chips).not.toHaveClass(/fade-right/);
    // a filter with one match: nothing to swipe to
    await page.getByLabel('Find food').fill('banana');
    await expect(chips).not.toHaveClass(/fade-/);
  });

  test('marks foods made and changed for the meal, saved with it', async ({ seeded: page }) => {
    await page.goto('#/new-meal');
    await page.getByLabel('Find food').fill('Pumpkin soup at the café');
    await page.getByRole('button', { name: '＋ create “Pumpkin soup at the café”' }).click();
    await page.getByLabel('kcal', { exact: true }).fill('45');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('heading', { name: 'New meal' })).toBeVisible();
    await page.getByLabel('Find food').fill('egg');
    await page.getByLabel('Foods').getByText('egg', { exact: true }).click();
    await page.getByRole('button', { name: 'Edit food egg' }).click();
    await page.getByRole('button', { name: '＋ Add unit' }).click();
    await page.getByLabel('Unit name').last().fill('large egg');
    await page.getByLabel('Size of 1 large egg').fill('70');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('heading', { name: 'New meal' })).toBeVisible();
    await page.getByLabel('Unit of egg').selectOption({ label: 'large egg' });

    await expectNoHorizontalScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Edit food Pumpkin soup at the café' }));
    await expectOnScreen(page.getByText('new ·'));
    await expectOnScreen(page.getByText('changed ·'));
    const save = page.getByRole('button', { name: 'Save (+2)' });
    await expectOnScreen(save);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await save.click();
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(page.locator('.meal-row')).toHaveCount(8);
  });
});

test.describe('forms', () => {
  test('food form: every nutrient and unit field fits', async ({ seeded: page }) => {
    await page.goto('#/food/coffee');
    await expectNoHorizontalScroll(page);
    for (const label of [
      'kcal',
      'Protein (g)',
      'Fat (g)',
      'Carbs (g)',
      'Fiber (g)',
      'Water (ml)',
      'Alcohol (% vol)',
      'Per amount',
    ]) {
      await expectOnScreen(page.getByLabel(label, { exact: true }));
    }
    for (const label of ['g', 'ml']) {
      await expectOnScreen(page.getByRole('button', { name: label, exact: true }));
    }
    for (const unit of await page.getByLabel('Unit name').all()) await expect(unit).toBeVisible();
  });

  for (const [name, route] of [
    ['library', '#/library'],
    ['menu', '#/menu'],
    ['goals', '#/goals'],
    ['settings', '#/settings'],
    ['new food', '#/new-food'],
  ] as const) {
    test(`${name} fits the screen`, async ({ seeded: page }) => {
      await page.goto(route);
      await expectNoHorizontalScroll(page);
      const close = page.getByRole('button', { name: 'Close', exact: true });
      await expectOnScreen(close);
      // the traditional place and a full tap target: the top-right corner, at least 48 × 48
      const box = (await close.boundingBox())!;
      expect(page.viewportSize()!.width - (box.x + box.width)).toBeLessThan(16);
      expect(box.y).toBeLessThan(16);
      expect(box.width).toBeGreaterThanOrEqual(48);
      expect(box.height).toBeGreaterThanOrEqual(48);
    });
  }
});

test('goals: a tap on a name hides its bar; the rest fill the chart', async ({ seeded: page }) => {
  await page.goto('#/goals');
  for (const name of ['Fat (g)', 'Alcohol (g)']) {
    const button = page.getByRole('button', { name, exact: true });
    await expectOnScreen(button);
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
  }
  await expectNoHorizontalScroll(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-goals.png` });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('img')).toHaveCount(6);
  await expectNoHorizontalScroll(page);
  // equal columns across the whole width
  const widths = await page
    .locator('.bar-track')
    .evaluateAll((tracks) => tracks.map((t) => Math.round(t.getBoundingClientRect().width)));
  expect(new Set(widths).size).toBe(1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-day.png` });
});

// A screen from the menu takes the menu's place, so its Close lands on the day
// (navigation.spec.ts); a screen opened from it returns to it.
test('the close button returns to the screen it was opened from', async ({ seeded: page }) => {
  await page.goto('#/');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Library' }).click();
  await page.locator('.food-list button').first().click();
  await expect(page.getByRole('heading', { name: 'Food', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
