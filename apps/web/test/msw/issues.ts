import { http, HttpResponse } from 'msw';
import { server } from './server';

// The issue log of a project as the API answers it: the list, the summary, one issue with its
// history, the people it may be given to, a new issue and the steps. Test data only.
export const PROJECT_ID = '01900000-0000-7000-8000-0000000000c1';
const id = (n: number) => `01900000-0000-7000-8000-00000000d${String(n).padStart(3, '0')}`;
export const ROFIQ = { id: id(1), name: 'রফিক হাসান' };
export const NASRIN = { id: id(2), name: 'নাসরিন সুলতানা' };

const MATERIAL = { code: 'material', label: { bn: 'মালামাল', en: 'Materials' } };
const LAND = { code: 'land', label: { bn: 'জমি', en: 'Land' } };

const BASE = {
  projectId: PROJECT_ID,
  type: MATERIAL,
  raisedBy: ROFIQ,
  assignedTo: null,
  resolution: null,
  application: { id: id(50), appNo: 'APP-2026-00011', beneficiaryName: 'আমেনা খাতুন' },
  photos: [],
  mayAssign: false,
  mayResolve: false,
  mayReopen: false,
  createdAt: '2026-12-14T04:00:00.000Z',
  updatedAt: '2026-12-14T04:00:00.000Z',
};
const RAISED = {
  action: 'raised',
  by: ROFIQ,
  at: '2026-12-14T04:00:00.000Z',
  assignee: null,
  text: null,
};

/** A new issue the office may give to a person. */
export const NEW_ISSUE = {
  ...BASE,
  id: id(10),
  status: 'new',
  description: 'ইট এখনো আসেনি, তাই গাঁথুনি বন্ধ।',
  mayAssign: true,
  version: '"i10-1"',
  history: [RAISED],
};

/** An issue somebody was given, which this reader may solve. */
export const HELD_ISSUE = {
  ...BASE,
  id: id(11),
  status: 'in_progress',
  type: LAND,
  description: 'জমির সীমানা নিয়ে আপত্তি উঠেছে।',
  assignedTo: NASRIN,
  mayResolve: true,
  version: '"i11-2"',
  history: [
    RAISED,
    {
      action: 'assigned',
      by: ROFIQ,
      at: '2026-12-14T06:00:00.000Z',
      assignee: NASRIN,
      text: null,
    },
  ],
};

/** A solved issue this reader may open again. */
export const SOLVED_ISSUE = {
  ...BASE,
  id: id(12),
  status: 'resolved',
  description: 'রড কম এসেছে।',
  assignedTo: NASRIN,
  application: null,
  resolution: { text: 'বাকি রড পাঠানো হয়েছে।', by: NASRIN, at: '2026-12-15T04:00:00.000Z' },
  mayReopen: true,
  version: '"i12-3"',
  history: [
    RAISED,
    {
      action: 'resolved',
      by: NASRIN,
      at: '2026-12-15T04:00:00.000Z',
      assignee: null,
      text: 'বাকি রড পাঠানো হয়েছে।',
    },
  ],
};

type Row = Record<string, unknown> & { id: string; status: string };

/** What the page asked the server, for the tests to read. */
export interface IssuesAsked {
  list: Record<string, string>[];
  raised: Record<string, unknown>[];
  steps: { id: string; step: string; ifMatch: string | null; body: unknown }[];
  /** The searches for a person to give an issue to. */
  people: (string | null)[];
}

/** Serves the issue routes and records what the page asked. */
export function serveIssues({
  issues = [NEW_ISSUE, HELD_ISSUE, SOLVED_ISSUE],
  mayRaise = false,
  refusal,
}: {
  issues?: Row[];
  mayRaise?: boolean;
  /** The status a step is refused with: the issue is no longer as it was read. */
  refusal?: 409 | 412;
} = {}): IssuesAsked {
  const asked: IssuesAsked = { list: [], raised: [], steps: [], people: [] };
  const rows = [...issues];
  const ok = (data: unknown, status = 200) =>
    HttpResponse.json({ data, meta: { requestId: 'r' } }, { status });
  const failed = (status: number, code: string) =>
    HttpResponse.json({ error: { code, message: code, details: [] } }, { status });
  const count = (status: string) => rows.filter((r) => r.status === status).length;
  server.use(
    http.get(`*/api/v1/projects/${PROJECT_ID}/issues/summary`, () =>
      ok({
        counts: {
          new: count('new'),
          in_progress: count('in_progress'),
          resolved: count('resolved'),
        },
        types: [MATERIAL, LAND],
        mayRaise,
      }),
    ),
    http.get(`*/api/v1/projects/${PROJECT_ID}/issues`, ({ request }) => {
      const query = Object.fromEntries(new URL(request.url).searchParams);
      asked.list.push(query);
      const shown = rows.filter((r) =>
        query.status === 'open' ? r.status !== 'resolved' : r.status === query.status,
      );
      return HttpResponse.json({ data: shown, meta: { total: shown.length, requestId: 'r' } });
    }),
    http.post(`*/api/v1/projects/${PROJECT_ID}/issues`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      asked.raised.push(body);
      const made = { ...NEW_ISSUE, id: id(13), description: String(body.description) };
      rows.push(made);
      return ok(made, 201);
    }),
    http.get('*/api/v1/issues/:id/assignees', ({ request }) => {
      asked.people.push(new URL(request.url).searchParams.get('q'));
      return ok([
        { userId: NASRIN.id, name: NASRIN.name, role: 'procurement_team' },
        { userId: ROFIQ.id, name: ROFIQ.name, role: 'volunteer_paid' },
      ]);
    }),
    http.get('*/api/v1/issues/:id', ({ params }) => {
      const row = rows.find((r) => r.id === params.id);
      return row ? ok(row) : failed(404, 'resource.not_found');
    }),
    http.post('*/api/v1/issues/:id/:step', async ({ params, request }) => {
      asked.steps.push({
        id: String(params.id),
        step: String(params.step),
        ifMatch: request.headers.get('If-Match'),
        body: await request.json(),
      });
      if (refusal) return failed(refusal, 'conflict.stale_version');
      return ok(rows.find((r) => r.id === params.id));
    }),
  );
  return asked;
}
