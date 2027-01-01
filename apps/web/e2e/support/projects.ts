import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  request as apiRequest,
} from '@playwright/test';
import { apiAs } from './admin';
import { pickFrom } from './select';

// Shared steps of the project specs (projects.spec.ts, assignment.spec.ts) against the demo seed
// (docs/testing/DEMO_ACCOUNTS.md).
export const UCD = 'আন্ডারপ্রিভিলেজড কমিউনিটি ডেভেলপমেন্ট প্রোগ্রাম (UCD)';
export const ERR = 'ইমার্জেন্সি রেসপন্স অ্যান্ড রিহ্যাবিলিটেশন প্রোগ্রাম (ERR)';

/**
 * A project code of this run: six random letters after the E, as a run makes many series and three
 * letters now and then met a code taken earlier in the same run.
 */
export const code = () =>
  `E${Array.from({ length: 6 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')}`;

let keys = 0;
/**
 * A key no other of the run takes: its moment, a count of this worker's keys and a random part
 * (three random letters alone met an earlier key of the same run now and then).
 */
export const uniqueKey = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(keys++).toString(36)}${Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0')}`;

export const section = (page: Page, name: string): Locator => page.getByRole('region', { name });
/** The state badge beside the project's name. */
export const state = (page: Page, badge: string): Locator =>
  page.getByTestId('project-state').getByText(badge, { exact: true });
export const next = (page: Page) => page.getByRole('button', { name: 'পরের ধাপ' });

/** Picks an option of a select inside a part of the page. */
export async function chooseIn(page: Page, scope: Locator, label: string, option: string) {
  // an earlier select is a button named by the value, then the label, then "(আবশ্যক)" for a
  // required field; an asf one (the address) a combobox named by the label
  const trigger = scope
    .getByRole('button', { name: new RegExp(`\\s${label}( \\(আবশ্যক\\))?$`) })
    .or(scope.getByRole('combobox', { name: new RegExp(`^${label}`) }));
  await pickFrom(page, trigger, option);
}

/**
 * A project series made through the API by `loginId` in the program the label names by its code
 * ("… (UCD)"); returns its id.
 */
export async function newSeries(
  page: Page,
  loginId: string,
  projectCode: string,
  name: string,
  program = UCD,
): Promise<string> {
  // the page in front has finished signing in before the caller leaves it: a page left while its
  // sign-in refresh is on the way loses the new token, and the next page finds the session ended
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
  const origin = new URL(page.url()).origin;
  const context = await apiRequest.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
  });
  try {
    const pm = await apiAs(context, loginId);
    const programCode = /\(([A-Z]+)\)$/.exec(program)?.[1];
    const cards = (await (await pm.get('/program-cards')).json()) as {
      data: { id: string; code: string }[];
    };
    const programId = cards.data.find((g) => g.code === programCode)?.id;
    expect(programId, `program ${programCode}`).toBeTruthy();
    const made = await pm.post('/project-series', {
      programId,
      code: projectCode,
      name: { bn: name, en: `${name} EN` },
    });
    expect(made.ok(), await made.text()).toBe(true);
    return ((await made.json()) as { data: { id: string } }).data.id;
  } finally {
    await context.dispose();
  }
}

/**
 * A new project with its first session as a draft: the series through the API, then the
 * wizard's first step on it, whose Next creates the session of this year and opens the
 * components step.
 */
export async function newDraft(
  page: Page,
  projectCode: string,
  name: string,
  program = UCD,
  loginId = 'pm.ucd@example.org',
  workflow = 'বিতরণ (শীতবস্ত্র, ইফতার)',
) {
  const seriesId = await newSeries(page, loginId, projectCode, name, program);
  await page.goto(`/admin/projects/new?seriesId=${seriesId}`);
  // often the first page of a new browser, which loads the whole app; a busy runner needs longer
  await expect(page.getByRole('heading', { level: 1, name: 'নতুন প্রকল্প' })).toBeVisible({
    timeout: 20_000,
  });
  const basics = section(page, 'মৌলিক তথ্য');
  await expect(basics.getByText(projectCode, { exact: true })).toBeVisible();
  await chooseIn(page, basics, 'ওয়ার্কফ্লো', workflow);
  await next(page).click();
  const year = new Date().getFullYear();
  await expect(
    page.getByRole('heading', { level: 2, name: `সেটআপ: ${name} · সেশন ${year}` }),
  ).toBeVisible();
  await expect(page).toHaveURL(/step=components/);
  await expect(state(page, 'খসড়া')).toBeVisible();
}

/** The three rules texts every project needs, and the Local দায়ী's duties with dawah, in both languages. */
export async function writeRules(page: Page, dawah = false) {
  const rules = section(page, 'নিয়মাবলি');
  for (const part of [
    'স্বেচ্ছাসেবকের দায়িত্ব',
    'বাস্তবায়ন প্রক্রিয়া',
    'অনিয়মের ক্ষেত্রে ব্যবস্থা',
    ...(dawah ? ['স্থানীয় দায়ীর দায়িত্ব'] : []),
  ]) {
    await rules
      .getByRole('textbox', { name: new RegExp(`^${part} \\(বাংলা\\)`) })
      .fill(`${part}: পরীক্ষা`);
    await rules
      .getByRole('textbox', { name: new RegExp(`^${part} \\(ইংরেজি\\)`) })
      .fill(`${part}: test`);
  }
}

/** Types a date into the segments of a date field (dd-mm-yyyy). */
export async function typeDate(page: Page, scope: Locator, label: string, ddmmyyyy: string) {
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(ddmmyyyy);
}

/** The Monitoring Team's demo account, who builds the ready forms. */
const MONITORING = 'monitoring@example.org';

/** A question of a form built through the API; `extra` overrides the label, the options or the column. */
export const question = (fieldKey: string, type: string, extra: Record<string, unknown> = {}) => ({
  fieldKey,
  libraryFieldKey: null,
  type,
  label: { bn: 'প্রশ্ন', en: 'Question' },
  required: true,
  standardColumn: null,
  settings: {},
  options: [],
  ...extra,
});
/** An option of a choice question, labelled by its code unless given. */
export const choice = (
  code: string,
  label: { bn: string; en: string } = { bn: code, en: code },
) => ({
  code,
  label,
  dependsOnOptionCode: null,
  allowsOtherText: false,
});
/** One section with the seven identity questions, each marked by its column. */
export const IDENTITY_SECTION = {
  key: 'section_1',
  librarySectionKey: null,
  title: { bn: 'পরিচয়', en: 'Identity' },
  visibility: 'volunteer',
  condition: null,
  fields: [
    question('q_id', 'short_text', { standardColumn: 'nid_or_birth_reg' }),
    question('q_name', 'short_text', { standardColumn: 'name' }),
    question('q_father', 'short_text', { standardColumn: 'father_or_husband_name' }),
    question('q_mobile', 'phone', { standardColumn: 'mobile' }),
    question('q_gender', 'single_select', {
      standardColumn: 'gender_code',
      options: [choice('male'), choice('female')],
    }),
    question('q_address', 'bd_address', {
      standardColumn: 'division_id,district_id,upazila_id,union_id',
    }),
    question('q_village', 'short_text', { standardColumn: 'village' }),
  ],
};

/**
 * A ready application form published by the Monitoring Team through the API, with the given
 * sections and title; returns its id. The browser's origin goes with each write, as the API asks.
 */
export async function publishReadyForm(
  page: Page,
  sections: unknown[] = [IDENTITY_SECTION],
  title = { bn: 'আবেদন', en: 'Application' },
): Promise<string> {
  const origin = new URL(page.url()).origin;
  const context = await apiRequest.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
  });
  try {
    const builder = await apiAs(context, MONITORING);
    const made = await builder.post('/ready-forms', {
      key: uniqueKey('e2e'),
      title,
      kind: 'beneficiary_application',
      source: { kind: 'blank' },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const ready = ((await made.json()) as { data: { id: string; draftVersionId: string } }).data;
    const etag = async () =>
      (await builder.get(`/form-versions/${ready.draftVersionId}`)).headers()['etag'] ?? '';
    const saved = await builder.patch(
      `/form-versions/${ready.draftVersionId}`,
      { sections },
      { 'If-Match': await etag() },
    );
    expect(saved.ok(), await saved.text()).toBe(true);
    const published = await builder.post(
      `/form-versions/${ready.draftVersionId}/publish`,
      undefined,
      { 'If-Match': await etag() },
    );
    expect(published.ok(), await published.text()).toBe(true);
    return ready.id;
  } finally {
    await context.dispose();
  }
}

/**
 * The application form of a project, published: a ready form built and published by the
 * Monitoring Team through the API, then placed on the project by `loginId`, the person signed in
 * on the page; activation needs it. Journeys that are not about forms use this; the form
 * builder's own journey builds and publishes its form on the screen.
 */
export async function placeReadyForm(
  page: Page,
  loginId: string,
  projectId: string,
  sections: unknown[] = [IDENTITY_SECTION],
  key = 'default',
): Promise<string> {
  const readyFormId = await publishReadyForm(page, sections);
  const origin = new URL(page.url()).origin;
  // the API refuses a write without the app's origin, which a browser would send
  const context = await apiRequest.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
  });
  try {
    const placer = await apiAs(context, loginId);
    const placed = await placer.post(`/projects/${projectId}/forms/place`, { readyFormId, key });
    expect(placed.ok(), await placed.text()).toBe(true);
    return ((await placed.json()) as { data: { id: string } }).data.id;
  } finally {
    await context.dispose();
  }
}

/** The project id in the address of a project page. */
export function projectIdOf(page: Page): string {
  const id = /projects\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  expect(id).toBeTruthy();
  return id!;
}

/**
 * A project made active through the wizard from the project list: a group photo, a budget of
 * 100 × 1000 from general donations, a window, a limit of 50, the Dhaka division with its RPM, the rules and
 * the application form published through the API by `loginId`, the person signed in.
 * Returns the project's id.
 */
export async function activeProject(
  page: Page,
  name: string,
  program: string,
  loginId: string,
  sections?: unknown[],
  setup?: SetupOptions,
): Promise<string> {
  await newDraft(page, code(), name, program, loginId, setup?.workflow);
  await placeReadyForm(page, loginId, projectIdOf(page), sections);
  return finishSetup(page, setup);
}

const ddmmyyyy = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`;

/** An application window open today: from a week ago to two months ahead. */
export const windowAroundToday = () => {
  const from = new Date();
  from.setDate(from.getDate() - 7);
  const to = new Date();
  to.setMonth(to.getMonth() + 2);
  return { from: ddmmyyyy(from), to: ddmmyyyy(to) };
};

/** What the rest of the wizard may vary: the application window (ddmmyyyy) and the fund source. */
export interface SetupOptions {
  /** Open today unless given. */
  window?: { from: string; to: string };
  /**
   * General donations unless given; a zakat project needs the zakat totals on its form to start
   * and the approving আলেম's decision before an approval.
   */
  fundSource?: string;
  /** The workflow's name in the wizard, the distribution unless given. */
  workflow?: string;
  /** The photo rule as the settings name it, the group photo alone unless given. */
  photoRule?: string;
  /** A budget per sapling with no limit per volunteer, as tree planting has. */
  perSapling?: boolean;
}

/** The self-reliance workflow's name in the wizard, whose projects hold the dawah classes. */
export const IMPLEMENTATION_EVIDENCE = 'বাস্তবায়ন + এভিডেন্স + ফলো-আপ (স্বাবলম্বী)';

/**
 * The rest of the wizard from its components step, then the activation: a group photo, a budget
 * of 100 × 1000 from one fund source, the window, a limit of 50, the Dhaka division with its RPM
 * and the rules. The project needs its published form already. Returns the project's id.
 */
export async function finishSetup(page: Page, setup: SetupOptions = {}): Promise<string> {
  const window = setup.window ?? windowAroundToday();
  await page.getByRole('button', { name: 'বিতরণ ও ছবি-এর সেটিংস' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByText(setup.photoRule ?? 'শুধু দলের ছবি', { exact: true }).click();
  await drawer.getByRole('button', { name: 'সংরক্ষণ' }).click();
  await expect(drawer).toHaveCount(0);
  await next(page).click();
  const budget = section(page, 'বাজেট ও তহবিলের উৎস');
  await budget
    .getByRole('textbox', { name: setup.perSapling ? /চারাপ্রতি খরচ/ : /প্রতিজনের খরচ/ })
    .fill('1000');
  await budget.getByRole('textbox', { name: /লক্ষ্য/ }).fill('100');
  await chooseIn(page, budget, 'তহবিলের ধরন', setup.fundSource ?? 'সাধারণ দান');
  await next(page).click();
  const dates = section(page, 'আবেদনের সময়সীমা ও সীমা');
  await typeDate(page, dates, 'আবেদন শুরু', window.from);
  await typeDate(page, dates, 'আবেদনের শেষ তারিখ', window.to);
  if (!setup.perSapling) await dates.getByRole('textbox', { name: /আবেদন সীমা/ }).fill('50');
  await next(page).click();
  const areas = section(page, 'এলাকা ও আরপিএম');
  await chooseIn(page, areas, 'বিভাগ', 'ঢাকা');
  const rpm = areas.getByRole('combobox', { name: /আরপিএম/ });
  await rpm.fill('আরপিএম ঢাকা');
  await expect(page.getByRole('option', { name: /^আরপিএম ঢাকা/ }).first()).toBeVisible();
  // chosen with the keyboard: a list that redraws while it loads never stops a key press
  // the first match stands highlighted: Enter picks it
  await rpm.press('Enter');
  await expect(rpm).toHaveValue(/আরপিএম ঢাকা/);
  await next(page).click();
  await expect(section(page, 'স্টাফের অ্যাক্সেস')).toBeVisible();
  await page
    .getByRole('list', { name: 'সেটআপের ধাপ' })
    .getByRole('button', { name: /^নিয়মাবলি/ })
    .click();
  await writeRules(page, setup.workflow === IMPLEMENTATION_EVIDENCE);
  await next(page).click();
  await expect(page.getByText('সক্রিয় করার জন্য দরকারি সব আছে।')).toBeVisible();
  await page.getByRole('button', { name: 'সক্রিয় করুন', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'প্রকল্পটি সক্রিয় করবেন?' })
    .getByRole('button', { name: 'সক্রিয় করুন', exact: true })
    .click();
  await expect(page.getByText('প্রকল্প সক্রিয় হয়েছে।')).toBeVisible();
  const id = /\/admin\/projects\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  if (!id) throw new Error(`no project id in ${page.url()}`);
  return id;
}

/**
 * Sets what a project's application asks about identity and contact, through the API as
 * `loginId` (a PM of the project's program): the choices given are laid over the stored settings
 * of the application form component. A project of the distribution workflow starts with the
 * identity document and the mobile left free and a repeated person or family only told, so a
 * journey that needs either asked, or a repeat held for a reason, says so here.
 */
export async function identityRulesOn(
  request: APIRequestContext,
  loginId: string,
  projectId: string,
  rules: Partial<
    Record<'identity_document' | 'mobile', 'required' | 'optional'> &
      Record<'repeat_person' | 'repeat_family', 'tell' | 'hold'>
  >,
): Promise<void> {
  const pm = await apiAs(request, loginId);
  const list = await pm.get(`/projects/${projectId}/components`);
  expect(list.ok(), await list.text()).toBe(true);
  const { data } = (await list.json()) as {
    data: { componentKey: string; settings?: Record<string, unknown>; etag?: string }[];
  };
  const component = data.find((c) => c.componentKey === 'application_form');
  expect(component, 'the application form component').toBeDefined();
  const saved = await pm.patch(
    `/projects/${projectId}/components/application_form`,
    { settings: { ...(component!.settings ?? {}), ...rules } },
    { 'If-Match': component!.etag ?? '' },
  );
  expect(saved.ok(), await saved.text()).toBe(true);
}

/** A move of the project's lifecycle with its reason, from the summary's actions. */
export async function lifecycleMove(page: Page, button: string) {
  const actions = page.getByRole('region', { name: 'প্রকল্পের কাজ' });
  const more = actions.getByRole('button', { name: 'আরও কাজ' });
  await expect(more).toBeVisible();
  const main = actions.getByRole('button', { name: button, exact: true });
  if (await main.count()) await main.click();
  else {
    await more.click();
    await page.getByRole('menuitem', { name: button, exact: true }).click();
  }
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /^কারণ/ }).fill('পরীক্ষার কারণ');
  await dialog.getByRole('button', { name: button, exact: true }).click();
  return dialog;
}
