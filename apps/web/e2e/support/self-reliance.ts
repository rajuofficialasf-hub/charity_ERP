import { isoDateInDhaka } from '@css/shared/format';
import { type APIRequestContext, type Browser, expect, type Page } from '@playwright/test';
import { apiAs, signIn } from './admin';
import { act, consent, onDesk, savar, volunteerId } from './applications';
import {
  activeProject,
  code,
  IDENTITY_SECTION,
  question,
  IMPLEMENTATION_EVIDENCE,
  type SetupOptions,
  UCD,
} from './projects';

// The self-reliance journey: a zakat-funded project of this run whose form asks the person's cash
// and debts and computes the zakat totals, with the Dhaka Project Executive and the Official দায়ী
// on its staff and a nisab in force; volunteer 15 works on it (docs/testing/DEMO_ACCOUNTS.md).
export const PM = 'pm.ucd@example.org';
export const HEAD = 'head@example.org';
export const RPM = 'rpm.dhaka@example.org';
export const EXECUTIVE = 'executive@example.org';
export const DAEE = 'daee@example.org';
export const VOLUNTEER = '01700000115';
/** The Dhaka দাঈ-স্বেচ্ছাসেবক, who teaches the family. */
export const DAEE_VOLUNTEER = '01700000117';
/** The nisab the journey measures against when none is in force yet. */
const NISAB = '60000';

const calc = (fieldKey: string, expr: unknown) =>
  question(fieldKey, 'calculation', { required: false, calculation: { expr } });

/** The zakat assessment: cash and debts asked, the totals and the comparison computed. */
const ZAKAT_SECTION = {
  key: 'section_zakat',
  librarySectionKey: null,
  title: { bn: 'যাকাত মূল্যায়ন', en: 'Zakat assessment' },
  visibility: 'volunteer',
  condition: null,
  fields: [
    question('zakat_cash', 'money', { label: { bn: 'নগদ টাকা', en: 'Cash' } }),
    question('zakat_debts', 'money', { label: { bn: 'ঋণ', en: 'Debts' } }),
    calc('zakat_total_assets', { field: 'zakat_cash' }),
    calc('zakat_total_debts', { field: 'zakat_debts' }),
    calc('zakat_net_assets', {
      op: 'sub',
      args: [{ field: 'zakat_total_assets' }, { field: 'zakat_total_debts' }],
    }),
    calc('zakat_status_suggestion', {
      op: 'compare_gte',
      args: [{ field: 'zakat_net_assets' }, { setting: 'nisab_value' }],
    }),
  ],
};

/** The nisab in force today, set by the Department Head when there is none. */
async function nisabInForce(request: APIRequestContext) {
  const head = await apiAs(request, HEAD);
  // today as the server counts it: the date in Dhaka
  const today = isoDateInDhaka(new Date());
  const inForce = async () => (await head.get(`/nisab-versions/in-force?date=${today}`)).ok();
  if (await inForce()) return;
  const added = await head.post('/nisab-versions', { value: NISAB, effectiveFrom: today });
  // a test beside this one may have set it in between
  if (added.status() !== 201) expect(await inForce(), await added.text()).toBe(true);
}

/**
 * The project of this run: active, zakat-funded, the Dhaka division with its RPM, the Executive
 * and the Official দায়ী placed there, and volunteer 15 working on it; one application of a person
 * with 50,000 in cash and 8,000 of debts, sent to the office. Answers the project and the
 * application with the person's name.
 */
export async function selfRelianceApplication(
  browser: Browser,
  request: APIRequestContext,
  setup?: SetupOptions,
) {
  await nisabInForce(request);
  const title = `স্বাবলম্বী ${code()}`;
  const projectId = await onDesk(browser, async (desk) => {
    await signIn(desk, PM);
    await desk.goto('/admin/projects');
    return activeProject(desk, title, UCD, PM, [IDENTITY_SECTION, ZAKAT_SECTION], {
      fundSource: 'যাকাত',
      ...setup,
    });
  });
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  const areas = await head.get(`/projects/${projectId}/areas`);
  const [area] = ((await areas.json()) as { data: { locationId: string }[] }).data;
  for (const [login, roleKey] of [
    [EXECUTIVE, 'project_executive'],
    [DAEE, 'official_daee'],
  ] as const) {
    const users = await head.get(`/users?q=${encodeURIComponent(login)}`);
    const [user] = ((await users.json()) as { data: { id: string }[] }).data;
    const staff = await head.post(`/projects/${projectId}/staff`, {
      userId: user!.id,
      roleKey,
      areaLocationId: area!.locationId,
      canView: true,
      canEdit: true,
    });
    expect(staff.status(), await staff.text()).toBe(201);
  }
  await consent(request, VOLUNTEER, projectId);

  const me = await apiAs(request, VOLUNTEER);
  const places = await savar(head);
  const form = await me.get(`/projects/${projectId}/application-form`);
  expect(form.ok(), await form.text()).toBe(true);
  const { data: version } = (await form.json()) as { data: { id: string } };
  const random = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
  const name = `রাবেয়া ${code()}`;
  const made = await me.post(`/projects/${projectId}/applications`, {
    clientUuid: crypto.randomUUID(),
    projectId,
    formVersionId: version.id,
    answers: [
      { fieldKey: 'q_id', value: { t: 'short_text', v: `3${random(9)}` } },
      { fieldKey: 'q_name', value: { t: 'short_text', v: name } },
      { fieldKey: 'q_father', value: { t: 'short_text', v: 'নমুনা পিতা' } },
      { fieldKey: 'q_mobile', value: { t: 'phone', v: `018${random(8)}` } },
      { fieldKey: 'q_gender', value: { t: 'single_select', v: 'female' } },
      {
        fieldKey: 'q_address',
        value: {
          t: 'bd_address',
          division_id: places.division,
          district_id: places.district,
          upazila_id: places.upazila,
          union_id: places.union,
        },
      },
      { fieldKey: 'q_village', value: { t: 'short_text', v: 'পূর্বপাড়া' } },
      { fieldKey: 'zakat_cash', value: { t: 'money', v: '50000.00' } },
      { fieldKey: 'zakat_debts', value: { t: 'money', v: '8000.00' } },
      { fieldKey: 'zakat_total_assets', value: { t: 'calculation', v: 50000 } },
      { fieldKey: 'zakat_total_debts', value: { t: 'calculation', v: 8000 } },
      { fieldKey: 'zakat_net_assets', value: { t: 'calculation', v: 42000 } },
      { fieldKey: 'zakat_status_suggestion', value: { t: 'calculation', v: false } },
    ],
  });
  expect(made.status(), await made.text()).toBe(201);
  const id = ((await made.json()) as { data: { id: string } }).data.id;
  await act(me, id, 'submit');
  return { projectId, id, name };
}

/** Sets the gender of a volunteer as the office does on the profile. */
export async function setGender(
  request: APIRequestContext,
  mobile: string,
  gender: 'male' | 'female',
) {
  const head = await apiAs(request, HEAD);
  const set = await head.put(`/volunteers/${await volunteerId(head, mobile)}/gender`, { gender });
  expect(set.ok(), await set.text()).toBe(true);
}

/**
 * An approved application of a self-reliance project of this run (the self-reliance workflow,
 * funded by general donation, so no zakat decision waits), with the Dhaka দাঈ-স্বেচ্ছাসেবক on the
 * project with the dawah work and the rules accepted: the Executive sends it for approval and
 * the Dhaka RPM approves it. Answers the application and the person's name.
 */
export async function approvedSelfReliance(browser: Browser, request: APIRequestContext) {
  const made = await selfRelianceApplication(browser, request, {
    workflow: IMPLEMENTATION_EVIDENCE,
    fundSource: 'সাধারণ দান',
  });
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${made.projectId}/volunteers`, {
    volunteers: [
      {
        volunteerId: await volunteerId(head, DAEE_VOLUNTEER),
        permissionSet: 'application_distribution_dawah',
      },
    ],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, DAEE_VOLUNTEER, made.projectId);
  await act(await apiAs(request, EXECUTIVE), made.id, 'send_for_approval');
  await act(await apiAs(request, RPM), made.id, 'approve');
  return made;
}

/**
 * A card of the review page by its title: the innermost section holding that heading, so the
 * lookup never walks the markup up from the heading.
 */
export const card = (page: Page, title: string) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) })
    .last();

/**
 * An approved self-reliance application (as `approvedSelfReliance`) whose family has its female
 * দায়ী and whose beneficiary passed the initial and the final exam today, so the support is due.
 * Answers the application, the person's name and profile.
 */
export async function passedSelfReliance(browser: Browser, request: APIRequestContext) {
  await setGender(request, DAEE_VOLUNTEER, 'female');
  const made = await approvedSelfReliance(browser, request);
  const rpm = await apiAs(request, RPM);
  const candidates = await rpm.get(
    `/projects/${made.projectId}/daee-candidates?applicationId=${made.id}`,
  );
  expect(candidates.ok(), await candidates.text()).toBe(true);
  const teacher = (
    (await candidates.json()) as { data: { userId: string; allowed: boolean }[] }
  ).data.find((c) => c.allowed);
  expect(teacher).toBeDefined();
  const read = await rpm.get(`/applications/${made.id}`);
  const { beneficiaryId } = ((await read.json()) as { data: { beneficiaryId: string } }).data;
  const given = await rpm.put(
    `/applications/${made.id}/daee`,
    { volunteerUserId: teacher!.userId },
    { 'If-Match': read.headers()['etag'] ?? '' },
  );
  expect(given.ok(), await given.text()).toBe(true);
  const daee = await apiAs(request, DAEE);
  for (const type of ['initial', 'final'] as const) {
    const result = await daee.post(`/applications/${made.id}/exam-results`, {
      clientUuid: crypto.randomUUID(),
      type,
      heldOn: isoDateInDhaka(new Date()),
      passed: true,
    });
    expect(result.status(), await result.text()).toBe(201);
  }
  return { ...made, beneficiaryId };
}

/** The PM closes the project in its two steps, as the summary's actions do. */
export async function closeProject(request: APIRequestContext, projectId: string) {
  const pm = await apiAs(request, PM);
  for (const step of ['start-closing', 'close']) {
    const read = await pm.get(`/projects/${projectId}`);
    const moved = await pm.post(
      `/projects/${projectId}/${step}`,
      { reason: 'প্রকল্পের কাজ শেষ' },
      { 'If-Match': read.headers()['etag'] ?? '' },
    );
    expect(moved.ok(), `${step}: ${await moved.text()}`).toBe(true);
  }
}
