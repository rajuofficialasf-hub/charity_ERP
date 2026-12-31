import {
  type APIRequestContext,
  type Browser,
  devices,
  expect,
  type Page,
  test,
} from '@playwright/test';
import {
  openProjectsTab,
  apiAs,
  isPhone,
  PASSWORD,
  scan,
  signIn,
  switchLanguage,
} from './support/admin';
import { DEMO_FINISHED, demoReadyForm } from './support/demo-form';
import { settled } from './support/forms';
import { activeProject, code, ERR } from './support/projects';
import { sslSheet } from './support/qurbani';
import {
  DAEE,
  EXECUTIVE,
  passedSelfReliance,
  VOLUNTEER as FAMILY_VOLUNTEER,
} from './support/self-reliance';

// axe on every built Phase 1 and Phase 2 screen in Bengali and in English, on the phone and the
// desktop project (docs/MASTER_PROMPT.md, the accessibility line of the non-functional
// requirements; the gate's accessibility check of docs/testing/TEST_STRATEGY.md, "Accessibility").
// The screens are those of docs/ui/SCREENS.md with a Phase 1 or Phase 2 task; the application
// review, the own application and the media work pages are checked by their journeys
// (applications.spec.ts, application-rules.spec.ts, media.spec.ts). A role sweeps only the pages it
// may open: the sweep never asserts on a forbidden page. The project pages use a project of this
// run's own, made through the setup wizard by the ERR Program Manager, with volunteer 3 assigned
// and consenting through the API, so no other spec decides whether a record page exists; the
// volunteer and the beneficiary come from the demo seed. The sign-in goes through the API with the
// language already chosen on the device, because the login form would otherwise write the language
// onto the shared account and change what the other specs see (docs/testing/DEMO_ACCOUNTS.md). The
// sign-in, registration and home pages, the account pages, the inbox, the volunteer's projects and
// applications, the public application page, the sync centre, My exports, the report of a problem
// with the own reports, and the Media Team's home are swept in dark mode too. The safe water pages,
// the tube wells on the volunteer's phone and in the office, use the demo safe water session; the
// house construction pages the demo house construction session, and the self-reliance pages a
// session of this run whose family passed its exams (support/self-reliance.ts). A dialog a Phase 4
// page opens is checked open, once its fade-in has settled, and closed without a change.
const LANGUAGES = ['bn', 'en'] as const;
type Lang = (typeof LANGUAGES)[number];
const PM = 'pm.err@example.org';
const HEAD = 'head@example.org';
const VOLUNTEER = '01700000103';
/** The demo volunteer who holds the tube wells of the demo safe water session. */
const WELL_HOLDER = '01700000113';

/** Signs in through the API in the page's own context, with `lang` as the device language. */
async function signInAs(page: Page, loginId: string, lang: Lang): Promise<void> {
  const origin = new URL(page.url() === 'about:blank' ? 'http://127.0.0.1:3100/' : page.url())
    .origin;
  await page.context().addCookies([{ name: 'css_locale', value: lang, url: origin }]);
  const login = await page.request.post('/api/v1/auth/login', {
    data: {
      loginId,
      password: PASSWORD,
      device: { name: 'E2E axe', platform: 'desktop', appVersion: 'e2e' },
    },
  });
  expect(login.ok(), `login as ${loginId}: ${login.status()}`).toBe(true);
  // the app restores the session from the refresh cookie with one silent refresh
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /^(আমার কাজ|My Work)$/ })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

/** Opens a page, waits for its heading, switches the language and checks it with axe. */
async function sweep(page: Page, path: string, lang: Lang): Promise<void> {
  await page.goto(path);
  // a lazy page and its texts may take a while on a busy run
  const heading = page.getByRole('heading', { level: 1 }).first();
  await expect(heading).toBeVisible({ timeout: 15_000 });
  await switchLanguage(page, lang);
  await expect(heading).toBeVisible({ timeout: 15_000 });
  // scanned again while a field's label still moves after the language switch: a real
  // violation stays and fails, one read in the middle of a move passes on the next scan
  await expect(async () => {
    const results = await scan(page);
    expect(results.violations, `${path} (${lang})`).toEqual([]);
  }).toPass({ timeout: 15_000 });
}

/** The paid volunteer of the demo houses. */
const HOUSE_HOLDER = '01700000120';

/** An active demo session by its code, read through the API as the Head. */
async function demoSession(request: APIRequestContext, sessionCode: string): Promise<string> {
  const active = await (await apiAs(request, HEAD)).get('/projects?status=active&limit=100');
  expect(active.ok(), await active.text()).toBe(true);
  const found = ((await active.json()) as { data: { id: string; code: string }[] }).data.find(
    (p) => p.code === sessionCode,
  );
  expect(found, `the demo session ${sessionCode}`).toBeDefined();
  return found!.id;
}

/** Checks the open dialog with axe once its fade-in has settled, then closes it unchanged. */
async function scanDialog(page: Page, what: string, lang: Lang): Promise<void> {
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toBeVisible();
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  await expect(async () => {
    expect((await scan(page)).violations, `${what} (${lang})`).toEqual([]);
  }).toPass({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/** The first record link of the kind on the page; the demo seed guarantees one. */
async function firstRecord(page: Page, prefix: string): Promise<string> {
  const links = page.locator(`main a[href^="${prefix}/"]`);
  let href: string | undefined;
  // the rows arrive after the heading, and a page link under the same prefix (the duplicates page)
  // is there before them; on a phone the card's link is clipped, so attached is enough
  await expect(async () => {
    const hrefs = await links.evaluateAll((as) =>
      as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''),
    );
    href = hrefs.find((h) => /\/[0-9a-f-]{36}$/.test(h));
    expect(href, `a record under ${prefix}`).toBeTruthy();
  }).toPass();
  return href!;
}

/** A program's page and a project's page of the demo seed, read through the API as the Head. */
async function cardPages(request: APIRequestContext): Promise<string[]> {
  const head = await apiAs(request, HEAD);
  const series = await head.get('/project-series');
  expect(series.ok(), await series.text()).toBe(true);
  const [first] = ((await series.json()) as { data: { id: string; programId: string }[] }).data;
  expect(first, 'a project series of the demo seed').toBeDefined();
  return [`/admin/projects/programs/${first!.programId}`, `/admin/projects/series/${first!.id}`];
}

/** An active project of this run (the ERR PM, the Dhaka division) with volunteer 3 assigned. */
async function projectWithVolunteer(browser: Browser, request: APIRequestContext): Promise<string> {
  const officials = await browser.newContext({ ...devices['Desktop Chrome'] });
  const desk = await officials.newPage();
  await signIn(desk, PM);
  await openProjectsTab(desk);
  const projectId = await activeProject(desk, `অ্যাক্সেসিবিলিটির পরীক্ষা ${code()}`, ERR, PM);
  await officials.close();
  const head = await apiAs(request, HEAD);
  const volunteers = await head.get(`/volunteers?q=${VOLUNTEER}`);
  expect(volunteers.ok()).toBe(true);
  const { data } = (await volunteers.json()) as { data: { id: string }[] };
  expect(data).toHaveLength(1);
  const assigned = await head.post(`/projects/${projectId}/volunteers`, {
    volunteers: [{ volunteerId: data[0]!.id }],
  });
  expect(assigned.status(), 'the assignment').toBe(201);
  return projectId;
}

/** Volunteer 3 accepts the rules of the project through the API, as the consent screen would. */
async function consentThroughApi(request: APIRequestContext, projectId: string): Promise<void> {
  const me = await apiAs(request, VOLUNTEER);
  const detail = await me.get(`/me/projects/${projectId}`);
  expect(detail.ok()).toBe(true);
  const { data } = (await detail.json()) as {
    data: { rules: { version: number; parts: { part: string }[] } };
  };
  const consent = await me.post(`/me/projects/${projectId}/consent`, {
    rulesVersion: data.rules.version,
    decision: 'accepted',
    parts: data.rules.parts.map((p) => p.part),
  });
  expect(consent.ok(), 'the consent').toBe(true);
}

test.describe('accessibility of the Phase 1 screens', () => {
  for (const lang of LANGUAGES) {
    test(`signed out, in ${lang}`, async ({ page }) => {
      for (const path of ['/login', '/login/reset', '/register']) await sweep(page, path, lang);
      // a link nobody issued: the page says to ask for a new one
      await sweep(page, '/invite#not-a-link-of-this-run', lang);
      // a public application link that takes nothing shows its one plain page
      await sweep(page, '/apply/not-a-link-of-this-run-0123456789', lang);
    });

    test(`the sign-in, registration and home pages in dark mode, in ${lang}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      for (const path of ['/login', '/login/reset', '/register']) await sweep(page, path, lang);
      await sweep(page, '/apply/not-a-link-of-this-run-0123456789', lang);
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'dark');
      // the Department Head only reads, so the account may be shared with the other projects
      await signInAs(page, HEAD, lang);
      for (const path of [
        '/',
        '/account/profile',
        '/account/sessions',
        '/account/password',
        '/notifications',
        '/account/exports',
        '/media',
      ])
        await sweep(page, path, lang);
    });

    test(`the system admin pages in dark mode, in ${lang}`, async ({ page }) => {
      // ten pages, each opened in both languages
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: 'dark' });
      await signInAs(page, HEAD, lang);
      for (const path of [
        '/admin/permissions',
        '/admin/nisab',
        '/admin/audit',
        '/admin/sessions',
        '/admin/health',
        '/admin/notification-templates',
        '/admin/deliveries',
        '/admin/settings',
        '/admin/handover',
      ])
        await sweep(page, path, lang);
    });

    test(`the beneficiary pages in dark mode, in ${lang}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: 'dark' });
      await signInAs(page, HEAD, lang);
      await sweep(page, '/admin/beneficiaries', lang);
      const person = await firstRecord(page, '/admin/beneficiaries');
      // the summary, then each part of the profile
      for (const part of ['', '?tab=info', '?tab=help', '?tab=history'])
        await sweep(page, `${person}${part}`, lang);
      await sweep(page, '/admin/beneficiaries/duplicates', lang);
    });

    test(`the project pages in dark mode, in ${lang}`, async ({ page, request }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: 'dark' });
      await signInAs(page, HEAD, lang);
      await sweep(page, '/admin/projects', lang);
      // a program's page with its project cards, and a project's page with its sessions
      for (const path of await cardPages(request)) await sweep(page, path, lang);
      await sweep(page, '/admin/projects?view=list', lang);
      const project = await firstRecord(page, '/admin/projects');
      for (const path of [project, `${project}/setup`, `${project}/volunteers`])
        await sweep(page, path, lang);
    });

    test(`the people and registration pages in dark mode, in ${lang}`, async ({ page }) => {
      // the lists, then a volunteer's and an official's profile reached from them
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: 'dark' });
      await signInAs(page, HEAD, lang);
      for (const path of [
        '/admin/templates',
        '/admin/registrations',
        '/admin/staff/organogram',
        '/admin/staff',
      ])
        await sweep(page, path, lang);
      const official = await firstRecord(page, '/admin/staff');
      // the summary, then each part of the profile
      for (const part of ['', '?tab=info', '?tab=work', '?tab=account'])
        await sweep(page, `${official}${part}`, lang);
      await sweep(page, '/admin/volunteers', lang);
      const volunteer = await firstRecord(page, '/admin/volunteers');
      // the summary, then the details and the work
      for (const part of ['', '?tab=info', '?tab=work'])
        await sweep(page, `${volunteer}${part}`, lang);
    });

    test(`a volunteer's pages in dark mode, in ${lang}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await signInAs(page, VOLUNTEER, lang);
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'dark');
      for (const path of [
        '/account/profile',
        '/notifications',
        '/my-projects',
        '/my-applications',
        '/sync',
        '/report-problem',
        '/account/problem-reports',
      ])
        await sweep(page, path, lang);
    });

    test(`a volunteer, in ${lang}`, async ({ browser, page, request }) => {
      test.setTimeout(180_000);
      const projectId = await projectWithVolunteer(browser, request);
      await signInAs(page, VOLUNTEER, lang);
      for (const path of [
        '/',
        '/account/profile',
        '/account/sessions',
        '/account/password',
        '/notifications',
        '/my-projects',
      ])
        await sweep(page, path, lang);
      // the project waiting for the consent, then the open project and the team
      await sweep(page, `/my-projects/${projectId}`, lang);
      await consentThroughApi(request, projectId);
      await sweep(page, `/my-projects/${projectId}`, lang);
      await expect(page.getByRole('link', { name: /^(আমার টিম|My team)$/ })).toBeVisible();
      await sweep(page, `/my-projects/${projectId}/team`, lang);
      // the own applications, the new application with its lookup, and the sync centre
      await sweep(page, '/my-applications', lang);
      await sweep(page, `/my-projects/${projectId}/apply`, lang);
      await sweep(page, '/sync', lang);
    });

    test(`the distribution and money pages, in ${lang}`, async ({ browser, page, request }) => {
      test.setTimeout(240_000);
      const projectId = await projectWithVolunteer(browser, request);
      await consentThroughApi(request, projectId);
      // one claim the volunteer sends, for its own page and the office's
      const me = await apiAs(request, VOLUNTEER);
      const made = await me.post(`/projects/${projectId}/expense-claims`, {
        items: [{ categoryCode: 'banner', amount: '300', description: 'ব্যানার ছাপা' }],
      });
      expect(made.status(), await made.text()).toBe(201);
      const claimId = ((await made.json()) as { data: { id: string } }).data.id;
      const sent = await me.post(`/expense-claims/${claimId}/submit`, {});
      expect(sent.status(), await sent.text()).toBe(200);
      // the demo iftar session, whose summary carries the seed's dashboard figures and alerts
      const active = await (await apiAs(request, HEAD)).get('/projects?status=active&limit=100');
      const iftar = ((await active.json()) as { data: { id: string; code: string }[] }).data.find(
        (p) => p.code === 'IFT',
      );
      expect(iftar, 'the demo iftar session').toBeDefined();

      await signInAs(page, VOLUNTEER, lang);
      for (const path of [
        `/my-projects/${projectId}/receive`,
        `/my-projects/${projectId}/distribution`,
        `/my-projects/${projectId}/expenses`,
        `/my-projects/${projectId}/expenses/${claimId}`,
      ])
        await sweep(page, path, lang);

      await page.context().clearCookies();
      await signInAs(page, HEAD, lang);
      for (const path of [
        `/admin/projects/${projectId}/accounts`,
        `/admin/expense-claims/${claimId}`,
        '/admin/finance',
        '/admin/finance?tab=fund_sources',
        '/admin/alerts',
        '/admin/problem-reports',
        `/admin/projects/${iftar!.id}`,
      ])
        await sweep(page, path, lang);
    });

    test(`the safe water pages, in ${lang}`, async ({ page, request }) => {
      test.setTimeout(180_000);
      // the demo safe water session, whose fourth tube well has its stages done and its vouchers in
      const head = await apiAs(request, HEAD);
      const active = await head.get('/projects?status=active&limit=100');
      const water = ((await active.json()) as { data: { id: string; code: string }[] }).data.find(
        (p) => p.code === 'SWT',
      );
      expect(water, 'the demo safe water session').toBeDefined();
      const wells = await head.get(`/projects/${water!.id}/applications?limit=10`);
      expect(wells.ok(), await wells.text()).toBe(true);
      const done = ((await wells.json()) as { data: { id: string; appNo: string }[] }).data.find(
        (a) => a.appNo.endsWith('00004'),
      );
      expect(done, 'the demo tube well whose stages are done').toBeDefined();

      await signInAs(page, WELL_HOLDER, lang);
      for (const path of [
        `/my-projects/${water!.id}/construction`,
        `/my-projects/${water!.id}/evidence`,
        `/my-projects/${water!.id}/evidence/${done!.id}`,
      ])
        await sweep(page, path, lang);

      await page.context().clearCookies();
      await signInAs(page, HEAD, lang);
      for (const path of [
        `/admin/projects/${water!.id}/construction`,
        `/admin/projects/${water!.id}/accounts`,
        `/admin/applications/${done!.id}`,
      ])
        await sweep(page, path, lang);
    });

    test(`the tree planting pages, in ${lang}`, async ({ page, request }) => {
      test.setTimeout(180_000);
      // the demo tree planting session: its first application waits for the visit, its fourth
      // got a part of its saplings
      const head = await apiAs(request, HEAD);
      const active = await head.get('/projects?status=active&limit=100');
      const trees = ((await active.json()) as { data: { id: string; code: string }[] }).data.find(
        (p) => p.code === 'TRP',
      );
      expect(trees, 'the demo tree planting session').toBeDefined();
      const listed = await head.get(`/projects/${trees!.id}/applications?limit=10`);
      expect(listed.ok(), await listed.text()).toBe(true);
      const rows = ((await listed.json()) as { data: { id: string; appNo: string }[] }).data;
      const visit = rows.find((a) => a.appNo.endsWith('00001'));
      const part = rows.find((a) => a.appNo.endsWith('00004'));
      expect(visit && part, 'the demo applications').toBeTruthy();

      // the same Dhaka volunteer visits the applications and hands over the saplings
      await signInAs(page, WELL_HOLDER, lang);
      for (const path of [
        `/my-projects/${trees!.id}/visits`,
        `/my-projects/${trees!.id}/visits/${visit!.id}`,
        `/my-projects/${trees!.id}/distribution`,
        `/my-projects/${trees!.id}/receive`,
      ])
        await sweep(page, path, lang);
      await page.context().clearCookies();
      await signInAs(page, HEAD, lang);
      for (const path of [
        `/admin/projects/${trees!.id}/applications`,
        `/admin/projects/${trees!.id}/distribution`,
        `/admin/projects/${trees!.id}/volunteers`,
        `/admin/applications/${part!.id}`,
      ])
        await sweep(page, path, lang);
    });

    test(`the Qurbani pages, in ${lang}`, async ({ page, request }) => {
      test.setTimeout(180_000);
      // the demo Qurbani session: its donors of every source, a cow placed and not given, a cow
      // given to the Dhaka volunteer and a goat whose donor was told
      const head = await apiAs(request, HEAD);
      const active = await head.get('/projects?status=active&limit=100');
      const qurbani = ((await active.json()) as { data: { id: string; code: string }[] }).data.find(
        (p) => p.code === 'QRB',
      );
      expect(qurbani, 'the demo Qurbani session').toBeDefined();
      const rpm = await apiAs(request, 'rpm.dhaka@example.org');
      const listed = await rpm.get(`/projects/${qurbani!.id}/animals?limit=10`);
      expect(listed.ok(), await listed.text()).toBe(true);
      const animals = ((await listed.json()) as { data: { id: string; state: string }[] }).data;
      const given = animals.find((a) => a.state === 'animal_allocated');
      expect(given, 'the demo cow given to the volunteer').toBeDefined();

      // the same Dhaka volunteer holds the given animals and takes their photos
      await signInAs(page, WELL_HOLDER, lang);
      for (const path of [
        `/my-projects/${qurbani!.id}/animals`,
        `/my-projects/${qurbani!.id}/animals/${given!.id}`,
      ])
        await sweep(page, path, lang);
      await page.context().clearCookies();
      await signInAs(page, HEAD, lang);
      for (const path of [
        `/admin/projects/${qurbani!.id}/donors`,
        `/admin/projects/${qurbani!.id}/animals`,
      ])
        await sweep(page, path, lang);
      const bn = lang === 'bn';

      // the volunteer's animals on the profile, and the dialog that gives more
      const found = await head.get(`/volunteers?q=${WELL_HOLDER}`);
      const [holder] = ((await found.json()) as { data: { id: string }[] }).data;
      await sweep(page, `/admin/volunteers/${holder!.id}?tab=work`, lang);
      await page
        .getByRole('button', { name: bn ? 'পশু বরাদ্দ' : 'Allocate animals', exact: true })
        .first()
        .click();
      await scanDialog(page, 'the allocation dialog', lang);

      // an animal opened with its donors, and the advance notice of a ticked one
      await sweep(page, `/admin/projects/${qurbani!.id}/animals`, lang);
      await page
        .getByRole('button', { name: bn ? 'দেখুন' : 'Open', exact: true })
        .first()
        .click();
      await scanDialog(page, 'the animal', lang);
      await page
        .getByRole('checkbox', { name: bn ? /গরু-/ : /Cow-/ })
        .first()
        .check({ force: true });
      await page
        .getByRole('button', { name: bn ? 'আগাম বার্তা পাঠান' : 'Send advance notice' })
        .click();
      await scanDialog(page, 'the advance notice', lang);

      // a sheet's report row by row, left without confirming
      await sweep(page, `/admin/projects/${qurbani!.id}/donors`, lang);
      await page
        .getByRole('button', { name: bn ? 'ডোনার শীট আমদানি' : 'Import donor sheet' })
        .click();
      const sheet = page.getByRole('dialog');
      await sheet.getByText(bn ? 'SSL শীট' : 'SSL sheet', { exact: true }).click();
      const tag = code();
      await sheet.getByLabel(bn ? 'ফাইল বেছে নিন' : 'Choose file').setInputFiles({
        name: 'ssl.csv',
        mimeType: 'text/csv',
        buffer: sslSheet([
          { transactionId: `A11Y${tag}1`, name: `ডোনার ক ${tag}`, amount: 14000, cowShares: 1 },
          { transactionId: `A11Y${tag}2`, name: `ডোনার খ ${tag}`, amount: 16000, cowShares: 0 },
        ]),
      });
      // the report: how many rows may be taken, and what is wrong with the others
      await expect(sheet.getByRole('listitem').first()).toBeVisible();
      await scanDialog(page, 'the donor sheet report', lang);
    });

    test(`the house construction pages, in ${lang}`, async ({ page, request }) => {
      test.setTimeout(180_000);
      // the demo house construction session: its first house is at work at the wall, its issues
      // are open
      const ghr = await demoSession(request, 'GHR');
      const head = await apiAs(request, HEAD);
      const houses = await head.get(`/projects/${ghr}/applications?limit=10`);
      expect(houses.ok(), await houses.text()).toBe(true);
      const atWork = ((await houses.json()) as { data: { id: string; appNo: string }[] }).data.find(
        (a) => a.appNo.endsWith('00001'),
      );
      expect(atWork, 'the demo house at the wall').toBeDefined();
      const issues = await head.get(`/projects/${ghr}/issues?status=open`);
      expect(issues.ok(), await issues.text()).toBe(true);
      const [open] = ((await issues.json()) as { data: { id: string }[] }).data;
      expect(open, 'an open demo issue').toBeDefined();

      // the paid volunteer of the houses on the phone
      await signInAs(page, HOUSE_HOLDER, lang);
      for (const path of [`/my-projects/${ghr}/construction`, `/my-projects/${ghr}/issues`])
        await sweep(page, path, lang);

      // the region's office: the houses, the issues with one open, and a house with its panels
      await page.context().clearCookies();
      await signInAs(page, 'rpm.rangpur@example.org', lang);
      for (const path of [
        `/admin/projects/${ghr}/construction`,
        `/admin/projects/${ghr}/issues`,
        `/admin/applications/${atWork!.id}`,
      ])
        await sweep(page, path, lang);
      // an issue open beside the list is a dialog, which hides the page's heading behind it
      await page.goto(`/admin/projects/${ghr}/issues?issue=${open!.id}`);
      await scanDialog(page, 'the open issue', lang);
      await page.goto(`/admin/applications/${atWork!.id}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page
        .getByRole('button', { name: lang === 'bn' ? 'অগ্রগতি লিখুন' : 'Record progress' })
        .first()
        .click();
      await scanDialog(page, 'the progress dialog', lang);
    });

    test(`the self-reliance pages, in ${lang}`, async ({ browser, page, request }) => {
      test.setTimeout(360_000);
      // a family of this run with its দায়ী and both exams passed, so its support is due
      const { projectId, id, beneficiaryId } = await passedSelfReliance(browser, request);
      await signInAs(page, HEAD, lang);
      // the support list, and the review page with the zakat, the দায়ী and the exams
      for (const path of [`/admin/projects/${projectId}/accounts`, `/admin/applications/${id}`])
        await sweep(page, path, lang);

      // the support paid, the volunteer's evidence and its placard form
      const paid = await (
        await apiAs(request, EXECUTIVE)
      ).post(
        `/projects/${projectId}/payments`,
        {
          type: 'beneficiary_support',
          applicationId: id,
          paidOn: new Date().toISOString().slice(0, 10),
          amount: '1000.00',
          methodCode: 'bkash',
          transactionId: `A11Y${Date.now()}`,
        },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      expect(paid.status(), await paid.text()).toBe(201);
      await page.context().clearCookies();
      await signInAs(page, FAMILY_VOLUNTEER, lang);
      for (const path of [
        `/my-projects/${projectId}/evidence`,
        `/my-projects/${projectId}/evidence/${id}`,
      ])
        await sweep(page, path, lang);

      // a follow-up by the Official দায়ী, then the profile's help with the exams and the follow-up
      const followed = await (
        await apiAs(request, DAEE)
      ).post(`/beneficiaries/${beneficiaryId}/follow-ups`, {
        clientUuid: crypto.randomUUID(),
        remarks: 'পরিবার দোকান চালু করেছে।',
      });
      expect(followed.status(), await followed.text()).toBe(201);
      await page.context().clearCookies();
      await signInAs(page, HEAD, lang);
      for (const path of [
        `/admin/applications/${id}`,
        `/admin/beneficiaries/${beneficiaryId}?tab=help`,
      ])
        await sweep(page, path, lang);
    });

    test(`the Department Head, in ${lang}`, async ({ browser, page, request }) => {
      test.setTimeout(300_000);
      const projectId = await projectWithVolunteer(browser, request);
      const found = await (await apiAs(request, HEAD)).get(`/volunteers?q=${VOLUNTEER}`);
      expect(found.ok(), await found.text()).toBe(true);
      const [volunteer] = ((await found.json()) as { data: { id: string }[] }).data;
      expect(volunteer, 'the demo volunteer').toBeDefined();
      const [programPage, seriesPage] = await cardPages(request);
      await signInAs(page, HEAD, lang);
      for (const path of [
        '/',
        '/admin/volunteers',
        '/admin/beneficiaries',
        '/admin/registrations',
        '/admin/staff',
        '/admin/staff/organogram',
        '/admin/handover',
        '/admin/templates',
        '/admin/projects',
        '/admin/projects?view=list',
        programPage!,
        seriesPage!,
        '/admin/projects/new',
        `/admin/projects/${projectId}`,
        `/admin/projects/${projectId}/setup`,
        `/admin/projects/${projectId}/volunteers`,
        `/admin/projects/${projectId}/applications`,
        // the tabs of a session whose pages are not built yet
        `/admin/projects/${projectId}/distribution`,
        `/admin/projects/${projectId}/reports`,
        `/admin/projects/${projectId}/activity`,
        // the quota section of the areas step, the verification queue and the transfer
        `/admin/projects/${projectId}/setup?step=areas`,
        `/admin/projects/${projectId}/applications?status=needs_verification`,
        `/admin/projects/${projectId}/transfer?from=${volunteer!.id}`,
        '/admin/settings',
        '/admin/nisab',
        '/admin/audit',
        '/admin/sessions',
        '/admin/health',
        '/admin/notification-templates',
        '/admin/deliveries',
        '/admin/permissions',
        // the Media Team's home; its work page is checked by the media journey
        '/media',
        // the person's own exports
        '/account/exports',
      ])
        await sweep(page, path, lang);
      const media = await (await apiAs(request, HEAD)).get('/users?q=media%40example.org');
      const [member] = ((await media.json()) as { data: { id: string }[] }).data;
      await sweep(page, `/media/members/${member!.id}`, lang);
      // the record pages: the first row of each list
      for (const list of ['/admin/volunteers', '/admin/beneficiaries']) {
        await page.goto(list);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await sweep(page, await firstRecord(page, list), lang);
      }
      // the export dialog of a list, with its columns loaded
      await page.goto('/admin/beneficiaries');
      await page
        .getByRole('button', { name: lang === 'bn' ? 'এক্সপোর্ট' : 'Export', exact: true })
        .click();
      await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeVisible();
      expect((await scan(page)).violations, `the export dialog (${lang})`).toEqual([]);
      // the project's forms and the builder of its form (the open public form is checked by the
      // form builder's journey, whose project takes applications today)
      const forms = await (await apiAs(request, HEAD)).get(`/projects/${projectId}/forms`);
      expect(forms.ok()).toBe(true);
      const [form] = ((await forms.json()) as { data: { id: string }[] }).data;
      await sweep(page, `/admin/projects/${projectId}/forms`, lang);
      await sweep(page, `/admin/projects/${projectId}/forms/${form!.id}`, lang);
      // the ready forms, the question library in the same builder, and the placement dialog
      await sweep(page, '/admin/ready-forms', lang);
      await sweep(page, '/admin/question-library', lang);
      await page.goto(`/admin/projects/${projectId}/forms`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page
        .getByRole('button', { name: lang === 'bn' ? 'তৈরি ফর্ম বসান' : 'Place a ready form' })
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      // axe reads the colours the dialog settles on, not a frame of its fade-in
      await page.waitForFunction(() =>
        document.getAnimations().every((a) => a.playState !== 'running'),
      );
      expect((await scan(page)).violations, `the placement dialog (${lang})`).toEqual([]);
      // the builder with a number table chosen, then a calculation's formula in its editor; on a
      // phone the builder edits only texts, so its settings are a computer's
      if (isPhone(test.info())) return;
      const demo = await demoReadyForm(page, HEAD, `ডেমো ${code()}`, DEMO_FINISHED);
      await page.goto(`/admin/ready-forms/${demo}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      const bn = lang === 'bn';
      await page
        .getByRole('button', { name: bn ? 'গবাদি পশু বদলান' : 'Change Livestock', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: bn ? 'সারি যোগ করুন' : /^Add a row/ }),
      ).toBeVisible();
      await settled(page);
      expect((await scan(page)).violations, `the builder with a table (${lang})`).toEqual([]);
      await page
        .getByRole('button', { name: bn ? 'মোট সম্পদ বদলান' : 'Change Total assets', exact: true })
        .click();
      await page
        .getByRole('button', { name: bn ? 'হিসাবের নিয়ম বদলান' : 'Change the calculation' })
        .click();
      const calc = page.getByRole('dialog');
      await calc.getByText(bn ? 'সূত্র লিখুন' : 'Type a formula', { exact: true }).click();
      await expect(calc.getByRole('textbox', { name: bn ? /^সূত্র/ : /^Formula/ })).toHaveValue(
        'q_gold_anas * q_gold_price + q_cash',
      );
      await settled(page);
      expect((await scan(page)).violations, `the formula editor (${lang})`).toEqual([]);
    });
  }
});
