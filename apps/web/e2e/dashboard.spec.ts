import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { apiAs, isPhone, noSideways, scan, signIn } from './support/admin';
import { pickFrom } from './support/select';

// The dashboard of a session on its summary tab, on the demo iftar session (IFT,
// docs/testing/DEMO_ACCOUNTS.md): the Program Manager reads the whole session at a computer's
// width and at 360 px and narrows it to a division, and the RPM of Dhaka reads their own area of
// it. Nothing is written.
const PM = 'pm.hum@example.org';
const RPM = 'rpm.dhaka@example.org';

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

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

test('a Program Manager reads the dashboard of a session and narrows it to a division', async ({
  page,
  request,
}, info) => {
  if (isPhone(info)) await page.setViewportSize({ width: 360, height: 780 });
  const iftar = await iftarId(request);
  await signIn(page, PM);
  await page.goto(`/admin/projects/${iftar}`);
  await expect(
    page
      .getByRole('navigation', { name: 'প্রকল্পের অংশ' })
      .getByRole('link', { name: 'সারসংক্ষেপ' }),
  ).toHaveAttribute('aria-current', 'page');

  for (const name of [
    'সেশনের ধাপ',
    'অগ্রগতি',
    'আবেদনের ধাপ',
    'বিতরণ',
    'সতর্কবার্তা',
    'বাজেট',
    'এলাকা অনুযায়ী',
    'স্বেচ্ছাসেবক',
    'মজুদের হিসাব',
    'প্রকল্পের মূল তথ্য',
  ])
    await expect(heading(page, name)).toBeVisible();
  // the whole session's progress, whatever area is chosen below it
  const progress = page
    .locator('.MuiCard-root')
    .filter({ has: heading(page, 'অগ্রগতি') })
    .first();
  for (const label of ['লক্ষ্য', 'আবেদন', 'অনুমোদিত', 'বিতরণ সম্পন্ন'])
    await expect(progress.getByText(label, { exact: true })).toBeVisible();
  await expect(progress.getByText('1,000', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: /^সেশন/ })).toContainText('2026');
  // the whole session is this reader's: nothing says the figures are of an area
  await expect(page.getByText('নিচের হিসাব আপনার এলাকার।')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'আবেদনের ধাপ' }).getByRole('listitem')).toHaveCount(
    8,
  );
  expect((await scan(page)).violations).toEqual([]);
  expect(await noSideways(page)).toBe(true);

  // a division chosen: the page stays, the address keeps the choice, the budget stays whole
  const area = page.getByRole('group', { name: 'এলাকা' });
  await pickFrom(page, area.getByRole('combobox', { name: /^বিভাগ/ }), 'ঢাকা');
  await expect(page).toHaveURL(new RegExp(`/admin/projects/${iftar}\\?divisionId=[0-9a-f-]{36}`));
  await expect(page.getByText('বাজেট পুরো সেশনের। এলাকা বাছলে এটি বদলায় না।')).toBeVisible();
  await expect(heading(page, 'এলাকা অনুযায়ী')).toBeVisible();
  // the address alone brings the same view back
  await page.reload();
  // a select is a field holding its value on a computer and a button showing it on a phone
  const division = area.getByRole('combobox', { name: /^বিভাগ/ });
  if (isPhone(info)) await expect(division).toContainText('ঢাকা');
  else await expect(division).toHaveValue('ঢাকা');
  await expect(page.getByText('বাজেট পুরো সেশনের। এলাকা বাছলে এটি বদলায় না।')).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});

test('an RPM reads the dashboard of their own area of a session', async ({
  page,
  request,
}, info) => {
  if (isPhone(info)) await page.setViewportSize({ width: 360, height: 780 });
  const iftar = await iftarId(request);
  await signIn(page, RPM);
  await page.goto(`/admin/projects/${iftar}`);
  await expect(page.getByText('নিচের হিসাব আপনার এলাকার।')).toBeVisible();
  // the progress above it is the whole session's, and the budget says it is too
  const progress = page
    .locator('.MuiCard-root')
    .filter({ has: heading(page, 'অগ্রগতি') })
    .first();
  await expect(progress.getByText('পুরো সেশন', { exact: true })).toBeVisible();
  await expect(page.getByText('বাজেট পুরো সেশনের। এলাকা বাছলে এটি বদলায় না।')).toBeVisible();
  for (const name of ['আবেদনের ধাপ', 'সতর্কবার্তা', 'এলাকা অনুযায়ী', 'স্বেচ্ছাসেবক'])
    await expect(heading(page, name)).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});
