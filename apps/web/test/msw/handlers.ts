import { http, HttpResponse } from 'msw';

/**
 * Default request handlers for component tests. Real handlers are typed from docs/api/openapi.yaml
 * as screens are built (docs/testing/TEST_STRATEGY.md, "Pyramid and tools"); this sample proves the
 * wiring.
 */
export const PUBLIC_SETTINGS = {
  defaultLanguage: 'bn',
  organisation: {
    foundationName: { bn: 'আস-সুন্নাহ ফাউন্ডেশন', en: 'As-Sunnah Foundation' },
    departmentName: {
      bn: 'চ্যারিটি এন্ড সোশ্যাল সার্ভিস ডিপার্টমেন্ট',
      en: 'Charity & Social Service Department',
    },
    address: { bn: 'ঢাকা', en: 'Dhaka' },
    phone: '01700000000',
    email: 'contact@example.org',
  },
};

/** A data set with nothing in it, as the server answers a volunteer without projects. */
/** The one project a test volunteer has consented to, unless a test answers their projects itself. */
export const DEFAULT_MY_PROJECT = {
  projectId: '01900000-0000-7000-8000-00000000c0de',
  consentStatus: 'accepted',
};

export const EMPTY_SNAPSHOT = {
  serverTime: '2026-10-31T10:00:00.000Z',
  nextSince: '2026-10-31T09:59:00.000Z',
  nextAfterId: null,
  hasMore: false,
  projects: [],
  formVersions: [],
  applications: [],
  applicationIds: [],
  distribution: [],
  construction: [],
  issues: [],
  visits: [],
  animals: [],
  waitingConsentProjectIds: [],
  locationsVersion: '0.0',
};

/** The shipped workflow templates as `GET /workflows` lists them. */
const flow = (
  key: string,
  version: number,
  en: string,
  projects: string[],
  components: string[],
  limitRequired = true,
) => ({ key, version, title: { bn: en, en }, projects, components, limitRequired });
export const WORKFLOWS = [
  flow(
    'advance_voucher',
    7,
    'Advance + construction + voucher',
    ['safe_water'],
    [
      'application_form',
      'volunteer_assignment',
      'stages',
      'issue_log',
      'beneficiary_payment',
      'vouchers',
      'rating_criteria',
    ],
  ),
  flow(
    'construction',
    8,
    'Construction',
    ['semi_pucca_house', 'tin_house'],
    [
      'application_form',
      'volunteer_assignment',
      'site_verification',
      'stages',
      'issue_log',
      'follow_up',
      'rating_criteria',
    ],
  ),
  flow(
    'distribution',
    8,
    'Distribution',
    ['winter_clothing', 'iftar', 'meat_distribution'],
    [
      'application_form',
      'volunteer_assignment',
      'dispatch_receive',
      'distribution',
      'volunteer_expenses',
      'rating_criteria',
    ],
  ),
  flow(
    'implementation_evidence',
    6,
    'Implementation + evidence + follow-up',
    ['self_reliance'],
    [
      'application_form',
      'volunteer_assignment',
      'site_verification',
      'dawah',
      'exams',
      'beneficiary_payment',
      'materials_placard',
      'vouchers',
      'follow_up',
      'rating_criteria',
    ],
  ),
  flow(
    'open_application_visit',
    7,
    'Open application + visit',
    ['tree_planting'],
    [
      'application_form',
      'public_link',
      'volunteer_assignment',
      'dispatch_receive',
      'site_verification',
      'volunteer_expenses',
      'rating_criteria',
    ],
    false,
  ),
  flow(
    'qurbani',
    10,
    'Beneficiary + donor + animal',
    ['qurbani'],
    [
      'application_form',
      'volunteer_assignment',
      'dispatch_receive',
      'distribution',
      'volunteer_expenses',
      'donors_animals',
      'rating_criteria',
    ],
  ),
];

/** The components a project of a shipped workflow starts with, as its template lists them. */
export const componentsOf = (key: string): string[] =>
  WORKFLOWS.find((w) => w.key === key)?.components ?? [];

export const handlers = [
  // the screens that make and set up a project read the workflows they may be made from
  http.get('*/api/v1/workflows', () =>
    HttpResponse.json({ data: WORKFLOWS, meta: { requestId: 'test' } }),
  ),
  http.get('*/api/v1/ping-sample', () => HttpResponse.json({ data: { pong: true } })),
  // the sync engine asks a volunteer's projects before a data set while the phone holds none: a
  // test volunteer has consented to one unless a test says otherwise
  http.get('*/api/v1/me/projects', () =>
    HttpResponse.json({ data: [{ ...DEFAULT_MY_PROJECT }], meta: {} }),
  ),
  // every screen sits under the language provider, which reads the public settings
  http.get('*/api/v1/public/settings', () =>
    HttpResponse.json({ data: PUBLIC_SETTINGS, meta: { requestId: 'test' } }),
  ),
  // the bell of every signed-in page asks for the unread count
  http.get('*/api/v1/notifications/unread-count', () =>
    HttpResponse.json({ data: { count: 0 }, meta: { requestId: 'test' } }),
  ),
  // the home asks what waits for the person and shows the latest notifications
  http.get('*/api/v1/me/attention', () =>
    HttpResponse.json({ data: [], meta: { requestId: 'test' } }),
  ),
  http.get('*/api/v1/notifications', () =>
    HttpResponse.json({
      data: [],
      meta: { requestId: 'test', nextCursor: null, prevCursor: null, unreadCount: 0 },
    }),
  ),
  // an official's home lists the running projects with the figures of their cards
  http.get('*/api/v1/projects', () =>
    HttpResponse.json({
      data: [],
      meta: { requestId: 'test', nextCursor: null, prevCursor: null },
    }),
  ),
  http.get('*/api/v1/project-series', () =>
    HttpResponse.json({ data: [], meta: { requestId: 'test' } }),
  ),
  // the sync engine of a signed-in volunteer pulls the data set and the locations master
  http.get('*/api/v1/sync/snapshot', () =>
    HttpResponse.json({ data: EMPTY_SNAPSHOT, meta: { requestId: 'test' } }),
  ),
  http.get('*/api/v1/locations/all', () =>
    HttpResponse.json({ data: [], meta: { requestId: 'test' } }),
  ),
];
