import type { Page } from '@playwright/test';
import { expect, expectNoHorizontalScroll, expectOnScreen, test } from './fixtures';

/**
 * The Drive backup's screens (docs/drive-backup.md), with Google faked: its sign-in script
 * answers with a token at once, and the Drive API with one account and one backup file.
 */

const FAKE_GIS = `window.google = { accounts: { oauth2: {
  initTokenClient: (c) => ({ requestAccessToken: () =>
    setTimeout(() => c.callback({ access_token: 'tok', expires_in: 3600 }), 0) }),
  hasGrantedAllScopes: () => true,
} } };`;

const ACCOUNT = 'someone@example.com';
const FILE = {
  id: 'f1',
  name: 'kcal-backup.json',
  modifiedTime: '2026-11-20T09:30:00.000Z',
  trashed: false,
};

/** Google faked; gives the bodies that went up to Drive. */
async function fakeGoogle(page: Page): Promise<string[]> {
  const uploads: string[] = [];
  await page.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: FAKE_GIS }),
  );
  await page.route('https://www.googleapis.com/**', async (route) => {
    const url = route.request().url();
    let body: object = { files: [FILE] };
    if (url.includes('/about')) body = { user: { emailAddress: ACCOUNT } };
    if (url.includes('/upload/')) {
      uploads.push(route.request().postData() ?? '');
      body = FILE;
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  return uploads;
}

/** Runs in the page: the Drive backup's setup, as the app keeps it. */
function seedSetup(page: Page, value: object): Promise<void> {
  return page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('kcal-settings', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('settings');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').put(JSON.stringify(value), 'drive-backup');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    value,
  );
}

const SETUP = {
  account: ACCOUNT,
  changed_since_last_backup: false,
  file: { id: 'f1', name: 'kcal-backup.json' },
  last_backup_at: Date.parse('2026-11-20T09:30:00.000Z'),
  on: true,
};

/** A screenshot for a person to look at, when KCAL_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.KCAL_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

/** The section and its buttons, each on screen and big enough to tap. */
async function expectTappable(page: Page, names: string[]) {
  await expectNoHorizontalScroll(page);
  for (const name of names) {
    const button = page.getByRole('button', { name, exact: true });
    await expectOnScreen(button);
    expect((await button.boundingBox())!.height, `${name} is too small`).toBeGreaterThanOrEqual(48);
  }
}

const section = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: 'Google Drive' }) });

test.describe('Drive backup', () => {
  test('Set up: the popup, then a new file backed up', async ({ seeded: page }) => {
    const uploads = await fakeGoogle(page);
    await page.goto('#/settings');
    await section(page).scrollIntoViewIfNeeded();
    await shot(page, 'drive-not-set');
    await section(page).getByRole('button', { name: 'Set up' }).click();
    const popup = page.getByRole('dialog', { name: 'Back up to' });
    await expect(popup.getByText(`Account: ${ACCOUNT}`)).toBeVisible();
    await expectTappable(page, ['Create', 'Cancel']);
    await expectOnScreen(popup.getByRole('button', { name: /kcal-backup\.json/ }));
    await shot(page, 'drive-popup');
    await popup.getByLabel('New file').fill('food log');
    await popup.getByRole('button', { name: 'Create' }).click();
    await expect(popup).toBeHidden();
    await expect(section(page).getByText(/^Backed up today/)).toBeVisible();
    await expectTappable(page, ['Stop the Drive backup']);
    await shot(page, 'drive-working');
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toContain('"version": "kcal 0.3.1"');
  });

  test('stopped: Resume and Reset', async ({ seeded: page }) => {
    await fakeGoogle(page);
    await page.goto('#/');
    await seedSetup(page, { ...SETUP, on: false, changed_since_last_backup: true });
    await page.goto('#/settings');
    await page.reload();
    await section(page).scrollIntoViewIfNeeded();
    await expect(section(page).getByText(/^Stopped\. Last backup/)).toBeVisible();
    await expectTappable(page, ['Resume', 'Reset the Drive backup']);
    await shot(page, 'drive-stopped');
  });

  test('a dot on the menu button and Settings when kcal stopped the backup; Resume clears it', async ({
    seeded: page,
  }) => {
    const uploads = await fakeGoogle(page);
    await page.goto('#/');
    await seedSetup(page, { ...SETUP, changed_since_last_backup: true });
    await page.reload();
    const menu = page.getByRole('button', { name: 'Menu, Drive backup stopped' });
    await expect(menu).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
    await shot(page, 'drive-dot-day');
    await menu.click();
    const settings = page.getByRole('button', { name: 'Settings, Drive backup stopped' });
    await shot(page, 'drive-dot-menu');
    await settings.click();
    await expect(page.getByRole('heading', { name: 'Google Drive' }).locator('.dot')).toBeVisible();
    await shot(page, 'drive-dot-settings');
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect.poll(() => uploads.length).toBe(1);
    await expect(page.locator('.dot')).toHaveCount(0);
  });
});
