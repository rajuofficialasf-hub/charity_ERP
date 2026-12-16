import { expect, test } from '@playwright/test';
import { noSideways, signIn } from './support/admin';
import { approvedHouses } from './support/houses';
import { card } from './support/self-reliance';

// The construction tab of a project that builds houses: the RPM ticks two approved houses, gives
// both their paid volunteer and their Local দায়ী in one go, and reads both names on each house,
// in the list and on the house's own page; on a computer and on a phone of 360 px.

test('an RPM gives two approved houses their paid volunteer and their দায়ী at once', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name === 'iphone', 'the officials work this on Chromium');
  test.setTimeout(240_000);
  const { projectId, ids, names, paid, daee } = await approvedHouses(browser, request);
  if (info.project.name === 'mobile') await page.setViewportSize({ width: 360, height: 780 });

  await signIn(page, 'rpm.dhaka@example.org');
  await page.goto(`/admin/projects/${projectId}`);
  const tabs = page.getByRole('navigation', { name: 'প্রকল্পের অংশ' });
  await expect(tabs.getByRole('link', { name: 'বিতরণ' })).toHaveCount(0);
  await tabs.getByRole('link', { name: 'নির্মাণ' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/projects/${projectId}/construction`));
  const counts = page.getByRole('list', { name: 'কোন ধাপে কতটি ঘর' });
  await expect(counts.getByText('মাটি ভরাট')).toBeVisible();

  for (const name of names) await page.getByRole('checkbox', { name }).click();
  await page.getByRole('button', { name: 'কর্মী ঠিক করুন' }).click();
  const dialog = page.getByRole('dialog', { name: '2টি ঘরের কর্মী ঠিক করুন' });
  await dialog.getByRole('radio', { name: paid }).click();
  await dialog.getByRole('radio', { name: daee }).click();
  await dialog.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(page.getByText('2টি ঘরের কর্মী ঠিক করা হয়েছে।')).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // both names on both houses, as a row of the table or a card of the phone
  for (const name of names) {
    const house = page
      .getByRole(info.project.name === 'mobile' ? 'listitem' : 'row')
      .filter({ hasText: name });
    await expect(house.getByText(paid)).toBeVisible();
    await expect(house.getByText(daee)).toBeVisible();
    await expect(house.getByText('কাজ শুরুর অপেক্ষায়')).toBeVisible();
  }
  expect(await noSideways(page)).toBe(true);

  // the house's own page names both too
  await page.goto(`/admin/applications/${ids[0]}`);
  const people = card(page, 'ঘরের কর্মী');
  await expect(people.getByText(paid)).toBeVisible();
  await expect(people.getByText(daee)).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});
