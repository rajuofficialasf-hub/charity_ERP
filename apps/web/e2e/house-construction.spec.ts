import { expect, type Page, test } from '@playwright/test';
import { noSideways, signIn } from './support/admin';
import { onDesk } from './support/applications';
import { approvedHouses, givenHouses, PAID, solveIssues } from './support/houses';
import { dataSetArrives, goOffline, goOnline } from './support/offline';
import { pickFrom } from './support/select';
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

/** The house's row of "আজকের নির্মাণ". */
const houseRow = (page: Page, name: string) =>
  page.getByRole('list', { name: 'আমার ঘর' }).getByRole('listitem').filter({ hasText: name });

/**
 * Marks every picture taken in the page with a colour of its own: the fake camera shows the same
 * frames each time it opens, and the server refuses a second copy of a picture.
 */
const eachPictureItsOwn = (page: Page) =>
  page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      (draw as (...a: unknown[]) => void).apply(this, args);
      if (!(args[0] instanceof HTMLVideoElement)) return;
      const [r, g, b] = crypto.getRandomValues(new Uint8Array(3));
      this.fillStyle = `rgb(${r} ${g} ${b})`;
      this.fillRect(0, 0, this.canvas.width / 3, this.canvas.height / 3);
    };
  });

/** Takes one photo of the work in the app, in the open form of the house. */
async function photograph(page: Page, name: string) {
  await houseRow(page, name).getByRole('button', { name: 'ছবি তুলুন' }).click();
  const camera = page.getByRole('dialog', { name: `কাজের ছবি: ${name}` });
  await expect(camera.getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
  await camera.getByRole('button', { name: 'ছবি তুলুন' }).click();
  await expect(camera).toBeHidden();
  await expect(houseRow(page, name).getByRole('img', { name: 'ছবি 1' })).toBeVisible();
}

/** Writes one update of the house: how its stage goes, with what that asks. */
async function write(page: Page, name: string, outcome: 'চলছে' | 'শেষ' | 'আটকে আছে') {
  const row = houseRow(page, name);
  await row.getByRole('button', { name: 'অগ্রগতি লিখুন' }).click();
  await row.getByRole('radio', { name: outcome }).click();
  if (outcome === 'শেষ') await photograph(page, name);
  if (outcome === 'আটকে আছে') {
    await pickFrom(page, row.getByRole('combobox', { name: /কী ধরনের সমস্যা/ }));
    await row.getByRole('textbox', { name: /কী হয়েছে/ }).fill('ইট এখনো আসেনি');
  }
  await row.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(row.getByRole('radio')).toHaveCount(0);
}

const STAGES = [
  'মালামাল পৌঁছানো',
  'মাটি ভরাট',
  'ভিত্তি',
  'দেয়াল',
  'ছাদ',
  'ঘরসহ চূড়ান্ত ছবি',
] as const;

test('a paid volunteer keeps a house’s progress without network, finishes its stages, and the office completes it', async ({
  page,
  context,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the paid volunteer works on a phone');
  test.setTimeout(300_000);
  await eachPictureItsOwn(page);
  const { projectId, ids, names } = await givenHouses(browser, request);
  const name = names[0];
  await page.setViewportSize({ width: 360, height: 780 });
  const arrives = dataSetArrives(page);
  await signIn(page, PAID);
  await arrives;

  // from the home's card to the houses of the day
  const today = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'আজকের নির্মাণ' }),
  });
  await today.locator(`a[href="/my-projects/${projectId}/construction"]`).click();
  await expect(page.getByRole('heading', { level: 1, name: 'আজকের নির্মাণ' })).toBeVisible();
  const row = houseRow(page, name);
  await expect(row.getByText(`${STAGES[0]}: শুরু হয়নি`)).toBeVisible();
  await expect(houseRow(page, names[1])).toBeVisible();
  await expect(page.getByText('সিঙ্ক হচ্ছে')).toHaveCount(0);

  // a day without network: the work goes on, is stuck, and the stage is done
  await goOffline(context);
  await write(page, name, 'চলছে');
  await expect(page.getByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeVisible();
  await expect(row.getByText(`${STAGES[0]}: চলছে`)).toBeVisible();
  await write(page, name, 'আটকে আছে');
  await expect(row.getByText(`${STAGES[0]}: আটকে আছে`)).toBeVisible();
  await write(page, name, 'শেষ');
  await expect(row.getByText(`${STAGES[1]}: চলছে`)).toBeVisible();
  await expect(row.getByText('1টি ছবি পাঠানো বাকি')).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the network returns: the three go in their order, and the photo after them
  await goOnline(context);
  await expect(row.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 60_000 });
  await expect(row.getByText('1টি ছবি পাঠানো বাকি')).toHaveCount(0, { timeout: 60_000 });

  // a "done" pressed too early is taken back the same day, and the stage goes on
  await write(page, name, 'শেষ');
  await expect(row.getByText(`${STAGES[2]}: চলছে`)).toBeVisible();
  await expect(row.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 60_000 });
  await row.getByRole('button', { name: 'ফিরিয়ে নিন' }).click();
  await page
    .getByRole('alertdialog', { name: 'আপডেটটি ফিরিয়ে নেবেন?' })
    .getByRole('button', { name: 'ফিরিয়ে নিন' })
    .click();
  await expect(page.getByText('আপডেটটি ফিরিয়ে নেওয়া হয়েছে।')).toBeVisible({ timeout: 30_000 });
  await expect(row.getByText(`${STAGES[1]}: চলছে`)).toBeVisible();

  // the rest of the stages, one by one
  for (const next of STAGES.slice(2)) {
    await write(page, name, 'শেষ');
    await expect(row.getByText(`${next}: চলছে`)).toBeVisible();
  }
  await write(page, name, 'শেষ');
  await expect(row.getByText('সব ধাপ শেষ', { exact: true })).toBeVisible();
  await expect(row.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 60_000 });
  await expect(row.getByText(/ছবি পাঠানো বাকি/)).toHaveCount(0, { timeout: 60_000 });

  // the problem told on site is solved, and the office completes the house
  expect(await solveIssues(request, projectId)).toBe(1);
  await onDesk(browser, async (desk) => {
    await signIn(desk, 'rpm.dhaka@example.org');
    await desk.goto(`/admin/applications/${ids[0]}`);
    const progress = card(desk, 'নির্মাণের অগ্রগতি');
    await expect(progress.getByText(STAGES[5]).first()).toBeVisible();
    await progress.getByRole('button', { name: 'ঘর সম্পূর্ণ' }).click();
    await desk
      .getByRole('alertdialog', { name: 'ঘরটি সম্পূর্ণ করবেন?' })
      .getByRole('button', { name: 'ঘর সম্পূর্ণ' })
      .click();
    await expect(desk.getByText('ঘরটি সম্পূর্ণ হয়েছে।')).toBeVisible();
  });
});
