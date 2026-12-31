import { SHEET_COLUMNS } from '@css/shared/qurbani';
import { type APIRequestContext, type Browser, expect } from '@playwright/test';
import { apiAs, signIn } from './admin';
import { consent, onDesk, volunteerId } from './applications';
import { activeProject, code } from './projects';

// The Qurbani journey: an active Qurbani session of this run in the Dhaka division, its prices of a
// cow share and a goat set, and the Dhaka volunteer who holds its animals assigned and consenting
// (docs/testing/DEMO_ACCOUNTS.md: volunteer 13, who also holds the demo's own animals and whose
// account no spec changes).
export const RPM = 'rpm.dhaka@example.org';
export const PM = 'pm.hum@example.org';
const HEAD = 'head@example.org';
export const VOLUNTEER = '01700000113';
/** Another Dhaka volunteer of the session, who is never given its cow (volunteer 15). */
export const OTHER_VOLUNTEER = '01700000115';
const HUM = 'হিউম্যানিটেরিয়ান প্রোগ্রাম (HUM)';
/** The workflow's name in the wizard. */
const QURBANI = 'উপকারভোগী + ডোনার + পশু (কুরবানি)';

/** A Qurbani session of this run, active, priced and with the volunteer at work. */
export async function qurbaniProject(browser: Browser, request: APIRequestContext) {
  const name = `কুরবানি ${code()}`;
  const projectId = await onDesk(browser, async (desk) => {
    await signIn(desk, PM);
    await desk.goto('/admin/projects');
    return activeProject(desk, name, HUM, PM, undefined, {
      workflow: QURBANI,
      fundSource: 'সাধারণ দান',
      photoRule: 'প্রতিজনের একটি ছবি',
    });
  });
  const pm = await apiAs(request, PM);
  const list = await pm.get(`/projects/${projectId}/components`);
  expect(list.ok(), await list.text()).toBe(true);
  const { data } = (await list.json()) as {
    data: { componentKey: string; settings?: Record<string, unknown>; etag?: string }[];
  };
  const donors = data.find((c) => c.componentKey === 'donors_animals');
  expect(donors, 'the donors and animals component').toBeDefined();
  const priced = await pm.patch(
    `/projects/${projectId}/components/donors_animals`,
    { settings: { ...(donors!.settings ?? {}), cow_share_price: '14000', goat_price: '16000' } },
    { 'If-Match': donors!.etag ?? '' },
  );
  expect(priced.ok(), await priced.text()).toBe(true);
  await takesPart(request, projectId, VOLUNTEER);
  return { projectId, name };
}

/** A volunteer assigned to the session by the Head, who accepts its rules. */
export async function takesPart(request: APIRequestContext, projectId: string, mobile: string) {
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, mobile) }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, mobile, projectId);
}

export interface SheetDonor {
  transactionId: string;
  name: string;
  amount: number;
  cowShares: number;
}

/** The website's donor sheet as CSV, with the columns the real sheet carries. */
export function sslSheet(donors: readonly SheetDonor[]): Buffer {
  const headers = SHEET_COLUMNS.ssl_sheet.map((c) => c.header);
  const lines = donors.map((d, i) =>
    [
      d.transactionId,
      d.name,
      `0171${String(1000000 + i).slice(-7)}`,
      `qurbani.e2e${i + 1}@example.org`,
      String(d.amount),
      String(d.cowShares),
      '0',
    ].join(','),
  );
  return Buffer.from([headers.join(','), ...lines].join('\r\n') + '\r\n', 'utf8');
}
