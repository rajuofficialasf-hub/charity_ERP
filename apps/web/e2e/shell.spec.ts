import { expect, test } from '@playwright/test';
import { fromProfileMenu, isPhone, mainMenu, scan, signIn } from './support/admin';

// The app shell against the API on its E2E database: the navigation of each width, the profile
// menu and the offline banner. Read-only accounts of the demo seed (docs/testing/DEMO_ACCOUNTS.md),
// so the spec runs beside the others.
const VOLUNTEER = '01700000116';
// a volunteer who accepted a project's rules, so the phone pulls a data set for them; the other
// specs only sign in with this account
const WORKING_VOLUNTEER = '01700000112';

test.describe('app shell', () => {
  test('a volunteer on a phone has the bottom tabs and opens My projects from them', async ({
    page,
  }, info) => {
    test.skip(!isPhone(info), 'the bottom tabs are for phones');
    await signIn(page, VOLUNTEER);
    const tabs = mainMenu(page);
    await expect(tabs.getByRole('link')).toHaveText([
      'হোম',
      'আমার প্রকল্প',
      'আমার আবেদন',
      'নোটিফিকেশন',
    ]);
    await expect(tabs.getByRole('button', { name: 'আরও' })).toBeVisible();
    await tabs.getByRole('link', { name: 'আমার প্রকল্প' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'আমার প্রকল্প' })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'আমার প্রকল্প' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    expect((await scan(page)).violations).toEqual([]);
  });

  test('the Department Head on a desktop opens the audit log from the sidebar', async ({
    page,
  }, info) => {
    test.skip(isPhone(info), 'the sidebar is for desktops');
    await signIn(page, 'head@example.org');
    await mainMenu(page).getByRole('link', { name: 'অডিট লগ' }).click();
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await expect(page.getByRole('heading', { level: 1, name: 'অডিট লগ' })).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);
  });

  test('the Monitoring Team reaches the alerts from the menu, in one press on a desktop and two on a phone', async ({
    page,
  }, info) => {
    await signIn(page, 'monitoring@example.org');
    const menu = mainMenu(page);
    if (isPhone(info)) {
      await menu.getByRole('button', { name: 'আরও' }).click();
      await page
        .getByRole('dialog', { name: 'আরও' })
        .getByRole('link', { name: 'সতর্কবার্তা' })
        .click();
    } else {
      // the destinations by kind of work; this role has no setup or administration of the system
      await expect(menu.getByRole('group', { name: 'কাজ' })).toBeVisible();
      await expect(menu.getByRole('group', { name: 'হিসাব' })).toBeVisible();
      // the open alerts are counted beside the destination
      await menu.getByRole('link', { name: /^সতর্কবার্তা/ }).click();
    }
    await expect(page).toHaveURL(/\/admin\/alerts$/);
    const title = page.getByRole('heading', { level: 1, name: 'সতর্কবার্তা' });
    await expect(title).toBeVisible();
    // one gutter: on a phone the page starts 16 px from the edge and nothing scrolls sideways
    if (isPhone(info)) expect((await title.boundingBox())?.x).toBe(16);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });

  test('the profile menu leads to my devices', async ({ page }) => {
    await signIn(page, VOLUNTEER);
    await fromProfileMenu(page, 'আমার ডিভাইস');
    await expect(page.getByRole('heading', { level: 1, name: 'আমার ডিভাইস' })).toBeVisible();
  });

  test('the installed app opens offline from its own cache, with the fonts and the banner', async ({
    page,
    context,
  }, info) => {
    test.skip(!isPhone(info), 'the offline open is for the phones');
    const snapshot = page.waitForResponse((r) => r.url().includes('/api/v1/sync/snapshot'), {
      timeout: 30_000,
    });
    await signIn(page, WORKING_VOLUNTEER);
    // the phone has its data set, and the worker has precached the shell and the fonts
    await snapshot;
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'আমার কাজ' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText(/আপনি অফলাইনে আছেন/)).toBeVisible();
      expect(
        // each font with a letter it draws: Latin from Public Sans, Bengali from Noto Sans Bengali
        await page.evaluate(async () => {
          await document.fonts.ready;
          return (
            document.fonts.check('16px "Public Sans Variable"', 'A') &&
            document.fonts.check('16px "Noto Sans Bengali Variable"', 'আ')
          );
        }),
      ).toBe(true);
    } finally {
      await context.setOffline(false);
    }
  });

  test('an official’s installed app opens offline to the home and the banner, and its data says it needs the connection', async ({
    page,
    context,
  }, info) => {
    test.skip(!isPhone(info), 'the offline open is for the phones');
    await signIn(page, 'head@example.org');
    await expect(page.getByRole('heading', { level: 1, name: 'আমার কাজ' })).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'আমার কাজ' })).toBeVisible({
        timeout: 15_000,
      });
      // the banner by its landmark name: the loading blocks of the home are status regions too
      await expect(page.getByRole('region', { name: 'সংযোগ ও সিঙ্কের অবস্থা' })).toContainText(
        'তালিকা, পর্যালোচনা ও অনুমোদনের জন্য নেট লাগবে',
      );
      // the home's own data could not be read: it says why, not "something went wrong"
      await expect(
        page.getByRole('main').getByText('নেট নেই। এই তথ্য দেখতে সংযোগ লাগবে।').first(),
      ).toBeVisible();
      // nothing of the office's work is on the device: the store holds the keys and the profile only
      expect(
        await page.evaluate(async () => {
          const open = indexedDB.open('css-offline');
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
          });
          const names = Array.from(db.objectStoreNames);
          const counts: Record<string, number> = {};
          await Promise.all(
            names.map(
              (name) =>
                new Promise<void>((resolve) => {
                  const req = db.transaction(name).objectStore(name).count();
                  req.onsuccess = () => {
                    counts[name] = req.result;
                    resolve();
                  };
                }),
            ),
          );
          db.close();
          return counts;
        }),
      ).toMatchObject({ outbox: 0, applications: 0 });
    } finally {
      await context.setOffline(false);
    }
  });

  test('the offline banner shows while the browser has no connection', async ({
    page,
    context,
  }) => {
    await signIn(page, VOLUNTEER);
    await context.setOffline(true);
    await expect(page.getByText(/আপনি অফলাইনে আছেন/)).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText(/আপনি অফলাইনে আছেন/)).toBeHidden();
  });
});

test.describe('the sync on its way', () => {
  // the slow answer is the test's own, which a service worker would pass by
  test.use({ serviceWorkers: 'block' });

  test('never moves the page under the finger', async ({ page }) => {
    // the page's layout is the point, not the locations master: writing all of it to the store
    // takes a desktop WebKit far longer than the test, so the pull receives none
    await page.route('**/api/v1/locations/all*', (route) =>
      route.fulfill({ json: { data: [], meta: {} } }),
    );
    // the first pull ends with the sign-in
    const pulled = page.waitForResponse((r) => r.url().includes('/api/v1/sync/snapshot'));
    await signIn(page, WORKING_VOLUNTEER);
    await pulled;
    // a slow pull, so its strip is seen
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/api/v1/sync/snapshot*', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/my-projects');
    const heading = page.getByRole('heading', { level: 1 });
    const strip = page.getByText('সিঙ্ক হচ্ছে');
    await expect(heading).toBeVisible();
    await expect(strip).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const during = (await heading.boundingBox())!.y;

    answer();
    await expect(strip).toHaveCount(0);
    expect((await heading.boundingBox())!.y).toBe(during);
  });
});
