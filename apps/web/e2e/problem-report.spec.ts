import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { fromProfileMenu, isPhone, noSideways, signIn } from './support/admin';
import { freshPng } from './support/offline';

// A problem with the app reported from inside it: a volunteer sends one with a screenshot from the
// profile menu, the Monitoring Team takes it up and resolves it with a comment, and the volunteer
// reads the reply on their own reports and finds the notice. Sending needs the network: offline,
// the text stays and the button waits. The volunteer works on the phone, the Monitoring Team on
// the computer. Demo accounts only.
const VOLUNTEER = '01700000103';
const MONITORING = 'monitoring@example.org';

test.describe('a problem report', () => {
  test('a volunteer reports a problem and reads the reply', async ({ browser, page }, info) => {
    test.skip(!isPhone(info), 'the volunteer works on the phone');
    test.setTimeout(180_000);
    // a description of this run's own, so a repeat finds its own report
    const problem = `ছবি পাঠানো যাচ্ছে না ${randomUUID().slice(0, 8)}`;

    await signIn(page, VOLUNTEER);
    await page.goto('/my-projects');
    await fromProfileMenu(page, 'সমস্যা জানান');
    await expect(page).toHaveURL(/\/report-problem$/);
    await expect(page.getByRole('heading', { level: 1, name: 'সমস্যা জানান' })).toBeVisible();
    const field = page.getByRole('textbox', { name: /কী সমস্যা হয়েছে/ });
    await field.fill(problem);

    // without the network the text stays and the send waits
    await page.context().setOffline(true);
    await expect(page.getByText('রিপোর্ট পাঠাতে নেটওয়ার্ক লাগবে')).toBeVisible();
    await expect(page.getByRole('button', { name: 'পাঠান' })).toBeDisabled();
    await expect(field).toHaveValue(problem);
    await page.context().setOffline(false);
    await expect(page.getByRole('button', { name: 'পাঠান' })).toBeEnabled();

    await page
      .getByLabel('গ্যালারি থেকে নিন')
      .setInputFiles({ name: 'screen.png', mimeType: 'image/png', buffer: freshPng() });
    await expect(page.getByText('screen.png')).toBeVisible();
    expect(await noSideways(page)).toBe(true);
    await page.getByRole('button', { name: 'পাঠান' }).click();
    await expect(page.getByText('রিপোর্ট পাঠানো হয়েছে')).toBeVisible();
    await expect(page.getByText('রিপোর্ট পাঠানো হয়েছে, কিন্তু ছবিটি যায়নি।')).toHaveCount(0);

    // the Monitoring Team, on a computer of its own
    const office = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const desk = await office.newPage();
    await signIn(desk, MONITORING);
    await desk.goto('/admin/problem-reports');
    await expect(desk.getByRole('heading', { level: 1, name: 'সমস্যার রিপোর্ট' })).toBeVisible();
    await expect(desk.getByRole('tab', { name: 'নতুন' })).toHaveAttribute('aria-selected', 'true');
    const table = desk.getByRole('table', { name: 'রিপোর্টের তালিকা' });
    await table.getByRole('row').filter({ hasText: problem }).click();
    const detail = desk.getByRole('dialog', { name: 'রিপোর্টের বিস্তারিত' });
    await expect(detail).toContainText(problem);
    await expect(detail).toContainText('/my-projects');
    // the photo, which opens large, or its note while the scan has not cleared it yet
    const photo = detail.getByRole('button', { name: /^রিপোর্টের সঙ্গে পাঠানো ছবি/ });
    await expect(
      photo.locator('img').or(photo.getByText('ফাইলটি যাচাই হচ্ছে; শেষ হলে দেখা যাবে।')),
    ).toBeVisible();
    await detail.getByRole('button', { name: 'কাজ শুরু করুন' }).click();
    await desk
      .getByRole('alertdialog', { name: 'কাজ শুরু করবেন?' })
      .getByRole('button', { name: 'কাজ শুরু করুন' })
      .click();
    await expect(desk.getByText('রিপোর্টে কাজ শুরু হয়েছে।')).toBeVisible();

    await desk.getByRole('tab', { name: 'কাজ চলছে' }).click();
    await table.getByRole('row').filter({ hasText: problem }).click();
    await detail.getByRole('button', { name: 'সমাধান হয়েছে' }).click();
    const resolve = desk.getByRole('alertdialog', { name: 'সমাধান জানান' });
    await resolve
      .getByRole('textbox', { name: /মন্তব্য/ })
      .fill('অ্যাপ হালনাগাদ করুন, ঠিক হয়ে যাবে');
    await resolve.getByRole('button', { name: 'সমাধান হয়েছে' }).click();
    await expect(desk.getByText('রিপোর্টটির সমাধান জানানো হয়েছে।')).toBeVisible();
    await office.close();

    // the volunteer reads the reply and the notice
    await page.goto('/account/problem-reports');
    const mine = page.getByRole('heading', { level: 1, name: 'আমার রিপোর্ট' });
    await expect(mine).toBeVisible();
    // on the phone the reports are cards
    const own = page
      .getByRole('list', { name: 'আমার রিপোর্টের তালিকা' })
      .getByRole('listitem')
      .filter({ hasText: problem });
    await expect(own).toContainText('সমাধান হয়েছে');
    await expect(own).toContainText('অ্যাপ হালনাগাদ করুন, ঠিক হয়ে যাবে');
    expect(await noSideways(page)).toBe(true);
    await page.goto('/notifications');
    await expect(page.getByText('সমস্যার সমাধান হয়েছে').first()).toBeVisible();
  });
});
