import { type APIRequestContext, type Browser, expect, type Page } from '@playwright/test';
import { apiAs, signIn } from './admin';
import { consent, onDesk, savar, volunteerId } from './applications';
import { digits, pick } from './forms';
import { activeProject, choice, code, question } from './projects';

// The tree planting journey: an active tree planting project of this run in the Dhaka division,
// whose applications come through its public link and which one Dhaka volunteer visits and gives
// the saplings to (docs/testing/DEMO_ACCOUNTS.md: volunteer 13, who also holds the demo's own
// tube wells and saplings and whose account no spec changes).
export const PM = 'pm.hum@example.org';
export const RPM = 'rpm.dhaka@example.org';
const HEAD = 'head@example.org';
export const VOLUNTEER = '01700000113';
const HUM = 'হিউম্যানিটেরিয়ান প্রোগ্রাম (HUM)';
/** The workflow's name in the wizard. */
const TREE_PLANTING = 'ওপেন আবেদন + ভিজিট (বৃক্ষরোপণ)';

export const KINDS = {
  educational_institution: 'শিক্ষাপ্রতিষ্ঠান',
  personal_garden: 'ব্যক্তিগত বাগান',
} as const;
export type Kind = keyof typeof KINDS;

const label = (bn: string, en: string) => ({ label: { bn, en } });
/** The application form: the identity questions, then the kind of place and the saplings. */
const SECTIONS = [
  {
    key: 'section_1',
    librarySectionKey: null,
    title: { bn: 'পরিচয়', en: 'Identity' },
    visibility: 'volunteer',
    condition: null,
    fields: [
      question('q_id', 'short_text', {
        standardColumn: 'nid_or_birth_reg',
        ...label('জাতীয় পরিচয়পত্র বা জন্মনিবন্ধন নম্বর', 'NID or birth registration'),
      }),
      question('q_name', 'short_text', {
        standardColumn: 'name',
        ...label('আবেদনকারীর নাম', "Applicant's name"),
      }),
      question('q_father', 'short_text', {
        standardColumn: 'father_or_husband_name',
        ...label('পিতা বা স্বামীর নাম', "Father's or husband's name"),
      }),
      question('q_mobile', 'phone', { standardColumn: 'mobile', ...label('মোবাইল', 'Mobile') }),
      question('q_gender', 'single_select', {
        standardColumn: 'gender_code',
        options: [
          choice('male', { bn: 'পুরুষ', en: 'Male' }),
          choice('female', { bn: 'নারী', en: 'Female' }),
        ],
        ...label('লিঙ্গ', 'Gender'),
      }),
      question('q_address', 'bd_address', {
        standardColumn: 'division_id,district_id,upazila_id,union_id',
        ...label('ঠিকানা', 'Address'),
      }),
      question('q_village', 'short_text', {
        standardColumn: 'village',
        ...label('গ্রাম', 'Village'),
      }),
    ],
  },
  {
    key: 'section_2',
    librarySectionKey: null,
    title: { bn: 'চারা', en: 'Saplings' },
    visibility: 'volunteer',
    condition: null,
    fields: [
      question('application_kind', 'radio', {
        options: [
          choice('educational_institution', { bn: KINDS.educational_institution, en: 'School' }),
          choice('personal_garden', { bn: KINDS.personal_garden, en: 'Garden' }),
        ],
        ...label('আবেদনের ধরন', 'Kind of application'),
      }),
      question('saplings_requested', 'number', {
        settings: { validation: { min: 1, max: 100000 } },
        ...label('কয়টি চারা চান', 'Saplings wanted'),
      }),
    ],
  },
];

/**
 * A tree planting project of this run, active, with its public link on and the volunteer assigned
 * and consenting. Answers the project and the public form's path.
 */
export async function treePlantingProject(browser: Browser, request: APIRequestContext) {
  const projectId = await onDesk(browser, async (desk) => {
    await signIn(desk, PM);
    await desk.goto('/admin/projects');
    return activeProject(desk, `বৃক্ষরোপণ ${code()}`, HUM, PM, SECTIONS, {
      workflow: TREE_PLANTING,
      fundSource: 'সাধারণ দান',
      photoRule: 'আবেদনের ধরন অনুযায়ী',
      perSapling: true,
    });
  });
  const pm = await apiAs(request, PM);
  const forms = await pm.get(`/projects/${projectId}/forms`);
  expect(forms.ok(), await forms.text()).toBe(true);
  const [form] = ((await forms.json()) as { data: { id: string }[] }).data;
  const link = await pm.patch(`/projects/${projectId}/public-link`, {
    enabled: true,
    formId: form!.id,
  });
  expect(link.ok(), await link.text()).toBe(true);
  const url = ((await link.json()) as { data: { url: string } }).data.url;
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect(assigned.status(), await assigned.text()).toBe(201);
  await consent(request, VOLUNTEER, projectId);
  return { projectId, path: new URL(url).pathname };
}

export interface Applicant {
  name: string;
  kind: Kind;
  saplings: number;
}

/** An applicant, signed out, sends the public form on this page. */
export async function sendPublicForm(page: Page, path: string, applicant: Applicant) {
  await page.goto(path);
  const form = page.getByRole('main');
  await form.getByRole('textbox', { name: /জাতীয় পরিচয়পত্র/ }).fill(`2${digits(9)}`);
  await form.getByRole('textbox', { name: /^আবেদনকারীর নাম/ }).fill(applicant.name);
  await form
    .getByRole('textbox', { name: /^পিতা বা স্বামীর নাম/ })
    .fill(`${applicant.name}-এর পিতা`);
  await form.getByRole('textbox', { name: /^মোবাইল/ }).fill(`019${digits(8)}`);
  await pick(page, form, /(^|\s)লিঙ্গ/, 'পুরুষ');
  await pick(page, form, /(^|\s)বিভাগ/, 'ঢাকা');
  await pick(page, form, /(^|\s)জেলা/, 'ঢাকা');
  await pick(page, form, /(^|\s)উপজেলা/, 'সাভার');
  await pick(page, form, /(^|\s)ইউনিয়ন/, 'সাভার');
  await form.getByRole('textbox', { name: /^গ্রাম/ }).fill('উত্তরপাড়া');
  // the parts come one per screen on a phone
  const kind = form.getByRole('radiogroup', { name: /আবেদনের ধরন/ });
  const nextPart = form.getByRole('button', { name: 'পরের অংশ' });
  for (let i = 0; i < 4 && !(await kind.isVisible()); i += 1) await nextPart.click();
  await kind.getByText(KINDS[applicant.kind], { exact: true }).click();
  await form.getByRole('textbox', { name: /কয়টি চারা চান/ }).fill(String(applicant.saplings));
  // the last part shows the answers to check, with the send button
  const send = form.getByRole('button', { name: 'আবেদন জমা দিন' });
  for (let i = 0; i < 4 && !(await send.isVisible()); i += 1) await nextPart.click();
  await send.click();
  await expect(page.getByRole('heading', { name: 'আবেদন জমা হয়েছে' })).toBeVisible();
}

/** The same form sent through the API, as the public page sends it. */
export async function postPublicForm(
  request: APIRequestContext,
  path: string,
  applicant: Applicant,
) {
  const places = await savar(await apiAs(request, RPM));
  const token = path.split('/').pop()!;
  const sent = await request.post(`/api/v1/public/forms/${token}/applications`, {
    data: {
      clientUuid: crypto.randomUUID(),
      answers: [
        { fieldKey: 'q_id', value: { t: 'short_text', v: `2${digits(9)}` } },
        { fieldKey: 'q_name', value: { t: 'short_text', v: applicant.name } },
        { fieldKey: 'q_father', value: { t: 'short_text', v: `${applicant.name}-এর পিতা` } },
        { fieldKey: 'q_mobile', value: { t: 'phone', v: `019${digits(8)}` } },
        { fieldKey: 'q_gender', value: { t: 'single_select', v: 'male' } },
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
        { fieldKey: 'q_village', value: { t: 'short_text', v: 'উত্তরপাড়া' } },
        { fieldKey: 'application_kind', value: { t: 'radio', v: applicant.kind } },
        { fieldKey: 'saplings_requested', value: { t: 'number', v: applicant.saplings } },
      ],
    },
  });
  expect(sent.status(), await sent.text()).toBe(201);
}

/** The Dhaka RPM gives the volunteer the direct decision on the project. */
export async function giveDirectDecision(request: APIRequestContext, projectId: string) {
  const rpm = await apiAs(request, RPM);
  const list = await rpm.get(`/projects/${projectId}/volunteers`);
  expect(list.ok(), await list.text()).toBe(true);
  const head = await apiAs(request, HEAD);
  const id = await volunteerId(head, VOLUNTEER);
  const { data } = (await list.json()) as { data: { volunteerId: string; userId: string }[] };
  const row = data.find((v) => v.volunteerId === id);
  expect(row, 'the volunteer on the project').toBeDefined();
  const granted = await rpm.post(`/projects/${projectId}/grants`, {
    userId: row!.userId,
    permissions: ['site_verification.decide'],
    reason: 'সরেজমিন যাচাইয়েই সিদ্ধান্ত',
  });
  expect(granted.ok(), await granted.text()).toBe(true);
}
