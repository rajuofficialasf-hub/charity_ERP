import { http, HttpResponse } from 'msw';
import { componentsOf } from './handlers';
import { server } from './server';

// A session's summary tab as the API answers it: the session, its project with its sessions, the
// whole session's counts, the dashboard's figures and tables, the account and the stock account.
// Test data only.
export const SESSION = '01900000-0000-7000-8000-0000000000c1';
export const SIBLING = '01900000-0000-7000-8000-0000000000c2';
export const SERIES = '01900000-0000-7000-8000-0000000000d1';
export const PROGRAM = '01900000-0000-7000-8000-0000000000b1';
export const DHAKA = '01900000-0000-7000-8000-0000000000a1';
export const GAZIPUR = '01900000-0000-7000-8000-0000000000a2';
export const VOLUNTEER = '01900000-0000-7000-8000-0000000000e1';

export const ACCOUNT = {
  projectId: SESSION,
  planned: '3000000',
  used: '450000',
  remaining: '2550000',
  exceededBy: '0.00',
  beneficiaryCost: {
    costPerBeneficiary: '1500',
    targetBeneficiaries: 2000,
    approved: '1290000',
    spent: '450000',
  },
  operationalExpenses: { claimed: '0', verified: '0', paid: '0' },
  buckets: {
    allocated: '3000000',
    approved: '1290000',
    spent: '450000',
    beneficiary_support: '0',
    advance: '0',
    actual_expense: '0',
    voucher_submitted: '0',
    voucher_verified: '0',
    returned: '0',
    expense_claimed: '0',
    expense_paid: '0',
  },
  fund: null,
};

export const COUNTS = {
  applications: 1240,
  approved: 860,
  completed: 420,
  waiting: 37,
  waitlisted: 12,
  volunteers: 48,
  districts: 6,
  target: 2000,
  daysLeft: 45,
};

export const FIGURES = {
  projectId: SESSION,
  status: 'active',
  reach: 'whole',
  applications: 1240,
  approved: 860,
  funnel: [
    { state: 'needs_verification', count: 3 },
    { state: 'submitted', count: 37 },
    { state: 'under_review', count: 20 },
    { state: 'reviewed', count: 300 },
    { state: 'approved', count: 200 },
    { state: 'implementation', count: 240 },
    { state: 'completed', count: 420 },
    { state: 'closed', count: 0 },
  ],
  waitlisted: 12,
  rejected: 8,
  distribution: { distributed: 420, photosMissing: 15, absentOrLater: 9, notDistributed: 4 },
  volunteers: { active: 48, teams: 7 },
};

export const AREAS = [
  {
    locationId: DHAKA,
    level: 'division',
    name: { bn: 'ঢাকা', en: 'Dhaka' },
    target: 1200,
    applications: 700,
    approved: 510,
    distributed: 260,
    volunteers: 30,
  },
  {
    locationId: GAZIPUR,
    level: 'district',
    name: { bn: 'গাজীপুর', en: 'Gazipur' },
    target: null,
    applications: 540,
    approved: 350,
    distributed: 160,
    volunteers: 18,
  },
];

export const VOLUNTEERS = [
  {
    volunteerId: VOLUNTEER,
    name: 'করিম উদ্দিন',
    region: { id: DHAKA, name: { bn: 'ঢাকা', en: 'Dhaka' } },
    applications: 50,
    approved: 41,
    distributed: 30,
    lastWorkAt: '2026-12-01T06:30:00.000Z',
  },
];

const CELLS = {
  sent: 500,
  received: 480,
  distributed: 420,
  remaining: 55,
  damaged: 5,
  shortage: 0,
  difference: 0,
  balanced: true,
};

export const STOCK = {
  total: CELLS,
  volunteers: [{ ...CELLS, volunteerId: VOLUNTEER, volunteerName: 'করিম উদ্দিন', remainder: null }],
};

const denied = () =>
  HttpResponse.json(
    {
      error: {
        code: 'permission.denied',
        messageKey: 'errors.permission.denied',
        message: 'অনুমতি নেই',
        requestId: 'req_d',
      },
    },
    { status: 403 },
  );

/** What the page asked the server, for the tests to read. */
export interface Asked {
  summary: number;
  account: number;
  stock: number;
  /** The query of each read of the figures, the area table and the volunteer table. */
  figures: string[];
  areas: string[];
  volunteers: string[];
}

export interface Served {
  /** Fields of the session over the active distribution session. */
  project?: Record<string, unknown>;
  counts?: Record<string, unknown>;
  /** The dashboard's figures, or `null` for a reader the server refuses the dashboard. */
  figures?: Record<string, unknown> | null;
  /** The sessions of the session's project, newest first. */
  sessions?: Record<string, unknown>[];
  /** The account, or `null` for a reader the server refuses it. */
  account?: Record<string, unknown> | null;
  /** The rows of the area table in all, to page them. */
  areaTotal?: number;
  /** The session's open alerts, or `null` for a reader the server refuses them. */
  alerts?: Record<string, unknown>[] | null;
}

const queryOf = (request: Request) => new URL(request.url).search;

/** Serves a session's summary tab and notes what the page asks. */
export function serveSession(served: Served = {}): Asked {
  const asked: Asked = { summary: 0, account: 0, stock: 0, figures: [], areas: [], volunteers: [] };
  const figures = served.figures === undefined ? FIGURES : served.figures;
  const account = served.account === undefined ? ACCOUNT : served.account;
  server.use(
    http.get(`*/api/v1/projects/${SESSION}`, () =>
      HttpResponse.json({
        data: {
          id: SESSION,
          code: 'WNT',
          year: 2026,
          name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
          status: 'active',
          workflowKey: 'distribution',
          // a window that holds today whenever the test runs
          applyFrom: '2020-01-01',
          applyTo: '2099-12-31',
          perVolunteerLimit: 50,
          dawahEnabled: false,
          programId: PROGRAM,
          seriesId: SERIES,
          periodFrom: '2026-06',
          periodTo: '2027-07',
          sessionLabel: '2026-27',
          targetBeneficiaries: 2000,
          budgetPlanned: '3000000.00',
          activatedAt: '2026-06-02T04:00:00Z',
          components: componentsOf(String(served.project?.workflowKey ?? 'distribution')),
          ...served.project,
        },
        meta: { etag: '"p1"' },
      }),
    ),
    http.get(`*/api/v1/project-series/${SERIES}`, () =>
      HttpResponse.json({
        data: {
          id: SERIES,
          programId: PROGRAM,
          code: 'WNT',
          name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
          description: null,
          coverFileId: null,
          sessionCount: 1,
          beneficiaries: 0,
          current: null,
          canCreate: true,
          program: { id: PROGRAM, name: { bn: 'হিউম্যানিটেরিয়ান প্রোগ্রাম', en: 'Humanitarian' } },
          sessions: served.sessions ?? [],
        },
        meta: {},
      }),
    ),
    http.get(`*/api/v1/projects/${SESSION}/summary`, () => {
      asked.summary += 1;
      return HttpResponse.json({ data: served.counts ?? COUNTS, meta: {} });
    }),
    http.get('*/api/v1/program-cards', () =>
      HttpResponse.json({
        data: [
          {
            id: PROGRAM,
            code: 'HUM',
            name: { bn: 'হিউম্যানিটেরিয়ান প্রোগ্রাম', en: 'Humanitarian' },
            description: null,
            coverFileId: null,
            active: true,
            pm: null,
            rpms: { people: [], total: 0 },
            projects: 1,
            runningProjects: 1,
            beneficiaries: 0,
            applications: 0,
            volunteers: 0,
            canCreate: false,
          },
        ],
        meta: {},
      }),
    ),
    http.get(`*/api/v1/projects/${SESSION}/account`, () => {
      asked.account += 1;
      return account ? HttpResponse.json({ data: account, meta: {} }) : denied();
    }),
    http.get(`*/api/v1/projects/${SESSION}/dashboard`, ({ request }) => {
      asked.figures.push(queryOf(request));
      return figures ? HttpResponse.json({ data: figures, meta: {} }) : denied();
    }),
    http.get(`*/api/v1/projects/${SESSION}/dashboard/areas`, ({ request }) => {
      asked.areas.push(queryOf(request));
      return HttpResponse.json({ data: AREAS, meta: { total: served.areaTotal ?? AREAS.length } });
    }),
    http.get(`*/api/v1/projects/${SESSION}/dashboard/volunteers`, ({ request }) => {
      asked.volunteers.push(queryOf(request));
      return HttpResponse.json({ data: VOLUNTEERS, meta: { total: VOLUNTEERS.length } });
    }),
    // none open unless the test serves some (`serveAlerts` of `./alerts` serves the whole of them)
    http.get(`*/api/v1/projects/${SESSION}/alerts`, () =>
      served.alerts === null
        ? denied()
        : HttpResponse.json({
            data: served.alerts ?? [],
            meta: { total: served.alerts?.length ?? 0 },
          }),
    ),
    http.get(`*/api/v1/projects/${SESSION}/stock`, () => {
      asked.stock += 1;
      return HttpResponse.json({ data: STOCK, meta: {} });
    }),
    // the area filter's lists: the divisions, and nothing below them
    http.get('*/api/v1/locations', ({ request }) =>
      HttpResponse.json({
        data: new URL(request.url).searchParams.get('parentId')
          ? []
          : [{ id: DHAKA, name: { bn: 'ঢাকা', en: 'Dhaka' } }],
        meta: { requestId: 'r' },
      }),
    ),
  );
  return asked;
}
