import { expect, test } from '@playwright/test';

/** Where Save and Close land, with the browser's own history (jsdom's is not the phone's). */

test('Eat again on a meal of another day: Save shows today, with the new meal', async ({
  page,
}) => {
  await page.goto('#/');
  await page.getByRole('button', { name: '💧: water · 250 ml' }).click();
  await expect(page.getByRole('heading', { name: 'New meal' })).toBeVisible();
  const consumedAt = page.getByLabel('Consumed at');
  const now = await consumedAt.inputValue();
  const day = new Date(`${now.slice(0, 10)}T00:00Z`);
  day.setUTCDate(day.getUTCDate() - 2);
  const earlier = day.toISOString().slice(0, 10);
  await consumedAt.fill(`${earlier}T10:00`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(new RegExp(`#/day/${earlier}$`));

  await page.locator('.meal-row').first().click();
  await page.getByRole('button', { name: 'Eat again' }).click();
  await expect(page.getByRole('heading', { name: 'Eat again' })).toBeVisible();
  expect((await consumedAt.inputValue()).slice(0, 10)).toBe(now.slice(0, 10));
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.locator('.meal-row')).toHaveCount(1);
});

test('a screen opened from the menu: Close and back return to the day, not the menu', async ({
  page,
}) => {
  await page.goto('#/');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
