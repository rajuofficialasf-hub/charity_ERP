import { expect, test } from '@playwright/test';
import { apiAs, isPhone, noSideways, signIn } from './support/admin';

// The money of a session: the Program Manager opens the account tab of the demo iftar session
// (IFT, 900 taka for each of 1000 people, docs/testing/DEMO_ACCOUNTS.md) and reads its budget,
// its claims and its ledger, at a computer's width and at 360 px.
const PM = 'pm.hum@example.org';

test('the account tab shows the budget, the claims and the ledger of a session', async ({
  page,
  request,
}, info) => {
  if (isPhone(info)) await page.setViewportSize({ width: 360, height: 780 });
  const pm = await apiAs(request, PM);
  const list = await pm.get('/projects?status=active&limit=100');
  expect(list.status(), await list.text()).toBe(200);
  const { data } = (await list.json()) as { data: { id: string; code: string }[] };
  const iftar = data.find((p) => p.code === 'IFT');
  expect(iftar, 'the demo iftar session').toBeDefined();

  await signIn(page, PM);
  await page.goto(`/admin/projects/${iftar!.id}/accounts`);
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
