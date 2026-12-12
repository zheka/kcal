import { expect, test } from '@playwright/test';

/**
 * The converter in the upgrade (docs/storage.md, Converters), in a real browser: a 0.3
 * database, made in the page as a 0.3 app kept it (times in Unix milliseconds), opens in this
 * app with its times as strings.
 */

test('a 0.3 database converts on start: the meals of today show, their times as strings', async ({
  page,
}) => {
  // The menu reads nothing: the app does not open the database before the 0.3 one exists.
  await page.goto('#/menu');
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('kcal', 3003); // 0.3.3
        request.onupgradeneeded = () => {
          const db = request.result;
          const tx = request.transaction!;
          db.createObjectStore('foods', { keyPath: 'id' }).createIndex('barcodes', 'barcodes', {
            multiEntry: true,
          });
          db.createObjectStore('meals', { keyPath: 'id' }).createIndex(
            'consumed_at',
            'consumed_at',
          );
          db.createObjectStore('goals');
          db.createObjectStore('preferences');
          const now = new Date();
          const at = (h: number, m: number) =>
            new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 7, 123).getTime();
          const label = { is_base_in_ml: true, per_100: { kcal: 0, water_ml: 100 } };
          tx.objectStore('foods').put({ id: 'w', name: 'water', barcodes: [], label, units: [] });
          const ingredients = [{ food_id: 'w', amount: 250 }];
          tx.objectStore('meals').put({ id: 'm1', consumed_at: at(8, 5), ingredients });
          tx.objectStore('meals').put({ id: 'm2', consumed_at: at(13, 40), ingredients });
          tx.objectStore('goals').put({ at_least: {}, at_most: {} }, 'record');
          tx.objectStore('preferences').put({ quick_buttons: [] }, 'record');
        };
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      }),
  );

  await page.goto('#/');
  await page.reload();
  await expect(page.getByText('08:05')).toBeVisible();
  await expect(page.getByText('13:40')).toBeVisible();

  const stored = await page.evaluate(
    () =>
      new Promise<{ version: number; times: unknown[] }>((resolve, reject) => {
        const request = indexedDB.open('kcal');
        request.onsuccess = () => {
          const db = request.result;
          const all = db.transaction('meals').objectStore('meals').getAll();
          all.onsuccess = () => {
            db.close();
            resolve({
              version: db.version,
              times: (all.result as { consumed_at: unknown }[]).map((m) => m.consumed_at),
            });
          };
        };
        request.onerror = () => reject(request.error);
      }),
  );
  expect(stored.version).toBe(4000);
  for (const time of stored.times) {
    expect(time).toMatch(/^\d{4}-\d{2}-\d{2}T(08:05|13:40):07\.123[+-]\d{2}:\d{2}$/);
  }
});
