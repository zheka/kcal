import { expect, test } from './fixtures';

// This file runs the real service worker (the layout tests block it).
test.use({ serviceWorkers: 'allow' });

test('installs a service worker, works offline, and checks for updates', async ({
  seeded: page,
  context,
}) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  // the service worker installs and takes control after a reload
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // offline: the app still starts, from the cache (Playwright's reload bypasses the service
  // worker, so open the app again instead, as a phone does)
  await context.setOffline(true);
  await page.goto('#/');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await page.getByRole('button', { name: 'Menu' }).click();
  const version = page.getByRole('button', { name: /^App version/ });
  await expect(version).toContainText('Tap to check for updates');
  await version.click();
  await expect(version).toContainText('Offline: connect to check for updates');

  // online again: the same version is up to date
  await context.setOffline(false);
  await version.click();
  await expect(version).toContainText('Up to date. Tap to check again');
});

test('the manifest makes the app installable', async ({ page }) => {
  const response = await page.request.get('manifest.webmanifest');
  const manifest = (await response.json()) as Record<string, unknown>;
  expect(manifest).toMatchObject({
    id: '/kcal/',
    name: 'kcal',
    short_name: 'kcal',
    start_url: '/kcal/',
    display: 'standalone',
  });
  const icons = manifest.icons as { sizes: string; purpose?: string }[];
  expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
});

test('a food shared as JSON opens the new food form with it, once', async ({ seeded: page }) => {
  await page.goto('#/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // The share sheet's POST, as Android makes it: a navigation, with the JSON as a file.
  const json =
    '{"name_ru":"торт","source":"estimate","basis_amount":100,"basis_unit":"g","calories_kcal":445,"protein_g":3.5,"fat_g":24.5,"carbs_g":52,"units":[{"size":110}]}';
  await page.evaluate((text) => {
    const form = document.createElement('form');
    form.method = 'post';
    form.enctype = 'multipart/form-data';
    form.action = 'share';
    const file = document.createElement('input');
    file.type = 'file';
    file.name = 'files';
    const files = new DataTransfer();
    files.items.add(new File([text], 'cake.json', { type: 'application/json' }));
    file.files = files.files;
    form.append(file);
    document.body.append(form);
    form.submit();
  }, json);

  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('торт');
  expect(new URL(page.url()).hash).toBe('#/new-food');
  await expect(page.getByLabel('kcal')).toHaveValue('445');
  await expect(page.getByLabel('Fat (g)')).toHaveValue('24.5');
  await expect(page.getByLabel('Size of 1 unit')).toHaveValue('110');

  // Back: today, where the share landed. A reload stays there: the share was taken.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  const left = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('kcal-share');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const count = open.result.transaction('inbox').objectStore('inbox').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
  expect(left).toBe(0);
  expect(new URL(page.url()).hash).toBe('#/');
});

test('a meal shared as text opens a new meal now with its foods', async ({ seeded: page }) => {
  await page.goto('#/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // The share sheet's POST with the answer as text, as Gemini shares it.
  const text =
    '**Lunch**\n\n```json\n{"foods":[{"name_ru":"гречка отварная","basis_unit":"g","amount":180,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":0.6,"carbs_g":17.2,"fiber_g":2.7,"protein_g":3.4},{"name_ru":"вода","hydration":true,"basis_unit":"ml","units":[{"name_en":"glass","size":250}],"amount":1,"amount_unit":"glass","source":"estimate","basis_amount":100,"fat_g":0,"carbs_g":0,"protein_g":0}]}\n```\n';
  await page.evaluate((shared) => {
    const form = document.createElement('form');
    form.method = 'post';
    form.enctype = 'multipart/form-data';
    form.action = 'share';
    const field = document.createElement('textarea');
    field.name = 'text';
    field.value = shared;
    form.append(field);
    document.body.append(form);
    form.submit();
  }, text);

  await expect(page.getByLabel('Amount of гречка отварная')).toHaveValue('180');
  expect(new URL(page.url()).hash).toBe('#/new-meal');
  await expect(page.getByLabel('Amount of вода')).toHaveValue('1');
  await expect(page.getByRole('button', { name: 'Save (+2)' })).toBeVisible();
});
