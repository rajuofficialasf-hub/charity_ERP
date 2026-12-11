import { http, HttpResponse } from 'msw';
import { DHAKA, SESSION, VOLUNTEER } from './dashboard';
import { server } from './server';

// The monitoring alerts as the API answers them: the list of a session, the list across the
// sessions and the close by hand. Test data only.
export const PERSON = '01900000-0000-7000-8000-0000000000f1';
export const OTHER_SESSION = '01900000-0000-7000-8000-0000000000c9';
const CLOSER = '01900000-0000-7000-8000-0000000000f9';

const DAY_MS = 86_400_000;
/** A moment that many whole days ago, whenever the test runs. */
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS - 3_600_000).toISOString();

const PROJECT = {
  id: SESSION,
  code: 'WNT',
  year: 2026,
  name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
};

const BLANK = {
  severity: 'warning',
  status: 'open',
  project: PROJECT,
  area: null,
  volunteer: null,
  figures: {},
  people: null,
  photos: null,
  resolvedAt: null,
  resolvedBy: null,
  resolutionNote: null,
  byHand: false,
  mayClose: false,
};

/** The stock account of a closed session did not balance: a person closes it with a comment. */
export const UNBALANCED = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000a001',
  kind: 'stock_unbalanced',
  severity: 'critical',
  figures: { difference: 5 },
  raisedAt: daysAgo(0),
  updatedAt: daysAgo(0),
  byHand: true,
  mayClose: true,
  version: '"a1-1"',
};

/** Applications waiting for review in an area: the system closes it once none waits. */
export const WAITING = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000a002',
  kind: 'review_waiting',
  area: { id: DHAKA, level: 'division', name: { bn: 'ঢাকা', en: 'Dhaka' } },
  figures: { count: 12, days: 7 },
  raisedAt: daysAgo(3),
  updatedAt: daysAgo(1),
  version: '"a2-4"',
};

/** A volunteer's repeated attempts on known identities, with the people named to this reader. */
export const ATTEMPTS = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000a003',
  kind: 'identity_attempts',
  volunteer: { id: VOLUNTEER, name: 'করিম উদ্দিন' },
  figures: { count: 3 },
  people: [{ beneficiaryId: PERSON, benNo: 'BEN-000123', name: 'রহিমা বেগম' }],
  raisedAt: daysAgo(1),
  updatedAt: daysAgo(1),
  version: '"a3-2"',
};

/** Damaged goods an official recorded without their photo, which this reader may add. */
export const DAMAGED = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000a005',
  kind: 'damaged_goods',
  area: { id: DHAKA, level: 'division', name: { bn: 'ঢাকা', en: 'Dhaka' } },
  photos: { activityId: '01900000-0000-7000-8000-00000000b005', in: false, mayAdd: true },
  raisedAt: daysAgo(0),
  updatedAt: daysAgo(0),
  byHand: true,
  version: '"a5-1"',
};

/** Damaged goods of another session, closed by a person with a comment. */
export const CLOSED = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000a004',
  kind: 'damaged_goods',
  status: 'resolved',
  project: {
    id: OTHER_SESSION,
    code: 'IFT',
    year: 2026,
    name: { bn: 'ইফতার বিতরণ', en: 'Iftar distribution' },
  },
  volunteer: { id: VOLUNTEER, name: 'করিম উদ্দিন' },
  raisedAt: '2026-11-20T05:00:00.000Z',
  updatedAt: '2026-11-22T05:00:00.000Z',
  resolvedAt: '2026-11-22T05:00:00.000Z',
  resolvedBy: { id: CLOSER, name: 'আয়েশা সিদ্দিকা' },
  resolutionNote: 'নতুন মাল পাঠানো হয়েছে',
  byHand: true,
  version: '"a4-2"',
};

export const OPEN_ALERTS = [UNBALANCED, WAITING, ATTEMPTS];

type Row = Record<string, unknown> & { id: string; kind: string; project: { id: string } };

/** What the pages asked the server, for the tests to read. */
export interface AlertsAsked {
  /** The query of each read of the session's alerts and of the list across the sessions. */
  session: string[];
  list: string[];
  /** Each close as it arrived. */
  closes: { id: string; ifMatch: string | null; comment: unknown }[];
}

export interface AlertsServed {
  open?: Row[];
  resolved?: Row[];
  /** The alerts in all, when the server holds more than the page it answers. */
  total?: number;
  /** The status a close is refused with: the alert is no longer as it was read. */
  closeRefusal?: 409 | 412;
}

/**
 * Serves the alerts of the session and of every session, and the close: a closed alert leaves
 * the open ones and joins the closed ones, as the next read shows.
 */
export function serveAlerts(served: AlertsServed = {}): AlertsAsked {
  const asked: AlertsAsked = { session: [], list: [], closes: [] };
  let open = [...(served.open ?? OPEN_ALERTS)];
  let resolved = [...(served.resolved ?? [CLOSED])];
  const page = (request: Request, projectId?: string) => {
    const query = new URL(request.url).searchParams;
    const session = projectId ?? query.get('projectId');
    const rows = (query.get('status') === 'resolved' ? resolved : open).filter(
      (a) =>
        (!session || a.project.id === session) &&
        (!query.get('kind') || a.kind === query.get('kind')),
    );
    const limit = Number(query.get('limit') ?? 25);
    const start = (Number(query.get('page') ?? 1) - 1) * limit;
    return HttpResponse.json({
      data: rows.slice(start, start + limit),
      meta: { total: served.total ?? rows.length },
    });
  };
  server.use(
    http.get(`*/api/v1/projects/${SESSION}/alerts`, ({ request }) => {
      asked.session.push(new URL(request.url).search);
      return page(request, SESSION);
    }),
    http.get('*/api/v1/alerts', ({ request }) => {
      asked.list.push(new URL(request.url).search);
      return page(request);
    }),
    http.post('*/api/v1/alerts/:alertId/close', async ({ request, params }) => {
      const id = String(params.alertId);
      const body = (await request.json()) as { comment?: unknown };
      asked.closes.push({ id, ifMatch: request.headers.get('if-match'), comment: body.comment });
      const alert = open.find((a) => a.id === id);
      if (served.closeRefusal || !alert) {
        // the scan reached the alert first: the next read shows it as it stands now
        open = open.filter((a) => a.id !== id);
        return HttpResponse.json(
          {
            error: {
              code: 'request.precondition_failed',
              messageKey: 'errors.request.precondition_failed',
              message: 'তথ্যটি এর মধ্যে বদলে গেছে',
              requestId: 'req_a',
            },
          },
          { status: served.closeRefusal ?? 409 },
        );
      }
      const closed = {
        ...alert,
        status: 'resolved',
        resolvedAt: new Date().toISOString(),
        resolvedBy: { id: CLOSER, name: 'আয়েশা সিদ্দিকা' },
        resolutionNote: body.comment,
        mayClose: false,
      };
      open = open.filter((a) => a.id !== id);
      resolved = [closed, ...resolved];
      return HttpResponse.json({ data: closed, meta: {} });
    }),
  );
  return asked;
}
