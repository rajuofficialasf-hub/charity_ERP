import { expect, test } from '@playwright/test';
import { noSideways, signIn } from './support/admin';
import { onDesk } from './support/applications';
import { freshPng } from './support/offline';
import { DAEE, EXECUTIVE, RPM, selfRelianceApplication, VOLUNTEER } from './support/self-reliance';

// The first part of a self-reliance application at the office: the zakat assessment against the
// nisab with the system's proposal, a zakat-funded project refusing the approval until the
// Official দায়ী decides, the Project Executive's field visit with its photo on a phone, the
// approval, and the volunteer who brought it reading none of the office's part.

test('the zakat decision and the field visit come before the approval of a zakat-funded application', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the officials work this on a phone');
  test.setTimeout(240_000);
  const { id, name } = await selfRelianceApplication(browser, request);
  const record = `/admin/applications/${id}`;

  // the Project Executive on a phone: the assessment, one checklist item that starts the review,
  // the visit with its photo, and the send for approval
  await signIn(page, EXECUTIVE);
  await page.goto(record);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const zakat = page
    .getByRole('heading', { level: 2, name: 'যাকাতের হিসাব' })
    .locator('xpath=ancestor::section[1]');
  await expect(zakat.getByText('৳ 42,000')).toBeVisible();
  await expect(zakat.getByText('যাকাত পাওয়ার যোগ্য').first()).toBeVisible();
  await expect(zakat.getByText('এখনো সিদ্ধান্ত হয়নি')).toBeVisible();
  // only the আলেম decides
  await expect(zakat.getByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' })).toHaveCount(0);

  const checklist = page.getByRole('radiogroup', { name: 'পরিচয় যাচাই' });
  await checklist.getByRole('radio', { name: 'ঠিক আছে' }).click();
  await expect(checklist.getByRole('radio', { name: 'ঠিক আছে' })).toBeChecked();

  const visits = page
    .getByRole('heading', { level: 2, name: 'সরেজমিন পরিদর্শন' })
    .locator('xpath=ancestor::section[1]');
  await visits.getByRole('button', { name: 'পরিদর্শন লিখুন' }).click();
  const dialog = page.getByRole('dialog', { name: 'সরেজমিন পরিদর্শন লিখুন' });
  await dialog.getByRole('radio', { name: 'অনুমোদনের পরামর্শ' }).click();
  await dialog.getByRole('textbox', { name: /যা দেখলেন/ }).fill('ঘর ভাঙা, আয়ের উৎস নেই');
  await dialog.getByRole('button', { name: 'জমা দিন' }).click();
  await expect(page.getByText('পরিদর্শন লেখা হয়েছে। এবার ছবি যোগ করতে পারেন।')).toBeVisible();
  const photos = page.getByRole('dialog', { name: 'পরিদর্শনের ছবি' });
  await photos
    .getByLabel('গ্যালারি থেকে নিন')
    .setInputFiles({ name: 'ghor.png', mimeType: 'image/png', buffer: freshPng() });
  // stored: waiting for the virus scan, or already cleared
  await expect(
    photos
      .getByRole('listitem')
      .filter({ hasText: 'ghor.png' })
      .getByText(/যাচাই চলছে|তৈরি/),
  ).toBeVisible();
  await photos.getByRole('button', { name: 'বন্ধ করুন' }).last().click();
  await expect(photos).toHaveCount(0);
  // the photo is on the visit (still under the scan, so drawn as waiting)
  await expect(visits.getByText('ছবি নেই')).toHaveCount(0);
  await expect(visits.getByText('অনুমোদনের পরামর্শ')).toBeVisible();
  await expect(visits.getByText('ঘর ভাঙা, আয়ের উৎস নেই')).toBeVisible();
  await expect(page.getByRole('list', { name: 'আবেদনের ধাপ' })).toContainText('সরেজমিন পরিদর্শন');
  expect(await noSideways(page)).toBe(true);
  await page.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }).click();
  await expect(page.getByText('অনুমোদনের জন্য পাঠানো হয়েছে।')).toBeVisible();

  // the Dhaka RPM: no approval of a zakat-funded application before the আলেম's decision
  const approve = async () =>
    onDesk(browser, async (rpm) => {
      await signIn(rpm, RPM);
      await rpm.goto(record);
      await expect(rpm.getByRole('heading', { level: 1, name })).toBeVisible();
      await rpm.getByRole('button', { name: 'অনুমোদন করুন' }).click();
      await rpm
        .getByRole('dialog', { name: 'আবেদন অনুমোদন করুন' })
        .getByRole('button', { name: 'অনুমোদন করুন' })
        .click();
      const outcome = rpm
        .getByText(/শুধু যাকাতের যোগ্য আবেদন অনুমোদন করা যায়|আবেদন অনুমোদিত হয়েছে।/)
        .first();
      await expect(outcome).toBeVisible();
      return outcome.textContent();
    });
  expect(await approve()).toContain('শুধু যাকাতের যোগ্য আবেদন');

  // the Official দায়ী of the area decides, and the application keeps the nisab of today
  await onDesk(browser, async (desk) => {
    await signIn(desk, DAEE);
    await desk.goto(record);
    const card = desk
      .getByRole('heading', { level: 2, name: 'যাকাতের হিসাব' })
      .locator('xpath=ancestor::section[1]');
    await card.getByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' }).click();
    const decide = desk.getByRole('dialog', { name: 'যাকাতের সিদ্ধান্ত' });
    await decide.getByRole('radio', { name: 'যাকাত পাওয়ার যোগ্য', exact: true }).click();
    await decide.getByRole('button', { name: 'সিদ্ধান্ত দিন' }).click();
    await expect(desk.getByText('যাকাতের সিদ্ধান্ত রাখা হয়েছে।')).toBeVisible();
    await expect(card.getByRole('button', { name: 'সিদ্ধান্ত বদলান' })).toBeVisible();
  });

  // now the approval goes through
  expect(await approve()).toContain('আবেদন অনুমোদিত হয়েছে।');

  // the volunteer who brought it reads neither the assessment nor the visit
  await onDesk(browser, async (own) => {
    await signIn(own, VOLUNTEER);
    await own.goto(`/my-applications/${id}`);
    await expect(own.getByText(name).first()).toBeVisible();
    await expect(own.getByRole('heading', { name: 'যাকাতের হিসাব' })).toHaveCount(0);
    await expect(own.getByText('সরেজমিন পরিদর্শন')).toHaveCount(0);
  });
});
