import { expect, type Locator, type Page, test } from '@playwright/test';
import { choose, signIn } from './support/admin';
import { onDesk } from './support/applications';
import {
  accountOf,
  DISTRIBUTION_PM,
  distributionProject,
  RPM,
  sentClaim,
  VOLUNTEER,
  VOLUNTEER_NAME,
  verifiedAsClaimed,
} from './support/distribution';
import { dataSetArrives } from './support/offline';
import { pickFrom } from './support/select';

// One session of this run worked through and read back on its summary: three people approved at
// 1000 taka each, three packages sent and received, two given with the day's group photo and one
// left and verified; an expense claim of 800 taka verified and paid, the same transaction id refused
// on a second claim, the payment found and exported by the Finance Team; then the PM reads on the
// dashboard exactly what was done.
const FINANCE = 'finance@example.org';

/** The section of a card by its title: the innermost section holding the heading. */
const card = (page: Page, title: string) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .last();

/** The figure of a stat card, written above its label. */
const stat = (scope: Locator, label: string) =>
  scope.getByText(label, { exact: true }).locator('xpath=preceding-sibling::*[1]');

/** The figure beside a term of a description list. */
const figure = (scope: Locator, term: string) =>
  scope
    .getByRole('term')
    .filter({ hasText: new RegExp(`^${term}$`) })
    .locator('xpath=following-sibling::*[1]');

test("a session's distribution and expenses read back on its dashboard", async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the fake camera of the group photo is the phone’s');
  test.setTimeout(420_000);
  const { projectId, names } = await distributionProject(browser, request, [
    'রহিমা',
    'করিমন',
    'জমিলা',
  ]);

  // the RPM sends three packages
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const dialog = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await choose(desk, 'স্বেচ্ছাসেবক', VOLUNTEER_NAME);
    await dialog.getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }).fill('3');
    await dialog.getByRole('textbox', { name: /কুরিয়ার অফিস/ }).fill('সুন্দরবন কুরিয়ার, সাভার');
    await dialog.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ }).fill('বাজার রোড, সাভার');
    await dialog.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-কে 3টি প্যাকেট পাঠানো হয়েছে।`)).toBeVisible();
  });

  // the volunteer receives the three, gives two with the group photo and keeps one in hand
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/receive`);
  await expect(page.getByText(/3টি প্যাকেট পাঠানো হয়েছে/)).toBeVisible();
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();

  await page.goto(`/my-projects/${projectId}/distribution`);
  const waiting = page.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
  await expect(waiting.getByText(names[2])).toBeVisible();
  for (const name of names.slice(0, 2)) await waiting.getByRole('checkbox', { name }).check();
  await page.getByRole('button', { name: 'বাছাই করা সবাই পেয়েছেন' }).click();
  await page.getByRole('button', { name: 'দলীয় ছবি তুলুন' }).click();
  const shutter = page
    .getByRole('dialog', { name: 'আজকের দলীয় ছবি' })
    .getByRole('button', { name: 'ছবি তুলুন' });
  await expect(shutter).toBeEnabled();
  await shutter.click();
  await expect(page.getByText('দলীয় ছবিটি এই সংরক্ষণের সঙ্গে যাবে')).toBeVisible();
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  const kept = page.getByRole('list', { name: 'এই ফোনে সংরক্ষিত' });
  await expect(kept.getByText('পাঠানো হয়েছে')).toHaveCount(2, { timeout: 30_000 });

  await page.goto(`/my-projects/${projectId}/receive`);
  const left = page.getByRole('form', { name: 'অবশিষ্ট প্যাকেট' });
  await left.getByRole('textbox', { name: /অবশিষ্ট প্যাকেট/ }).fill('1');
  await left.getByRole('textbox', { name: /সেগুলো কী করেছেন/ }).fill('পরের দিনের জন্য রাখা');
  await left.getByRole('button', { name: 'অবশিষ্ট জমা দিন' }).click();
  await expect(page.getByText('অবশিষ্টের হিসাব জমা হয়েছে।')).toBeVisible();

  // a claim of two items, verified as claimed; a second one waits for its payment
  const claimId = await sentClaim(request, projectId);
  const other = await sentClaim(request, projectId);
  await verifiedAsClaimed(request, RPM, claimId);
  await verifiedAsClaimed(request, RPM, other);
  // a transaction id of this run only: the ids are unique across every payment
  const transactionId = `J3${Date.now()}`;

  // the RPM verifies the package left, records the payment, and cannot use its id again
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    const row = accountOf(desk);
    await expect(row.getByText('1 · যাচাই বাকি')).toBeVisible();
    await expect(row.getByText('হিসাব মিলেছে')).toBeVisible();
    await row.getByRole('button', { name: `${VOLUNTEER_NAME}-এর অবশিষ্ট যাচাই করুন` }).click();
    await desk
      .getByRole('alertdialog', { name: `${VOLUNTEER_NAME}-এর অবশিষ্ট যাচাই` })
      .getByRole('button', { name: 'যাচাই করুন' })
      .click();
    await expect(row.getByText('1 · যাচাই হয়েছে')).toBeVisible();

    await desk.goto(`/admin/expense-claims/${claimId}`);
    await desk.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
    const pay = desk.getByRole('dialog', { name: 'পরিশোধ লিখুন' });
    await expect(pay.getByRole('textbox', { name: /টাকার অঙ্ক/ })).toHaveValue('800.00');
    await pickFrom(desk, pay.getByRole('combobox', { name: /পদ্ধতি/ }), 'বিকাশ');
    await pay.getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }).fill(transactionId);
    await pay.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
    await expect(desk.getByText('পরিশোধ লেখা হয়েছে।')).toBeVisible();

    await desk.goto(`/admin/expense-claims/${other}`);
    await desk.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
    const again = desk.getByRole('dialog', { name: 'পরিশোধ লিখুন' });
    await pickFrom(desk, again.getByRole('combobox', { name: /পদ্ধতি/ }), 'বিকাশ');
    await again.getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }).fill(transactionId);
    await again.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
    await expect(again.getByText('এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।')).toBeVisible();
  });

  // the Finance Team finds the payment and exports the payments list
  await onDesk(browser, async (desk) => {
    await signIn(desk, FINANCE);
    await desk.goto('/admin/finance');
    await desk.getByRole('tab', { name: 'পরিশোধ' }).click();
    const row = desk
      .getByRole('table', { name: 'পরিশোধ' })
      .getByRole('row')
      .filter({ hasText: transactionId });
    await expect(row).toContainText('বিকাশ');
    await desk.getByRole('button', { name: 'এক্সপোর্ট', exact: true }).click();
    const dialog = desk.getByRole('dialog', { name: 'এক্সপোর্ট: পরিশোধের তালিকা' });
    await dialog.getByText('CSV', { exact: true }).click();
    await dialog.getByRole('button', { name: 'এক্সপোর্ট শুরু করুন' }).click();
    await expect(desk.getByRole('button', { name: 'ডাউনলোড করুন' })).toBeVisible({
      timeout: 90_000,
    });
  });

  // the PM reads the work back on the session's summary
  await onDesk(browser, async (desk) => {
    await signIn(desk, DISTRIBUTION_PM);
    await desk.goto(`/admin/projects/${projectId}`);
    const progress = desk.getByRole('region', { name: 'অগ্রগতি', exact: true });
    // the two given are complete once their photo is in, which the phone sent after the rows
    await expect(async () => {
      await desk.reload();
      await expect(stat(progress, 'বিতরণ সম্পন্ন')).toHaveText('2', { timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await expect(stat(progress, 'আবেদন')).toHaveText('3');
    await expect(stat(progress, 'অনুমোদিত')).toHaveText('3');

    const given = card(desk, 'বিতরণ');
    await expect(stat(given, 'অনুমোদিত')).toHaveText('3');
    await expect(stat(given, 'বিতরণ সম্পন্ন')).toHaveText('2');
    await expect(stat(given, 'ছবি বাকি')).toHaveText('0');

    const stock = card(desk, 'মজুদের হিসাব');
    await expect(stat(stock, 'পাঠানো')).toHaveText('3');
    await expect(stat(stock, 'বিতরণ')).toHaveText('2');
    await expect(stat(stock, 'অবশিষ্ট')).toHaveText('1');

    // two people at 1000 taka; the volunteer's expense stands apart from it
    await expect(figure(card(desk, 'বাজেট'), 'পরিকল্পিত')).toHaveText('৳ 1,00,000');
    await expect(figure(card(desk, 'উপকারভোগীর খরচ'), 'বিতরণে খরচ')).toHaveText('৳ 2,000');
    await expect(figure(card(desk, 'স্বেচ্ছাসেবকের পরিচালন খরচ'), 'পরিশোধিত')).toHaveText('৳ 800');
  });
});
