import { expect, type Page, test, type TestInfo } from '@playwright/test';
import { filterBy, openTab, rows as listRows, scan, select, signIn } from './support/admin';

// The beneficiary tab and the 360° profile shell (docs/ui/SCREENS.md, the beneficiary
// tab and the beneficiary profile) against the API on its E2E database with the demo seed
// (docs/testing/DEMO_ACCOUNTS.md: 25 beneficiaries in Dhaka district, 25 in Dinajpur). Mobile and
// desktop share the database, so each signs in with its own account.
const OFFICIAL = { desktop: 'head@example.org', mobile: 'monitoring@example.org' } as const;
const official = (info: TestInfo) =>
  OFFICIAL[info.project.name === 'mobile' ? 'mobile' : 'desktop'];

const TAB = 'উপকারভোগী';
const rows = (page: Page) => listRows(page, TAB);

// the parts of the profile and the sections each holds
const PARTS: [string, string[]][] = [
  ['তথ্য', ['মূল তথ্য', 'ঠিকানা']],
  ['সাহায্য', ['বছরভিত্তিক প্রজেক্ট', 'আবেদনের ইতিহাস', 'বিতরণ ও বাস্তবায়ন', 'দাওয়াহ', 'ফলো-আপ']],
  ['ইতিহাস', ['কার্যক্রমের ইতিহাস']],
];

test.describe('the beneficiary tab', () => {
  test('an official filters by district and opens the 360° profile with its sections', async ({
    page,
  }, info) => {
    await signIn(page, official(info));
    await openTab(page, TAB);
    const counts = page.getByRole('group', { name: 'উপকারভোগীর হিসাব' });
    await expect(counts.getByText('মোট উপকারভোগী')).toBeVisible();
    await expect(counts.getByText('পুরুষ')).toBeVisible();
    await expect(counts.getByText('মহিলা')).toBeVisible();
    await expect(counts.getByText('ব্লক লিস্ট')).toBeVisible();

    await filterBy(page, info, [
      ['বিভাগ', 'রংপুর'],
      ['জেলা', 'দিনাজপুর'],
    ]);
    await expect(page).toHaveURL(/districtId=/);
    await expect(rows(page).getByText('দিনাজপুর').first()).toBeVisible();
    await expect(rows(page).getByText('ঢাকা')).toHaveCount(0);

    const first = rows(page).getByRole('link').first();
    const name = ((await first.textContent()) ?? '').trim();
    await first.click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    // it opens on the summary, and each part is kept in the address
    await expect(page.getByRole('tab', { name: 'সারাংশ' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByText('এখন যা জানা দরকার', { exact: true })).toBeVisible();
    for (const [part, sections] of PARTS) {
      await page.getByRole('tab', { name: part, exact: true }).click();
      for (const section of sections)
        await expect(page.getByRole('heading', { level: 2, name: section })).toBeVisible();
    }
    await expect(page).toHaveURL(/tab=history/);
    await page.getByRole('tab', { name: 'সারাংশ' }).click();
    await expect(page).not.toHaveURL(/tab=/);

    await page.setViewportSize({ width: 360, height: 780 });
    // measured once the phone layout has replaced the table
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    expect((await scan(page)).violations).toEqual([]);
  });

  test('the person helped by the closed session of 2025 shows the times helped on the profile', async ({
    page,
  }, info) => {
    await signIn(page, official(info));
    await openTab(page, TAB);
    // the demo seed's person helped once (docs/testing/DEMO_ACCOUNTS.md), found by the NID
    await page.getByRole('searchbox').fill('1000001054');
    await expect(rows(page).getByRole('link')).toHaveCount(1);
    await rows(page).getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // the figure under the head, and the whole of it in its part
    await expect(page.getByRole('term').filter({ hasText: 'মোট সাহায্য' })).toBeVisible();
    await expect(page.getByRole('definition').filter({ hasText: /^1 বার$/ })).toBeVisible();
    await page.getByRole('tab', { name: 'সাহায্য', exact: true }).click();
    await expect(page.getByText('মোট 1 বার সাহায্য পেয়েছেন')).toBeVisible();
  });

  test('an Executive meets the applicants of the own district in the own project, and nobody else', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'one account, one project');
    // the demo seed (docs/testing/DEMO_ACCOUNTS.md): the Executive holds the Dhaka district of the
    // project at work; beneficiary 11 applied to it there, beneficiary 36 in Dinajpur, and
    // beneficiary 1 lives in the district without an application in the project
    await signIn(page, 'executive@example.org');
    await openTab(page, TAB);
    await expect(rows(page).getByText('ঢাকা').first()).toBeVisible();
    await expect(rows(page).getByText('দিনাজপুর')).toHaveCount(0);
    const box = page.getByRole('searchbox');
    await box.fill('1000001010');
    await expect(rows(page).getByRole('link')).toHaveCount(1);
    for (const nid of ['1000001035', '1000001000']) {
      await box.fill(nid);
      await expect(page.getByText(/পাওয়া যায়নি/)).toBeVisible();
      await expect(rows(page).getByRole('link')).toHaveCount(0);
    }
  });

  test('the Media Team gets the limited view: no mobile, no family, no follow-ups', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'one account, one project');
    await signIn(page, 'media@example.org');
    await openTab(page, TAB);
    // no type, blocklist or union filter, and no blocked count (the Procurement Team's view is
    // proved by the API tests in apps/api/test/integration/beneficiary-tab.test.ts)
    await expect(page.getByRole('group', { name: 'উপকারভোগীর হিসাব' })).toBeVisible();
    await page.getByRole('button', { name: /^ফিল্টার/, expanded: false }).click();
    await expect(select(page, 'উপজেলা')).toBeVisible();
    for (const label of ['ধরন', 'ব্লকলিস্ট', 'ইউনিয়ন'])
      await expect(select(page, label)).toHaveCount(0);
    // the blocklist and the gender counts are details this team does not see
    const masked = page.getByRole('group', { name: 'উপকারভোগীর হিসাব' });
    for (const label of ['ব্লক লিস্ট', 'পুরুষ', 'মহিলা'])
      await expect(masked.getByText(label)).toHaveCount(0);
    await expect(rows(page).getByText(/^017000010\d\d$/)).toHaveCount(0);

    await rows(page).getByRole('link').first().click();
    await expect(page.getByText('এখন যা জানা দরকার', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'সাম্প্রতিক আবেদন' })).toHaveCount(0);
    await expect(page.getByText(/^017000010\d\d$/)).toHaveCount(0);
    await page.getByRole('tab', { name: 'তথ্য', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'মূল তথ্য' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'পরিবার' })).toHaveCount(0);
    await expect(page.getByText(/^017000010\d\d$/)).toHaveCount(0);
    await page.getByRole('tab', { name: 'সাহায্য', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'বিতরণ ও বাস্তবায়ন' })).toBeVisible();
    for (const section of ['আবেদনের ইতিহাস', 'দাওয়াহ', 'ফলো-আপ'])
      await expect(page.getByRole('heading', { level: 2, name: section })).toHaveCount(0);
  });
});

// The lookup cases of the demo seed (docs/testing/DEMO_ACCOUNTS.md): beneficiary 11 of Dhaka is
// found, beneficiary 3 is blocked, and an unused NID finds nothing; all inside the 2026 session of
// project WNT, which the Dhaka RPM works on. Beneficiary 11 applied to the RPM's project at work, so the RPM also
// finds the profile in the tab; a person who never applied to an own project is filled in by the
// lookup and not listed there. Nothing here changes data, so both projects share the account.
const FOUND_NID = '1000001010';
const BLOCKED_NID = '1000001002';
const UNKNOWN_NID = '1000099999';

test.describe('the lookup by NID or birth registration', () => {
  test('the RPM sees the auto-fill with the identity locked, each other answer, and finds the profile by its BEN number', async ({
    page,
  }) => {
    await signIn(page, 'rpm.dhaka@example.org');
    await openTab(page, TAB);
    await page.getByRole('button', { name: 'NID / জন্মনিবন্ধন দিয়ে খুঁজুন' }).click();
    const dialog = page.getByRole('dialog', { name: 'NID বা জন্মনিবন্ধন দিয়ে খুঁজুন' });
    await expect(dialog).toBeVisible();
    await select(page, 'প্রকল্প').click();
    await page
      .getByRole('listbox')
      // the session of this year: the RPM also holds the closed session of 2025
      .getByRole('option', { name: /2026 \(WNT\)$/ })
      .click();

    const number = dialog.getByRole('textbox', { name: /^NID নম্বর/ }).first();
    const lookUp = async (nid: string) => {
      await number.fill(nid);
      await dialog.getByRole('button', { name: 'খুঁজুন' }).click();
    };

    await lookUp(FOUND_NID);
    // the lock marker is read out with the field's description: "লক করা"
    const name = dialog.getByRole('textbox', { name: 'নাম', exact: true });
    await expect(name).toHaveValue(/\S/);
    await expect(name).not.toBeEditable();
    await expect(name).toHaveAccessibleDescription(/লক করা/);
    const father = dialog.getByRole('textbox', { name: 'পিতা/স্বামীর নাম', exact: true });
    await expect(father).not.toBeEditable();
    await expect(father).toHaveAccessibleDescription(/লক করা/);
    await expect(dialog.getByRole('textbox', { name: 'মোবাইল', exact: true })).toBeEditable();
    const found = dialog.getByText(/^প্রোফাইল পাওয়া গেছে: BEN-\d{7}$/);
    await expect(found).toBeVisible();
    const benNo = /BEN-\d{7}/.exec((await found.textContent()) ?? '')![0];
    expect((await scan(page)).violations).toEqual([]);

    await lookUp(UNKNOWN_NID);
    await expect(dialog.getByText('এই নম্বরে কোনো প্রোফাইল নেই')).toBeVisible();
    await lookUp(BLOCKED_NID);
    await expect(dialog.getByText('এই ব্যক্তি ব্লক করা আছেন')).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'নাম', exact: true })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'বন্ধ করুন' }).first().click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('searchbox').fill(benNo);
    // the search waits for typing to pause, so the list narrows to the one person a moment later
    await expect(rows(page).getByRole('link')).toHaveCount(1);
    await expect(rows(page).getByText(benNo, { exact: true })).toBeVisible();
    await rows(page).getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // under its label: in the card's band on a computer, in the summary's contact card on a phone,
    // where the head's line names it too
    await expect(
      page
        .getByRole('listitem')
        .filter({ hasText: 'BEN নম্বর' })
        .getByText(benNo, { exact: true })
        .last(),
    ).toBeVisible();
  });
});
