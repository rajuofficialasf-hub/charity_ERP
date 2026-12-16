import { expect, type Page, test } from '@playwright/test';
import { apiAs, noSideways, signIn } from './support/admin';
import { approvedHouses } from './support/houses';
import { pickFrom } from './support/select';

// The issue tab of a project that builds houses: the RPM tells an issue of a house and gives it to
// the Procurement Team, whose member opens it from their home and writes the solution, and the RPM
// opens it again with a reason; on a computer and on a phone of 360 px.
const HEAD = 'head@example.org';
const PROCUREMENT = 'procurement@example.org';

/** The open issue beside the list, once nothing else covers it. */
const issue = (page: Page) => page.getByRole('dialog', { name: 'সমস্যার বিস্তারিত' });

/** Opens the issue from the list: its row, or the button of its card on a phone. */
async function openFromList(page: Page, phone: boolean) {
  const entry = page
    .getByRole('tabpanel')
    .getByRole(phone ? 'listitem' : 'row')
    .filter({ hasText: 'ইট এখনো আসেনি।' });
  await (phone ? entry.getByRole('button') : entry.getByText('ইট এখনো আসেনি।')).click();
}

test('the Procurement Team solves an issue it was given, and the office opens it again', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name === 'iphone', 'the officials work this on Chromium');
  test.setTimeout(240_000);
  const { projectId, names } = await approvedHouses(browser, request);
  const head = await apiAs(request, HEAD);
  const users = await head.get(`/users?q=${encodeURIComponent(PROCUREMENT)}`);
  const [member] = ((await users.json()) as { data: { id: string; displayName: string }[] }).data;
  const added = await head.post(`/projects/${projectId}/staff`, {
    userId: member!.id,
    roleKey: 'procurement_team',
  });
  expect(added.status(), await added.text()).toBe(201);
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
  await form.getByRole('textbox', { name: /কী সমস্যা/ }).fill('ইট এখনো আসেনি।');
  await form.getByRole('button', { name: 'জানান', exact: true }).click();
  await expect(issue(page).getByText('ইট এখনো আসেনি।')).toBeVisible();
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
  await issue(buyer).getByRole('button', { name: 'সমাধান হয়েছে' }).click();
  const solve = buyer.getByRole('alertdialog');
  await solve.getByRole('textbox').fill('ইট পৌঁছেছে।');
  await solve.getByRole('button', { name: 'সমাধান হয়েছে' }).click();
  await expect(issue(buyer).getByText('ইট পৌঁছেছে।').first()).toBeVisible();
  await expect(issue(buyer).getByRole('button', { name: 'সমাধান হয়েছে' })).toHaveCount(0);
  expect(await noSideways(buyer)).toBe(true);
  await other.close();

  // it was not solved after all: the same record goes on
  await page.goto(`/admin/projects/${projectId}/issues?status=resolved`);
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
