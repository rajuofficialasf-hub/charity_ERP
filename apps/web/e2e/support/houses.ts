import {
  type APIRequestContext,
  type Browser,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import { apiAs, signIn } from './admin';
import { approvedApplications, consent, onDesk, volunteerId } from './applications';
import { activeProject, code, ERR, IDENTITY_SECTION } from './projects';

// The house construction journey: an active construction project of this run in the Dhaka
// division, with the volunteer who brings the applications, another one marked paid and the Dhaka
// দাঈ-স্বেচ্ছাসেবক on it (docs/testing/DEMO_ACCOUNTS.md).
const PM = 'pm.err@example.org';
const HEAD = 'head@example.org';
/** The workflow's name in the wizard. */
const CONSTRUCTION = 'নির্মাণ (ঘর নির্মাণ)';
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
    data: Record<'paidVolunteers' | 'daees', { userId: string; name: string }[]>;
  };
  return {
    projectId,
    ids,
    names,
    paid: data.paidVolunteers[0]!.name,
    daee: data.daees[0]!.name,
    /** The two people's accounts, for the houses given through the API. */
    userIds: { paid: data.paidVolunteers[0]!.userId, daee: data.daees[0]!.userId },
  };
}

/** The same two houses, already given their paid volunteer and their দায়ী. */
export async function givenHouses(browser: Browser, request: APIRequestContext) {
  const made = await approvedHouses(browser, request);
  const head = await apiAs(request, HEAD);
  const houses = [];
  for (const id of made.ids)
    houses.push({
      clientUuid: crypto.randomUUID(),
      applicationId: id,
      ifMatch: (await head.get(`/applications/${id}`)).headers()['etag'] ?? '',
    });
  const given = await head.put(
    `/projects/${made.projectId}/house-workers`,
    { houses, paidVolunteerUserId: made.userIds.paid, daeeUserId: made.userIds.daee },
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  expect(given.ok(), await given.text()).toBe(true);
  return made;
}

/**
 * Marks every picture taken in the page with a colour of its own: the fake camera shows the same
 * frames each time it opens, and the server refuses a second copy of a picture.
 */
export const eachPictureItsOwn = (page: Page) =>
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

/** Takes one photo in the app, in the open form of a house, a tube well or a problem. */
export async function photograph(page: Page, form: Locator, title: string) {
  await form.getByRole('button', { name: 'ছবি তুলুন' }).click();
  const camera = page.getByRole('dialog', { name: title });
  await expect(camera.getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
  await camera.getByRole('button', { name: 'ছবি তুলুন' }).click();
  await expect(camera).toBeHidden();
  await expect(form.getByRole('img', { name: 'ছবি 1' })).toBeVisible();
}

/** The region's official solves every open issue of the project. */
export async function solveIssues(request: APIRequestContext, projectId: string): Promise<number> {
  const rpm = await apiAs(request, 'rpm.dhaka@example.org');
  const read = await rpm.get(`/projects/${projectId}/issues?status=open`);
  expect(read.ok(), await read.text()).toBe(true);
  const { data } = (await read.json()) as { data: { id: string }[] };
  for (const { id } of data) {
    const one = await rpm.get(`/issues/${id}`);
    const { version } = ((await one.json()) as { data: { version: string } }).data;
    const solved = await rpm.post(
      `/issues/${id}/resolve`,
      { resolution: 'মালামাল পৌঁছে গেছে' },
      { 'If-Match': version },
    );
    expect(solved.ok(), await solved.text()).toBe(true);
  }
  return data.length;
}
