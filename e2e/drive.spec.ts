import type { Page } from '@playwright/test';
import { expect, expectNoHorizontalScroll, expectOnScreen, test } from './fixtures';

/**
 * The Drive backup's screens (docs/drive-backup.md), with Google faked: its sign-in script
 * answers with a token at once, and the Drive API with one backup file.
 */

const FAKE_GIS = `window.google = { accounts: { oauth2: {
  initTokenClient: (c) => ({ requestAccessToken: () =>
    setTimeout(() => c.callback({ access_token: 'tok', expires_in: 3600 }), 0) }),
  hasGrantedAllScopes: () => true,
} } };`;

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
    const request = route.request();
    if (request.url().includes('/upload/')) uploads.push(request.postData() ?? '');
    const body = request.url().includes('/upload/') ? FILE : { files: [FILE] };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  return uploads;
}

/** Runs in the page: the device setting of the Drive backup, as the app keeps it. */
function seedDriveSetting(page: Page, value: object): Promise<void> {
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

/** A screenshot for a person to look at, when KCAL_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.KCAL_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

test.describe('Drive backup', () => {
  test('choose a file in Settings: the list, then a new file backed up', async ({
    seeded: page,
  }) => {
    const uploads = await fakeGoogle(page);
    await page.goto('#/settings');
    const section = page.locator('section', {
      has: page.getByRole('heading', { name: 'Google Drive' }),
    });
    await section.scrollIntoViewIfNeeded();
    await shot(page, 'drive-off');
    await section.getByRole('button', { name: 'Choose a Drive file' }).click();
    const choice = section.getByRole('button', { name: /kcal-backup\.json/ });
    await expect(choice).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, 'drive-list');
    await section.getByRole('button', { name: 'Create new file' }).click();
    await expect(section.getByText(/^Backed up today/)).toBeVisible();
    await expectNoHorizontalScroll(page);
    for (const name of ['Back up now', 'Change file', 'Stop']) {
      const button = section.getByRole('button', { name });
      await expectOnScreen(button);
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    await shot(page, 'drive-on');
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toContain('"version": "kcal 0.3.0"');
  });

  test('the day shows a line while a backup waits for sign-in; Sign in backs it up', async ({
    seeded: page,
  }) => {
    const uploads = await fakeGoogle(page);
    await page.goto('#/');
    await seedDriveSetting(page, { file: { id: 'f1', name: 'kcal-backup.json' }, pending: true });
    await page.reload();
    const line = page.locator('.drive-banner');
    await expect(line).toBeVisible();
    await expectNoHorizontalScroll(page);
    const signIn = line.getByRole('button', { name: 'Sign in' });
    await expectOnScreen(signIn);
    expect((await signIn.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await shot(page, 'drive-banner');
    await signIn.click();
    await expect.poll(() => uploads.length).toBe(1);
    await expect(line).toBeHidden();
  });
});
