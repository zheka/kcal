import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, expectOnScreen } from './fixtures';

/**
 * The full screens of failures for the app (docs/ui-0.3.md, Failures), from a database made in
 * the browser: one of a newer version of the app, and one with a record that fails its check.
 */

/**
 * Runs in the page: opens `kcal` (at `version`, if given), puts `put` in `foods` (if given), and
 * closes it.
 */
function changeDatabase(page: Page, version: number | null, put: object | null): Promise<void> {
  return page.evaluate(
    ([version, put]) =>
      new Promise<void>((resolve, reject) => {
        const request = version === null ? indexedDB.open('kcal') : indexedDB.open('kcal', version);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!put) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction('foods', 'readwrite');
          tx.objectStore('foods').put(put);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [version, put] as const,
  );
}

async function expectActionsOnScreen(page: Page, names: string[]): Promise<void> {
  await expectNoHorizontalScroll(page);
  for (const name of names) {
    const button = page.getByRole('button', { name, exact: true });
    await expectOnScreen(button);
    const box = (await button.boundingBox())!;
    expect(box.height, `${name} is too small to tap`).toBeGreaterThanOrEqual(48);
  }
}

test('a database of a newer version: Update app, and nothing else', async ({ page }) => {
  // The menu reads nothing: the app does not open the database before the newer one exists.
  await page.goto('#/menu');
  await changeDatabase(page, 4_000_000, null); // 4.0.0
  await page.goto('#/');
  await page.reload();
  const notice = page.getByRole('dialog', { name: 'Saved by a newer version of the app' });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('button')).toHaveText(['Update app']);
  await expectActionsOnScreen(page, ['Update app']);
});

test('damaged data: download it, then delete it, and the app starts again', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByText('No meals.')).toBeVisible();
  await changeDatabase(page, null, { id: 'bad', name: 5 });
  await page.reload();

  const notice = page.getByRole('dialog', { name: 'The data is damaged' });
  await expect(notice).toBeVisible();
  await expectActionsOnScreen(page, ['Download for rescue', 'Delete all data', 'Try again']);
  await expectOnScreen(page.getByText('Import a backup', { exact: true }));

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download for rescue' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^kcal-rescue-\d{4}-\d{2}-\d{2}\.json$/);
  const chunks = await (await file.createReadStream()).toArray();
  const rescue = JSON.parse(Buffer.concat(chunks).toString()) as {
    stores: { foods: unknown[] };
    problems: string[];
  };
  expect(rescue.stores.foods).toContainEqual({ id: 'bad', name: 5 });
  expect(rescue.problems.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('button', { name: 'Tap again to delete all data' }).click();
  await expect(page.getByText('No meals.')).toBeVisible();
  await expect(notice).toBeHidden();
});
