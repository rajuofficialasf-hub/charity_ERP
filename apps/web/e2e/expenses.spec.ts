import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, test } from '@playwright/test';
import { apiAs, isPhone, noSideways, signIn } from './support/admin';
import { consent, volunteerId } from './support/applications';
import { freshPng } from './support/offline';
import {
  activeProject,
  code,
  ERR,
  IDENTITY_SECTION,
  lifecycleMove,
  state,
} from './support/projects';
import { pickFrom } from './support/select';

// The money of a session on the demo iftar session (IFT, 900 taka for each of 1000 people,
// docs/testing/DEMO_ACCOUNTS.md): the Program Manager reads its budget, its claims and its ledger
// at a computer's width and at 360 px, and on a phone a volunteer of the region writes an expense
// claim with a voucher photo and sends it to the office. The volunteer is volunteer 15, put on the
// session through the API as the application journeys put it on projects of their own run.
const PM = 'pm.hum@example.org';
const HEAD = 'head@example.org';
const RPM = 'rpm.dhaka@example.org';
const EXECUTIVE = 'executive@example.org';
const VOLUNTEER = '01700000115';
const FINANCE = 'finance@example.org';
const PM_ERR = 'pm.err@example.org';
const VOLUNTEER_NAME = 'স্বেচ্ছাসেবক 15 (নমুনা)';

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

/**
 * Puts the volunteer to work on the session: assigned once (a repeat finds the assignment), the
 * project's rules accepted.
 */
async function onIftar(request: APIRequestContext, iftar: string) {
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${iftar}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect([201, 409], await assigned.text()).toContain(assigned.status());
  const own = await (await apiAs(request, VOLUNTEER)).get(`/me/projects/${iftar}`);
  expect(own.ok(), await own.text()).toBe(true);
  if (((await own.json()) as { data: { consentStatus: string } }).data.consentStatus !== 'accepted')
    await consent(request, VOLUNTEER, iftar);
}

/** A claim the volunteer sends through the API: vehicle hire 500 and a banner 300, described. */
async function sentClaim(request: APIRequestContext, iftar: string): Promise<string> {
  const volunteer = await apiAs(request, VOLUNTEER);
  const made = await volunteer.post(`/projects/${iftar}/expense-claims`, {
    items: [
      { categoryCode: 'vehicle_hire', amount: '500', description: 'বাস ভাড়া, রসিদ দেয়নি' },
      { categoryCode: 'banner', amount: '300', description: 'ব্যানার ছাপা, ভাউচার হারিয়েছে' },
    ],
  });
  expect(made.status(), await made.text()).toBe(201);
  const { id } = ((await made.json()) as { data: { id: string } }).data;
  const sent = await volunteer.post(`/expense-claims/${id}/submit`, {});
  expect(sent.status(), await sent.text()).toBe(200);
  return id;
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
  // each figure of the budget card beside its own term: the planned budget is the cost of one
  // person times the target, allocated whole in the ledger, so before any distribution spends
  // from it the remaining figure is the same
  const figure = (term: string) =>
    page
      .getByRole('term')
      .filter({ hasText: new RegExp(`^${term}$`) })
      .locator('xpath=following-sibling::*[1]');
  await expect(figure('পরিকল্পিত')).toHaveText('৳ 9,00,000');
  await expect(figure('তহবিল')).toHaveText('সাদাকাহ');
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
  await onIftar(request, iftar);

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
    .setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: freshPng() });
  await expect(second.getByText('voucher.png')).toBeVisible();
  await expect(page.getByText('৳ 800', { exact: true })).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the photo (a new one each run: the project refuses a photo it already holds) is stored before
  // the claim goes, ready or waiting for its scan; the item then carries it instead of a reason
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

test('an official verifies a claim with a lowered item, records its payment, and a used transaction id is refused', async ({
  page,
  request,
}, info) => {
  if (isPhone(info)) await page.setViewportSize({ width: 360, height: 780 });
  const iftar = await iftarId(request);
  await onIftar(request, iftar);
  const claimId = await sentClaim(request, iftar);
  const other = await sentClaim(request, iftar);
  // a transaction id of this run only: the ids are unique across every payment
  const transactionId = `E2E${Date.now()}${info.project.name.slice(0, 1).toUpperCase()}`;

  await signIn(page, EXECUTIVE);
  await page.goto(`/admin/projects/${iftar}/accounts`);
  await expect(page.getByRole('heading', { name: 'খরচের দাবি', exact: true })).toBeVisible();
  await page.locator(`a[href="/admin/expense-claims/${claimId}"]`).click();
  await expect(page.getByRole('heading', { level: 1, name: /^খরচের দাবি · / })).toBeVisible();

  await page.getByRole('button', { name: 'যাচাই করুন' }).click();
  const verify = page.getByRole('dialog', { name: 'দাবি যাচাই' });
  const banner = verify.getByRole('group', { name: 'ব্যানার · দাবি ৳ 300' });
  await banner.getByRole('textbox', { name: /মঞ্জুর অঙ্ক/ }).fill('250');
  await banner.getByRole('textbox', { name: /কম দেওয়ার কারণ/ }).fill('ভাউচারে 250 টাকা');
  await expect(verify.getByText('৳ 750', { exact: true })).toBeVisible();
  await verify.getByRole('button', { name: 'যাচাই করুন' }).click();
  await expect(page.getByText('দাবিটি যাচাই হয়েছে।')).toBeVisible();
  await expect(page.getByText('যাচাই হয়েছে', { exact: true })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: /^৳ 750$/ })).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  await page.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
  const pay = page.getByRole('dialog', { name: 'পরিশোধ লিখুন' });
  await expect(pay.getByRole('textbox', { name: /টাকার অঙ্ক/ })).toHaveValue('750.00');
  await pickFrom(page, pay.getByRole('combobox', { name: /পদ্ধতি/ }), 'বিকাশ');
  await pay.getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }).fill(transactionId);
  await pay.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
  await expect(page.getByText('পরিশোধ লেখা হয়েছে।')).toBeVisible();
  await expect(page.getByText('পরিশোধিত', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'পরিশোধ', exact: true })).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the second claim, verified as claimed, cannot be paid with a transaction id used before
  const exec = await apiAs(request, EXECUTIVE);
  const read = await exec.get(`/expense-claims/${other}`);
  const second = (await read.json()) as {
    data: { version: string; items: { id: string; amount: string }[] };
  };
  const decided = await exec.post(
    `/expense-claims/${other}/decision`,
    {
      decision: 'verify',
      items: second.data.items.map((i) => ({ itemId: i.id, verifiedAmount: i.amount })),
    },
    { 'If-Match': second.data.version },
  );
  expect(decided.status(), await decided.text()).toBe(200);
  await page.goto(`/admin/expense-claims/${other}`);
  await page.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
  const again = page.getByRole('dialog', { name: 'পরিশোধ লিখুন' });
  await pickFrom(page, again.getByRole('combobox', { name: /পদ্ধতি/ }), 'বিকাশ');
  await again.getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }).fill(transactionId);
  await again.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
  await expect(again.getByText('এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।')).toBeVisible();
});

test('the Finance Team finds a paid claim among the payments and exports the list', async ({
  page,
  request,
}, info) => {
  test.skip(isPhone(info), 'the export journey runs at the width of a computer');
  test.setTimeout(180_000);
  const iftar = await iftarId(request);
  await onIftar(request, iftar);
  const claimId = await sentClaim(request, iftar);
  const transactionId = `FIN${Date.now()}`;

  // the Executive verifies the claim as claimed and records its payment
  const exec = await apiAs(request, EXECUTIVE);
  const read = await exec.get(`/expense-claims/${claimId}`);
  const claim = (await read.json()) as {
    data: { version: string; items: { id: string; amount: string }[] };
  };
  const decided = await exec.post(
    `/expense-claims/${claimId}/decision`,
    {
      decision: 'verify',
      items: claim.data.items.map((i) => ({ itemId: i.id, verifiedAmount: i.amount })),
    },
    { 'If-Match': claim.data.version },
  );
  expect(decided.status(), await decided.text()).toBe(200);
  const paid = await exec.post(
    `/expense-claims/${claimId}/payment`,
    {
      paidOn: new Date().toISOString().slice(0, 10),
      amount: '800.00',
      methodCode: 'bkash',
      transactionId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  expect(paid.status(), await paid.text()).toBe(201);

  await signIn(page, FINANCE);
  await page.getByRole('link', { name: 'হিসাব ও পরিশোধ' }).first().click();
  await expect(page.getByRole('heading', { name: 'হিসাব ও পরিশোধ', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'পরিশোধ' }).click();
  const payments = page.getByRole('table', { name: 'পরিশোধ' });
  const row = payments.getByRole('row').filter({ hasText: transactionId });
  await expect(row).toBeVisible();
  await expect(row).toContainText('বিকাশ');
  // the page reads only
  await expect(page.getByRole('button', { name: 'পরিশোধ লিখুন' })).toHaveCount(0);

  await page.getByRole('button', { name: 'এক্সপোর্ট', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'এক্সপোর্ট: পরিশোধের তালিকা' });
  await dialog.getByText('CSV', { exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'CSV' })).toBeChecked();
  await dialog.getByRole('button', { name: 'এক্সপোর্ট শুরু করুন' }).click();
  await expect(page.getByRole('button', { name: 'ডাউনলোড করুন' })).toBeVisible({
    timeout: 90_000,
  });
  await page.getByRole('button', { name: 'বন্ধ করুন' }).last().click();

  await page.goto('/account/exports');
  await expect(
    page.getByRole('listitem').filter({ hasText: 'পরিশোধের তালিকা' }).first(),
  ).toContainText('তৈরি');
});

test('the PM closes a session only once every expense claim is settled', async ({
  page,
  request,
}, info) => {
  test.skip(isPhone(info), 'the close runs at the width of a computer');
  test.setTimeout(240_000);
  // a session of this run, so the demo iftar session stays open for the other journeys
  await signIn(page, PM_ERR);
  await page.goto('/admin/projects');
  const projectId = await activeProject(
    page,
    `খরচের যাত্রা ${code()}`,
    ERR,
    PM_ERR,
    [IDENTITY_SECTION],
    {
      fundSource: 'সাধারণ দান',
    },
  );
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, VOLUNTEER, projectId);
  const claimId = await sentClaim(request, projectId);

  // the claim waits for the office, so the close is refused and names it
  await page.goto(`/admin/projects/${projectId}`);
  const closing = await lifecycleMove(page, 'বন্ধ শুরু করুন');
  await expect(closing).toHaveCount(0);
  await expect(state(page, 'বন্ধ হচ্ছে')).toBeVisible();
  const refused = await lifecycleMove(page, 'প্রকল্প বন্ধ করুন');
  await expect(refused.getByText(/1টি খরচের দাবির নিষ্পত্তি এখনো হয়নি।/)).toBeVisible();
  await expect(refused.getByRole('region', { name: 'পরিশোধ বাকি খরচের দাবি' })).toContainText(
    `${VOLUNTEER_NAME}: ৳ 800, যাচাইয়ের অপেক্ষায়`,
  );
  await page.keyboard.press('Escape');
  await expect(refused).toHaveCount(0);

  // the Dhaka RPM verifies it as claimed and records its payment while the session is closing
  const rpm = await apiAs(request, RPM);
  const read = await rpm.get(`/expense-claims/${claimId}`);
  expect(read.status(), await read.text()).toBe(200);
  const claim = (await read.json()) as {
    data: { version: string; items: { id: string; amount: string }[] };
  };
  const decided = await rpm.post(
    `/expense-claims/${claimId}/decision`,
    {
      decision: 'verify',
      items: claim.data.items.map((i) => ({ itemId: i.id, verifiedAmount: i.amount })),
    },
    { 'If-Match': claim.data.version },
  );
  expect(decided.status(), await decided.text()).toBe(200);
  const paid = await rpm.post(
    `/expense-claims/${claimId}/payment`,
    { paidOn: new Date().toISOString().slice(0, 10), amount: '800.00', methodCode: 'cash' },
    { 'Idempotency-Key': randomUUID() },
  );
  expect(paid.status(), await paid.text()).toBe(201);

  const closed = await lifecycleMove(page, 'প্রকল্প বন্ধ করুন');
  await expect(closed).toHaveCount(0);
  await expect(state(page, 'বন্ধ')).toBeVisible();
});
