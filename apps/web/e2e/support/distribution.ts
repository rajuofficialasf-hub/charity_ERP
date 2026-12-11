import { randomUUID } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, type Page } from '@playwright/test';
import { apiAs, signIn } from './admin';
import { approvedApplications, consent, onDesk, volunteerId } from './applications';
import { activeProject, code, ERR, IDENTITY_SECTION } from './projects';

// The distribution and money journeys share one volunteer of the Dhaka region, volunteer 15, put
// on a project of their run through the API (docs/testing/DEMO_ACCOUNTS.md).
export const DISTRIBUTION_PM = 'pm.err@example.org';
export const HEAD = 'head@example.org';
export const RPM = 'rpm.dhaka@example.org';
export const VOLUNTEER = '01700000115';
export const VOLUNTEER_NAME = 'স্বেচ্ছাসেবক 15 (নমুনা)';

const ddmmyyyy = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`;

/** An application window open today, so the day of distribution falls inside it. */
const windowAroundToday = () => {
  const from = new Date();
  from.setDate(from.getDate() - 7);
  const to = new Date();
  to.setMonth(to.getMonth() + 2);
  return { from: ddmmyyyy(from), to: ddmmyyyy(to) };
};

/**
 * An active ERR project of this run (group photo, 1000 taka for each of 100 people), the volunteer
 * working on it with one application approved for each of the people named; the names come back
 * with this run's suffix, in the same order, beside the project's title.
 */
export async function distributionProject<const People extends readonly string[]>(
  browser: Browser,
  request: APIRequestContext,
  people: People,
) {
  const title = `বিতরণের যাত্রা ${code()}`;
  const projectId = await onDesk(browser, async (desk) => {
    await signIn(desk, DISTRIBUTION_PM);
    await desk.goto('/admin/projects');
    return activeProject(desk, title, ERR, DISTRIBUTION_PM, [IDENTITY_SECTION], {
      window: windowAroundToday(),
      fundSource: 'সাধারণ দান',
    });
  });
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, VOLUNTEER, projectId);
  const suffix = code();
  const names = people.map((name) => `${name} ${suffix}`) as { [K in keyof People]: string };
  const ids = await approvedApplications(request, projectId, VOLUNTEER, RPM, names);
  return { projectId, title, names, ids };
}

/** The volunteer's row of the office's stock account. */
export const accountOf = (page: Page) =>
  page
    .getByRole('table', { name: 'স্বেচ্ছাসেবকদের মজুদের হিসাব' })
    .getByRole('row')
    .filter({ hasText: VOLUNTEER_NAME });

/** A claim the volunteer sends through the API: vehicle hire 500 and a banner 300, described. */
export async function sentClaim(request: APIRequestContext, projectId: string): Promise<string> {
  const volunteer = await apiAs(request, VOLUNTEER);
  const made = await volunteer.post(`/projects/${projectId}/expense-claims`, {
    items: [
      { categoryCode: 'vehicle_hire', amount: '500', description: 'বাস ভাড়া, রসিদ দেয়নি' },
      { categoryCode: 'banner', amount: '300', description: 'ব্যানার ছাপা, ভাউচার হারিয়েছে' },
    ],
  });
  expect(made.status(), await made.text()).toBe(201);
  const { id } = ((await made.json()) as { data: { id: string } }).data;
  const sent = await volunteer.post(`/expense-claims/${id}/submit`, {});
  expect(sent.status(), await sent.text()).toBe(200);
  return id;
}

/** An official of the office verifies a sent claim at the amounts claimed. */
export async function verifiedAsClaimed(
  request: APIRequestContext,
  official: string,
  claimId: string,
) {
  const api = await apiAs(request, official);
  const read = await api.get(`/expense-claims/${claimId}`);
  expect(read.status(), await read.text()).toBe(200);
  const claim = (await read.json()) as {
    data: { version: string; items: { id: string; amount: string }[] };
  };
  const decided = await api.post(
    `/expense-claims/${claimId}/decision`,
    {
      decision: 'verify',
      items: claim.data.items.map((i) => ({ itemId: i.id, verifiedAmount: i.amount })),
    },
    { 'If-Match': claim.data.version },
  );
  expect(decided.status(), await decided.text()).toBe(200);
}

/** The payment of a verified claim of 800 taka, recorded through the API. */
export async function paidClaim(
  request: APIRequestContext,
  official: string,
  claimId: string,
  payment: { methodCode: string; transactionId?: string },
) {
  const api = await apiAs(request, official);
  const paid = await api.post(
    `/expense-claims/${claimId}/payment`,
    { paidOn: new Date().toISOString().slice(0, 10), amount: '800.00', ...payment },
    { 'Idempotency-Key': randomUUID() },
  );
  expect(paid.status(), await paid.text()).toBe(201);
}
