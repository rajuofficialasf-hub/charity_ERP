import { expect, type Page, test } from '@playwright/test';
import { noSideways, signIn } from './support/admin';
import { onDesk } from './support/applications';
import { eachPictureItsOwn, photograph } from './support/houses';
import { dataSetArrives, freshPng, goOffline, goOnline } from './support/offline';
import { lifecycleMove, state } from './support/projects';
import {
  approvedTubeWells,
  decide,
  heldTubeWell,
  notInstalled,
  OWNER,
  PAID,
  pay,
  PM,
  RPM,
  sendAdvance,
} from './support/safe-water';
import { card } from './support/self-reliance';

// Safe water from the first advance to the money that came back: the RPM sends a tube well's
// advance from its review page; the volunteer who holds it marks its two stages on the phone, the
// first without network, and adds its vouchers; the RPM sends one voucher back, the volunteer
// gives a new one, and the RPM is told the vouchers pass the advance, sends the rest, completes
// the work and records the money that came back on the account tab. The PM closes the session
// after writing why another tube well's money is still out.

const KEPT = 'অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।';
const STAGES = ['কাজ শুরু', 'কাজ শেষ, কলের ছবিসহ'] as const;

/** The tube well's row of "আজকের কলের কাজ". */
const wellRow = (page: Page, name: string) =>
  page.getByRole('list', { name: 'আমার কল' }).getByRole('listitem').filter({ hasText: name });

/** Marks the stage the tube well stands at as done, with its photo. */
async function finishStage(page: Page, name: string) {
  const row = wellRow(page, name);
  await row.getByRole('button', { name: 'অগ্রগতি লিখুন' }).click();
  await row.getByRole('radio', { name: 'শেষ' }).click();
  await photograph(page, row, `কাজের ছবি: ${name}`);
  await row.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(row.getByRole('radio')).toHaveCount(0);
}

/** Adds a voucher of this amount with its photo on the tube well's evidence page. */
async function addVoucher(page: Page, name: string, amount: string) {
  await page.getByRole('textbox', { name: /ভাউচারের টাকা/ }).fill(amount);
  await page.getByRole('button', { name: 'ভাউচারের ছবি তুলুন' }).click();
  // the browser's camera gives the same still each time, and a project takes a photo only once
  const camera = page.getByRole('dialog', { name: `${name}: ভাউচারের ছবি` });
  await camera
    .locator('input[type="file"]')
    .setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: freshPng() });
  await expect(camera).toHaveCount(0);
  await page.getByRole('button', { name: 'ভাউচার যোগ করুন' }).click();
  await expect(
    page.getByText('ভাউচার এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
  ).toBeVisible();
}

test('a tube well from its first advance to the money that came back, and the close with money still out', async ({
  page,
  context,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the volunteer works on a phone');
  test.setTimeout(600_000);
  await eachPictureItsOwn(page);
  const { projectId, ids, names, appNos } = await approvedTubeWells(browser, request);
  const [well, other] = ids as [string, string];
  const name = names[0];

  // the RPM sends the first advance from the tube well's own page
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${well}`);
    const advances = card(desk, 'অগ্রিম ও ফেরত');
    await advances.getByRole('button', { name: 'অগ্রিম পাঠান' }).click();
    await pay(desk, 'অগ্রিম লিখুন', '10000', 'অগ্রিম লিখুন');
    await expect(desk.getByText('অগ্রিম লেখা হয়েছে।')).toBeVisible();
    await expect(advances.getByText('মোট অগ্রিম: ৳ 10,000')).toBeVisible();
  });

  // the volunteer finds the tube well on the phone with its advance, and keeps the first stage
  // without network
  await page.setViewportSize({ width: 360, height: 780 });
  const arrives = dataSetArrives(page);
  await signIn(page, OWNER);
  await arrives;
  await page.goto(`/my-projects/${projectId}`);
  await page.getByRole('link', { name: 'আজকের কলের কাজ' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'আজকের কলের কাজ' })).toBeVisible();
  const row = wellRow(page, name);
  await expect(row.getByText(`${STAGES[0]}: শুরু হয়নি`)).toBeVisible();
  // the other tube well waits for its advance and takes no update
  await expect(wellRow(page, names[1]).getByRole('button', { name: 'অগ্রগতি লিখুন' })).toHaveCount(
    0,
  );
  await goOffline(context);
  await finishStage(page, name);
  await expect(page.getByText(KEPT)).toBeVisible();
  await expect(row.getByText(`${STAGES[1]}: চলছে`)).toBeVisible();
  await expect(row.getByText('1টি ছবি পাঠানো বাকি')).toBeVisible();
  expect(await noSideways(page)).toBe(true);
  await goOnline(context);
  await expect(row.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 60_000 });
  await expect(row.getByText('1টি ছবি পাঠানো বাকি')).toHaveCount(0, { timeout: 60_000 });
  await finishStage(page, name);
  await expect(row.getByText('সব ধাপ শেষ', { exact: true })).toBeVisible();
  await expect(row.getByText(/ছবি পাঠানো বাকি/)).toHaveCount(0, { timeout: 60_000 });

  // the vouchers of the work, from the project's page
  await page.goto(`/my-projects/${projectId}`);
  await page.getByRole('link', { name: 'কলের ভাউচার' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'কলের ভাউচার' })).toBeVisible();
  await card(page, name).getByRole('link', { name: 'প্রমাণ জমা দিন' }).click();
  await expect(page.getByText('অগ্রিম পাওয়া গেছে: ৳ 10,000')).toBeVisible();
  await expect(page.getByRole('button', { name: 'প্লেকার্ড জমা দিন' })).toHaveCount(0);
  await addVoucher(page, name, '6000');
  await addVoucher(page, name, '5500');
  await expect(page.getByText('মোট ভাউচার: ৳ 11,500')).toBeVisible({ timeout: 60_000 });
  expect(await noSideways(page)).toBe(true);

  // the RPM verifies one voucher and sends the other back with a reason
  const evidenceOf = (desk: Page) => card(desk, 'ভাউচার ও হিসাব');
  const voucher = (desk: Page, amount: string) =>
    evidenceOf(desk).getByRole('group', { name: `৳ ${amount}-এর ভাউচার` });
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${well}`);
    const evidence = evidenceOf(desk);
    await decide(desk, evidence, voucher(desk, '6,000'), 'যাচাই করুন', 'যাচাই হয়েছে।');
    await decide(
      desk,
      evidence,
      voucher(desk, '5,500'),
      'ফেরত পাঠান',
      'ফেরত পাঠানো হয়েছে।',
      'দোকানের নাম নেই',
    );
  });

  // the volunteer reads why and gives a new voucher
  await page.reload();
  await expect(
    page.getByText('অফিস 1টি ভাউচার ফেরত পাঠিয়েছে। কারণ দেখে নতুন ভাউচার দিন।'),
  ).toBeVisible();
  await expect(page.getByText('ফেরত পাঠানোর কারণ: দোকানের নাম নেই')).toBeVisible();
  await addVoucher(page, name, '5500');
  await expect(page.getByText('মোট ভাউচার: ৳ 11,500')).toBeVisible({ timeout: 60_000 });

  // the RPM verifies it, is told the vouchers pass the advance, sends the rest and completes
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${well}`);
    const evidence = evidenceOf(desk);
    await decide(
      desk,
      evidence,
      voucher(desk, '5,500').filter({ hasNotText: 'দোকানের নাম নেই' }),
      'যাচাই করুন',
      'যাচাই হয়েছে।',
    );
    await expect(evidence.getByText(/আরও ৳ 1,500 অগ্রিম পাঠাতে হবে/).first()).toBeVisible();
    await card(desk, 'অগ্রিম ও ফেরত').getByRole('button', { name: 'অগ্রিম পাঠান' }).click();
    await pay(desk, 'অগ্রিম লিখুন', '2000', 'অগ্রিম লিখুন');
    await expect(desk.getByText('অগ্রিম লেখা হয়েছে।')).toBeVisible();
    await expect(evidence.getByText(/আরও ৳ 1,500 অগ্রিম পাঠাতে হবে/)).toHaveCount(0);
    await evidence.getByRole('button', { name: 'কাজ সম্পূর্ণ' }).click();
    const confirm = desk.getByRole('alertdialog', { name: 'কলের কাজ সম্পূর্ণ করবেন?' });
    await expect(confirm.getByText('অগ্রিমের বাকি ৳ 500 ফেরত আসবে।')).toBeVisible();
    await confirm.getByRole('button', { name: 'কাজ সম্পূর্ণ' }).click();
    await expect(desk.getByText('প্রমাণ সম্পূর্ণ হয়েছে।')).toBeVisible();

    // the account tab shows the money to come back, and the RPM records it
    await desk.goto(`/admin/projects/${projectId}/accounts`);
    const table = desk.getByRole('table', { name: 'কল অনুযায়ী' });
    const done = table.getByRole('row', { name: new RegExp(appNos[0]!) });
    await expect(done.getByText('৳ 500').first()).toBeVisible();
    await done.getByRole('button', { name: 'ফেরত লিখুন' }).click();
    await pay(desk, 'ফেরত আসা টাকা লিখুন', '500', 'ফেরত লিখুন');
    await expect(desk.getByText('ফেরত আসা টাকা লেখা হয়েছে।')).toBeVisible();
    await expect(done.getByRole('button', { name: 'ফেরত লিখুন' })).toHaveCount(0);
  });

  // the phone reads the work complete with nothing to give back
  await page.goto(`/my-projects/${projectId}/construction`);
  await row.getByRole('button', { expanded: false }).click();
  await expect(row.getByText('অফিস কাজটি সম্পূর্ণ করেছে।')).toBeVisible({ timeout: 30_000 });
  await expect(row.getByText(/ফেরত দিতে হবে/)).toHaveCount(0);

  // the other tube well's work stops after its advance, and its money is still out at the close
  await sendAdvance(request, projectId, other, '3000.00');
  await notInstalled(request, other);
  await onDesk(browser, async (desk) => {
    await signIn(desk, PM);
    await desk.goto(`/admin/projects/${projectId}`);
    await expect(await lifecycleMove(desk, 'বন্ধ শুরু করুন')).toHaveCount(0);
    await expect(state(desk, 'বন্ধ হচ্ছে')).toBeVisible();
    const dialog = await lifecycleMove(desk, 'প্রকল্প বন্ধ করুন');
    const why = dialog.getByRole('textbox', { name: /ফেরতের টাকা না আসার কারণ/ });
    await expect(why).toBeVisible();
    await why.fill('স্বেচ্ছাসেবক সামনের মাসে টাকা ফেরত দেবেন');
    await dialog.getByRole('button', { name: 'প্রকল্প বন্ধ করুন', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(state(desk, 'বন্ধ')).toBeVisible();
  });
});

test('the paid volunteer of a tube well another volunteer brought gives its vouchers', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the volunteer works on a phone');
  test.setTimeout(300_000);
  await eachPictureItsOwn(page);
  const { projectId, well, name } = await heldTubeWell(browser, request);

  // the paid volunteer finds the tube well among the vouchers to give on the phone
  await page.setViewportSize({ width: 360, height: 780 });
  const arrives = dataSetArrives(page);
  await signIn(page, PAID);
  await arrives;
  await page.goto(`/my-projects/${projectId}/evidence`);
  await expect(page.getByRole('heading', { level: 1, name: 'কলের ভাউচার' })).toBeVisible();
  await card(page, name).getByRole('link', { name: 'প্রমাণ জমা দিন' }).click();
  await expect(page.getByText('অগ্রিম পাওয়া গেছে: ৳ 8,000')).toBeVisible();
  await addVoucher(page, name, '3000');
  await expect(page.getByText('মোট ভাউচার: ৳ 3,000')).toBeVisible({ timeout: 60_000 });
  expect(await noSideways(page)).toBe(true);

  // the RPM reads it on the tube well's page
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${well}`);
    await expect(
      card(desk, 'ভাউচার ও হিসাব').getByRole('group', { name: '৳ 3,000-এর ভাউচার' }),
    ).toBeVisible({ timeout: 60_000 });
  });
});
