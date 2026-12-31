import { expect, type Page, test } from '@playwright/test';
import { apiAs, noSideways, signIn } from './support/admin';
import { givenHouses, PAID } from './support/houses';
import { pickFrom } from './support/select';

// The issue tab of a project that builds houses: the RPM tells an issue of a house and gives it to
// the Procurement Team, whose member opens it from their home and writes the solution, tells an
// issue of their own and solves one the paid volunteer told; the RPM finds that one solved and
// opens the first again with a reason; on a computer and on a phone of 360 px.
const HEAD = 'head@example.org';
const PROCUREMENT = 'procurement@example.org';

/** The open issue beside the list, once nothing else covers it. */
const issue = (page: Page) => page.getByRole('dialog', { name: 'সমস্যার বিস্তারিত' });

const BRICKS = 'ইট এখনো আসেনি।';
const RODS = 'রড বাঁকা এসেছে।';

/** The issue's entry in the list: its row, or its card on a phone. */
const entryOf = (page: Page, phone: boolean, text: string) =>
  page
    .getByRole('tabpanel')
    .getByRole(phone ? 'listitem' : 'row')
    .filter({ hasText: text });

/** Opens the issue from the list: its row, or the button of its card on a phone. */
async function openFromList(page: Page, phone: boolean, text = BRICKS) {
  const entry = entryOf(page, phone, text);
  await (phone ? entry.getByRole('button') : entry.getByText(text)).click();
}

/** Writes the solution of the open issue. */
async function solveOpen(page: Page, solution: string) {
  await issue(page).getByRole('button', { name: 'সমাধান হয়েছে' }).click();
  const solve = page.getByRole('alertdialog');
  await solve.getByRole('textbox').fill(solution);
  await solve.getByRole('button', { name: 'সমাধান হয়েছে' }).click();
  await expect(issue(page).getByText(solution).first()).toBeVisible();
  await expect(issue(page).getByRole('button', { name: 'সমাধান হয়েছে' })).toHaveCount(0);
}

test('the Procurement Team solves an issue it was given, and the office opens it again', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name === 'iphone', 'the officials work this on Chromium');
  test.setTimeout(240_000);
  const { projectId, ids, names } = await givenHouses(browser, request);
  const head = await apiAs(request, HEAD);
  const users = await head.get(`/users?q=${encodeURIComponent(PROCUREMENT)}`);
  const [member] = ((await users.json()) as { data: { id: string; displayName: string }[] }).data;
  const added = await head.post(`/projects/${projectId}/staff`, {
    userId: member!.id,
    roleKey: 'procurement_team',
  });
  expect(added.status(), await added.text()).toBe(201);
  // the paid volunteer of the houses tells an issue of the first one from the phone
  const paid = await apiAs(request, PAID);
  const summary = await paid.get(`/projects/${projectId}/issues/summary`);
  expect(summary.ok(), await summary.text()).toBe(true);
  const [type] = ((await summary.json()) as { data: { types: { code: string }[] } }).data.types;
  const told = await paid.post(`/projects/${projectId}/issues`, {
    clientUuid: crypto.randomUUID(),
    typeCode: type!.code,
    description: RODS,
    applicationId: ids[0],
  });
  expect(told.status(), await told.text()).toBe(201);
  const phone = info.project.name === 'mobile';
  const size = phone ? { width: 360, height: 780 } : { width: 1280, height: 800 };
  await page.setViewportSize(size);

  // the office tells it and gives it to a person
  await signIn(page, 'rpm.dhaka@example.org');
  await page.goto(`/admin/projects/${projectId}`);
  const tabs = page.getByRole('navigation', { name: 'প্রকল্পের অংশ' });
  await tabs.getByRole('link', { name: 'সমস্যা' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/projects/${projectId}/issues`));
  await page.getByRole('button', { name: 'সমস্যা জানান' }).click();
  const form = page.getByRole('dialog', { name: 'সমস্যা জানান' });
  await pickFrom(page, form.getByRole('combobox', { name: /ধরন/ }));
  await form.getByRole('combobox', { name: /কোন ঘরে/ }).fill(names[0]);
  await page.getByRole('option', { name: names[0] }).click();
  await form.getByRole('textbox', { name: /কী সমস্যা/ }).fill(BRICKS);
  await form.getByRole('button', { name: 'জানান', exact: true }).click();
  await expect(issue(page).getByText(BRICKS)).toBeVisible();
  await expect(issue(page).getByRole('link', { name: names[0] })).toBeVisible();
  await issue(page).getByRole('button', { name: 'দায়িত্ব দিন' }).click();
  const give = page.getByRole('dialog', { name: 'কাকে দায়িত্ব দেবেন?' });
  await give.getByRole('combobox').fill(member!.displayName);
  await page.getByRole('option', { name: member!.displayName }).click();
  await give.getByRole('button', { name: 'দায়িত্ব দিন' }).click();
  await expect(issue(page).getByText(`দায়িত্ব পেয়েছেন ${member!.displayName}`)).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the member goes from their home to the issue and writes the solution
  const other = await browser.newContext({ viewport: size, locale: 'bn-BD' });
  const buyer = await other.newPage();
  await signIn(buyer, PROCUREMENT);
  await buyer.getByRole('link', { name: /আপনার দায়িত্বে .*সমস্যা/ }).click();
  await expect(issue(buyer)).toBeVisible();
  await buyer.goto(`/admin/projects/${projectId}/issues`);
  await openFromList(buyer, phone);
  await solveOpen(buyer, 'ইট পৌঁছেছে।');
  expect(await noSideways(buyer)).toBe(true);

  // the member tells an issue of their own on the same tab
  await buyer.goto(`/admin/projects/${projectId}/issues`);
  await buyer.getByRole('button', { name: 'সমস্যা জানান' }).click();
  const own = buyer.getByRole('dialog', { name: 'সমস্যা জানান' });
  await pickFrom(buyer, own.getByRole('combobox', { name: /ধরন/ }));
  await own.getByRole('combobox', { name: /কোন ঘরে/ }).fill(names[1]);
  await buyer.getByRole('option', { name: names[1] }).click();
  await own.getByRole('textbox', { name: /কী সমস্যা/ }).fill('সিমেন্ট কম পড়েছে।');
  await own.getByRole('button', { name: 'জানান', exact: true }).click();
  await expect(issue(buyer).getByText('সিমেন্ট কম পড়েছে।')).toBeVisible();

  // and solves the one the paid volunteer told, which nobody gave them
  await buyer.goto(`/admin/projects/${projectId}/issues`);
  await openFromList(buyer, phone, RODS);
  await solveOpen(buyer, 'নতুন রড পাঠানো হয়েছে।');
  expect(await noSideways(buyer)).toBe(true);
  await other.close();

  // the office finds the paid volunteer's issue solved; the first was not solved after all, and
  // the same record goes on
  await page.goto(`/admin/projects/${projectId}/issues?status=resolved`);
  await expect(entryOf(page, phone, RODS)).toBeVisible();
  await openFromList(page, phone);
  await expect(issue(page).getByText('ইট পৌঁছেছে।').first()).toBeVisible();
  await issue(page).getByRole('button', { name: 'আবার খুলুন' }).click();
  const reopen = page.getByRole('alertdialog');
  await reopen.getByRole('textbox').fill('অর্ধেক ইট এসেছে।');
  await reopen.getByRole('button', { name: 'আবার খুলুন' }).click();
  await expect(issue(page).getByText('অর্ধেক ইট এসেছে।')).toBeVisible();
  await expect(issue(page).getByRole('button', { name: 'সমাধান হয়েছে' })).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});
