import { DEFAULT_IDENTITY_RULES } from '@css/shared/projects';
import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { apiError, ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { offlineDb } from '../../offline/db';
import { afterSignIn } from '../../offline/keys';
import { apply, applyResult, enqueue } from '../../offline/outbox';
import { add as addPhoto } from '../../offline/photo-queue';
import { applySnapshot } from '../../offline/snapshot';
import type { SnapshotView } from '../../offline/sync-api';
import { MyWorkPage } from './MyWorkPage';
import { ROLE_WIDGETS, widgetsFor } from './widgets';

// The My Work home of each role: "needs your attention" first, the widgets of the person's roles,
// and the quiet cards of the widgets that come later. Test data only.
const VOLUNTEER: Me = {
  ...ME,
  kind: 'volunteer',
  displayName: 'স্বেচ্ছাসেবক (নমুনা)',
  roles: ['volunteer_general'],
};
const PROJECT = {
  projectId: '01900000-0000-7000-8000-0000000000c1',
  code: 'WC',
  year: 2026,
  name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
  status: 'active',
  applyFrom: '2026-11-01',
  applyTo: '2026-12-31',
  perVolunteerLimit: 25,
  dawahEnabled: false,
  via: 'assignment',
  permissionSet: 'application_distribution',
  isPaid: false,
  consentStatus: 'pending',
  rulesVersion: 2,
  applicationsCounted: 18,
  applicationsLeft: 7,
  leadsTeam: true,
  identityRules: DEFAULT_IDENTITY_RULES,
};

const ok = (data: unknown, meta: Record<string, unknown> = {}) =>
  HttpResponse.json({ data, meta: { requestId: 'test', ...meta } });
const attentionIs = (items: unknown[]) =>
  server.use(http.get('*/api/v1/me/attention', () => ok(items)));

const openHome = (me: Me, locale: 'bn' | 'en' = 'bn') => {
  refreshAs(me);
  return renderInShell([{ index: true, element: <MyWorkPage /> }], '/', locale);
};

beforeEach(() => {
  resetClientForTests();
});

/** A running project as the home's list of projects gives it. */
const RUNNING = {
  id: PROJECT.projectId,
  code: 'WC',
  name: PROJECT.name,
  sessionLabel: '2026-27',
  status: 'active',
  applyTo: '2026-12-31',
};

const MONITORING: Me = { ...ME, displayName: 'মনিটরিং (নমুনা)', roles: ['monitoring_team'] };

describe('the fixed one-time code on the home', () => {
  it('tells the central team in red until when the pilot’s code runs', async () => {
    server.use(
      http.get('*/api/v1/me/attention', () =>
        ok([], { dummyOtp: { until: '2027-01-31T17:59:00.000Z' } }),
      ),
    );
    openHome(MONITORING);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('ডামি OTP চালু আছে')).toBeInTheDocument();
    expect(
      within(alert).getByText(
        'নিবন্ধনের মোবাইল যাচাইয়ে নির্দিষ্ট কোড চলবে 31-01-2027 রাত 11:59 পর্যন্ত। বাকি সব কোড আসল।',
      ),
    ).toBeInTheDocument();
  });

  it('without an end time says the code must be turned off before production', async () => {
    server.use(http.get('*/api/v1/me/attention', () => ok([], { dummyOtp: { until: null } })));
    openHome(MONITORING, 'en');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('The dummy OTP is on')).toBeInTheDocument();
    expect(within(alert).getByText(/before production/)).toBeInTheDocument();
  });

  it('shows nothing when the server sends no notice', async () => {
    attentionIs([]);
    openHome(MONITORING);
    await screen.findByRole('heading', { level: 1, name: 'আমার কাজ' });
    await screen.findByRole('region', { name: 'আজকের সারসংক্ষেপ' });
    expect(screen.queryByText('ডামি OTP চালু আছে')).not.toBeInTheDocument();
  });
});

describe('My Work home', () => {
  it('shows a volunteer what waits, the projects with the deadline and limit, the own applications by state, and what comes later', async () => {
    attentionIs([{ kind: 'consent_pending', count: 1, href: '/my-projects' }]);
    server.use(
      http.get('*/api/v1/me/projects', () => ok([PROJECT])),
      http.get('*/api/v1/me/applications', ({ request }) => {
        const status = new URL(request.url).searchParams.get('status') ?? '';
        return ok([], { total: status.startsWith('submitted') ? 3 : 0 });
      }),
    );
    const { container } = openHome(VOLUNTEER);
    expect(
      // the page is named for what it holds, without a greeting
      await screen.findByRole('heading', { level: 1, name: 'আমার কাজ' }),
    ).toBeInTheDocument();
    const attention = screen.getByRole('region', { name: 'এখন আপনার কাজ' });
    expect(
      await within(attention).findByRole('link', {
        name: /1টি প্রকল্পের নিয়মাবলিতে আপনার সম্মতি দরকার/,
      }),
    ).toHaveAttribute('href', '/my-projects');
    expect(await screen.findByRole('link', { name: 'শীতবস্ত্র বিতরণ' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT.projectId}`,
    );
    expect(screen.getByText('আবেদনের শেষ দিন: 31-12-2026')).toBeInTheDocument();
    expect(screen.getByText('25টির মধ্যে 18টি আবেদন')).toBeInTheDocument();
    // a main volunteer reaches the team of the project
    expect(screen.getByRole('link', { name: 'শীতবস্ত্র বিতরণ: টিম দেখুন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT.projectId}/team`,
    );
    // the own applications are counted by tab, each count opening its tab
    const own = screen.getByRole('heading', { name: 'আমার আবেদন' }).closest('section')!;
    expect(own).not.toHaveTextContent('শিগগিরই আসছে');
    const pending = (await within(own).findByRole('link', { name: 'প্রক্রিয়াধীন' })).closest(
      'li',
    )!;
    expect(pending).toHaveTextContent('3');
    expect(within(own).getByRole('link', { name: 'প্রক্রিয়াধীন' })).toHaveAttribute(
      'href',
      '/my-applications?tab=pending',
    );
    expect(within(own).getByRole('link', { name: 'সব আবেদন' })).toHaveAttribute(
      'href',
      '/my-applications',
    );
    // today's distribution comes in a later phase: no card until it is built
    expect(screen.queryByRole('heading', { name: 'আজকের বিতরণ' })).toBeNull();
    expect(screen.queryByText('শিগগিরই আসছে')).toBeNull();
    // ratings and categories are never shown to volunteers
    expect(document.body).not.toHaveTextContent(/রেটিং|ক্যাটাগরি/);
    await expectNoAxeViolations(container);
  });

  it('marks a closed project as closed, without its deadline, limit or team', async () => {
    attentionIs([]);
    server.use(
      http.get('*/api/v1/me/projects', () =>
        ok([{ ...PROJECT, status: 'closed', consentStatus: 'accepted', leadsTeam: true }]),
      ),
      http.get('*/api/v1/me/applications', () => ok([], { total: 0 })),
    );
    openHome(VOLUNTEER);
    const link = await screen.findByRole('link', { name: 'শীতবস্ত্র বিতরণ' });
    expect(within(link.closest('li')!).getByText('বন্ধ', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('আবেদনের শেষ দিন: 31-12-2026')).toBeNull();
    expect(screen.queryByText('25টির মধ্যে 18টি আবেদন')).toBeNull();
    expect(screen.queryByRole('link', { name: 'শীতবস্ত্র বিতরণ: টিম দেখুন' })).toBeNull();
  });

  it('lists what this phone holds first: a refused record, photos still to go, and the day-old reminder once', async () => {
    server.use(http.get('*/api/v1/me/projects', () => ok([])));
    await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
    const yesterday = new Date(Date.now() - 25 * 60 * 60_000);
    const failed = await enqueue({
      kind: 'application_draft',
      projectId: PROJECT.projectId,
      formVersionId: '01900000-0000-7000-8000-0000000000c2',
      payload: { answers: [] },
      now: yesterday,
    });
    await apply([failed.clientUuid], { type: 'flush', at: yesterday });
    await applyResult(
      { clientUuid: failed.clientUuid, result: 'failed', code: 'sync.deadline_passed' },
      yesterday,
    );
    const waiting = await enqueue({
      kind: 'application_draft',
      projectId: PROJECT.projectId,
      formVersionId: '01900000-0000-7000-8000-0000000000c2',
      payload: { answers: [], second: true },
    });
    await addPhoto({
      clientUuid: waiting.clientUuid,
      slot: 'house_photo',
      blob: new Blob([new Uint8Array(512)], { type: 'image/jpeg' }),
      facts: { name: 'h.jpg', mime: 'image/jpeg', source: 'camera' },
    });
    // a photo the office refused has not reached it either, and is counted with them
    const refusedId = await addPhoto({
      clientUuid: waiting.clientUuid,
      slot: 'house_photo',
      blob: new Blob([new Uint8Array(512)], { type: 'image/jpeg' }),
      facts: { name: 'g.jpg', mime: 'image/jpeg', source: 'camera' },
    });
    await offlineDb().photos.update(refusedId, { state: 'failed', failureCode: 'file.duplicate' });
    const first = openHome(VOLUNTEER);
    const attention = await screen.findByRole('region', { name: 'এখন আপনার কাজ' });
    expect(
      await within(attention).findByRole('link', { name: /1টি রেকর্ড পাঠানো যায়নি/ }),
    ).toHaveAttribute('href', '/sync');
    expect(within(attention).getByRole('link', { name: /2টি ছবি এখনো যায়নি/ })).toHaveAttribute(
      'href',
      '/sync',
    );
    // the band counts what the list shows, the phone's own items with the server's, and opens
    // the first of them
    const band = screen.getByRole('region', { name: 'আজকের সারসংক্ষেপ' });
    expect(band).not.toHaveTextContent('কোনো কাজ অপেক্ষায় নেই');
    expect(band).toHaveTextContent(/[3-9]টি কাজ অপেক্ষা করছে/);
    expect(within(band).getByRole('link', { name: 'প্রথম কাজটি দিয়ে শুরু করুন' })).toHaveAttribute(
      'href',
      '/sync',
    );
    const reminder = await screen.findByText('জমা কাজ পাঠানো বাকি');
    expect(reminder.closest('[role="status"]')).toHaveTextContent(
      '2টি রেকর্ড 1 দিন ধরে এই ফোনে অপেক্ষায়',
    );
    expect(screen.getByRole('link', { name: 'সিঙ্ক দেখুন' })).toHaveAttribute('href', '/sync');
    first.unmount();
    // the reminder came today already: the next open of the home does not repeat it
    openHome(VOLUNTEER);
    await screen.findByRole('link', { name: /1টি রেকর্ড পাঠানো যায়নি/ });
    expect(screen.queryByText('জমা কাজ পাঠানো বাকি')).toBeNull();
  });

  it('gives a paid volunteer the projects whose houses are on the phone, with their count', async () => {
    await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
    const houses = ['1', '2'].map((n) => ({
      applicationId: `01900000-0000-7000-8000-00000000f00${n}`,
      appNo: null,
      beneficiaryName: null,
      village: null,
      status: 'implementation',
      stages: [],
      currentStage: null,
      mayRecord: false,
      stuckIssueOpen: false,
      money: null,
      receiverName: null,
      lastUpdate: null,
    }));
    const view: SnapshotView = {
      ...EMPTY_SNAPSHOT,
      construction: [
        {
          projectId: PROJECT.projectId,
          stagedWork: 'construction',
          photoSource: 'camera_only',
          stages: [],
          issueTypes: [],
          houses,
        },
      ],
    };
    server.use(
      http.get('*/api/v1/me/projects', () => ok([PROJECT])),
      http.get('*/api/v1/sync/snapshot', () => ok(view)),
    );
    await applySnapshot(view, new Date());
    openHome({ ...VOLUNTEER, roles: ['volunteer_paid'] });
    const card = (
      await screen.findByRole('heading', { name: 'আজকের নির্মাণ' }, { timeout: 5000 })
    ).closest('section')!;
    expect(await within(card).findByRole('link', { name: 'শীতবস্ত্র বিতরণ' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT.projectId}/construction`,
    );
    expect(within(card).getByText('2টি ঘর')).toBeInTheDocument();
  });

  it('gives a Local দায়ী no card of today’s class until it is built', async () => {
    server.use(http.get('*/api/v1/me/projects', () => ok([])));
    openHome({ ...VOLUNTEER, roles: ['volunteer_local_daee'] });
    expect(await screen.findByRole('heading', { name: 'আমার প্রকল্প' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'আজকের ক্লাস' })).toBeNull();
    expect(screen.queryByText('শিগগিরই আসছে')).toBeNull();
  });

  it('shows the Dhaka RPM the registrations and the applications waiting, linked to where they are', async () => {
    attentionIs([
      { kind: 'registrations_pending', count: 2, href: '/admin/volunteers?state=pending' },
      {
        kind: 'applications_waiting',
        count: 4,
        href: '/admin/applications/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c60',
      },
    ]);
    server.use(http.get('*/api/v1/projects', () => ok([])));
    openHome({ ...ME, roles: ['regional_program_manager'] });
    expect(
      await screen.findByRole('link', { name: /2টি স্বেচ্ছাসেবক নিবন্ধন অনুমোদনের অপেক্ষায়/ }),
    ).toHaveAttribute('href', '/admin/volunteers?state=pending');
    expect(
      screen.getByRole('link', { name: /4টি আবেদন আপনার পর্যালোচনা বা অনুমোদনের অপেক্ষায়/ }),
    ).toHaveAttribute('href', '/admin/applications/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c60');
    expect(await screen.findByText('এখন কোনো চলমান প্রকল্প নেই')).toBeInTheDocument();
    // the waiting applications are an item above, not a card that comes later
    expect(screen.queryByRole('heading', { name: 'পর্যালোচনার তালিকা' })).toBeNull();
    expect(screen.queryByText('শিগগিরই আসছে')).toBeNull();
  });

  it('leads the Monitoring Team from the open alerts to their list', async () => {
    attentionIs([{ kind: 'alerts_open', count: 3, href: '/admin/alerts' }]);
    openHome({ ...ME, roles: ['monitoring_team'] });
    expect(await screen.findByRole('link', { name: /3টি সতর্কবার্তা খোলা আছে/ })).toHaveAttribute(
      'href',
      '/admin/alerts',
    );
  });

  it('leads a Procurement Team member to the issues given to them and of their projects', async () => {
    const issue = `/admin/projects/${PROJECT.projectId}/issues?issue=${ME.id}`;
    attentionIs([{ kind: 'issues_assigned', count: 2, href: issue }]);
    server.use(
      http.get('*/api/v1/projects', () =>
        ok([
          {
            id: PROJECT.projectId,
            code: 'HC',
            name: PROJECT.name,
            sessionLabel: '2026',
            applyTo: null,
          },
        ]),
      ),
    );
    openHome({ ...ME, roles: ['procurement_team'] });
    expect(
      await screen.findByRole('link', { name: /আপনার দায়িত্বে 2টি সমস্যার সমাধান বাকি/ }),
    ).toHaveAttribute('href', issue);
    expect(await screen.findByRole('link', { name: /শীতবস্ত্র বিতরণ.*2026/ })).toHaveAttribute(
      'href',
      `/admin/projects/${PROJECT.projectId}/issues`,
    );
  });

  it('names the session of each running project an RPM works on', async () => {
    attentionIs([]);
    server.use(
      http.get('*/api/v1/projects', () =>
        ok([
          {
            id: PROJECT.projectId,
            code: 'WC',
            name: PROJECT.name,
            sessionLabel: '2026-27',
            status: 'active',
            applyTo: '2026-12-31',
          },
        ]),
      ),
    );
    openHome({ ...ME, roles: ['regional_program_manager'] });
    expect(
      await screen.findByRole('link', { name: 'শীতবস্ত্র বিতরণ · সেশন 2026-27' }),
    ).toHaveAttribute('href', `/admin/projects/${PROJECT.projectId}`);
  });

  it('shows a PM the projects by state and the templates', async () => {
    server.use(
      http.get('*/api/v1/projects', ({ request }) => {
        const status = new URL(request.url).searchParams.get('status');
        return ok([], { total: status === 'active' ? 4 : 1, nextCursor: null, prevCursor: null });
      }),
      http.get('*/api/v1/templates', () => ok([{ id: 't1' }, { id: 't2' }])),
    );
    openHome({ ...ME, roles: ['program_manager'] });
    const states = await screen.findByRole('heading', { name: 'প্রকল্পের অবস্থা' });
    expect(states).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /4\s*সক্রিয়/ })).toHaveAttribute(
      'href',
      '/admin/projects?status=active',
    );
    expect(await screen.findByText('2টি সক্রিয় টেমপ্লেট')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'টেমপ্লেট দেখুন' })).toHaveAttribute(
      'href',
      '/admin/templates',
    ); // the shortcuts of the global roles are not a PM's
    expect(screen.queryByRole('link', { name: 'পারমিশন প্যানেল' })).toBeNull();
  });

  it('never shows a count it could not read as zero', async () => {
    server.use(
      http.get('*/api/v1/projects', () => apiError(500, 'server.error', 'Something went wrong')),
      http.get('*/api/v1/templates', () => apiError(500, 'server.error', 'Something went wrong')),
    );
    openHome({ ...ME, roles: ['program_manager'] });
    // four state counts and the templates, each with its retry
    await waitFor(
      () => expect(screen.getAllByRole('button', { name: /আবার চেষ্টা/ })).toHaveLength(5),
      { timeout: 5000 },
    );
    expect(screen.queryByRole('link', { name: /খসড়া/ })).toBeNull();
    expect(screen.queryByText(/0টি সক্রিয় টেমপ্লেট/)).toBeNull();
  });

  it('never shows the own applications as zero when they could not be read', async () => {
    server.use(
      http.get('*/api/v1/me/projects', () => ok([])),
      http.get('*/api/v1/me/applications', () =>
        apiError(500, 'server.error', 'Something went wrong'),
      ),
    );
    openHome(VOLUNTEER);
    const own = (await screen.findByRole('heading', { name: 'আমার আবেদন' })).closest('section')!;
    expect(
      await within(own).findByRole('button', { name: /আবার চেষ্টা/ }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(within(own).queryByRole('link', { name: 'প্রক্রিয়াধীন' })).toBeNull();
  });

  it('tells a volunteer on no project where applications come from, not of a failure', async () => {
    server.use(
      http.get('*/api/v1/me/projects', () => ok([])),
      // the own applications open only on a project the volunteer works on
      http.get('*/api/v1/me/applications', () =>
        apiError(403, 'permission.denied', 'Permission denied'),
      ),
    );
    openHome(VOLUNTEER);
    const own = (await screen.findByRole('heading', { name: 'আমার আবেদন' })).closest('section')!;
    expect(
      await within(own).findByText(/আপনি এখনো কোনো প্রকল্পে যুক্ত নন/, undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
    expect(within(own).queryByRole('button', { name: /আবার চেষ্টা/ })).toBeNull();
    expect(within(own).queryByText(/অনুরোধ নম্বর/)).toBeNull();
  });

  it('gives the Department Head the running projects, and leaves the tools to the menu', async () => {
    server.use(http.get('*/api/v1/projects', () => ok([RUNNING])));
    openHome({ ...ME, roles: ['department_head'] });
    const main = await screen.findByRole('main');
    expect(
      await within(main).findByRole('link', { name: 'শীতবস্ত্র বিতরণ · সেশন 2026-27' }),
    ).toHaveAttribute('href', `/admin/projects/${PROJECT.projectId}`);
    expect(within(main).queryByRole('link', { name: 'পারমিশন প্যানেল' })).toBeNull();
    expect(within(main).queryByRole('heading', { name: 'শর্টকাট' })).toBeNull();
    // the work progress comes in a later phase: no card until it is built
    expect(within(main).queryByRole('heading', { name: 'কাজের অগ্রগতি' })).toBeNull();
  });

  it('lists what waits before everything else, each with its count apart and one action, the first one leading', async () => {
    attentionIs([
      { kind: 'unread_notifications', count: 5, href: '/notifications' },
      { kind: 'applications_waiting', count: 18, href: '/admin/applications/queue' },
      { kind: 'issues_new', count: 2, href: '/admin/projects/p1/issues' },
    ]);
    server.use(http.get('*/api/v1/projects', () => ok([RUNNING])));
    openHome({ ...ME, roles: ['regional_program_manager'] });
    const tasks = await screen.findByRole('region', { name: 'এখন আপনার কাজ' });
    const links = await within(tasks).findAllByRole('link');
    // one link per item, in the order of the work: the notifications are no task and come last
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/admin/applications/queue',
      '/admin/projects/p1/issues',
      '/notifications',
    ]);
    const first = links[0]!;
    expect(first).toHaveAccessibleName(
      '18টি আবেদন আপনার পর্যালোচনা বা অনুমোদনের অপেক্ষায়, রিভিউ করুন',
    );
    expect(within(first).getByText('18')).toBeInTheDocument();
    expect(within(first).getByText('আবেদন রিভিউ বা অনুমোদন বাকি')).toBeInTheDocument();
    expect(within(first).getByText('রিভিউ করুন')).toBeInTheDocument();
    expect(within(links[1]!).getByText('দায়িত্ব দিন')).toBeInTheDocument();
    // the tasks stand before the person's projects and the other cards
    const projects = await screen.findByRole('region', { name: 'আমার প্রকল্প' });
    expect(tasks.compareDocumentPosition(projects) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const latest = screen.getByRole('heading', { name: 'সাম্প্রতিক নোটিফিকেশন' });
    expect(
      projects.compareDocumentPosition(latest) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // the band greets, and its one action opens the first task
    const today = screen.getByRole('region', { name: 'আজকের সারসংক্ষেপ' });
    expect(within(today).getByRole('heading', { name: 'আসসালামু আলাইকুম' })).toBeInTheDocument();
    expect(
      within(today).getByRole('link', { name: 'প্রথম কাজটি দিয়ে শুরু করুন' }),
    ).toHaveAttribute('href', '/admin/applications/queue');
  });

  it('shows an RPM each running project as a card: how many are approved of the target, the days left and what waits', async () => {
    attentionIs([]);
    server.use(
      http.get('*/api/v1/projects', () => ok([RUNNING])),
      http.get('*/api/v1/project-series', () =>
        ok([
          {
            id: '01900000-0000-7000-8000-0000000000d1',
            programId: '01900000-0000-7000-8000-0000000000e1',
            code: 'WC',
            name: PROJECT.name,
            description: null,
            coverFileId: null,
            sessionCount: 2,
            beneficiaries: 900,
            current: {
              id: PROJECT.projectId,
              sessionLabel: '2026-27',
              periodFrom: '2026-07-01',
              periodTo: '2027-06-30',
              status: 'active',
              applyTo: '2026-12-31',
              daysLeft: 9,
              target: 500,
              approved: 310,
              applications: 420,
              rpms: { people: [], total: 0 },
              volunteers: 40,
              districts: 8,
            },
            todo: { reviewsWaiting: 18, waitlisted: 0 },
            canCreate: false,
          },
        ]),
      ),
    );
    openHome({ ...ME, roles: ['regional_program_manager'] });
    const projects = await screen.findByRole('region', { name: 'আমার প্রকল্প' });
    const card = (
      await within(projects).findByRole('link', { name: 'শীতবস্ত্র বিতরণ · সেশন 2026-27' })
    ).closest('li')!;
    expect(
      await within(card).findByRole('progressbar', { name: '500 জনের মধ্যে 310 জন অনুমোদিত' }),
    ).toBeInTheDocument();
    expect(within(card).getByText('আবেদনের আর 9 দিন বাকি')).toBeInTheDocument();
    expect(within(card).getByText('18টি রিভিউ বাকি')).toBeInTheDocument();
    expect(within(projects).getByRole('link', { name: 'সব প্রকল্প' })).toHaveAttribute(
      'href',
      '/admin/projects',
    );
    // the band has no action when nothing waits
    expect(screen.queryByRole('link', { name: 'প্রথম কাজটি দিয়ে শুরু করুন' })).toBeNull();
  });

  it('shows the union of the widgets of several roles, each once', () => {
    const both = widgetsFor({
      roles: ['program_manager', 'regional_program_manager'],
      state: 'active',
    });
    expect(both).toEqual(
      expect.arrayContaining(['official_projects', 'project_states', 'templates']),
    );
    expect(both.filter((w) => w === 'notifications')).toHaveLength(1);
    expect(both.at(-1)).toBe('notifications');
    // every role has a home
    for (const role of Object.keys(ROLE_WIDGETS))
      expect(widgetsFor({ roles: [role], state: 'active' }).length).toBeGreaterThan(0);
  });

  it('opens with the area label, the line of purpose and the day summed up from what waits', async () => {
    attentionIs([
      { kind: 'unread_notifications', count: 2, href: '/notifications' },
      { kind: 'projects_draft', count: 4, href: '/admin/projects?status=draft' },
      { kind: 'handovers_open', count: 2, href: '/admin/handover' },
    ]);
    const { container } = openHome({ ...ME, roles: ['department_head'] });
    expect(await screen.findByText('কাজের কেন্দ্র')).toBeInTheDocument();
    expect(screen.getByText('আপনার কাজ, অনুমোদন ও অগ্রগতি এক জায়গায় দেখুন।')).toBeInTheDocument();
    const today = screen.getByRole('region', { name: 'আজকের সারসংক্ষেপ' });
    // the unread notifications are counted on their own, not among the tasks
    expect(
      await within(today).findByText(/আজ আপনার জন্য 6টি কাজ অপেক্ষা করছে।/),
    ).toBeInTheDocument();
    expect(within(today).getByText('অপেক্ষমাণ কাজ').parentElement).toHaveTextContent('6');
    expect(within(today).getByText('না-পড়া নোটিফিকেশন').parentElement).toHaveTextContent('2');
    await expectNoAxeViolations(container);
  });

  it('says the day is clear when nothing waits', async () => {
    attentionIs([]);
    openHome({ ...ME, roles: ['department_head'] });
    const today = await screen.findByRole('region', { name: 'আজকের সারসংক্ষেপ' });
    expect(
      await within(today).findByText(/আজ আপনার জন্য কোনো কাজ অপেক্ষায় নেই।/),
    ).toBeInTheDocument();
    expect(within(today).getByText('অপেক্ষমাণ কাজ').parentElement).toHaveTextContent('0');
  });

  it('says calmly when nothing waits', async () => {
    openHome({ ...ME, roles: ['finance_team'] });
    expect(await screen.findByText('এখন অপেক্ষায় কিছু নেই')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'বাজেট ও পেমেন্ট' })).toBeNull();
  });

  it('keeps the other widgets when the attention call fails, and retries it', async () => {
    let failing = true;
    server.use(
      http.get('*/api/v1/me/attention', () =>
        failing ? apiError(500, 'server.error', 'Something went wrong') : ok([]),
      ),
    );
    const user = userEvent.setup();
    openHome({ ...ME, roles: ['finance_team'] });
    const retry = await screen.findByRole('button', { name: /আবার চেষ্টা/ }, { timeout: 5000 });
    expect(screen.getByRole('heading', { name: 'সাম্প্রতিক নোটিফিকেশন' })).toBeInTheDocument();
    failing = false;
    await user.click(retry);
    expect(await screen.findByText('এখন অপেক্ষায় কিছু নেই')).toBeInTheDocument();
  });

  it('shows a pending registrant the notice and the corrections only', async () => {
    attentionIs([{ kind: 'corrections', count: 1, href: '/account/profile' }]);
    openHome({ ...VOLUNTEER, state: 'pending' });
    // while corrections are asked, the notice says it is the person's turn
    expect(
      await screen.findByText(
        'আপনার নিবন্ধনে কিছু তথ্য ঠিক করতে বলা হয়েছে। প্রোফাইলে গিয়ে ঠিক করে জমা দিন।',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/আপনার নিবন্ধন অনুমোদনের অপেক্ষায়/)).toBeNull();
    expect(
      await screen.findByRole('link', { name: /নিবন্ধনে 1টি সংশোধন চাওয়া হয়েছে/ }),
    ).toHaveAttribute('href', '/account/profile');
    expect(screen.queryByRole('heading', { name: 'আমার প্রকল্প' })).toBeNull();
  });

  it('tells a pending registrant without corrections that the office decides', async () => {
    attentionIs([]);
    openHome({ ...VOLUNTEER, state: 'pending' });
    expect(await screen.findByText(/আপনার নিবন্ধন অনুমোদনের অপেক্ষায়/)).toBeInTheDocument();
  });

  it('reads well in English', async () => {
    attentionIs([
      { kind: 'deadlines_soon', count: 1, href: '/admin/projects?status=active&endingSoon=true' },
    ]);
    server.use(
      http.get('*/api/v1/projects', () => ok([], { total: 0, nextCursor: null, prevCursor: null })),
      http.get('*/api/v1/templates', () => ok([])),
    );
    const { container } = openHome({ ...ME, roles: ['program_manager'] }, 'en');
    expect(
      await screen.findByRole('link', { name: /1 application window ends within 7 days/ }),
    ).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });
});
