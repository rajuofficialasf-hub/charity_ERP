import {
  type APIRequestContext,
  type Browser,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import { apiAs, signIn } from './admin';
import { approvedApplications, consent, onDesk, volunteerId } from './applications';
import { activeProject, code, IDENTITY_SECTION } from './projects';

// The safe water journey: an active safe water project of this run in the Dhaka division, whose
// tube wells a Dhaka volunteer brings and holds (docs/testing/DEMO_ACCOUNTS.md: volunteer 13,
// who also holds the demo's own tube wells of SWT and whose account no spec changes).
export const PM = 'pm.hum@example.org';
export const RPM = 'rpm.dhaka@example.org';
const HEAD = 'head@example.org';
export const OWNER = '01700000113';
const HUM = 'হিউম্যানিটেরিয়ান প্রোগ্রাম (HUM)';
/** The workflow's name in the wizard. */
const SAFE_WATER = 'অ্যাডভান্স + নির্মাণ + ভাউচার (নিরাপদ পানি)';

/**
 * A safe water project of this run with two approved tube wells of the volunteer, no advance sent
 * yet. Answers the project, the tube wells' ids, names and application numbers.
 */
export async function approvedTubeWells(browser: Browser, request: APIRequestContext) {
  const projectId = await onDesk(browser, async (desk) => {
    await signIn(desk, PM);
    await desk.goto('/admin/projects');
    return activeProject(desk, `নিরাপদ পানি ${code()}`, HUM, PM, [IDENTITY_SECTION], {
      workflow: SAFE_WATER,
      fundSource: 'সাধারণ দান',
    });
  });
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, OWNER) }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, OWNER, projectId);
  const names = [`রফিক ${code()}`, `জসিম ${code()}`] as const;
  const ids = await approvedApplications(request, projectId, OWNER, RPM, names, 'male');
  const rpm = await apiAs(request, RPM);
  const appNos: string[] = [];
  for (const id of ids) {
    const read = await rpm.get(`/applications/${id}`);
    expect(read.ok(), await read.text()).toBe(true);
    appNos.push(((await read.json()) as { data: { appNo: string } }).data.appNo);
  }
  return { projectId, ids, names, appNos };
}

/** The volunteer marked paid on the project of the held tube well, who brought none of its wells. */
export const PAID = '01700000115';

/**
 * A tube well of the volunteer's, given through the API to another volunteer marked paid on the
 * project, its first advance sent. Answers the project, the tube well and its name.
 */
export async function heldTubeWell(browser: Browser, request: APIRequestContext) {
  const made = await approvedTubeWells(browser, request);
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${made.projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, PAID), isPaid: true }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, PAID, made.projectId);
  const well = made.ids[0]!;
  const people = await head.get(
    `/projects/${made.projectId}/house-worker-candidates?houseId=${well}`,
  );
  expect(people.ok(), await people.text()).toBe(true);
  const { data } = (await people.json()) as {
    data: { paidVolunteers: { userId: string; name: string }[] };
  };
  const paid = data.paidVolunteers[0]!;
  const given = await head.put(
    `/projects/${made.projectId}/house-workers`,
    {
      houses: [
        {
          clientUuid: crypto.randomUUID(),
          applicationId: well,
          ifMatch: (await head.get(`/applications/${well}`)).headers()['etag'] ?? '',
        },
      ],
      paidVolunteerUserId: paid.userId,
    },
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  expect(given.ok(), await given.text()).toBe(true);
  await sendAdvance(request, made.projectId, well, '8000.00');
  return { projectId: made.projectId, well, name: made.names[0] };
}

/** An advance on a tube well, recorded by the Dhaka RPM through the API. */
export async function sendAdvance(
  request: APIRequestContext,
  projectId: string,
  applicationId: string,
  amount: string,
) {
  const rpm = await apiAs(request, RPM);
  const paid = await rpm.post(
    `/projects/${projectId}/payments`,
    {
      type: 'advance',
      applicationId,
      paidOn: new Date().toISOString().slice(0, 10),
      amount,
      methodCode: 'bkash',
      transactionId: `SWA${Date.now()}`,
    },
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  expect(paid.status(), await paid.text()).toBe(201);
}

/** The Dhaka RPM closes a tube well whose work stopped, as not installed. */
export async function notInstalled(request: APIRequestContext, applicationId: string) {
  const rpm = await apiAs(request, RPM);
  const read = await rpm.get(`/applications/${applicationId}`);
  const closed = await rpm.post(
    `/applications/${applicationId}/evidence/not-installed`,
    { reason: 'জমির মালিক কাজ বন্ধ করে দিয়েছেন' },
    { 'If-Match': read.headers()['etag'] ?? '' },
  );
  expect(closed.ok(), await closed.text()).toBe(true);
}

/** Fills and sends the payment dialog that is open with this title. */
export async function pay(page: Page, title: string, amount: string, submit: string) {
  const dialog = page.getByRole('dialog', { name: title });
  await dialog.getByRole('textbox', { name: /টাকার অঙ্ক/ }).fill(amount);
  await dialog.getByRole('combobox', { name: /পদ্ধতি/ }).click();
  await page.getByRole('option', { name: 'বিকাশ' }).click();
  await dialog.getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }).fill(`SW${Date.now()}`);
  await dialog.getByRole('button', { name: submit }).click();
  await expect(dialog).toHaveCount(0);
}

/**
 * Presses an item's button of the review page's evidence card and confirms it; a photo reaches the
 * server a moment after its record, so the page is read again until the button is there.
 */
export async function decide(
  page: Page,
  evidence: Locator,
  item: Locator,
  action: string,
  done: string,
  reason?: string,
) {
  const button = item.getByRole('button', { name: action });
  // a reload while the page still signs in would lose the session, so the page loads first
  await expect(evidence).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    if (!(await button.isVisible())) await page.reload();
    await expect(button).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 90_000 });
  await button.click();
  const confirm = page.getByRole('alertdialog');
  if (reason) await confirm.getByRole('textbox', { name: /কী ঠিক করতে হবে/ }).fill(reason);
  await confirm.getByRole('button', { name: action }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText(done, { exact: true })).toBeVisible();
}
