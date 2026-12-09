import { http, HttpResponse } from 'msw';
import { server } from './server';

// The problem reports as the API answers them: the send and its photo, the own list, the readers'
// list and the moves. Test data only.
const REPORTER = '01900000-0000-7000-8000-0000000000e1';
const RESOLVER = '01900000-0000-7000-8000-0000000000e2';

const BLANK = {
  pagePath: '/my-projects',
  appVersion: '1.2.0',
  userAgent: 'Mozilla/5.0 (Linux; Android 13)',
  language: 'bn',
  reporter: { id: REPORTER, name: 'করিম উদ্দিন', kind: 'volunteer', roles: [] },
  photo: null,
  resolution: null,
  mayManage: false,
};

/** A new report a reader may take up or resolve. */
export const NEW_REPORT = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000b001',
  status: 'new',
  description: 'ছবি তোলার পর পাঠান চাপলে কিছু হয় না।',
  mayManage: true,
  version: '"b1-1"',
  createdAt: '2026-12-08T04:00:00.000Z',
  updatedAt: '2026-12-08T04:00:00.000Z',
};

/** A report resolved with a comment for its reporter. */
export const RESOLVED_REPORT = {
  ...BLANK,
  id: '01900000-0000-7000-8000-00000000b002',
  status: 'resolved',
  description: 'আবেদনের তালিকা খুলছে না।',
  resolution: {
    comment: 'অ্যাপের নতুন সংস্করণে ঠিক করা হয়েছে। একবার রিফ্রেশ করুন।',
    by: { id: RESOLVER, name: 'আয়েশা সিদ্দিকা' },
    at: '2026-12-08T09:00:00.000Z',
  },
  version: '"b2-3"',
  createdAt: '2026-12-07T04:00:00.000Z',
  updatedAt: '2026-12-08T09:00:00.000Z',
};

type Row = Record<string, unknown> & { id: string; status: string };

/** What the pages asked the server, for the tests to read. */
export interface ReportsAsked {
  /** Each report sent, as it arrived. */
  sent: unknown[];
  /** Each photo sent: the report and the type. */
  photos: { id: string; type: string | null }[];
  /** The query of each read of the readers' list. */
  list: string[];
  /** Each move as it arrived. */
  moves: { id: string; ifMatch: string | null; body: unknown }[];
}

export interface ReportsServed {
  /** The caller's own reports. */
  mine?: Row[];
  /** The readers' reports, every status. */
  all?: Row[];
  /** The status a move is refused with: the report is no longer as it was read. */
  moveRefusal?: 409 | 412;
}

const page = (rows: Row[]) =>
  HttpResponse.json({
    data: rows,
    meta: { limit: 25, total: rows.length, nextCursor: null, prevCursor: null, requestId: 'r' },
  });

/** Serves the report routes and records what the pages asked. */
export function serveReports(served: ReportsServed = {}): ReportsAsked {
  const asked: ReportsAsked = { sent: [], photos: [], list: [], moves: [] };
  server.use(
    http.post('*/api/v1/problem-reports', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      asked.sent.push(body);
      return HttpResponse.json(
        { data: { ...NEW_REPORT, ...body, mayManage: false }, meta: { requestId: 'r' } },
        { status: 201 },
      );
    }),
    http.put('*/api/v1/problem-reports/:id/photo', ({ params, request }) => {
      asked.photos.push({ id: String(params.id), type: request.headers.get('Content-Type') });
      return HttpResponse.json(
        { data: { fileId: '01900000-0000-7000-8000-00000000f001' }, meta: { requestId: 'r' } },
        { status: 201 },
      );
    }),
    http.get('*/api/v1/me/problem-reports', () => page(served.mine ?? [])),
    http.get('*/api/v1/problem-reports', ({ request }) => {
      const query = new URL(request.url).searchParams;
      asked.list.push(query.toString());
      const status = query.get('status') ?? 'new';
      return page((served.all ?? []).filter((r) => r.status === status));
    }),
    http.post('*/api/v1/problem-reports/:id/status', async ({ params, request }) => {
      const body = (await request.json()) as { status: string; comment?: string };
      asked.moves.push({
        id: String(params.id),
        ifMatch: request.headers.get('If-Match'),
        body,
      });
      if (served.moveRefusal)
        return HttpResponse.json(
          {
            error: {
              code: 'precondition.failed',
              messageKey: 'errors.precondition.failed',
              message: 'The record changed.',
              requestId: 'r',
            },
          },
          { status: served.moveRefusal },
        );
      const row = (served.all ?? []).find((r) => r.id === params.id);
      return HttpResponse.json({ data: { ...row, status: body.status }, meta: { requestId: 'r' } });
    }),
  );
  return asked;
}
