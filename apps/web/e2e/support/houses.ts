import { type APIRequestContext, type Browser, expect } from '@playwright/test';
import { apiAs, signIn } from './admin';
import { approvedApplications, consent, onDesk, volunteerId } from './applications';
import { activeProject, code, ERR, IDENTITY_SECTION } from './projects';

// The house construction journey: an active construction project of this run in the Dhaka
// division, with the volunteer who brings the applications, another one marked paid and the Dhaka
// দাঈ-স্বেচ্ছাসেবক on it (docs/testing/DEMO_ACCOUNTS.md).
const PM = 'pm.err@example.org';
const HEAD = 'head@example.org';
/** The workflow's name in the wizard. */
const CONSTRUCTION = 'নির্মাণ';
const BRINGER = '01700000115';
export const PAID = '01700000113';
export const DAEE_VOLUNTEER = '01700000117';

/**
 * A construction project of this run with two approved houses, whose people are not given yet.
 * Answers the project, the houses' ids and names, and the names of the two people.
 */
export async function approvedHouses(browser: Browser, request: APIRequestContext) {
  const projectId = await onDesk(browser, async (desk) => {
    await signIn(desk, PM);
    await desk.goto('/admin/projects');
    return activeProject(desk, `ঘর নির্মাণ ${code()}`, ERR, PM, [IDENTITY_SECTION], {
      workflow: CONSTRUCTION,
      fundSource: 'সাধারণ দান',
    });
  });
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [
      { volunteerId: await volunteerId(head, BRINGER) },
      { volunteerId: await volunteerId(head, PAID), isPaid: true },
      {
        volunteerId: await volunteerId(head, DAEE_VOLUNTEER),
        permissionSet: 'application_distribution_dawah',
      },
    ],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  for (const mobile of [BRINGER, PAID, DAEE_VOLUNTEER]) await consent(request, mobile, projectId);
  const names = [`আবদুল ${code()}`, `হাবিবুর ${code()}`] as const;
  const ids = await approvedApplications(request, projectId, BRINGER, HEAD, names, 'male');
  const people = await head.get(
    `/projects/${projectId}/house-worker-candidates?${ids.map((id) => `houseId=${id}`).join('&')}`,
  );
  expect(people.ok(), await people.text()).toBe(true);
  const { data } = (await people.json()) as {
    data: Record<'paidVolunteers' | 'daees', { name: string }[]>;
  };
  return {
    projectId,
    ids,
    names,
    paid: data.paidVolunteers[0]!.name,
    daee: data.daees[0]!.name,
  };
}
