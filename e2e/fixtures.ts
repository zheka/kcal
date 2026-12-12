import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { toTime } from '../src/core/time';

/**
 * A realistic day for layout tests, as the store keeps it (docs/storage.md): goals,
 * twelve foods (food in g, drinks in ml, a beer), one deleted food and one deleted unit, seven
 * meals and drinks today, and the two quick buttons of a new database.
 */
export function sampleData(now: Date): {
  foods: object[];
  meals: object[];
  goals: object;
  preferences: object;
} {
  const at = (h: number, m: number) =>
    toTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 7, 123));
  const food = (
    id: string,
    name: string,
    per_100: object,
    units: object[] = [],
    is_base_in_ml = false,
  ) => ({ id, name, barcodes: [], label: { is_base_in_ml, per_100 }, units });
  const unit = (id: string, name: string, amount_in_base: number) => ({
    id,
    name,
    amount_in_base,
  });
  const ing = (food_id: string, amount: number, unit_id?: string) => ({
    food_id,
    ...(unit_id && { unit_id }),
    amount,
  });
  const meal = (id: string, consumed_at: string, ingredients: object[]) => ({
    id,
    consumed_at,
    ingredients,
  });
  return {
    foods: [
      food(
        'banana',
        'banana',
        { kcal: 89, protein_g: 1.1, fat_g: 0.3, carbs_g: 23, fiber_g: 2.6 },
        [unit('u-banana', 'piece', 120), { ...unit('u-half', 'half', 60), deleted_at: at(6, 0) }],
      ),
      food('chicken', 'chicken breast', { kcal: 110, protein_g: 23, fat_g: 1.5, salt_g: 0.2 }),
      food(
        'coffee',
        'coffee',
        { kcal: 2, protein_g: 0.1, water_ml: 99 },
        [unit('u-mug', 'mug', 300)],
        true,
      ),
      food('egg', 'egg', { kcal: 143, protein_g: 12.6, fat_g: 9.5, carbs_g: 0.7 }, [
        unit('u-egg', 'piece', 60),
      ]),
      {
        ...food('granola', 'granola', { kcal: 450, protein_g: 10, fat_g: 15, carbs_g: 65 }),
        deleted_at: at(6, 0),
      },
      food('honey', 'honey', { kcal: 304, carbs_g: 82 }, [unit('u-tsp', 'tsp', 7)]),
      food(
        'milk',
        'milk 1.5%',
        { kcal: 47, protein_g: 3.4, fat_g: 1.5, carbs_g: 4.9, water_ml: 88 },
        [unit('u-cup', 'cup', 250)],
        true,
      ),
      food(
        'oats',
        'oats with honey',
        {
          kcal: 114,
          protein_g: 5.2,
          fat_g: 2.5,
          carbs_g: 17.6,
          fiber_g: 2,
          salt_g: 0.1,
          water_ml: 70,
        },
        [unit('u-bowl', 'bowl', 320)],
      ),
      food('oil', 'olive oil', { kcal: 884, fat_g: 100 }, [unit('u-tbsp', 'tbsp', 13)]),
      food('rice', 'basmati rice, cooked', {
        kcal: 130,
        protein_g: 2.7,
        fat_g: 0.3,
        carbs_g: 28,
        fiber_g: 0.4,
      }),
      food('skyr', 'skyr natural', {
        kcal: 63,
        protein_g: 11,
        fat_g: 0.2,
        carbs_g: 4,
        salt_g: 0.1,
      }),
      food('water', 'water', { water_ml: 100 }, [], true),
      food(
        'beer',
        'beer lager',
        { kcal: 43, protein_g: 0.5, fat_g: 0, carbs_g: 3.6, alcohol_g: 3.945 },
        [unit('u-pint', 'glass', 500)],
        true,
      ),
    ],
    meals: [
      meal('m1', at(7, 40), [ing('oats', 1, 'u-bowl')]),
      meal('m2', at(8, 10), [ing('coffee', 1, 'u-mug')]),
      meal('m3', at(10, 30), [ing('banana', 1, 'u-banana'), ing('water', 330)]),
      meal('m4', at(13, 0), [ing('chicken', 180), ing('rice', 250), ing('oil', 1, 'u-tbsp')]),
      meal('m5', at(15, 5), [ing('water', 500)]),
      meal('m6', at(16, 20), [ing('skyr', 200), ing('granola', 40)]),
      meal('m7', at(19, 0), [ing('beer', 1, 'u-pint')]),
    ],
    goals: {
      at_least: { protein_g: 150, fiber_g: 30, water_ml: 2000 },
      at_most: { kcal: 2000, salt_g: 5 },
    },
    preferences: {
      quick_buttons: [
        { label: '💧', ingredient: { food_id: 'water', amount: 250 } },
        { label: '🍽️' },
      ],
    },
  };
}

/**
 * Runs in the page: puts `data` in the database `kcal`, in place of what is there. The app
 * made the database (and its schema) on its first start.
 */
export function seedDatabase(page: Page, data: ReturnType<typeof sampleData>): Promise<void> {
  return page.evaluate(
    (data) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('kcal');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('foods')) {
            db.close();
            reject(new Error('the app has not made its database'));
            return;
          }
          const stores = ['foods', 'meals', 'goals', 'preferences'];
          const tx = db.transaction(stores, 'readwrite');
          for (const name of stores) tx.objectStore(name).clear();
          for (const f of data.foods) tx.objectStore('foods').put(f);
          for (const m of data.meals) tx.objectStore('meals').put(m);
          tx.objectStore('goals').put(data.goals, 'record');
          tx.objectStore('preferences').put(data.preferences, 'record');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    data,
  );
}

/**
 * A page whose app has the sample day saved: the app starts once (it makes the database), the
 * data goes in, and the test then opens the screen it needs.
 */
export const test = base.extend<{ seeded: Page }>({
  seeded: async ({ page }, use) => {
    // The day reads, so the store opens: the database and its schema are there once it shows.
    await page.goto('#/');
    await expect(page.getByRole('region', { name: 'Day chart' })).toBeVisible();
    await seedDatabase(page, sampleData(new Date()));
    // Away from the app: the test's first goto starts it again, on the sample day.
    await page.goto('about:blank');
    await use(page);
  },
});

export { expect };

/** The page doesn't scroll sideways: nothing is wider than the screen. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, 'page is wider than the screen').toBeLessThanOrEqual(clientWidth);
}

/** The element is visible and lies entirely inside the screen, without scrolling. */
export async function expectOnScreen(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  const size = locator.page().viewportSize()!;
  expect(box, 'element has no box').not.toBeNull();
  expect(box!.x, 'starts left of the screen').toBeGreaterThanOrEqual(0);
  expect(box!.y, 'starts above the screen').toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, 'ends right of the screen').toBeLessThanOrEqual(size.width + 0.5);
  expect(box!.y + box!.height, 'ends below the screen').toBeLessThanOrEqual(size.height + 0.5);
}
