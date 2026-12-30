import { DEFAULT_IDENTITY_RULES } from '@css/shared/projects';
import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { afterSignIn } from '../../offline/keys';
import { applySnapshot } from '../../offline/snapshot';
import type { SnapshotView } from '../../offline/sync-api';
import { MyProjectPage } from './MyProjectPage';
import { MyProjectsPage } from './MyProjectsPage';
import { TeamPage } from './TeamPage';

// A volunteer's own projects: the list, the consent to the rules part by part, the work facts
// after it, and the team. Test data only.
const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const ID = '01900000-0000-7000-8000-0000000000c1';
const member = '01900000-0000-7000-8000-0000000000f1';
const candidate = '01900000-0000-7000-8000-0000000000f2';

const base = {
  projectId: ID,
  code: 'WC',
  year: 2026,
  name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
  status: 'active',
  applyFrom: '2026-11-01',
  applyTo: '2026-12-31',
  perVolunteerLimit: 50,
  dawahEnabled: false,
  via: 'assignment',
  permissionSet: 'application_distribution',
  isPaid: false,
  consentStatus: 'pending',
  rulesVersion: 2,
  applicationsCounted: 7,
  applicationsLeft: 43,
  leadsTeam: true,
  identityRules: DEFAULT_IDENTITY_RULES,
};
const text = (bn: string) => ({ bn, en: `${bn} (en)` });
/** The look of the one main action of a field screen. */
const MAIN = { minHeight: '52px' };
const PARTS = [
  { part: 'volunteer_duties', text: text('সময়মতো উপস্থিত থাকুন') },
  { part: 'implementation_process', text: text('তালিকা মিলিয়ে বিতরণ') },
  { part: 'misconduct', text: text('অনিয়মে অ্যাসাইনমেন্ট শেষ') },
];

let state: Record<string, unknown>;
let answers: unknown[];
let consentStatus: number;

function serve(over: Record<string, unknown> = {}, parts = PARTS) {
  state = { ...base, ...over };
  answers = [];
  consentStatus = 200;
  server.use(
    http.get('*/api/v1/me/projects', () => HttpResponse.json({ data: [state], meta: {} })),
    http.get(`*/api/v1/me/projects/${ID}`, () =>
      HttpResponse.json({
        data: { ...state, rules: { version: state.rulesVersion, parts } },
        meta: {},
      }),
    ),
    http.post(`*/api/v1/me/projects/${ID}/consent`, async ({ request }) => {
      const body = (await request.json()) as { decision: string };
      answers.push(body);
      if (consentStatus === 409)
        return HttpResponse.json(
          {
            error: {
              code: 'project.rules_changed',
              messageKey: 'errors.project.rules_changed',
              message: 'বদলেছে',
              requestId: 'req_x',
            },
          },
          { status: 409 },
        );
      if (body.decision === 'accepted') state = { ...state, consentStatus: 'accepted' };
      return HttpResponse.json({ data: state, meta: {} });
    }),
  );
}
const openProject = () =>
  renderApp(<MyProjectPage />, 'bn', {
    path: '/my-projects/:projectId',
    initialPath: `/my-projects/${ID}`,
  });

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
});

describe('my projects', () => {
  it('lists a waiting project with the way to its rules, without accessibility violations', async () => {
    serve();
    const { container } = renderApp(<MyProjectsPage />, 'bn', {
      path: '/my-projects',
      initialPath: '/my-projects',
    });
    const list = await screen.findByRole('list', { name: 'আমার প্রকল্পের তালিকা' });
    expect(within(list).getByText('শীতবস্ত্র বিতরণ (WC)')).toBeInTheDocument();
    expect(within(list).getByText('নিয়মাবলিতে সম্মতির অপেক্ষায়')).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'নিয়মাবলি পড়ুন' })).toHaveAttribute(
      'href',
      `/my-projects/${ID}`,
    );
    await expectNoAxeViolations(container);
  });
});

describe('a project that is not available', () => {
  it('says so plainly, with the way back to the list, instead of the general error', async () => {
    server.use(
      http.get(`*/api/v1/me/projects/${ID}`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'permission.not_found',
              messageKey: 'errors.permission.not_found',
              message: 'পাওয়া যায়নি',
              requestId: 'req_x',
            },
          },
          { status: 404 },
        ),
      ),
    );
    const { container } = openProject();
    expect(
      await screen.findByText(
        'এই প্রকল্পটি এখন দেখা যাচ্ছে না। প্রকল্পটি চালু হলে বা আবার আপনাকে যুক্ত করা হলে এখানে দেখা যাবে।',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /আমার প্রকল্প/ })).toHaveAttribute(
      'href',
      '/my-projects',
    );
    await expectNoAxeViolations(container);
  });
});

describe('a closed project', () => {
  const closed = {
    status: 'closed',
    consentStatus: 'accepted',
    expenseCategories: ['food'],
  };
  // whether the packages were read, so an absent link is judged only after the read
  let dispatchesRead = false;
  const withDispatches = (count: number) =>
    server.use(
      http.get(`*/api/v1/me/projects/${ID}/dispatches`, () => {
        dispatchesRead = true;
        return HttpResponse.json({
          data: Array.from({ length: count }, (_, i) => ({
            id: `01900000-0000-7000-8000-00000000d0${i}0`,
            projectId: ID,
            volunteerId: ME.id,
            volunteerName: 'নমুনা স্বেচ্ছাসেবক',
            quantity: 50,
            dispatchedOn: '2026-11-28',
            courierAddress: null,
            note: null,
            recordedAt: '2026-11-28T08:00:00.000Z',
            receipt: null,
          })),
          meta: {},
        });
      }),
    );

  it('shows in the list marked closed', async () => {
    serve(closed);
    renderApp(<MyProjectsPage />, 'bn', { path: '/my-projects', initialPath: '/my-projects' });
    const list = await screen.findByRole('list', { name: 'আমার প্রকল্পের তালিকা' });
    expect(within(list).getByText('বন্ধ')).toBeInTheDocument();
    expect(within(list).queryByText('সক্রিয়')).toBeNull();
  });

  it('opens to read only: the applications, the packages and the claims, and no new work', async () => {
    serve(closed);
    withDispatches(1);
    const { container } = openProject();
    expect(
      await screen.findByText('প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'আমার আবেদন' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'প্যাকেট রিসিভ' })).toHaveAttribute(
      'href',
      `/my-projects/${ID}/receive`,
    );
    expect(screen.getByRole('link', { name: 'খরচের দাবি' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'নতুন আবেদন' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'আমার টিম' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'আজকের বিতরণ' })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('offers no packages page when nothing was sent', async () => {
    dispatchesRead = false;
    serve(closed);
    withDispatches(0);
    openProject();
    expect(
      await screen.findByText('প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।'),
    ).toBeInTheDocument();
    await waitFor(() => expect(dispatchesRead).toBe(true));
    // the empty answer settles before the link is judged absent
    await act(async () => {});
    expect(screen.queryByRole('link', { name: 'প্যাকেট রিসিভ' })).toBeNull();
  });
});

describe('a project without network', () => {
  /** The phone holds the data set of the last sign-in, with this project in it. */
  const seedPhone = async (over: Record<string, unknown>) => {
    await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
    const view: SnapshotView = {
      serverTime: '2026-10-31T10:00:00.000Z',
      nextSince: '2026-10-31T09:59:00.000Z',
      nextAfterId: null,
      hasMore: false,
      projects: [{ ...base, ...over } as SnapshotView['projects'][number]],
      formVersions: [],
      applications: [],
      applicationIds: [],
      distribution: [],
      construction: [],
      issues: [],
      visits: [],
      animals: [],
      waitingConsentProjectIds: [],
      locationsVersion: '1.0',
    };
    await applySnapshot(view, new Date());
  };
  const awayFromServer = () =>
    server.use(http.get(`*/api/v1/me/projects/${ID}`, () => HttpResponse.error()));

  it('opens from the phone’s copy, with the way to a new application', async () => {
    await seedPhone({ consentStatus: 'accepted' });
    awayFromServer();
    openProject();
    expect(
      await screen.findByRole('link', { name: 'নতুন আবেদন' }, { timeout: 5000 }),
    ).toHaveAttribute('href', `/my-projects/${ID}/apply`);
  });

  it('says the consent needs the network when the rules are not on the phone', async () => {
    await seedPhone({ consentStatus: 'pending' });
    awayFromServer();
    openProject();
    expect(
      await screen.findByText(/নিয়মাবলি পড়তে ও সম্মতি দিতে নেট লাগবে/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /সম্মতি/ })).toBeNull();
  });
});

describe('the houses of a paid volunteer', () => {
  const houses = (count: number) => [
    {
      projectId: ID,
      stagedWork: 'construction' as const,
      photoSource: 'camera_only' as const,
      stages: [],
      issueTypes: [],
      houses: Array.from({ length: count }, (_, n) => ({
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
      })),
    },
  ];
  it('names the work of a safe water project, and its vouchers once an advance came', async () => {
    await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
    const [set] = houses(1);
    const well = {
      ...set!.houses[0]!,
      money: { advances: '10000.00', vouchers: '0.00', outstanding: '0.00', returned: false },
    };
    const view = {
      ...EMPTY_SNAPSHOT,
      construction: [{ ...set!, stagedWork: 'advance_voucher' as const, houses: [well] }],
      applications: [
        {
          id: well.applicationId,
          appNo: 'SW-2026-00001',
          projectId: ID,
          beneficiaryId: null,
          beneficiaryName: 'আবদুল করিম',
          ownerVolunteerId: null,
          status: 'implementation',
          stage: 'work_started',
          outcome: null,
          flags: [],
          districtId: null,
          unionId: null,
          submittedAt: '2026-11-01T10:00:00Z',
          waitingDays: 0,
          evidenceReturned: false,
        },
      ],
      applicationIds: [well.applicationId],
    } as unknown as SnapshotView;
    server.use(
      http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })),
    );
    await applySnapshot(view, new Date());
    serve({ consentStatus: 'accepted' });
    openProject();
    const work = await screen.findByRole('link', { name: 'আজকের কলের কাজ' }, { timeout: 5000 });
    expect(work).toHaveAttribute('href', `/my-projects/${ID}/construction`);
    expect(await screen.findByRole('link', { name: 'কলের ভাউচার' })).toHaveAttribute(
      'href',
      `/my-projects/${ID}/evidence`,
    );
  });

  it('opens with the project in its head and one thing to do now', async () => {
    serve({ consentStatus: 'accepted' });
    openProject();
    // the project's name is the heading of the page, with its code and state under it
    expect(
      await screen.findByRole('heading', { level: 1, name: 'শীতবস্ত্র বিতরণ' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const head = screen.getByRole('region', { name: 'শীতবস্ত্র বিতরণ' });
    expect(within(head).getByText('WC · সক্রিয়')).toBeInTheDocument();
    expect(within(head).getByText('আবেদন ও বিতরণ')).toBeInTheDocument();
    expect(within(head).getByRole('link', { name: 'আমার প্রকল্পে ফিরে যান' })).toHaveAttribute(
      'href',
      '/my-projects',
    );
    // the applications given against the limit, as the ring
    const ring = within(head).getByRole('progressbar', {
      name: 'সীমা 50টি আবেদন, দেওয়া হয়েছে 7টি',
    });
    expect(ring).toHaveTextContent('7/50');
    // with no house and no package on the phone, a new application is the main action
    expect(screen.getByRole('link', { name: 'নতুন আবেদন' })).toHaveStyle(MAIN);
    expect(screen.getByRole('link', { name: 'আমার আবেদন' })).not.toHaveStyle(MAIN);
  });

  it.each([
    [1, 'আজকের বিতরণ', 'নতুন আবেদন'],
    [0, 'নতুন আবেদন', 'আজকের বিতরণ'],
  ])(
    'with %i people waiting for a package makes "%s" the main action',
    async (count, main, other) => {
      await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
      const view = {
        ...EMPTY_SNAPSHOT,
        distribution: [
          {
            projectId: ID,
            countsUnits: false,
            photoRule: 'group' as const,
            photoSource: 'camera_only' as const,
            packageItems: [],
            waiting: Array.from({ length: count }, (_, n) => ({
              applicationId: `01900000-0000-7000-8000-00000000e00${n}`,
              appNo: null,
              beneficiaryName: 'রহিমা খাতুন',
              village: null,
              outcome: null,
              kindCode: null,
              approvedUnits: null,
              givenUnits: null,
            })),
            dispatches: [],
          },
        ],
      };
      server.use(
        http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })),
      );
      await applySnapshot(view, new Date());
      serve({ consentStatus: 'accepted' });
      openProject();
      expect(await screen.findByRole('link', { name: main }, { timeout: 5000 })).toHaveStyle(MAIN);
      expect(await screen.findByRole('link', { name: other })).not.toHaveStyle(MAIN);
      expect(screen.getByRole('link', { name: 'প্যাকেট রিসিভ' })).not.toHaveStyle(MAIN);
    },
  );

  it('links to the problems of the project where the person may tell one', async () => {
    await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
    const view = {
      ...EMPTY_SNAPSHOT,
      issues: [{ projectId: ID, photoSource: 'camera_only' as const, types: [], houses: [] }],
    };
    server.use(
      http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })),
    );
    await applySnapshot(view, new Date());
    serve({ consentStatus: 'accepted' });
    openProject();
    expect(await screen.findByRole('link', { name: 'সমস্যা' }, { timeout: 5000 })).toHaveAttribute(
      'href',
      `/my-projects/${ID}/issues`,
    );
  });

  it.each([
    [1, true],
    [0, false],
  ])('links to the day’s construction while the phone holds %i', async (count, shown) => {
    await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
    const view = { ...EMPTY_SNAPSHOT, construction: houses(count) };
    server.use(
      http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })),
    );
    await applySnapshot(view, new Date());
    serve({ consentStatus: 'accepted' });
    openProject();
    await screen.findByRole('link', { name: 'নতুন আবেদন' }, { timeout: 5000 });
    if (shown) {
      const building = await screen.findByRole('link', { name: 'আজকের নির্মাণ' });
      expect(building).toHaveAttribute('href', `/my-projects/${ID}/construction`);
      // the day's building is the one thing to do now; a new application stays beside the rest
      expect(building).toHaveStyle(MAIN);
      expect(screen.getByRole('link', { name: 'নতুন আবেদন' })).not.toHaveStyle(MAIN);
    } else {
      await act(async () => {});
      expect(screen.queryByRole('link', { name: 'আজকের নির্মাণ' })).toBeNull();
    }
  });
});

describe('the consent to the rules', () => {
  it('walks every part, then accepts with the version and the parts, and opens the project', async () => {
    serve();
    const user = userEvent.setup();
    const { container } = openProject();
    expect(await screen.findByText('সময়মতো উপস্থিত থাকুন')).toBeInTheDocument();
    const next = () => screen.getByRole('button', { name: 'পরের ধাপ' });
    // each part is confirmed before the next one opens
    expect(next()).toBeDisabled();
    await expectNoAxeViolations(container);
    for (const words of [
      'সময়মতো উপস্থিত থাকুন',
      'তালিকা মিলিয়ে বিতরণ',
      'অনিয়মে অ্যাসাইনমেন্ট শেষ',
    ]) {
      expect(screen.getByText(words)).toBeInTheDocument();
      await user.click(screen.getByText('আমি পড়েছি এবং মেনে চলব'));
      await user.click(next());
    }
    const accept = screen.getByRole('button', { name: 'সম্মতি দিন' });
    expect(accept).toBeDisabled();
    await user.click(screen.getByText('আমি রাজি এবং এই প্রকল্পে কাজ করতে আগ্রহী'));
    await user.click(accept);
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0]).toEqual({
      rulesVersion: 2,
      decision: 'accepted',
      parts: ['volunteer_duties', 'implementation_process', 'misconduct'],
    });
    // the project now shows its work facts and the applications counted against the limit
    expect(await screen.findByText('7টি দেওয়া হয়েছে, আরও 43টি দেওয়া যাবে')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'আমার টিম' })).toHaveAttribute(
      'href',
      `/my-projects/${ID}/team`,
    );
  }, 20_000);

  it('offers no team to a volunteer who cannot lead one', async () => {
    serve({ consentStatus: 'accepted', leadsTeam: false });
    openProject();
    expect(await screen.findByText('7টি দেওয়া হয়েছে, আরও 43টি দেওয়া যাবে')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'আমার টিম' })).not.toBeInTheDocument();
  });

  it('asks the Local দায়ী part while dawah is on', async () => {
    serve({ dawahEnabled: true }, [
      PARTS[0]!,
      PARTS[1]!,
      { part: 'daee_duties', text: text('প্রতিদিন ক্লাস নিন') },
      PARTS[2]!,
    ]);
    openProject();
    const steps = await screen.findByRole('list', { name: 'নিয়মাবলির ধাপ' });
    expect(within(steps).getByText('স্থানীয় দায়ীর দায়িত্ব')).toBeInTheDocument();
  });

  it('keeps the project waiting on a refusal', async () => {
    serve();
    const user = userEvent.setup();
    openProject();
    await user.click(await screen.findByRole('button', { name: 'প্রত্যাখ্যান করুন' }));
    await waitFor(() =>
      expect(answers).toEqual([{ rulesVersion: 2, decision: 'refused', parts: [] }]),
    );
    expect(
      await screen.findByText(
        'আপনি নিয়মাবলি প্রত্যাখ্যান করেছেন; প্রকল্পটি সম্মতির অপেক্ষায় থাকবে।',
      ),
    ).toBeInTheDocument();
  });

  it('says so when the rules changed meanwhile', async () => {
    serve({}, [PARTS[0]!]);
    consentStatus = 409;
    const user = userEvent.setup();
    openProject();
    await user.click(await screen.findByText('আমি পড়েছি এবং মেনে চলব'));
    await user.click(screen.getByRole('button', { name: 'পরের ধাপ' }));
    await user.click(screen.getByText('আমি রাজি এবং এই প্রকল্পে কাজ করতে আগ্রহী'));
    consentStatus = 409;
    await user.click(screen.getByRole('button', { name: 'সম্মতি দিন' }));
    expect(
      await screen.findByText('নিয়মাবলি বদলেছে। নতুন নিয়মাবলি আবার পড়ুন।'),
    ).toBeInTheDocument();
  });
});

describe('the team', () => {
  it('adds a volunteer registered under the main volunteer', async () => {
    serve({ consentStatus: 'accepted' });
    const writes: { path: string; body: unknown }[] = [];
    server.use(
      http.get(`*/api/v1/me/projects/${ID}/team`, () =>
        HttpResponse.json({
          data: {
            members: [
              {
                volunteerId: member,
                displayName: 'সাকিব হাসান',
                type: 'general',
                consentStatus: 'pending',
                addedAt: '2026-10-17T05:00:00Z',
              },
            ],
            candidates: [{ volunteerId: candidate, displayName: 'নাঈম ইসলাম', type: 'general' }],
          },
          meta: {},
        }),
      ),
      http.post(`*/api/v1/me/projects/${ID}/team`, async ({ request }) => {
        writes.push({ path: 'add', body: await request.json() });
        return HttpResponse.json(
          { data: { members: [], candidates: [] }, meta: {} },
          { status: 201 },
        );
      }),
      http.post(`*/api/v1/me/projects/${ID}/team/:volunteerId/remove`, ({ params }) => {
        writes.push({ path: 'remove', body: params.volunteerId });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const { container } = renderApp(<TeamPage />, 'bn', {
      path: '/my-projects/:projectId/team',
      initialPath: `/my-projects/${ID}/team`,
    });
    expect(await screen.findByText('সাকিব হাসান')).toBeInTheDocument();
    expect(screen.getByText('সম্মতির অপেক্ষায়')).toBeInTheDocument();
    await expectNoAxeViolations(container);
    await user.click(screen.getByText('নাঈম ইসলাম'));
    await user.click(screen.getByRole('button', { name: 'টিমে যোগ করুন' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ path: 'add', body: { memberVolunteerIds: [candidate] } });
    expect(
      await screen.findByText(
        'টিমে যোগ করা হয়েছে। প্রত্যেকে নিয়মাবলিতে সম্মতি দিলে কাজ শুরু করবেন।',
      ),
    ).toBeInTheDocument();
  });

  it('removes a member from the team', async () => {
    serve({ consentStatus: 'accepted' });
    const removed: unknown[] = [];
    server.use(
      http.get(`*/api/v1/me/projects/${ID}/team`, () =>
        HttpResponse.json({
          data: {
            members: [
              {
                volunteerId: member,
                displayName: 'সাকিব হাসান',
                type: 'general',
                consentStatus: 'accepted',
                addedAt: '2026-10-17T05:00:00Z',
              },
            ],
            candidates: [],
          },
          meta: {},
        }),
      ),
      http.post(`*/api/v1/me/projects/${ID}/team/:volunteerId/remove`, ({ params }) => {
        removed.push(params.volunteerId);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderApp(<TeamPage />, 'bn', {
      path: '/my-projects/:projectId/team',
      initialPath: `/my-projects/${ID}/team`,
    });
    await user.click(await screen.findByRole('button', { name: 'সাকিব হাসান-কে টিম থেকে সরান' }));
    await waitFor(() => expect(removed).toEqual([member]));
    expect(await screen.findByText('সাকিব হাসান-কে টিম থেকে সরানো হয়েছে।')).toBeInTheDocument();
  });
});
