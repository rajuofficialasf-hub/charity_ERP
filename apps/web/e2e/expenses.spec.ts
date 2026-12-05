import { type APIRequestContext, expect, test } from '@playwright/test';
import { apiAs, isPhone, noSideways, signIn } from './support/admin';
import { consent, volunteerId } from './support/applications';
import { TINY_PNG } from './support/offline';
import { pickFrom } from './support/select';

// The money of a session on the demo iftar session (IFT, 900 taka for each of 1000 people,
// docs/testing/DEMO_ACCOUNTS.md): the Program Manager reads its budget, its claims and its ledger
// at a computer's width and at 360 px, and on a phone a volunteer of the region writes an expense
// claim with a voucher photo and sends it to the office. The volunteer is volunteer 15, put on the
// session through the API as the application journeys put it on projects of their own run.
const PM = 'pm.hum@example.org';
const HEAD = 'head@example.org';
const RPM = 'rpm.dhaka@example.org';
const VOLUNTEER = '01700000115';

/** The id of the demo iftar session. */
async function iftarId(request: APIRequestContext): Promise<string> {
  const pm = await apiAs(request, PM);
  const list = await pm.get('/projects?status=active&limit=100');
  expect(list.status(), await list.text()).toBe(200);
  const { data } = (await list.json()) as { data: { id: string; code: string }[] };
  const iftar = data.find((p) => p.code === 'IFT');
  expect(iftar, 'the demo iftar session').toBeDefined();
  return iftar!.id;
}

test('the account tab shows the budget, the claims and the ledger of a session', async ({
  page,
  request,
}, info) => {
  if (isPhone(info)) await page.setViewportSize({ width: 360, height: 780 });
  const iftar = await iftarId(request);

  await signIn(page, PM);
  await page.goto(`/admin/projects/${iftar}/accounts`);
  const tabs = page.getByRole('navigation', { name: 'প্রকল্পের অংশ' });
  await expect(tabs.getByRole('link', { name: 'হিসাব' })).toHaveAttribute('aria-current', 'page');

  await expect(page.getByRole('heading', { name: 'বাজেট', exact: true })).toBeVisible();
  await expect(page.getByRole('term').filter({ hasText: 'পরিকল্পিত' })).toBeVisible();
  // the planned budget is the cost of one person times the target; the buckets' table shows its
  // allocation in a cell, so the figure as a description belongs to the budget card
  await expect(page.getByRole('definition').filter({ hasText: /^৳ 9,00,000$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'খরচের দাবি', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'লেজার', exact: true })).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});

test('a volunteer writes an expense claim on the phone and sends it to the office', async ({
  page,
  request,
}, info) => {
  test.skip(!isPhone(info), 'the claim screens are the phone project');
  await page.setViewportSize({ width: 360, height: 780 });
  const iftar = await iftarId(request);
  // the volunteer works on the session: assigned once (a repeat finds the assignment), rules accepted
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${iftar}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect([201, 409], await assigned.text()).toContain(assigned.status());
  const own = await (await apiAs(request, VOLUNTEER)).get(`/me/projects/${iftar}`);
  expect(own.ok(), await own.text()).toBe(true);
  if (((await own.json()) as { data: { consentStatus: string } }).data.consentStatus !== 'accepted')
    await consent(request, VOLUNTEER, iftar);

  await signIn(page, VOLUNTEER);
  await page.goto(`/my-projects/${iftar}`);
  await page.getByRole('link', { name: 'খরচের দাবি' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'খরচের দাবি' })).toBeVisible();
  await page.getByRole('button', { name: 'নতুন দাবি' }).click();

  const first = page.getByRole('group', { name: 'খাত 1' });
  await pickFrom(page, first.getByRole('combobox', { name: /খাত/ }), 'গাড়ি ভাড়া');
  await first.getByRole('textbox', { name: /টাকার অঙ্ক/ }).fill('500');
  await first.getByRole('textbox', { name: /বিবরণ/ }).fill('বাস ভাড়া, রসিদ দেয়নি');

  await page.getByRole('button', { name: 'আরেকটি খাত যোগ করুন' }).click();
  const second = page.getByRole('group', { name: 'খাত 2' });
  await pickFrom(page, second.getByRole('combobox', { name: /খাত/ }), 'ব্যানার');
  await second.getByRole('textbox', { name: /টাকার অঙ্ক/ }).fill('300');
  await second
    .getByLabel('গ্যালারি থেকে নিন')
    .setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: TINY_PNG });
  await expect(second.getByText('voucher.png')).toBeVisible();
  await expect(page.getByText('৳ 800', { exact: true })).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the photo is stored before the claim goes (ready, or waiting for its scan): the item then
  // carries it instead of a reason
  await expect(second.getByText(/^(তৈরি|যাচাই চলছে)$/)).toBeVisible();
  await page.getByRole('button', { name: 'দাবি পাঠান' }).click();
  await expect(
    page.getByText('দাবিটি অফিসে পাঠানো হয়েছে। যাচাই হলে আপনাকে জানানো হবে।'),
  ).toBeVisible();
  await expect(page.getByText('পাঠানো হয়েছে', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'দাবি · ৳ 800' })).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the office of the region finds it among the sent claims
  const claimId = page.url().split('/').pop()!;
  const rpm = await apiAs(request, RPM);
  const sent = await rpm.get(`/projects/${iftar}/expense-claims?limit=50`);
  expect(sent.status(), await sent.text()).toBe(200);
  const { data: claims } = (await sent.json()) as {
    data: {
      id: string;
      total: string;
      status: string;
      items: { voucherFileId: string | null }[];
    }[];
  };
  const mine = claims.find((c) => c.id === claimId);
  expect(mine, 'the sent claim in the office list').toMatchObject({
    total: '800.00',
    status: 'submitted',
  });
  expect(mine!.items.map((i) => i.voucherFileId === null)).toEqual([true, false]);
});
