import { expect, type Page, test } from '@playwright/test';
import { apiAs, noSideways, select, signIn } from './support/admin';
import { act, onDesk, openRecord } from './support/applications';
import { eachPictureItsOwn, photograph } from './support/houses';
import { dataSetArrives, goOffline, goOnline } from './support/offline';
import { code } from './support/projects';
import { pickFrom } from './support/select';
import {
  giveDirectDecision,
  postPublicForm,
  RPM,
  sendPublicForm,
  treePlantingProject,
  VOLUNTEER,
} from './support/tree-planting';

// Tree planting from the public link to the saplings given: an institution applies through the
// public form on a phone; the RPM verifies the entry and gives it to a volunteer of the project,
// who visits the place without network, takes its photo and recommends 30 saplings; the RPM
// approves 30 on the review page, sends the volunteer 30 saplings, and the volunteer confirms them
// and gives all 30 with the group photo, which completes the application and books the saplings'
// cost. Then the volunteer, given the direct decision, approves a private garden with the visit
// alone. One project of this run with volunteer 13 assigned through the API
// (docs/testing/DEMO_ACCOUNTS.md).

/**
 * The link that opens an application's visit, among the cards of the visit list. Every card's link
 * reads the same, so the one of this application is told by the address it opens.
 */
const visitLink = (page: Page, applicationId: string) =>
  page
    .getByRole('main')
    .getByRole('link')
    .and(page.locator(`[href$="/visits/${applicationId}"]`));

/** A row of a list, by the name it shows. */
const rowOf = (list: ReturnType<Page['getByRole']>, name: string) =>
  list.getByRole('listitem').filter({ hasText: name });

/** The application's state and stage as the office reads them. */
async function stateOf(request: Parameters<typeof apiAs>[0], id: string) {
  const rpm = await apiAs(request, RPM);
  const read = await rpm.get(`/applications/${id}`);
  expect(read.ok(), await read.text()).toBe(true);
  return ((await read.json()) as { data: { status: string; visits?: unknown[] } }).data;
}

/** Records the visit on the open visit page: a recommendation to approve with its saplings. */
async function recordVisit(page: Page, name: string, saplings: string) {
  const main = page.getByRole('main');
  await main
    .getByRole('radiogroup', { name: /আপনার সুপারিশ/ })
    .getByText('অনুমোদনের পরামর্শ', { exact: true })
    .click();
  await main.getByRole('textbox', { name: /কতটি চারা দেওয়া উচিত/ }).fill(saplings);
  await main
    .getByRole('textbox', { name: /যা দেখলেন/ })
    .fill('মাঠের পাশে জায়গা আছে, দারোয়ান দেখবেন');
  await photograph(page, main, `${name}: যাচাইয়ের ছবি`);
}

test('a tree planting application from its public link to the saplings given, and a visit that decides', async ({
  page,
  context,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the volunteer works on a phone');
  test.setTimeout(600_000);
  await eachPictureItsOwn(page);
  const { projectId, path } = await treePlantingProject(browser, request);
  const school = `উচ্চ বিদ্যালয় ${code()}`;
  const garden = `বাগান ${code()}`;

  // the institution applies through the public link, signed out, on a phone
  await page.setViewportSize({ width: 360, height: 780 });
  await sendPublicForm(page, path, { name: school, kind: 'educational_institution', saplings: 40 });
  expect(await noSideways(page)).toBe(true);

  // the RPM verifies the entry, then gives the application to the project's volunteer
  const schoolId = await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/applications`);
    await desk.getByRole('radio', { name: 'যাচাইয়ের অপেক্ষায়' }).click();
    await openRecord(desk, school);
    const id = desk.url().split('/').pop()!;
    await desk.getByRole('button', { name: 'যাচাই করুন' }).click();
    const verify = desk.getByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    await verify.getByRole('button', { name: 'তৈরি করুন' }).click();
    await expect(verify).toBeHidden();

    await desk.goto(`/admin/projects/${projectId}/applications`);
    await desk.getByRole('checkbox', { name: new RegExp(school) }).check({ force: true });
    await desk.getByRole('button', { name: 'স্বেচ্ছাসেবককে দিন' }).click();
    const give = desk.getByRole('dialog', { name: '1টি আবেদন স্বেচ্ছাসেবককে দিন' });
    await pickFrom(desk, select(desk, 'স্বেচ্ছাসেবক'));
    await give.getByRole('button', { name: 'দিন', exact: true }).click();
    await expect(desk.getByText('1টি আবেদন স্বেচ্ছাসেবককে দেওয়া হয়েছে।')).toBeVisible();
    return id;
  });

  // the volunteer visits the place without network and recommends 30 saplings
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/visits`);
  await expect(page.getByRole('heading', { level: 1, name: 'সরেজমিন যাচাই' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: school })).toBeVisible();
  await expect(page.getByText('চাওয়া হয়েছে 40টি চারা')).toBeVisible();
  await goOffline(context);
  await visitLink(page, schoolId).click();
  await expect(
    page.getByText('নেটওয়ার্ক নেই। যাচাই এই ফোনে রাখা হবে, নেটওয়ার্ক পেলে পাঠানো হবে।'),
  ).toBeVisible();
  await recordVisit(page, school, '30');
  await page.getByRole('button', { name: 'সুপারিশ পাঠান' }).click();
  await expect(page.getByText('এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।')).toBeVisible();
  expect(await noSideways(page)).toBe(true);
  await goOnline(context);
  await expect
    .poll(async () => (await stateOf(request, schoolId)).visits?.length ?? 0, { timeout: 90_000 })
    .toBe(1);

  // the RPM approves the saplings the visit recommended and sends them to the volunteer
  const rpm = await apiAs(request, RPM);
  await act(rpm, schoolId, 'review');
  await act(rpm, schoolId, 'send_for_approval');
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${schoolId}`);
    await desk.getByRole('button', { name: 'অনুমোদন করুন' }).first().click();
    const dialog = desk.getByRole('dialog');
    await expect(dialog.getByText('সরেজমিন পরিদর্শনের সুপারিশ 30টি চারা।')).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: /অনুমোদিত চারা/ })).toHaveValue('30');
    await dialog.getByRole('button', { name: 'অনুমোদন করুন' }).click();
    await expect(desk.getByText('আবেদন অনুমোদিত হয়েছে।')).toBeVisible();

    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const send = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await pickFrom(desk, select(desk, 'স্বেচ্ছাসেবক'));
    await send.getByRole('textbox', { name: /চারার সংখ্যা/ }).fill('30');
    const office = send.getByRole('textbox', { name: /কুরিয়ার অফিস/ });
    if (!(await office.inputValue())) await office.fill('সুন্দরবন কুরিয়ার, সাভার');
    const address = send.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ });
    if (!(await address.inputValue())) await address.fill('বাজার রোড, সাভার');
    await send.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(/-কে 30টি চারা পাঠানো হয়েছে।/)).toBeVisible();
  });

  // the volunteer confirms the 30 and gives them all with the group photo
  await page.goto(`/my-projects/${projectId}/receive`);
  await expect(page.getByRole('heading', { level: 1, name: 'চারা রিসিভ' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /কয়টি চারা পেয়েছেন/ })).toHaveValue('30');
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();

  const pull = page.waitForResponse((r) => r.url().includes('/api/v1/sync/snapshot'));
  await page.goto(`/my-projects/${projectId}/distribution`);
  await pull;
  await expect(page.getByText('সিঙ্ক হচ্ছে')).toHaveCount(0);
  const waiting = page.getByRole('list', { name: 'চারার অপেক্ষায়' });
  const row = rowOf(waiting, school);
  await expect(row.getByText(/30টি চারা বাকি/)).toBeVisible();
  await row.getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }).click();
  const camera = page.getByRole('dialog', { name: `গ্রুপ ছবি: ${school}` });
  const shutter = camera.getByRole('button', { name: 'ছবি তুলুন' });
  await expect(shutter).toBeEnabled();
  await shutter.click();
  await expect(camera).toBeHidden();
  await expect(row.getByRole('textbox', { name: /কতটি চারা দেওয়া হলো/ })).toHaveValue('30');
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(page.getByText('সংরক্ষণ হয়েছে। অফিসে পাঠানো হচ্ছে।')).toBeVisible();
  const kept = page.getByRole('list', { name: 'এই ফোনে সংরক্ষিত' });
  await expect(kept.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 30_000 });
  await expect(waiting.getByText(school)).toHaveCount(0);
  expect(await noSideways(page)).toBe(true);

  // the photo completes the application, and the saplings' cost reaches the account
  await expect
    .poll(async () => (await stateOf(request, schoolId)).status, { timeout: 90_000 })
    .toBe('completed');
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/accounts`);
    const buckets = desk.getByRole('table', { name: 'খাতের হিসাব' });
    await expect(buckets.getByRole('row', { name: /বিতরণে খরচ/ })).toContainText('৳ 30,000');
  });

  // a private garden: the volunteer, now given the direct decision, approves it with the visit
  await postPublicForm(request, path, { name: garden, kind: 'personal_garden', saplings: 20 });
  const gardenId = await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/applications`);
    await desk.getByRole('radio', { name: 'যাচাইয়ের অপেক্ষায়' }).click();
    await openRecord(desk, garden);
    const id = desk.url().split('/').pop()!;
    await desk.getByRole('button', { name: 'যাচাই করুন' }).click();
    const verify = desk.getByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    await verify.getByRole('button', { name: 'তৈরি করুন' }).click();
    await expect(verify).toBeHidden();
    return id;
  });
  const read = await rpm.get(`/applications/${gardenId}`);
  const given = await rpm.put(
    `/projects/${projectId}/application-volunteers`,
    {
      volunteerUserId: await volunteerOf(request, projectId),
      applications: [
        {
          clientUuid: crypto.randomUUID(),
          applicationId: gardenId,
          ifMatch: read.headers()['etag'] ?? '',
        },
      ],
    },
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  expect(given.ok(), await given.text()).toBe(true);
  await giveDirectDecision(request, projectId);

  const visits = page.waitForResponse((r) => r.url().includes('/api/v1/sync/snapshot'));
  await page.goto(`/my-projects/${projectId}/visits`);
  await visits;
  await visitLink(page, gardenId).click();
  await expect(
    page.getByText('সরাসরি সিদ্ধান্তের অনুমতি আপনার আছে', { exact: false }),
  ).toBeVisible();
  await recordVisit(page, garden, '20');
  await page.getByRole('button', { name: 'অনুমোদন করুন' }).click();
  // with network the visit goes to the office at once
  await expect(page.getByText('পাঠানো হয়েছে', { exact: true })).toBeVisible({ timeout: 30_000 });
  // the decision applies once the visit's photo is on the server
  await expect
    .poll(async () => (await stateOf(request, gardenId)).status, { timeout: 90_000 })
    .toBe('implementation');
});

/** The user id of the project's one volunteer, to whom the office gives applications. */
async function volunteerOf(request: Parameters<typeof apiAs>[0], projectId: string) {
  const rpm = await apiAs(request, RPM);
  const list = await rpm.get(`/projects/${projectId}/volunteers`);
  expect(list.ok(), await list.text()).toBe(true);
  const [only] = ((await list.json()) as { data: { userId: string }[] }).data;
  return only!.userId;
}
