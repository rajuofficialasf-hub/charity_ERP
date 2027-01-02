import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, ME, refreshAs, renderApp } from '../../../test/auth';
import { definition, field, section } from '../../../test/forms';
import { stubScreen } from '../../../test/match-media';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { ApplicationReviewPage } from './ApplicationReviewPage';
import { ApplicationsPage } from './ApplicationsPage';
import type { CommentReason } from './applications-api';
import { bn, type MessageKey } from '@css/shared/i18n';
import { expectOnScreenColumns, serveExports, tickedColumns } from '../../../test/msw/exports';
import { fakeUploadServer } from '../../../test/upload-server';

// a visit photo goes up as chosen: no compression and no metadata in the test's browser
vi.mock('../../lib/compress', () => ({ compressImage: vi.fn(async (file: File) => file) }));
vi.mock('../../lib/photo-meta', () => ({
  readPhotoMeta: vi.fn(async () => ({ capturedAt: null, gps: null })),
}));

// The office's application screens: the list with its filters in the address and the bulk
// actions, and the review page with the signals, the answers, the steps with their actors, the
// change log and the decisions with their texts. Test data only.
const EXECUTIVE: Me = { ...ME, roles: ['project_executive'] };
const DAEE: Me = { ...ME, roles: ['official_daee'] };
const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const PROJECT = '01900000-0000-7000-8000-0000000000c1';
const VERSION = '01900000-0000-7000-8000-0000000000c2';
const A1 = '01900000-0000-7000-8000-0000000000e1';
const A2 = '01900000-0000-7000-8000-0000000000e2';
const DISTRICT = '01900000-0000-7000-8000-0000000000a2';
const DIVISION = '01900000-0000-7000-8000-0000000000a1';
const UNION = '01900000-0000-7000-8000-0000000000a4';
const form = {
  id: VERSION,
  formId: '01900000-0000-7000-8000-0000000000c4',
  versionNo: 1,
  status: 'published',
  publishedAt: '2026-10-01T00:00:00Z',
  ...definition(
    section(
      'office',
      [field('office_note', 'short_text', { label: { bn: 'অফিসের নোট', en: 'Office note' } })],
      {
        visibility: 'official_only',
      },
    ),
  ),
};
const envelope = (data: unknown, etag = '"v1"') =>
  HttpResponse.json({ data, meta: { requestId: 'r', etag } });
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  appNo: 'WC-2026-00012',
  projectId: PROJECT,
  beneficiaryId: '01900000-0000-7000-8000-0000000000b1',
  beneficiaryName: 'নমুনা উপকারভোগী',
  ownerVolunteerId: '01900000-0000-7000-8000-0000000000d1',
  status: 'submitted',
  stage: null,
  outcome: null,
  flags: [],
  districtId: DISTRICT,
  unionId: UNION,
  districtName: { bn: 'নমুনা জেলা', en: 'Sample district' },
  unionName: { bn: 'নমুনা ইউনিয়ন', en: 'Sample union' },
  submittedAt: '2026-11-02T10:00:00Z',
  waitingDays: 3,
  etag: '"v1"',
  ...over,
});
const record = (over: Record<string, unknown> = {}) => ({
  ...row(A1),
  formVersionId: VERSION,
  createdByUserId: null,
  identityKind: 'nid',
  rejectionMessage: null,
  decisionComment: null,
  answers: [
    { fieldKey: 'nid_or_birth_reg', repeatIndex: 0, value: { t: 'short_text', v: '1234567890' } },
    { fieldKey: 'mobile', repeatIndex: 0, value: { t: 'phone', v: '01711111111' } },
    { fieldKey: 'name', repeatIndex: 0, value: { t: 'short_text', v: 'নমুনা উপকারভোগী' } },
    {
      fieldKey: 'father_or_husband_name',
      repeatIndex: 0,
      value: { t: 'short_text', v: 'নমুনা পিতা' },
    },
    { fieldKey: 'gender', repeatIndex: 0, value: { t: 'single_select', v: 'female' } },
    {
      fieldKey: 'address',
      repeatIndex: 0,
      value: {
        t: 'bd_address',
        division_id: '01900000-0000-7000-8000-0000000000a1',
        district_id: DISTRICT,
        upazila_id: '01900000-0000-7000-8000-0000000000a3',
        union_id: UNION,
      },
    },
    { fieldKey: 'village', repeatIndex: 0, value: { t: 'short_text', v: 'নমুনা গ্রাম' } },
    { fieldKey: 'office_note', repeatIndex: 0, value: { t: 'short_text', v: 'যাচাই হয়েছে' } },
  ],
  reviewedAt: null,
  approvedAt: null,
  familyDuplicateWarnings: [],
  familyMemberSignals: [],
  familyMemberSignalsTotal: 0,
  samePersonSignals: [],
  samePersonSignalsTotal: 0,
  mergedTwins: [],
  availableActions: ['review', 'delete'],
  decisionHints: {},
  totalScore: null,
  scoreItems: null,
  form,
  ...over,
});
/** The comment the server asks for, naming why. */
const commentAsked = (reason: CommentReason) =>
  HttpResponse.json(
    {
      error: {
        code: 'workflow.comment_required',
        messageKey: 'errors.workflow.comment_required',
        message: 'এই সিদ্ধান্তে মন্তব্য লিখুন।',
        requestId: 'req_test',
        details: [{ path: reason, code: 'workflow.comment_required', message: 'মন্তব্য লিখুন' }],
      },
    },
    { status: 422 },
  );

const unlockOf = (over: Record<string, unknown> = {}) => ({
  id: '01900000-0000-7000-8000-0000000000f1',
  applicationId: A1,
  fieldKey: 'village',
  repeatIndex: 0,
  state: 'updated',
  oldValue: { t: 'short_text', v: 'নমুনা গ্রাম' },
  newValue: { t: 'short_text', v: 'নতুন গ্রাম' },
  reason: 'গ্রামের নাম ভুল',
  openedBy: 'u-rpm',
  openedAt: '2026-11-04T10:00:00Z',
  enteredBy: 'u-volunteer',
  enteredAt: '2026-11-05T10:00:00Z',
  decidedBy: null,
  decidedAt: null,
  decision: null,
  decisionReason: null,
  mayFill: false,
  mayDecide: true,
  mayCancel: true,
  ...over,
});

let listCalls: string[];
let bulkBodies: unknown[];
let acted: { action: string; body: unknown }[];
let patched: { ifMatch: string | null; body: unknown }[];
let pulls: { key: string | null; body: unknown }[];
/** The approvals the room was asked about, and what it answers next. */
let roomCounts: number[];
let room: {
  target: number | null;
  approved: number;
  targetRoom: number | null;
  warnings: string[];
};
function serve(
  rows: unknown[] = [row(A1), row(A2, { appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন' })],
  quotas: unknown[] = [],
) {
  listCalls = [];
  bulkBodies = [];
  acted = [];
  patched = [];
  pulls = [];
  roomCounts = [];
  room = { target: 100, approved: 10, targetRoom: 90, warnings: [] };
  server.use(
    http.get(`*/api/v1/projects/${PROJECT}/approval-room`, ({ request }) => {
      roomCounts.push(Number(new URL(request.url).searchParams.get('count')));
      return envelope(room);
    }),
    http.get(`*/api/v1/projects/${PROJECT}/quotas`, () =>
      HttpResponse.json({ data: quotas, meta: { requestId: 'r' } }),
    ),
    http.post(`*/api/v1/projects/${PROJECT}/waitlist/pull-next`, async ({ request }) => {
      pulls.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
      return envelope({ id: A2, appNo: 'WC-2026-00013' });
    }),
    http.get(`*/api/v1/projects/${PROJECT}/waitlist/next`, () =>
      envelope({ id: A2, appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন', totalScore: 35 }),
    ),
    http.get('*/api/v1/locations', () => HttpResponse.json({ data: [], meta: { requestId: 'r' } })),
    http.get(`*/api/v1/projects/${PROJECT}`, () =>
      envelope({
        id: PROJECT,
        code: 'WC',
        year: 2026,
        name: { bn: 'শীতবস্ত্র', en: 'Winter' },
        status: 'active',
      }),
    ),
    http.get(`*/api/v1/projects/${PROJECT}/applications`, ({ request }) => {
      listCalls.push(new URL(request.url).search);
      return HttpResponse.json({
        data: rows,
        meta: { requestId: 'r', nextCursor: null, prevCursor: null, total: rows.length },
      });
    }),
    http.post(`*/api/v1/projects/${PROJECT}/bulk/review`, async ({ request }) => {
      const body = (await request.json()) as { rows: { clientUuid: string }[] };
      bulkBodies.push(body);
      return HttpResponse.json({
        data: {
          results: body.rows.map((r, i) => ({
            clientUuid: r.clientUuid,
            result: i === 0 ? 'done' : 'failed',
            code: i === 0 ? null : 'conflict.stale_version',
            serverId: null,
            status: i === 0 ? 'under_review' : null,
            stage: null,
          })),
        },
        meta: { requestId: 'r' },
      });
    }),
    http.get(`*/api/v1/applications/${A1}`, () => envelope(record())),
    http.get(`*/api/v1/applications/${A1}/timeline`, () =>
      envelope([
        {
          id: 't1',
          at: '2026-11-02T10:00:00Z',
          action: 'application.submit',
          from: 'draft',
          to: 'submitted',
          automatic: false,
          actor: { id: 'u1', name: 'নমুনা স্বেচ্ছাসেবক' },
          reason: null,
          comment: null,
          message: null,
        },
      ]),
    ),
    http.get(`*/api/v1/applications/${A1}/changes`, () =>
      HttpResponse.json({
        data: [
          {
            id: 'c1',
            field: 'office_note',
            kind: 'review_edit',
            oldValue: null,
            newValue: { t: 'short_text', v: 'যাচাই হয়েছে' },
            reason: null,
            createdAt: '2026-11-03T10:00:00Z',
          },
        ],
        meta: { requestId: 'r', nextCursor: null, prevCursor: null },
      }),
    ),
    http.patch(`*/api/v1/applications/${A1}`, async ({ request }) => {
      const body = await request.json();
      patched.push({ ifMatch: request.headers.get('If-Match'), body });
      if (patched.length > 1) return apiError(412, 'conflict.stale_version', 'পুরনো সংস্করণ');
      return envelope(
        record({ status: 'under_review', availableActions: ['send_for_approval'] }),
        '"v2"',
      );
    }),
    http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
      const body = await request.json().catch(() => ({}));
      acted.push({ action: String(params.action), body });
      if (params.action === 'approve')
        return apiError(412, 'conflict.stale_version', 'পুরনো সংস্করণ');
      if (params.action === 'send_for_approval')
        return apiError(403, 'auth.forbidden', 'এই কাজের অনুমতি আপনার নেই।');
      return envelope(
        record({ status: 'under_review', availableActions: ['send_for_approval'] }),
        '"v2"',
      );
    }),
  );
}

beforeEach(() => {
  resetClientForTests();
});

const openList = (initialPath = `/admin/projects/${PROJECT}/applications`) =>
  renderApp(<ApplicationsPage />, 'bn', {
    path: '/admin/projects/:projectId/applications',
    initialPath,
  });
const openReview = (locale: 'bn' | 'en' = 'bn') =>
  renderApp(<ApplicationReviewPage />, locale, {
    path: '/admin/applications/:applicationId',
    initialPath: `/admin/applications/${A1}`,
  });

describe('the list', () => {
  it('offers the export, with the table’s own columns ticked first, in its order', async () => {
    refreshAs(EXECUTIVE);
    // an official sees the score, so the page shows its column
    serve([row(A1, { totalScore: 42 })]);
    const { columnUrls } = serveExports('applications');
    const user = userEvent.setup();
    openList();
    // the application number sits in the person's cell
    await expectOnScreenColumns(
      user,
      'applications',
      (id) => `applications.office.column.${id === 'app_no' ? 'person' : id}` as MessageKey,
    );
    expect(columnUrls[0]?.searchParams.get('projectId')).toBe(PROJECT);
  });

  it('exports the rows the list shows, with the filters its API reads', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const { bodies } = serveExports('applications');
    const user = userEvent.setup();
    openList(
      `/admin/projects/${PROJECT}/applications?status=submitted&divisionId=${DIVISION}&districtId=${DISTRICT}`,
    );
    await user.click(await screen.findByRole('button', { name: 'এক্সপোর্ট' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(tickedColumns(dialog).length).toBeGreaterThan(0));
    await user.click(within(dialog).getByRole('button', { name: 'এক্সপোর্ট শুরু করুন' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    // the division only narrows the page's address picker; the list's API never reads it
    expect(bodies[0]).toMatchObject({
      kind: 'applications',
      projectId: PROJECT,
      filters: { status: 'submitted', districtId: DISTRICT },
    });
    expect((bodies[0] as { filters: Record<string, string> }).filters).not.toHaveProperty(
      'divisionId',
    );
  });

  it('keeps the filters in the address, lists the rows and starts the review of the ticked ones in one request', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const view = openList(`/admin/projects/${PROJECT}/applications?status=submitted`);
    expect(await screen.findByRole('heading', { level: 2, name: 'আবেদন' })).toBeInTheDocument();
    expect((await screen.findAllByText('WC-2026-00012')).length).toBeGreaterThan(0);
    await waitFor(() => expect(listCalls[0]).toContain('status=submitted'));
    expect(listCalls[0]).toContain('include=total');
    // the area is named from the row, in the reader's language
    expect(
      within(await screen.findByRole('table')).getAllByText('নমুনা ইউনিয়ন, নমুনা জেলা').length,
    ).toBeGreaterThan(0);
    // the ticked rows take one request; the outcome counts the rows that moved and the ones that did not
    const grid = await screen.findByRole('table');
    // the bar holds its place before the first tick, so the rows do not move under the finger
    expect(screen.getByText('একসঙ্গে কাজ করতে সারিতে টিক দিন')).toBeInTheDocument();
    await user.click(await within(grid).findByRole('checkbox', { name: /নমুনা উপকারভোগী/ }));
    await user.click(within(grid).getByRole('checkbox', { name: /দ্বিতীয় জন/ }));
    expect(screen.getByText('2টি বেছে নেওয়া হয়েছে')).toBeInTheDocument();
    // no separate start of the review: the ticked rows go for approval in one press
    expect(screen.queryByRole('button', { name: 'রিভিউ শুরু' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }));
    expect(await screen.findByText('1টি হয়েছে, 1টি হয়নি')).toBeInTheDocument();
    expect(bulkBodies).toHaveLength(1);
    expect(bulkBodies[0]).toMatchObject({
      action: 'send_for_approval',
      rows: [
        { applicationId: A1, ifMatch: '"v1"' },
        { applicationId: A2, ifMatch: '"v1"' },
      ],
    });
    await expectNoAxeViolations(view.container);
  });

  it('chooses every application of the filter and sends them fifty at a time, leaving out what cannot go', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const id = (i: number) => `01900000-0000-7000-8000-${String(i).padStart(12, '0')}`;
    // 120 applications match; the last one already awaits approval and cannot be sent again
    const all = Array.from({ length: 120 }, (_, i) =>
      row(id(i + 1), { status: i === 119 ? 'reviewed' : 'submitted', beneficiaryName: `জন ${i}` }),
    );
    const sent: number[] = [];
    server.use(
      http.get(`*/api/v1/projects/${PROJECT}/applications`, ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('limit') !== '100')
          return HttpResponse.json({
            data: all.slice(0, 2),
            meta: { requestId: 'r', nextCursor: null, prevCursor: null, total: 120 },
          });
        const after = url.searchParams.get('cursor');
        const data = after ? all.slice(100) : all.slice(0, 100);
        return HttpResponse.json({
          data,
          meta: { requestId: 'r', nextCursor: after ? null : 'c2', prevCursor: null },
        });
      }),
      http.post(`*/api/v1/projects/${PROJECT}/bulk/review`, async ({ request }) => {
        const body = (await request.json()) as { action: string; rows: { clientUuid: string }[] };
        expect(body.action).toBe('send_for_approval');
        sent.push(body.rows.length);
        return HttpResponse.json({
          data: {
            results: body.rows.map((r) => ({
              clientUuid: r.clientUuid,
              result: 'done',
              code: null,
              serverId: null,
              status: 'reviewed',
              stage: null,
            })),
          },
          meta: { requestId: 'r' },
        });
      }),
    );
    openList();
    const grid = await screen.findByRole('table');
    await user.click(await within(grid).findByRole('checkbox', { name: /জন 0/ }));
    await user.click(within(grid).getByRole('checkbox', { name: /জন 1/ }));
    await user.click(screen.getByRole('button', { name: 'এই তালিকার সব 120টি বাছুন' }));
    expect(screen.getByText('এই তালিকার সব 120টি বাছাই করা হয়েছে')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }));
    expect(
      await screen.findByText(
        '119টি হয়েছে, 0টি হয়নি 1টি আবেদন এই কাজের অবস্থায় ছিল না, তাই পাঠানো হয়নি।',
      ),
    ).toBeInTheDocument();
    expect(sent).toEqual([50, 50, 19]);
  });

  it('sends the district and the union of the address path only, and takes the approval of ticked reviewed rows', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve([
      row(A1, { status: 'reviewed' }),
      row(A2, { appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন', status: 'reviewed' }),
    ]);
    openList(
      `/admin/projects/${PROJECT}/applications?divisionId=d1&districtId=${DISTRICT}&upazilaId=u1&unionId=${UNION}`,
    );
    await waitFor(() => expect(listCalls).toHaveLength(1));
    expect(listCalls[0]).toContain(`districtId=${DISTRICT}`);
    expect(listCalls[0]).toContain(`unionId=${UNION}`);
    expect(listCalls[0]).not.toContain('divisionId');
    expect(listCalls[0]).not.toContain('upazilaId');
    const grid = await screen.findByRole('table');
    await user.click(await within(grid).findByRole('checkbox', { name: /নমুনা উপকারভোগী/ }));
    await user.click(within(grid).getByRole('checkbox', { name: /দ্বিতীয় জন/ }));
    expect(screen.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    // the approval of the ticked rows asks first
    const ask = await screen.findByRole('alertdialog', {
      name: 'বাছাই করা 2টি আবেদন অনুমোদন করবেন?',
    });
    expect(bulkBodies).toHaveLength(0);
    await user.click(within(ask).getByRole('button', { name: 'অনুমোদন করুন' }));
    await waitFor(() => expect(bulkBodies).toHaveLength(1));
    expect(bulkBodies[0]).toMatchObject({ action: 'approve' });
  });

  it('tells before a bulk approval how many go past the target, and sends without a comment', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve([
      row(A1, { status: 'reviewed' }),
      row(A2, { appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন', status: 'reviewed' }),
      row('01900000-0000-7000-8000-0000000000e3', {
        appNo: 'WC-2026-00014',
        beneficiaryName: 'তৃতীয় জন',
        status: 'reviewed',
      }),
    ]);
    room = { target: 10, approved: 9, targetRoom: 1, warnings: ['over_target'] };
    openList();
    const grid = await screen.findByRole('table');
    for (const name of [/নমুনা উপকারভোগী/, /দ্বিতীয় জন/, /তৃতীয় জন/])
      await user.click(await within(grid).findByRole('checkbox', { name }));
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    const ask = await screen.findByRole('alertdialog', {
      name: 'বাছাই করা 3টি আবেদন অনুমোদন করবেন?',
    });
    expect(
      await within(ask).findByText('বাছাই করা 3টির মধ্যে 2টি লক্ষ্যের বাইরে যাবে।'),
    ).toBeInTheDocument();
    expect(roomCounts).toContain(3);
    expect(within(ask).getByRole('textbox', { name: 'মন্তব্য (ঐচ্ছিক)' })).toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'অনুমোদন করুন' }));
    await waitFor(() => expect(bulkBodies).toHaveLength(1));
    expect(bulkBodies[0]).toMatchObject({ action: 'approve' });
    expect(bulkBodies[0]).not.toHaveProperty('comment');
  });

  it('keeps the refused rows ticked with their reason, and sends them again with one comment', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const A3 = '01900000-0000-7000-8000-0000000000e3';
    serve([
      row(A1, { status: 'reviewed' }),
      row(A2, { appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন', status: 'reviewed' }),
      row(A3, { appNo: 'WC-2026-00014', beneficiaryName: 'তৃতীয় জন', status: 'reviewed' }),
    ]);
    const sent: {
      action: string;
      comment?: string;
      rows: { clientUuid: string; applicationId: string }[];
    }[] = [];
    server.use(
      http.post(`*/api/v1/projects/${PROJECT}/bulk/review`, async ({ request }) => {
        const body = (await request.json()) as (typeof sent)[number];
        sent.push(body);
        // the first row is approved; a full quota asks the other two for a comment
        return HttpResponse.json({
          data: {
            results: body.rows.map((r) => {
              const asked = !body.comment && r.applicationId !== A1;
              return {
                clientUuid: r.clientUuid,
                result: asked ? 'failed' : 'done',
                code: asked ? 'workflow.comment_required' : null,
                serverId: r.applicationId,
                status: asked ? null : 'implementation',
                stage: null,
              };
            }),
          },
          meta: { requestId: 'r' },
        });
      }),
    );
    const view = openList();
    const grid = await screen.findByRole('table');
    for (const name of [/নমুনা উপকারভোগী/, /দ্বিতীয় জন/, /তৃতীয় জন/])
      await user.click(await within(grid).findByRole('checkbox', { name }));
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'অনুমোদন করুন' }));
    expect(await screen.findByText('1টি হয়েছে, 2টি হয়নি')).toBeInTheDocument();
    // the reason is told once for the batch and on each refused row, which stays ticked
    expect(
      screen.getByText('2টি: মন্তব্য লাগবে (এলাকার কোটা পূর্ণ, স্কোরের ক্রমের বাইরে বা একই মানুষ)'),
    ).toBeInTheDocument();
    // the list reads its rows again after the batch
    await waitFor(() =>
      expect(within(screen.getByRole('table')).getAllByText('মন্তব্য লাগবে')).toHaveLength(2),
    );
    const after = screen.getByRole('table');
    expect(screen.getByText('2টি বেছে নেওয়া হয়েছে')).toBeInTheDocument();
    expect(within(after).getByRole('checkbox', { name: /দ্বিতীয় জন/ })).toBeChecked();
    expect(within(after).getByRole('checkbox', { name: /নমুনা উপকারভোগী/ })).not.toBeChecked();
    // the retry needs the comment first
    const retry = screen.getByRole('button', { name: 'মন্তব্য দিয়ে আবার চেষ্টা' });
    expect(retry).toBeDisabled();
    await user.type(
      screen.getByRole('textbox', { name: 'সবগুলোর জন্য একটি মন্তব্য' }),
      'এলাকার চাহিদা বেশি',
    );
    await user.click(retry);
    expect(await screen.findByText('2টি হয়েছে, 0টি হয়নি')).toBeInTheDocument();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({
      action: 'approve',
      comment: 'এলাকার চাহিদা বেশি',
      rows: [
        { applicationId: A2, ifMatch: '"v1"' },
        { applicationId: A3, ifMatch: '"v1"' },
      ],
    });
    await waitFor(() =>
      expect(
        within(screen.getByRole('table')).queryByText('মন্তব্য লাগবে'),
      ).not.toBeInTheDocument(),
    );
    await expectNoAxeViolations(view.container);
  });

  it('orders by score on request, shows the score and the quotas, and pulls the next of an area in one request', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve(
      [
        row(A1, { totalScore: 60, status: 'reviewed' }),
        row(A2, { appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন', totalScore: 35 }),
      ],
      [
        {
          level: 'union',
          locationId: UNION,
          locationName: { bn: 'নমুনা ইউনিয়ন', en: 'Sample union' },
          target: 50,
          received: 72,
          approved: 40,
          full: false,
        },
        {
          level: 'union',
          locationId: '01900000-0000-7000-8000-0000000000a9',
          locationName: { bn: 'পূর্ণ ইউনিয়ন', en: 'Full union' },
          target: 10,
          received: 14,
          approved: 10,
          full: true,
        },
      ],
    );
    const view = openList(`/admin/projects/${PROJECT}/applications?sort=-score`);
    await waitFor(() => expect(listCalls[0]).toContain('sort=-score'));
    const grid = await screen.findByRole('table');
    expect(within(grid).getByRole('columnheader', { name: 'স্কোর' })).toBeInTheDocument();
    expect(within(grid).getByText('60')).toBeInTheDocument();
    const quotas = (await screen.findByRole('heading', { level: 2, name: 'এলাকার কোটা' })).closest(
      'section',
    )!;
    expect(within(quotas).getByText('লক্ষ্য 50 · এসেছে 72 · অনুমোদিত 40')).toBeInTheDocument();
    expect(within(quotas).getByText('কোটা পূর্ণ')).toBeInTheDocument();
    await user.click(within(quotas).getByRole('button', { name: 'পরেরজনকে আনুন (নমুনা ইউনিয়ন)' }));
    // the pull approves the next person, so it asks first, naming them, and sends nothing until then
    expect(await screen.findByText(/অনুমোদনের পর উত্তরগুলো লক হয়ে যাবে/)).toBeInTheDocument();
    expect(
      await screen.findByText('এবার আসবেন: দ্বিতীয় জন (WC-2026-00013), স্কোর 35'),
    ).toBeInTheDocument();
    // the area's quota is not full, so no comment is asked
    expect(screen.queryByRole('textbox', { name: /মন্তব্য/ })).toBeNull();
    expect(pulls).toHaveLength(0);
    await user.click(
      within(await screen.findByRole('dialog', { name: 'পরেরজনকে আনুন' })).getByRole('button', {
        name: 'পরেরজনকে আনুন',
      }),
    );
    expect(
      await screen.findByText('WC-2026-00013 অপেক্ষমাণ তালিকা থেকে অনুমোদিত হয়েছে।'),
    ).toBeInTheDocument();
    expect(pulls).toHaveLength(1);
    expect(pulls[0]?.body).toEqual({ areaId: UNION });
    expect(pulls[0]?.key).toBeTruthy();
    await expectNoAxeViolations(view.container);
  });

  it('asks the comment at once for a pull into a full quota, and sends it with the first press', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const FULL = '01900000-0000-7000-8000-0000000000a9';
    serve(
      [row(A1, { status: 'waitlisted' })],
      [
        {
          level: 'union',
          locationId: FULL,
          locationName: { bn: 'পূর্ণ ইউনিয়ন', en: 'Full union' },
          target: 10,
          received: 14,
          approved: 10,
          full: true,
        },
      ],
    );
    openList();
    await user.click(await screen.findByRole('button', { name: 'পরেরজনকে আনুন (পূর্ণ ইউনিয়ন)' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরেরজনকে আনুন' });
    expect(
      within(dialog).getByText('এই এলাকার কোটা পূর্ণ। তবু কেন অনুমোদন দিচ্ছেন?'),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'বাড়তি মালামাল');
    await user.click(within(dialog).getByRole('button', { name: 'পরেরজনকে আনুন' }));
    await waitFor(() => expect(pulls).toHaveLength(1));
    expect(pulls[0]?.body).toEqual({ areaId: FULL, comment: 'বাড়তি মালামাল' });
  });

  it('says when nobody waits before the pull is pressed', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve([row(A1, { status: 'reviewed' })]);
    server.use(http.get(`*/api/v1/projects/${PROJECT}/waitlist/next`, () => envelope(null)));
    openList();
    await user.click(await screen.findByRole('button', { name: 'পরেরজনকে আনুন' }));
    expect(
      await screen.findByText('এই এলাকার অপেক্ষমাণ তালিকায় এখন কেউ নেই।'),
    ).toBeInTheDocument();
  });

  it('keeps the page number in the address for the back button, and starts the search a link brings', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/projects/${PROJECT}/applications`, ({ request }) => {
        listCalls.push(new URL(request.url).search);
        return HttpResponse.json({
          data: [row(A1)],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null, total: 35 },
        });
      }),
    );
    const { router } = openList(
      `/admin/projects/${PROJECT}/applications?status=submitted&page=3&q=WC-2026-00012`,
    );
    await waitFor(() => expect(listCalls[0]).toContain('page=3'));
    expect(listCalls[0]).toContain('q=WC-2026-00012');
    expect(await screen.findByRole('searchbox')).toHaveValue('WC-2026-00012');
    // the term leaves the address once read; the filters and the page stay
    await waitFor(() => expect(router.state.location.search).toBe('?status=submitted&page=3'));
    await user.click(await screen.findByRole('button', { name: 'পাতা 2' }));
    await waitFor(() => expect(router.state.location.search).toBe('?status=submitted&page=2'));
    await waitFor(() => expect(listCalls.at(-1)).toContain('page=2'));
    await router.navigate(-1);
    // back on the page before, read again or from the cache
    await waitFor(() => expect(router.state.location.search).toBe('?status=submitted&page=3'));
    expect(
      await screen.findByRole('button', { name: 'পাতা 3', current: 'page' }),
    ).toBeInTheDocument();
  });

  it('names the area the list is filtered to when it has no target of its own, from its parent', async () => {
    refreshAs(EXECUTIVE);
    serve(
      [row(A1, { status: 'waitlisted' })],
      [
        {
          level: 'union',
          locationId: '01900000-0000-7000-8000-0000000000a9',
          locationName: { bn: 'অন্য ইউনিয়ন', en: 'Another union' },
          target: 10,
          received: 3,
          approved: 1,
          full: false,
        },
      ],
    );
    server.use(
      http.get('*/api/v1/locations', ({ request }) =>
        HttpResponse.json({
          data:
            new URL(request.url).searchParams.get('parentId') === 'u1'
              ? [{ id: UNION, name: { bn: 'নমুনা ইউনিয়ন', en: 'Sample union' } }]
              : [],
          meta: { requestId: 'r' },
        }),
      ),
    );
    openList(
      `/admin/projects/${PROJECT}/applications?divisionId=d1&districtId=${DISTRICT}&upazilaId=u1&unionId=${UNION}`,
    );
    expect(
      await screen.findByRole('button', { name: 'পরেরজনকে আনুন (নমুনা ইউনিয়ন)' }),
    ).toBeInTheDocument();
  });

  it('warns before a pull past the target, and pulls without a comment', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve([row(A1, { totalScore: null, status: 'waitlisted' })]);
    room = { target: 10, approved: 10, targetRoom: 0, warnings: ['over_target', 'over_budget'] };
    openList();
    await user.click(await screen.findByRole('button', { name: 'পরেরজনকে আনুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরেরজনকে আনুন' });
    expect(
      await within(dialog).findByText('অনুমোদিত আবেদন লক্ষ্যের 10 জন ছাড়িয়ে যাবে।'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('অনুমোদনের খরচ প্রকল্পের বাজেট ছাড়িয়ে যাবে।'),
    ).toBeInTheDocument();
    expect(roomCounts).toContain(1);
    await user.click(within(dialog).getByRole('button', { name: 'পরেরজনকে আনুন' }));
    await waitFor(() => expect(pulls).toHaveLength(1));
    expect(pulls[0]?.body).toEqual({});
  });

  it('shows no score for a form without points, and pulls for the whole project without quotas', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve([row(A1, { totalScore: null, status: 'waitlisted' })]);
    openList();
    const grid = await screen.findByRole('table');
    expect(within(grid).queryByRole('columnheader', { name: 'স্কোর' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'সাজানো' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'পরেরজনকে আনুন' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'পরেরজনকে আনুন' })).getByRole('button', {
        name: 'পরেরজনকে আনুন',
      }),
    );
    await waitFor(() => expect(pulls).toHaveLength(1));
    expect(pulls[0]?.body).toEqual({});
  });

  it('asks a comment when the pull meets a full quota, and sends it with a fresh key', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve([row(A1, { status: 'waitlisted' })]);
    server.use(
      http.post(`*/api/v1/projects/${PROJECT}/waitlist/pull-next`, async ({ request }) => {
        pulls.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        return pulls.length === 1
          ? commentAsked('quota_full')
          : envelope({ id: A1, appNo: 'WC-2026-00012' });
      }),
    );
    openList();
    await user.click(await screen.findByRole('button', { name: 'পরেরজনকে আনুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরেরজনকে আনুন' });
    await user.click(within(dialog).getByRole('button', { name: 'পরেরজনকে আনুন' }));
    expect(
      await within(dialog).findByText('এই এলাকার কোটা পূর্ণ। তবু কেন অনুমোদন দিচ্ছেন?'),
    ).toBeInTheDocument();
    await user.type(
      within(dialog).getByRole('textbox', { name: /মন্তব্য/ }),
      'বাড়তি মালামাল এসেছে',
    );
    await user.click(within(dialog).getByRole('button', { name: 'পরেরজনকে আনুন' }));
    expect(
      await screen.findByText('WC-2026-00012 অপেক্ষমাণ তালিকা থেকে অনুমোদিত হয়েছে।'),
    ).toBeInTheDocument();
    expect(pulls[1]?.body).toEqual({ comment: 'বাড়তি মালামাল এসেছে' });
    expect(pulls[1]?.key).not.toBe(pulls[0]?.key);
  });

  it('switches to the entries waiting for verification', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    openList();
    await screen.findByRole('table');
    await user.click(screen.getByRole('radio', { name: 'যাচাইয়ের অপেক্ষায়' }));
    await waitFor(() => expect(listCalls.at(-1)).toContain('status=needs_verification'));
  });

  it('marks a row sent to the Media Team, as the server tells it', async () => {
    refreshAs(EXECUTIVE);
    serve([row(A1, { mediaState: 'pending' }), row(A2, { appNo: 'WC-2026-00013' })]);
    openList();
    const grid = await screen.findByRole('table');
    expect(await within(grid).findAllByText(/^মিডিয়া:/)).toHaveLength(1);
  });

  it('refuses a volunteer the office screens', async () => {
    refreshAs(VOLUNTEER);
    serve();
    openList();
    expect(await screen.findByText('এই পাতায় আপনার প্রবেশাধিকার নেই।')).toBeInTheDocument();
  });
});

describe('the list of a tree planting session', () => {
  const VOLUNTEER_USER = '01900000-0000-7000-8000-0000000000d9';
  const treeRows = () => [
    row(A1, {
      appNo: 'TP-2026-00001',
      beneficiaryName: 'নমুনা বিদ্যালয়',
      kindCode: 'educational_institution',
      requestedUnits: 40,
      approvedUnits: null,
      ownerVolunteerId: null,
    }),
    row(A2, {
      appNo: 'TP-2026-00002',
      beneficiaryName: 'নমুনা বাগান',
      kindCode: 'personal_garden',
      requestedUnits: 12,
      approvedUnits: 10,
      status: 'approved',
    }),
  ];
  let given: { key: string | null; body: unknown }[];
  const serveTree = () => {
    given = [];
    serve(treeRows());
    server.use(
      http.get(`*/api/v1/projects/${PROJECT}`, () =>
        envelope({
          id: PROJECT,
          code: 'TP',
          year: 2026,
          name: { bn: 'বৃক্ষরোপণ', en: 'Tree planting' },
          status: 'active',
          workflowKey: 'open_application_visit',
        }),
      ),
      http.get('*/api/v1/reference-lists/application_kind_default', () =>
        envelope([
          {
            code: 'educational_institution',
            label: { bn: 'শিক্ষাপ্রতিষ্ঠান', en: 'Educational institution' },
          },
          { code: 'personal_garden', label: { bn: 'ব্যক্তিগত বাগান', en: 'Personal garden' } },
        ]),
      ),
      http.get(`*/api/v1/projects/${PROJECT}/volunteers`, () =>
        HttpResponse.json({
          data: [
            {
              id: '01900000-0000-7000-8000-0000000000d7',
              volunteerId: '01900000-0000-7000-8000-0000000000d8',
              userId: VOLUNTEER_USER,
              displayName: 'নমুনা স্বেচ্ছাসেবক',
              type: 'general',
              regionLocationId: DISTRICT,
              permissionSet: 'application_distribution',
              isPaid: false,
              consentStatus: 'accepted',
              consentAt: '2026-11-01T00:00:00Z',
              applicationsCounted: 3,
              assignedAt: '2026-11-01T00:00:00Z',
            },
            {
              id: '01900000-0000-7000-8000-0000000000da',
              volunteerId: '01900000-0000-7000-8000-0000000000db',
              userId: '01900000-0000-7000-8000-0000000000dc',
              displayName: 'সম্মতি বাকি',
              type: 'general',
              regionLocationId: DISTRICT,
              permissionSet: 'application_distribution',
              isPaid: false,
              consentStatus: 'pending',
              consentAt: null,
              applicationsCounted: 0,
              assignedAt: '2026-11-01T00:00:00Z',
            },
          ],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null },
        }),
      ),
      http.put(`*/api/v1/projects/${PROJECT}/application-volunteers`, async ({ request }) => {
        const body = (await request.json()) as {
          applications: { clientUuid: string }[];
        };
        given.push({ key: request.headers.get('Idempotency-Key'), body });
        return envelope({
          results: body.applications.map((r, i) => ({
            clientUuid: r.clientUuid,
            result: i === 0 ? 'done' : 'failed',
            code: i === 0 ? null : 'application.volunteer_given',
            serverId: null,
            status: null,
            stage: null,
          })),
        });
      }),
    );
  };

  it('shows each kind and its saplings, and filters by kind and by no volunteer', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serveTree();
    const view = openList();
    const grid = await screen.findByRole('table');
    expect(await within(grid).findByText('শিক্ষাপ্রতিষ্ঠান')).toBeInTheDocument();
    expect(within(grid).getByText('ব্যক্তিগত বাগান')).toBeInTheDocument();
    expect(within(grid).getByText('চাওয়া 40')).toBeInTheDocument();
    expect(within(grid).getByText('অনুমোদিত 10')).toBeInTheDocument();
    // each approval names its saplings, so the list takes no bulk approval and no one-click pull
    expect(screen.queryByRole('button', { name: 'অনুমোদন করুন' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'পরেরজনকে আনুন' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /ফিল্টার/ }));
    await user.click(screen.getByRole('combobox', { name: 'আবেদনের ধরন' }));
    await user.click(await screen.findByRole('option', { name: 'ব্যক্তিগত বাগান' }));
    await waitFor(() => expect(listCalls.at(-1)).toContain('kind=personal_garden'));
    await user.click(screen.getByRole('combobox', { name: 'স্বেচ্ছাসেবক' }));
    await user.click(await screen.findByRole('option', { name: 'স্বেচ্ছাসেবক দেওয়া হয়নি' }));
    await waitFor(() => expect(listCalls.at(-1)).toContain('withoutVolunteer=true'));
    expect(screen.getAllByText('আবেদনের ধরন: ব্যক্তিগত বাগান').length).toBeGreaterThan(0);
    await expectNoAxeViolations(view.container);
  });

  it('gives the ticked applications to a volunteer and tells the refused ones with their reason', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serveTree();
    openList();
    const grid = await screen.findByRole('table');
    await user.click(await within(grid).findByRole('checkbox', { name: /নমুনা বিদ্যালয়/ }));
    await user.click(within(grid).getByRole('checkbox', { name: /নমুনা বাগান/ }));
    await user.click(await screen.findByRole('button', { name: 'স্বেচ্ছাসেবককে দিন' }));
    const dialog = await screen.findByRole('dialog', {
      name: '2টি আবেদন স্বেচ্ছাসেবককে দিন',
    });
    const send = within(dialog).getByRole('button', { name: 'দিন' });
    expect(send).toBeDisabled();
    await user.click(await within(dialog).findByRole('combobox', { name: /স্বেচ্ছাসেবক/ }));
    // only a volunteer who agreed to the project's rules is offered
    expect(screen.queryByRole('option', { name: /সম্মতি বাকি/ })).toBeNull();
    await user.click(await screen.findByRole('option', { name: 'নমুনা স্বেচ্ছাসেবক · 3টি আবেদন' }));
    await user.click(send);
    await waitFor(() => expect(given).toHaveLength(1));
    expect(given[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(given[0]!.body).toEqual({
      volunteerUserId: VOLUNTEER_USER,
      applications: [
        { clientUuid: expect.any(String), applicationId: A1, ifMatch: '"v1"' },
        { clientUuid: expect.any(String), applicationId: A2, ifMatch: '"v1"' },
      ],
    });
    expect(await screen.findByText('1টি আবেদন স্বেচ্ছাসেবককে দেওয়া হয়েছে।')).toBeInTheDocument();
    expect(screen.getByText('1টি আবেদন দেওয়া যায়নি।')).toBeInTheDocument();
    expect(
      screen.getByText(
        'নমুনা বাগান: এই আবেদনের স্বেচ্ছাসেবক আগেই ঠিক করা আছে। অন্য কাউকে দিতে চাইলে ট্রান্সফার করুন।',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the review page', () => {
  it('tells a verified public entry as one, without the words that asked for its verification', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            flags: ['public_entry', 'existing_identity'],
            status: 'submitted',
            clientCreatedAt: '2026-10-30T08:15:00.000Z',
          }),
        ),
      ),
    );
    openReview();
    expect(
      await screen.findByText('পাবলিক লিংক থেকে এসেছে; অফিস যাচাই করেছে।'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/যাচাই করে প্রোফাইলে যুক্ত করুন/)).toBeNull();
    expect(screen.queryByText('এই নম্বরের একটি প্রোফাইল আগে থেকেই আছে।')).toBeNull();
    // filled on the visitor's device through the link, not taken on a volunteer's phone
    expect(screen.getByText('পাবলিক লিংক থেকে এসেছে')).toBeInTheDocument();
    expect(screen.queryByText('ফোনে নেওয়া হয়েছে')).toBeNull();
  });

  it('shows the signals, the official section, the steps with their actors, the change log, and only the allowed actions', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            flags: ['public_entry', 'existing_identity'],
            status: 'needs_verification',
            availableActions: ['reject_unverified'],
            familyDuplicateWarnings: [
              { beneficiaryId: 'b2', benNo: 'BEN-0000007', name: 'অন্য জন', matchedOn: ['mobile'] },
            ],
          }),
        ),
      ),
    );
    const view = openReview();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(screen.getByText('এই নম্বরের একটি প্রোফাইল আগে থেকেই আছে।')).toBeInTheDocument();
    expect(screen.getByText(/অন্য জন \(BEN-0000007\) — একই মোবাইল/)).toBeInTheDocument();
    // the official section is part of the office's reading
    expect(screen.getByText('যাচাই হয়েছে', { selector: 'dd' })).toBeInTheDocument();
    const steps = await screen.findByRole('list', { name: 'আবেদনের ধাপ' });
    expect(steps).toHaveTextContent('নমুনা স্বেচ্ছাসেবক');
    const log = await screen.findByRole('table', { name: 'পরিবর্তনের লগ' });
    expect(within(log).getByText('অফিসের নোট')).toBeInTheDocument();
    // a public entry offers its refusal with a reason, and no review
    expect(screen.getByRole('button', { name: 'এন্ট্রি বাতিল করুন' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'রিভিউ শুরু' })).not.toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it('names in the change log who changed, who opened and why, who decided, and marks an answer sent back', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const base = {
      kind: 'unlock',
      reason: 'গ্রামের নাম ভুল',
      createdAt: '2026-11-04T10:00:00Z',
      changedByName: 'করিম আরপিএম',
      requestedByName: 'করিম আরপিএম',
      enteredByName: 'নমুনা স্বেচ্ছাসেবক',
      decisionReason: null,
    };
    server.use(
      http.get(`*/api/v1/applications/${A1}/changes`, () =>
        HttpResponse.json({
          data: [
            {
              ...base,
              id: 'c3',
              field: 'village',
              oldValue: { t: 'short_text', v: 'নমুনা গ্রাম' },
              newValue: { t: 'short_text', v: 'ভুল গ্রাম' },
              decision: 'refused',
              decisionReason: 'গ্রাম মেলেনি',
              decidedByName: 'সেলিনা এক্সিকিউটিভ',
            },
            {
              ...base,
              id: 'c2',
              field: 'village',
              oldValue: { t: 'short_text', v: 'পুরনো গ্রাম' },
              newValue: { t: 'short_text', v: 'নমুনা গ্রাম' },
              decision: 'accepted',
              decidedByName: 'সেলিনা এক্সিকিউটিভ',
            },
            {
              id: 'c1',
              field: 'office_note',
              kind: 'review_edit',
              oldValue: null,
              newValue: { t: 'short_text', v: 'যাচাই হয়েছে' },
              reason: null,
              createdAt: '2026-11-03T10:00:00Z',
              changedByName: 'সেলিনা এক্সিকিউটিভ',
            },
          ],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null },
        }),
      ),
    );
    const view = openReview();
    const log = await screen.findByRole('table', { name: 'পরিবর্তনের লগ' });
    const rows = await within(log).findAllByRole('row');
    // the header, then the newest first
    const [returned, accepted, edited] = rows.slice(1);
    expect(returned).toHaveTextContent('ফেরত দেওয়া হয়েছে');
    expect(returned).toHaveTextContent('ফেরত দিয়েছেন: সেলিনা এক্সিকিউটিভ');
    expect(returned).toHaveTextContent('ফেরতের কারণ: গ্রাম মেলেনি');
    expect(accepted).toHaveTextContent('খুলেছেন: করিম আরপিএম');
    expect(accepted).toHaveTextContent('কারণ: গ্রামের নাম ভুল');
    expect(accepted).toHaveTextContent('নতুন উত্তর দিয়েছেন: নমুনা স্বেচ্ছাসেবক');
    expect(accepted).toHaveTextContent('গ্রহণ করেছেন: সেলিনা এক্সিকিউটিভ');
    expect(accepted).not.toHaveTextContent('ফেরত দেওয়া হয়েছে');
    expect(edited).toHaveTextContent('বদলেছেন: সেলিনা এক্সিকিউটিভ');
    await expectNoAxeViolations(view.container);
  });

  it('shows how often the person was helped before, by year and project, and none for a role that may not know', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const EARLIER = '01900000-0000-7000-8000-0000000000e1';
    const helpedBefore = {
      total: 3,
      firstYear: 2024,
      thisYear: 0,
      repeatedInYear: true,
      repeatedInProject: false,
      years: [
        {
          year: 2025,
          count: 2,
          projects: [
            { id: EARLIER, code: 'WC', nameBn: 'শীতবস্ত্র ২০২৫', nameEn: 'Winter 2025', count: 1 },
          ],
          unnamed: 1,
        },
        {
          year: 2024,
          count: 1,
          projects: [
            { id: EARLIER, code: 'WC', nameBn: 'শীতবস্ত্র ২০২৪', nameEn: 'Winter 2024', count: 1 },
          ],
          unnamed: 0,
        },
      ],
    };
    server.use(http.get(`*/api/v1/applications/${A1}`, () => envelope(record({ helpedBefore }))));
    const view = openReview();
    const card = (await screen.findByRole('heading', { name: 'আগে কতবার সাহায্য পেয়েছেন' }))
      .parentElement!.parentElement!;
    expect(within(card).getByText('মোট 3 বার সাহায্য পেয়েছেন')).toBeInTheDocument();
    expect(within(card).getByText('এক বছরে একাধিকবার')).toBeInTheDocument();
    expect(within(card).getByText('শীতবস্ত্র ২০২৫')).toBeInTheDocument();
    expect(within(card).getByText(/অন্য প্রকল্পে 1 বার/)).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it('says the person was not helped before, and shows nothing where the server sent no help', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            helpedBefore: {
              total: 0,
              firstYear: null,
              thisYear: 0,
              repeatedInYear: false,
              repeatedInProject: false,
              years: [],
            },
          }),
        ),
      ),
    );
    const first = openReview();
    expect(await screen.findByText('এর আগে কোনো সাহায্য পাননি।')).toBeInTheDocument();
    first.unmount();
    server.use(http.get(`*/api/v1/applications/${A1}`, () => envelope(record())));
    openReview();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'আগে কতবার সাহায্য পেয়েছেন' }),
    ).not.toBeInTheDocument();
  });

  it('names the earlier family and the same person with their level and links, tells only the level where they may not be opened, and counts the rest', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const HEAD = '01900000-0000-7000-8000-0000000000c1';
    const OTHER = '01900000-0000-7000-8000-0000000000c2';
    const signals = {
      familyMemberSignals: [
        {
          level: 'probable',
          relationships: [
            { code: 'nephew', name: { bn: 'ভাতিজা', en: 'nephew' } },
            { code: 'son', name: { bn: 'ছেলে', en: 'son' } },
          ],
          head: { beneficiaryId: HEAD, benNo: 'BEN-0000011', name: 'মোঃ হাবিব' },
        },
        { level: 'probable' },
      ],
      familyMemberSignalsTotal: 5,
      samePersonSignals: [
        {
          level: 'probable',
          matchedOn: ['name_father_village'],
          other: { beneficiaryId: OTHER, benNo: 'BEN-0000012', name: 'সোহেল মিয়া' },
        },
        { level: 'probable' },
      ],
      samePersonSignalsTotal: 2,
    };
    server.use(http.get(`*/api/v1/applications/${A1}`, () => envelope(record(signals))));
    const view = openReview();
    // one head once, every relationship its list gives joined by "or"
    expect(await screen.findByText(/সম্ভবত মোঃ হাবিব-এর ভাতিজা বা ছেলে/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'প্রোফাইল দেখুন (BEN-0000011)' })).toHaveAttribute(
      'href',
      `/admin/beneficiaries/${HEAD}`,
    );
    expect(screen.getByText('সম্ভবত অন্য এক উপকারভোগীর পরিবারের সদস্য')).toBeInTheDocument();
    // five families in all, two listed
    expect(screen.getByText('আরও 3টি')).toBeInTheDocument();
    expect(
      screen.getByText(
        /সম্ভবত একই ব্যক্তি: সোহেল মিয়া \(BEN-0000012\) — নাম, পিতা\/স্বামীর নাম ও গ্রাম মিলেছে/,
      ),
    ).toBeInTheDocument();
    const compare = screen.getByRole('link', { name: 'তুলনা করুন' });
    expect(compare.getAttribute('href')).toContain(`a=${row(A1).beneficiaryId}`);
    expect(compare.getAttribute('href')).toContain(`b=${OTHER}`);
    // the pair the viewer may not compare says no rule, names nobody and links nowhere
    expect(screen.getByText('অন্য একটি প্রোফাইলের সঙ্গে সম্ভবত একই ব্যক্তি')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'তুলনা করুন' })).toHaveLength(1);
    // each of the four says its level, as the duplicates list does
    expect(screen.getAllByText('সম্ভাব্য')).toHaveLength(4);
    // both pairs are listed: nothing more to count
    expect(screen.getAllByText(/^আরও \d+টি$/)).toHaveLength(1);
    await expectNoAxeViolations(view.container);
    view.unmount();
    openReview('en');
    expect(await screen.findByText(/Probably মোঃ হাবিব's nephew or son/)).toBeInTheDocument();
    expect(screen.getByText('Probably a family member of another beneficiary')).toBeInTheDocument();
    expect(screen.getByText('3 more')).toBeInTheDocument();
    expect(screen.getAllByText('Probable')).toHaveLength(4);
  });

  it('tells why a record from a phone waits, with the time it was taken', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            flags: ['late_sync', 'stale_form_version'],
            status: 'needs_verification',
            clientCreatedAt: '2026-10-30T08:15:00.000Z',
            availableActions: ['verify_create'],
          }),
        ),
      ),
    );
    openReview();
    await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' });
    expect(
      screen.getByText('শেষ তারিখের আগে ফোনে নেওয়া, পরে পাঠানো হয়েছে; দেখে যাচাই করুন।'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('ফর্মের পুরোনো সংস্করণে ফোনে নেওয়া; নতুন প্রশ্নগুলো দরকার কি না দেখুন।'),
    ).toBeInTheDocument();
    expect(screen.getByText('ফোনে নেওয়া হয়েছে', { selector: 'dt' })).toBeInTheDocument();
  });

  it('asks both texts for a rejection, tells of a stale version, and starts a review', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'reviewed', availableActions: ['approve', 'reject'] })),
      ),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'প্রত্যাখ্যান করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'আবেদন প্রত্যাখ্যান করুন' });
    expect(
      within(dialog).getByText('অফিসের কারণ স্বেচ্ছাসেবকের কাছে কখনো যায় না।'),
    ).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'প্রত্যাখ্যান করুন' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: /অফিসের কারণ/ }), 'আয় সীমার উপরে');
    expect(confirm).toBeDisabled();
    await user.type(
      within(dialog).getByRole('textbox', { name: /স্বেচ্ছাসেবকের জন্য বার্তা/ }),
      'এবার সম্ভব হলো না',
    );
    await user.click(confirm);
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({
      action: 'reject',
      body: { reason: 'আয় সীমার উপরে', message: 'এবার সম্ভব হলো না' },
    });
    expect(await screen.findByText('আবেদনটি প্রত্যাখ্যান করা হয়েছে।')).toBeInTheDocument();
    // the approval asks first, then meets a version that changed meanwhile
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' })).getByRole(
        'button',
        { name: 'অনুমোদন করুন' },
      ),
    );
    expect(
      await screen.findByText('আবেদনটি এর মধ্যে বদলেছে। সর্বশেষ তথ্য দেখতে আবার লোড করুন।'),
    ).toBeInTheDocument();
  });

  it('sends a submitted application for approval in one press and lets the official edit it first', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ availableActions: ['review', 'send_for_approval', 'delete'] })),
      ),
    );
    openReview();
    expect(await screen.findByRole('button', { name: 'উত্তর সম্পাদনা' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'রিভিউ শুরু' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }));
    await waitFor(() => expect(acted.at(-1)).toMatchObject({ action: 'send_for_approval' }));
  });

  it('answers the review checklist item by item, a problem with its comment, and says what is left', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const checklist = {
      required: true,
      items: [
        {
          code: 'identity',
          label: { bn: 'পরিচয় যাচাই', en: 'Identity checked' },
          result: 'ok',
          comment: null,
          checkedBy: { id: '01900000-0000-7000-8000-0000000000f1', name: 'নমুনা এক্সিকিউটিভ' },
          checkedAt: '2026-11-18T09:00:00Z',
        },
        ...(['address', 'eligibility'] as const).map((code) => ({
          code,
          label: { bn: code === 'address' ? 'ঠিকানা যাচাই' : 'যোগ্যতা যাচাই', en: code },
          result: null,
          comment: null,
          checkedBy: null,
          checkedAt: null,
        })),
      ],
    };
    const answered: { item: string; ifMatch: string | null; body: unknown }[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'under_review',
            availableActions: ['send_for_approval'],
            reviewChecklist: checklist,
          }),
        ),
      ),
      http.put(`*/api/v1/applications/${A1}/review-checks/:item`, async ({ params, request }) => {
        answered.push({
          item: String(params.item),
          ifMatch: request.headers.get('If-Match'),
          body: await request.json(),
        });
        return envelope(
          record({
            status: 'under_review',
            availableActions: ['send_for_approval'],
            reviewChecklist: checklist,
          }),
          '"v2"',
        );
      }),
    );
    const view = openReview();
    const card = within(
      (await screen.findByRole('heading', { name: 'রিভিউ চেকলিস্ট' })).closest('section')!,
    );
    expect(card.getByText('অনুমোদনের জন্য পাঠানোর আগে সব বিষয় দেখতে হবে।')).toBeInTheDocument();
    expect(card.getByText('2টি বিষয় বাকি')).toBeInTheDocument();
    expect(card.getByText(/নমুনা এক্সিকিউটিভ/)).toBeInTheDocument();
    // a fine item is answered with one press
    await user.click(
      within(card.getByRole('radiogroup', { name: 'ঠিকানা যাচাই' })).getByRole('radio', {
        name: 'ঠিক আছে',
      }),
    );
    await waitFor(() =>
      expect(answered).toEqual([{ item: 'address', ifMatch: '"v1"', body: { result: 'ok' } }]),
    );
    // a problem asks what it is before it is sent
    await user.click(
      within(card.getByRole('radiogroup', { name: 'যোগ্যতা যাচাই' })).getByRole('radio', {
        name: 'সমস্যা আছে',
      }),
    );
    expect(answered).toHaveLength(1);
    await user.type(card.getByRole('textbox', { name: 'কী সমস্যা' }), 'আয়ের কাগজ নেই');
    await user.click(card.getByRole('button', { name: 'সমস্যা লিখুন' }));
    await waitFor(() =>
      expect(answered.at(-1)).toMatchObject({
        item: 'eligibility',
        body: { result: 'problem', comment: 'আয়ের কাগজ নেই' },
      }),
    );
    await expectNoAxeViolations(view.container);
  });

  it('shows the checklist to read only where the caller may not review', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve'],
            reviewChecklist: {
              required: false,
              items: [
                {
                  code: 'identity',
                  label: { bn: 'পরিচয় যাচাই', en: 'Identity checked' },
                  result: 'problem',
                  comment: 'জন্মনিবন্ধনের নাম আলাদা',
                  checkedBy: { id: '01900000-0000-7000-8000-0000000000f1', name: 'নমুনা' },
                  checkedAt: '2026-11-18T09:00:00Z',
                },
              ],
            },
          }),
        ),
      ),
    );
    openReview();
    const card = within(
      (await screen.findByRole('heading', { name: 'রিভিউ চেকলিস্ট' })).closest('section')!,
    );
    expect(card.getByText('জন্মনিবন্ধনের নাম আলাদা')).toBeInTheDocument();
    expect(card.getByText('সমস্যা আছে')).toBeInTheDocument();
    expect(card.queryAllByRole('radio')).toHaveLength(0);
  });

  it('edits the answers under review with the version it read, tells of a stale save, and shows a refusal', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'under_review', availableActions: ['send_for_approval'] })),
      ),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'উত্তর সম্পাদনা' }));
    const note = await screen.findByRole('textbox', { name: /অফিসের নোট/ });
    await user.clear(note);
    await user.type(note, 'আবার যাচাই');
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ' }));
    await waitFor(() => expect(patched).toHaveLength(1));
    expect(patched[0]?.ifMatch).toBe('"v1"');
    expect(patched[0]?.body).toMatchObject({
      answers: expect.arrayContaining([
        expect.objectContaining({
          fieldKey: 'office_note',
          value: { t: 'short_text', v: 'আবার যাচাই' },
        }),
      ]),
    });
    expect(await screen.findByText('উত্তর সংরক্ষিত হয়েছে।')).toBeInTheDocument();
    // a second save meets a version that changed meanwhile
    await user.click(await screen.findByRole('button', { name: 'উত্তর সম্পাদনা' }));
    await user.click(await screen.findByRole('button', { name: 'সংরক্ষণ' }));
    expect(
      await screen.findByText('আবেদনটি এর মধ্যে বদলেছে। সর্বশেষ তথ্য দেখতে আবার লোড করুন।'),
    ).toBeInTheDocument();
    // a refused move shows the server's words
    await user.click(screen.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }));
    expect(await screen.findByText('এই কাজের অনুমতি আপনার নেই।')).toBeInTheDocument();
    expect(acted.at(-1)).toMatchObject({ action: 'send_for_approval' });
  });

  it('takes a rejection back with the office reason only, and deletes after a confirmation', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'rejected', availableActions: ['return_to_review', 'delete'] })),
      ),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'পুনর্বিবেচনার জন্য পাঠান' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'পুনর্বিবেচনার জন্য পাঠান',
    });
    expect(
      within(dialog).queryByRole('textbox', { name: /স্বেচ্ছাসেবকের জন্য বার্তা/ }),
    ).toBeNull();
    await user.type(
      within(dialog).getByRole('textbox', { name: /অফিসের কারণ/ }),
      'নতুন তথ্য এসেছে',
    );
    await user.click(within(dialog).getByRole('button', { name: 'পুনর্বিবেচনার জন্য পাঠান' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'return_to_review', body: { reason: 'নতুন তথ্য এসেছে' } });
    await user.click(await screen.findByRole('button', { name: 'মুছে ফেলুন' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'আবেদনটি মুছে ফেলবেন?' });
    await user.click(within(confirm).getByRole('button', { name: 'মুছে ফেলুন' }));
    await waitFor(() => expect(acted).toHaveLength(2));
    expect(acted[1]).toMatchObject({ action: 'delete' });
  });

  it('shows the score breakdown, asks a reason to waitlist and a comment to approve against the order', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            totalScore: 60,
            scoreItems: [
              {
                key: 'beneficiary_type',
                label: { bn: 'উপকারভোগীর ধরন', en: 'Beneficiary type' },
                input: 'widow',
                max_points: 40,
                points: 40,
              },
              { key: 'not_previously_assisted', input: true, max_points: 20, points: 20 },
            ],
            availableActions: ['approve', 'reject', 'waitlist'],
            decisionHints: { approve: ['against_score'], waitlist: [], reject: [] },
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    const view = openReview();
    const score = (await screen.findByRole('heading', { level: 2, name: 'স্কোর' })).closest(
      'section',
    )!;
    expect(within(score).getByText('মোট 60 / 60')).toBeInTheDocument();
    expect(within(score).getByText('উপকারভোগীর ধরন')).toBeInTheDocument();
    expect(within(score).getByText('আগে সহায়তা পাননি')).toBeInTheDocument();
    expect(within(score).getAllByText('40 / 40')).toHaveLength(1);
    await expectNoAxeViolations(view.container);
    // the waitlist asks the office's reason
    await user.click(screen.getByRole('button', { name: 'অপেক্ষমাণ তালিকায় রাখুন' }));
    const waitlist = await screen.findByRole('dialog', { name: 'অপেক্ষমাণ তালিকায় রাখুন' });
    await user.type(within(waitlist).getByRole('textbox', { name: /অফিসের কারণ/ }), 'মালামাল কম');
    await user.click(within(waitlist).getByRole('button', { name: 'অপেক্ষমাণ তালিকায় রাখুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'waitlist', body: { reason: 'মালামাল কম' } });
    // an approval against the order asks why before it is sent
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    const approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      within(approve).getByText('কেন স্কোরের ক্রম ভেঙে সিদ্ধান্ত নিচ্ছেন?'),
    ).toBeInTheDocument();
    expect(within(approve).queryByRole('textbox', { name: /অফিসের কারণ/ })).toBeNull();
    const confirm = within(approve).getByRole('button', { name: 'অনুমোদন করুন' });
    expect(confirm).toBeDisabled();
    await user.type(within(approve).getByRole('textbox', { name: /মন্তব্য/ }), 'জরুরি প্রয়োজন');
    await user.click(confirm);
    await waitFor(() => expect(acted).toHaveLength(2));
    expect(acted[1]).toEqual({ action: 'approve', body: { comment: 'জরুরি প্রয়োজন' } });
  });

  it('warns before an approval past the target and sends it without a comment', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    room = { target: 3, approved: 3, targetRoom: 0, warnings: ['over_target', 'over_budget'] };
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve', 'reject', 'waitlist'],
            decisionHints: { approve: [], waitlist: [], reject: [] },
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    const approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      await within(approve).findByText('অনুমোদিত আবেদন লক্ষ্যের 3 জন ছাড়িয়ে যাবে।'),
    ).toBeInTheDocument();
    expect(
      within(approve).getByText('অনুমোদনের খরচ প্রকল্পের বাজেট ছাড়িয়ে যাবে।'),
    ).toBeInTheDocument();
    expect(roomCounts).toContain(1);
    // the reason is the approver's choice
    expect(within(approve).getByRole('textbox', { name: 'মন্তব্য (ঐচ্ছিক)' })).toBeInTheDocument();
    const confirm = within(approve).getByRole('button', { name: 'অনুমোদন করুন' });
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'approve', body: {} });
  });

  it('sends the optional comment of an approval past the target, and warns of nothing with room left', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve', 'reject', 'waitlist'],
            decisionHints: { approve: [], waitlist: [], reject: [] },
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    const view = openReview();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    let approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    await waitFor(() => expect(roomCounts).toContain(1));
    expect(within(approve).queryByText(/লক্ষ্যের/)).toBeNull();
    expect(within(approve).queryByRole('textbox', { name: 'মন্তব্য (ঐচ্ছিক)' })).toBeNull();
    await user.click(within(approve).getByRole('button', { name: 'বাতিল' }));
    view.unmount();

    room = { target: 3, approved: 3, targetRoom: 0, warnings: ['over_target'] };
    openReview();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    await user.type(
      await within(approve).findByRole('textbox', { name: 'মন্তব্য (ঐচ্ছিক)' }),
      'জেলা প্রশাসনের অনুরোধ',
    );
    await user.click(within(approve).getByRole('button', { name: 'অনুমোদন করুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'approve', body: { comment: 'জেলা প্রশাসনের অনুরোধ' } });
  });

  it('warns of a family match and asks why before an approval', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve', 'reject', 'waitlist'],
            familyDuplicateWarnings: [
              {
                beneficiaryId: '01a0d000-0000-7000-8000-0000000000f1',
                benNo: 'BEN-0000042',
                name: 'রহিমা খাতুন',
                matchedOn: ['mobile'],
              },
            ],
            decisionHints: { approve: ['family_match'], waitlist: [], reject: [] },
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    const view = openReview();
    expect(
      await screen.findByText(
        'একই প্রকল্পে সম্ভাব্য একই পরিবার: রহিমা খাতুন (BEN-0000042) — একই মোবাইল',
      ),
    ).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    const approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      within(approve).getByText('এই প্রকল্পে একই পরিবারের আরেকজন আছেন। তবু কেন অনুমোদন দিচ্ছেন?'),
    ).toBeInTheDocument();
    const confirm = within(approve).getByRole('button', { name: 'অনুমোদন করুন' });
    expect(confirm).toBeDisabled();
    await user.type(within(approve).getByRole('textbox', { name: /মন্তব্য/ }), 'আলাদা পরিবার');
    await user.click(confirm);
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'approve', body: { comment: 'আলাদা পরিবার' } });
  });

  it('tells the approver the profile’s mobile will change, or that another profile has the number', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    let kept: string | null = null;
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve', 'reject', 'waitlist'],
            profileMobileChange: { from: '01711111111', to: '01822222222', kept },
            decisionHints: { approve: [], waitlist: [], reject: [] },
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    const view = openReview();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    const approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      within(approve).getByText('প্রোফাইলের মোবাইল বদলাবে: 01711111111 → 01822222222'),
    ).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
    await user.click(within(approve).getByRole('button', { name: 'বাতিল' }));
    // a number another profile has is not written; the approver is told so
    kept = 'other_profile';
    view.unmount();
    openReview();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    const again = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      within(again).getByText(
        '01822222222 নম্বরটি আরেকটি প্রোফাইলের, তাই প্রোফাইলে বসবে না; আবেদনেই থাকবে।',
      ),
    ).toBeInTheDocument();
    expect(within(again).queryByText(/প্রোফাইলের মোবাইল বদলাবে/)).toBeNull();
  });

  it('says the project holds the same person, and asks why before an approval', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve', 'reject', 'waitlist'],
            samePersonSignals: [{ level: 'probable' }],
            samePersonSignalsTotal: 1,
            decisionHints: { approve: ['same_person'], waitlist: [], reject: [] },
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    openReview();
    expect(
      await screen.findByText('এই প্রকল্পে একই ব্যক্তি আবার এলে অনুমোদনের আগে কারণ লিখতে হবে।'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    const approve = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      within(approve).getByText(
        'এই ব্যক্তি সম্ভবত অন্য একটি প্রোফাইলে এই প্রকল্পে আবেদন করেছেন। তবু কেন অনুমোদন দিচ্ছেন?',
      ),
    ).toBeInTheDocument();
    const confirm = within(approve).getByRole('button', { name: 'অনুমোদন করুন' });
    expect(confirm).toBeDisabled();
    await user.type(within(approve).getByRole('textbox', { name: /মন্তব্য/ }), 'যাচাই করেছি');
    await user.click(confirm);
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'approve', body: { comment: 'যাচাই করেছি' } });
  });

  it("names the same person's other application in the project after a merge, or only tells of one outside the area", async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            mergedTwins: [
              { applicationId: A2, appNo: 'EMD-2026-00023', status: 'rejected' },
              { applicationId: null, appNo: null, status: null },
            ],
          }),
        ),
      ),
    );
    openReview();
    expect(
      await screen.findByText('একই ব্যক্তির আরেকটি আবেদন এই প্রকল্পে আছে: EMD-2026-00023'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'আবেদনটি খুলুন' })).toHaveAttribute(
      'href',
      `/admin/applications/${A2}`,
    );
    expect(
      screen.getByText('একই ব্যক্তির আরেকটি আবেদন এই প্রকল্পে আছে, যা আপনার এলাকার বাইরে।'),
    ).toBeInTheDocument();
  });

  it('approves after its one question where the project only tells of the same person', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['approve', 'reject', 'waitlist'],
            samePersonSignals: [{ level: 'probable' }],
            samePersonSignalsTotal: 1,
            decisionHints: {},
          }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json().catch(() => ({})) });
        return envelope(record({ status: String(params.action) }), '"v2"');
      }),
    );
    openReview();
    expect(
      await screen.findByText('অন্য একটি প্রোফাইলের সঙ্গে সম্ভবত একই ব্যক্তি'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('এই প্রকল্পে একই ব্যক্তি আবার এলে অনুমোদনের আগে কারণ লিখতে হবে।'),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'অনুমোদন করুন' }));
    // the question says what follows, and asks no text
    const ask = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(ask).toHaveTextContent('অনুমোদনের পর উত্তরগুলো লক হয়ে যাবে');
    expect(within(ask).queryByRole('textbox')).toBeNull();
    expect(acted).toHaveLength(0);
    await user.click(within(ask).getByRole('button', { name: 'অনুমোদন করুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]?.action).toBe('approve');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('offers to add the number the application carries to a profile without one, from the answers', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const sent: { ifMatch: string | null; body: unknown }[] = [];
    let added = false;
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            hasDocument: added,
            identityKind: added ? 'nid' : 'none',
            mayAddIdentity: !added,
          }),
        ),
      ),
      http.get('*/api/v1/beneficiaries/:id', () =>
        HttpResponse.json({ data: {}, meta: { requestId: 'r', etag: '"p1"' } }),
      ),
      http.post('*/api/v1/beneficiaries/:id/identity', async ({ request }) => {
        sent.push({ ifMatch: request.headers.get('If-Match'), body: await request.json() });
        added = true;
        return HttpResponse.json({
          data: { beneficiaryId: '01900000-0000-7000-8000-0000000000b1', kind: 'nid' },
          meta: { requestId: 'r', etag: '"p2"' },
        });
      }),
    );
    openReview();
    expect(
      await screen.findByText('এই আবেদনে পরিচয়পত্রের নম্বর আছে, প্রোফাইলে নেই।'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'পরিচয়পত্র যোগ করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিচয়পত্র যোগ করুন' });
    expect(within(dialog).getByRole('textbox', { name: /নম্বর/ })).toHaveValue('1234567890');
    await user.click(within(dialog).getByRole('button', { name: 'যোগ করুন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      ifMatch: '"p1"',
      body: { kind: 'nid', number: '1234567890', applicationId: A1 },
    });
    expect(await screen.findByText('পরিচয়পত্রের নম্বর প্রোফাইলে যোগ হয়েছে।')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByText('এই আবেদনে পরিচয়পত্রের নম্বর আছে, প্রোফাইলে নেই।'),
      ).not.toBeInTheDocument(),
    );
  });

  it('sends the profile version read as the dialog opened, so a change made meanwhile is refused as stale', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    // the profile's version on the server; another official changes it while the dialog is open
    let current = '"p1"';
    let reads = 0;
    const sent: (string | null)[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            hasDocument: false,
            identityKind: 'none',
            mayAddIdentity: true,
          }),
        ),
      ),
      http.get('*/api/v1/beneficiaries/:id', () => {
        reads += 1;
        return HttpResponse.json({ data: {}, meta: { requestId: 'r', etag: current } });
      }),
      http.post('*/api/v1/beneficiaries/:id/identity', ({ request }) => {
        const ifMatch = request.headers.get('If-Match');
        sent.push(ifMatch);
        if (ifMatch !== current)
          return apiError(412, 'conflict.stale_version', 'অন্য কেউ এর মধ্যে তথ্য বদলেছেন।');
        return HttpResponse.json({
          data: { beneficiaryId: '01900000-0000-7000-8000-0000000000b1', kind: 'nid' },
          meta: { requestId: 'r', etag: '"p3"' },
        });
      }),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'পরিচয়পত্র যোগ করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিচয়পত্র যোগ করুন' });
    const confirm = within(dialog).getByRole('button', { name: 'যোগ করুন' });
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(reads).toBe(1);
    current = '"p2"';
    await user.click(confirm);
    await waitFor(() => expect(sent).toEqual(['"p1"']));
    expect(await within(dialog).findByText('অন্য কেউ এর মধ্যে তথ্য বদলেছেন।')).toBeInTheDocument();
    expect(reads).toBe(1);
    expect(screen.getByRole('dialog', { name: 'পরিচয়পত্র যোগ করুন' })).toBeInTheDocument();
  });

  it('opens the comment box when the server asks one the screen did not expect', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'waitlisted', availableActions: ['pull_from_waitlist'] })),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json().catch(() => ({})) });
        return acted.length === 1
          ? commentAsked('against_score')
          : envelope(record({ status: 'approved', availableActions: [] }), '"v2"');
      }),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'অপেক্ষমাণ তালিকা থেকে অনুমোদন' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'অপেক্ষমাণ তালিকা থেকে অনুমোদন করুন',
    });
    // the pull asks first; the server then asks the comment the screen did not expect
    await user.click(within(dialog).getByRole('button', { name: 'অপেক্ষমাণ তালিকা থেকে অনুমোদন' }));
    expect(
      await within(dialog).findByText('কেন স্কোরের ক্রম ভেঙে সিদ্ধান্ত নিচ্ছেন?'),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'তিনি আগে এসেছেন');
    await user.click(within(dialog).getByRole('button', { name: 'অপেক্ষমাণ তালিকা থেকে অনুমোদন' }));
    expect(
      await screen.findByText('আবেদনটি অপেক্ষমাণ তালিকা থেকে অনুমোদিত হয়েছে।'),
    ).toBeInTheDocument();
    expect(acted[1]).toEqual({
      action: 'pull_from_waitlist',
      body: { comment: 'তিনি আগে এসেছেন' },
    });
  });

  it('opens an answer of an approved record with a reason, never the identity', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    let opened: unknown = null;
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'implementation', availableActions: [], mayUnlock: true })),
      ),
      http.post(`*/api/v1/applications/${A1}/unlocks`, async ({ request }) => {
        opened = await request.json();
        return envelope(unlockOf({ state: 'open', newValue: null, enteredBy: null }));
      }),
    );
    const view = openReview();
    const button = await screen.findByRole('button', { name: 'সংশোধনের জন্য খুলুন: village' });
    expect(screen.queryByRole('button', { name: 'সংশোধনের জন্য খুলুন: name' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'সংশোধনের জন্য খুলুন: nid_or_birth_reg' }),
    ).toBeNull();
    await expectNoAxeViolations(view.container);
    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: '“village” সংশোধনের জন্য খুলুন' });
    const confirm = within(dialog).getByRole('button', { name: 'খুলুন' });
    expect(confirm).toBeDisabled();
    await user.type(
      within(dialog).getByRole('textbox', { name: /অফিসের কারণ/ }),
      'গ্রামের নাম ভুল',
    );
    await user.click(confirm);
    expect(await screen.findByText('উত্তরটি সংশোধনের জন্য খোলা হয়েছে।')).toBeInTheDocument();
    expect(opened).toEqual({ fieldKey: 'village', reason: 'গ্রামের নাম ভুল' });
  });

  it('accepts or sends back a new answer, and shows no decision to the one who entered it', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const decided: unknown[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'implementation',
            availableActions: [],
            mayUnlock: true,
            unlocks: [
              unlockOf(),
              unlockOf({
                id: '01900000-0000-7000-8000-0000000000f2',
                fieldKey: 'office_note',
                oldValue: null,
                newValue: { t: 'short_text', v: 'অফিসের নোট' },
                reason: 'অফিসের যাচাই বাকি',
                enteredBy: ME.id,
                mayDecide: false,
              }),
            ],
          }),
        ),
      ),
      http.post('*/api/v1/application-unlocks/:id/decision', async ({ request, params }) => {
        decided.push({ id: params.id, body: await request.json() });
        return envelope(unlockOf({ state: 'relocked', decision: 'accepted' }));
      }),
    );
    const view = openReview();
    const card = (
      await screen.findByRole('heading', { level: 2, name: 'সংশোধনের জন্য খোলা উত্তর' })
    ).closest('section')!;
    expect(within(card).getByText('গ্রামের নাম ভুল')).toBeInTheDocument();
    expect(within(card).getByText('নতুন গ্রাম')).toBeInTheDocument();
    // one accept for the answer the reader may decide; the other one entered it themselves
    expect(within(card).getAllByRole('button', { name: 'গ্রহণ করুন' })).toHaveLength(1);
    expect(
      within(card).getByText('নতুন উত্তরটি আপনি দিয়েছেন, তাই অন্য একজন কর্মকর্তা যাচাই করবেন।'),
    ).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
    // sending back asks why, and what the person who gave the value reads
    await user.click(within(card).getByRole('button', { name: 'ফেরত দিন' }));
    const dialog = await screen.findByRole('dialog', { name: 'নতুন উত্তর ফেরত দিন' });
    await user.type(within(dialog).getByRole('textbox', { name: /অফিসের কারণ/ }), 'নাম মেলেনি');
    expect(within(dialog).getByRole('button', { name: 'ফেরত দিন' })).toBeDisabled();
    await user.type(
      within(dialog).getByRole('textbox', { name: /স্বেচ্ছাসেবকের জন্য বার্তা/ }),
      'গ্রামের নাম আবার দেখে দিন',
    );
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত দিন' }));
    await waitFor(() => expect(decided).toHaveLength(1));
    expect(decided[0]).toEqual({
      id: '01900000-0000-7000-8000-0000000000f1',
      body: { decision: 'refuse', reason: 'নাম মেলেনি', message: 'গ্রামের নাম আবার দেখে দিন' },
    });
    await user.click(within(card).getByRole('button', { name: 'গ্রহণ করুন' }));
    await waitFor(() => expect(decided).toHaveLength(2));
    expect(decided[1]).toMatchObject({ body: { decision: 'accept' } });
    expect(await screen.findByText('নতুন উত্তর গ্রহণ করা হয়েছে।')).toBeInTheDocument();
  }, 30_000);

  async function openLinkCase(profileName: string) {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const PERSON = '01900000-0000-7000-8000-0000000000b7';
    const VOLUNTEER_ID = '01900000-0000-7000-8000-0000000000d9';
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'needs_verification',
            // the profile was made after the entry came: the flag does not say so
            flags: ['public_entry'],
            availableActions: ['verify_link', 'verify_create', 'reject_unverified'],
            mayGiveVolunteer: true,
          }),
        ),
      ),
      http.post('*/api/v1/beneficiaries/lookup', () =>
        HttpResponse.json({
          data: {
            found: true,
            autofill: {
              beneficiaryId: PERSON,
              benNo: 7,
              name: profileName,
              fatherOrHusbandName: 'পুরনো পিতা',
              motherName: null,
              mobile: '01711111111',
              genderCode: 'female',
              dob: null,
              ageYears: null,
              divisionId: DISTRICT,
              districtId: DISTRICT,
              upazilaId: UNION,
              unionId: UNION,
              village: 'নমুনা গ্রাম',
              postOffice: null,
              postCode: null,
              landmark: null,
              members14Plus: null,
              childrenUnder14: null,
              lockedFields: [],
            },
          },
          meta: { requestId: 'r' },
        }),
      ),
      http.get(`*/api/v1/projects/${PROJECT}/volunteers`, () =>
        HttpResponse.json({
          data: [
            {
              id: '01900000-0000-7000-8000-0000000000d8',
              volunteerId: VOLUNTEER_ID,
              displayName: 'করিম উদ্দিন',
              type: 'general',
              regionLocationId: DISTRICT,
              permissionSet: 'application_distribution',
              isPaid: false,
              consentStatus: 'accepted',
              consentAt: null,
              applicationsCounted: 0,
              assignedAt: '2026-10-17T05:00:00Z',
            },
          ],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null },
        }),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: 'submitted', availableActions: [] }), '"v2"');
      }),
    );
    const view = openReview();
    // a known number links; a new profile is not offered
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    expect(await within(dialog).findByText('BEN-0000007')).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('combobox', { name: /দায়িত্বপ্রাপ্ত স্বেচ্ছাসেবক/ }),
    );
    await user.click(await screen.findByRole('option', { name: 'করিম উদ্দিন' }));
    return { user, view, dialog, PERSON, VOLUNTEER_ID };
  }

  it('links an entry to the profile its number has now, with a volunteer in charge', async () => {
    // the same name with a title before it is the same name
    const { user, dialog, PERSON, VOLUNTEER_ID } = await openLinkCase('মোছাঃ নমুনা উপকারভোগী');
    expect(within(dialog).queryByText(/নাম মেলে না/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'যুক্ত করুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({
      action: 'verify_link',
      body: { linkBeneficiaryId: PERSON, ownerVolunteerId: VOLUNTEER_ID },
    });
    expect(
      await screen.findByText(
        'এন্ট্রিটি প্রোফাইলের সঙ্গে যুক্ত হয়েছে, আবেদনটি এখন প্রক্রিয়াধীন।',
      ),
    ).toBeInTheDocument();
  });

  it('shows the entry beside the profile, and asks once more when the names differ', async () => {
    const { user, view, dialog, PERSON, VOLUNTEER_ID } = await openLinkCase('পুরনো উপকারভোগী');
    // the entry and the profile, side by side
    const entry = within(dialog).getByRole('group', { name: 'এন্ট্রিতে লেখা' });
    const profile = within(dialog).getByRole('group', { name: 'প্রোফাইলে আছে' });
    expect(within(entry).getByText('নমুনা উপকারভোগী')).toBeInTheDocument();
    expect(within(entry).getByText('নমুনা পিতা')).toBeInTheDocument();
    expect(within(profile).getByText('পুরনো উপকারভোগী')).toBeInTheDocument();
    expect(within(profile).getByText('পুরনো পিতা')).toBeInTheDocument();
    expect(within(profile).getByText('01711111111')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'নাম মেলে না। একই মানুষ কিনা নিশ্চিত হয়ে তবেই এই প্রোফাইলের সঙ্গে যুক্ত করুন।',
      ),
    ).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
    // the first press asks again; only the second links
    await user.click(within(dialog).getByRole('button', { name: 'যুক্ত করুন' }));
    expect(acted).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'তবু যুক্ত করুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({
      action: 'verify_link',
      body: { linkBeneficiaryId: PERSON, ownerVolunteerId: VOLUNTEER_ID },
    });
  });

  it('creates a profile for a new number, names a blocked person, and tells of a failed lookup', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    let answer: 'none' | 'blocked' | 'fail' = 'none';
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'needs_verification',
            flags: ['public_entry'],
            availableActions: ['verify_link', 'verify_create', 'reject_unverified'],
          }),
        ),
      ),
      http.post('*/api/v1/beneficiaries/lookup', () =>
        answer === 'fail'
          ? apiError(403, 'permission.denied', 'অনুমতি নেই')
          : HttpResponse.json({
              data: answer === 'blocked' ? { found: true, blocked: true } : { found: false },
              meta: { requestId: 'r' },
            }),
      ),
      http.get(`*/api/v1/projects/${PROJECT}/volunteers`, () =>
        HttpResponse.json({
          data: [],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null },
        }),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: 'submitted', availableActions: [] }), '"v2"');
      }),
    );
    const view = openReview();
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    // a reader who may not give the entry its volunteer chooses none
    expect(
      within(dialog).queryByRole('combobox', { name: /দায়িত্বপ্রাপ্ত স্বেচ্ছাসেবক/ }),
    ).toBeNull();
    await user.click(await within(dialog).findByRole('button', { name: 'তৈরি করুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'verify_create', body: {} });
    view.unmount();
    // an entry of a blocked person: the dialog names the block and takes no step
    answer = 'blocked';
    const again = openReview();
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const blocked = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    expect(
      await within(blocked).findByText('এই ব্যক্তি ব্লক করা আছেন। এন্ট্রিটি শুধু বাতিল করা যায়।'),
    ).toBeInTheDocument();
    expect(within(blocked).getByRole('button', { name: 'যুক্ত করুন' })).toBeDisabled();
    again.unmount();
    // a lookup that failed is an error to retry, never "no profile"
    answer = 'fail';
    resetClientForTests();
    openReview();
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const failed = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    expect(
      await within(failed).findByRole('button', { name: 'আবার চেষ্টা করুন' }),
    ).toBeInTheDocument();
    expect(within(failed).getByRole('button', { name: 'যুক্ত করুন' })).toBeDisabled();
  });

  it('reads in English too', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const view = openReview('en');
    expect(await screen.findByRole('button', { name: 'Edit the answers' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Change log' })).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });
});

describe('a death or relocation reported on the distribution day', () => {
  const REPORT = {
    reportedStatus: 'deceased',
    state: 'pending',
    reason: 'প্রতিবেশী জানালেন',
    reportedOn: '2026-11-20',
    reportedBy: 'স্বেচ্ছাসেবক 7',
    decidedAt: null,
    decidedBy: null,
    decisionReason: null,
  };

  it('shows the report and confirms it with the office reason', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const sent: { decision: string; body: unknown }[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'implementation',
            availableActions: [],
            distributionReport: REPORT,
            reportDecisions: ['confirm', 'decline'],
          }),
        ),
      ),
      http.post(
        `*/api/v1/applications/${A1}/distribution/status-report/:decision`,
        async ({ request, params }) => {
          sent.push({ decision: String(params.decision), body: await request.json() });
          return HttpResponse.json({ data: {}, meta: {} });
        },
      ),
    );
    const view = openReview();
    await screen.findByRole('heading', { name: 'মৃত্যু বা এলাকা ছাড়ার খবর' });
    expect(screen.getByText('সিদ্ধান্তের অপেক্ষায়')).toBeInTheDocument();
    expect(screen.getByText('মারা গেছেন')).toBeInTheDocument();
    expect(screen.getByText('প্রতিবেশী জানালেন')).toBeInTheDocument();
    expect(screen.getByText('স্বেচ্ছাসেবক 7, 20-11-2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'খবর ফিরিয়ে দিন' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'খবর নিশ্চিত করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'খবরটি নিশ্চিত করবেন?' });
    expect(
      within(dialog).getByText(/আবেদনটি বিতরণ ছাড়া, কোনো খরচ ছাড়া বন্ধ হবে/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('textbox', { name: /^অফিসের কারণ/ }));
    await user.paste('ইউপি সদস্য নিশ্চিত করেছেন');
    await expectNoAxeViolations(view.container);
    await user.click(within(dialog).getByRole('button', { name: 'খবর নিশ্চিত করুন' }));
    await waitFor(() =>
      expect(sent).toEqual([
        { decision: 'confirm', body: { reason: 'ইউপি সদস্য নিশ্চিত করেছেন' } },
      ]),
    );
    expect(await screen.findByText('খবরটি নিশ্চিত হয়েছে।')).toBeInTheDocument();
  }, 20_000);

  it('names who decides a report the reader cannot, and offers the set-back of a confirmed one', async () => {
    refreshAs(EXECUTIVE);
    serve();
    let report: Record<string, unknown> = REPORT;
    let decisions: string[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'implementation',
            availableActions: [],
            distributionReport: report,
            reportDecisions: decisions,
          }),
        ),
      ),
    );
    const first = openReview();
    await screen.findByRole('heading', { name: 'মৃত্যু বা এলাকা ছাড়ার খবর' });
    expect(
      screen.getByText('এলাকার অন্য একজন কর্মকর্তা এই খবরে সিদ্ধান্ত দেবেন।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'খবর নিশ্চিত করুন' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'খবর ফিরিয়ে দিন' })).toBeNull();
    first.unmount();

    report = {
      ...REPORT,
      state: 'confirmed',
      decidedAt: '2026-11-21T05:00:00Z',
      decidedBy: 'আরপিএম ঢাকা',
      decisionReason: 'ইউপি সদস্য নিশ্চিত করেছেন',
    };
    decisions = ['revert'];
    openReview();
    await screen.findByRole('heading', { name: 'মৃত্যু বা এলাকা ছাড়ার খবর' });
    expect(screen.getByText('নিশ্চিত হয়েছে')).toBeInTheDocument();
    expect(screen.getByText(/^আরপিএম ঢাকা, 21-11-2026/)).toBeInTheDocument();
    expect(screen.getByText('ইউপি সদস্য নিশ্চিত করেছেন')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'আগের অবস্থায় ফেরান' })).toBeInTheDocument();
    expect(screen.queryByText(/আরেকটি আবেদনে/)).toBeNull();
  });

  it("names the person's other application whose report keeps the status, by number only where the reader reaches it", async () => {
    refreshAs(EXECUTIVE);
    serve();
    const OTHER = '0193a000-0000-7000-8000-0000000000a2';
    let keptBy: Record<string, unknown> = { applicationId: OTHER, appNo: 'APP-2026-000042' };
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'closed',
            availableActions: [],
            distributionReport: {
              ...REPORT,
              state: 'reverted',
              decidedAt: '2026-11-22T05:00:00Z',
              decidedBy: 'পিএম',
              decisionReason: 'ভুল খবর',
              statusKeptBy: keptBy,
            },
            reportDecisions: [],
          }),
        ),
      ),
    );
    const first = openReview();
    await screen.findByRole('heading', { name: 'মৃত্যু বা এলাকা ছাড়ার খবর' });
    expect(
      screen.getByText(
        'এই ব্যক্তির আরেকটি আবেদনে (APP-2026-000042) নিশ্চিত খবর আছে, তাই প্রোফাইলের অবস্থা সেই খবর অনুযায়ী থাকছে।',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'আবেদনটি খুলুন' })).toHaveAttribute(
      'href',
      `/admin/applications/${OTHER}`,
    );
    await expectNoAxeViolations(first.container);
    first.unmount();

    keptBy = { applicationId: null, appNo: null };
    openReview();
    await screen.findByRole('heading', { name: 'মৃত্যু বা এলাকা ছাড়ার খবর' });
    expect(
      screen.getByText(
        'এই ব্যক্তির আরেকটি আবেদনে, যা আপনার এলাকার বাইরে, নিশ্চিত খবর আছে; তাই প্রোফাইলের অবস্থা সেই খবর অনুযায়ী থাকছে।',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'আবেদনটি খুলুন' })).toBeNull();
    expect(screen.queryByText(/APP-2026-000042/)).toBeNull();
  });
});

describe('the referral to the Media Team', () => {
  it('sends an approved application with its priority, note and story', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const sent: unknown[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({ status: 'approved', availableActions: [], mayReferToMedia: true, media: null }),
        ),
      ),
      http.post(`*/api/v1/applications/${A1}/media-referral`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ data: {}, meta: {} }, { status: 201 });
      }),
    );
    const view = openReview();
    await user.click(await screen.findByRole('button', { name: 'মিডিয়া টিমে পাঠান' }));
    const dialog = await screen.findByRole('dialog', { name: 'মিডিয়া টিমে পাঠান' });
    expect(within(dialog).getByRole('button', { name: 'পাঠান' })).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: 'উচ্চ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /^নোট/ }), 'ভালো গল্প');
    await user.type(
      within(dialog).getByRole('textbox', { name: /^গল্প \(ঐচ্ছিক\)/ }),
      'একাই সংসার চালান',
    );
    await expectNoAxeViolations(view.container);
    await user.click(within(dialog).getByRole('button', { name: 'পাঠান' }));
    await waitFor(() =>
      expect(sent).toEqual([{ priority: 'high', note: 'ভালো গল্প', story: 'একাই সংসার চালান' }]),
    );
    expect(await screen.findByText('মিডিয়া টিমে পাঠানো হলো')).toBeInTheDocument();
  });

  it('shows the media badge beside the state, and a returned referral with its comment to send again', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'approved',
            availableActions: [],
            mayReferToMedia: true,
            media: {
              referralId: 'r1',
              state: 'sent_back',
              priority: 'normal',
              decisionComment: 'পরিবারের ছবি তোলা যাবে কি না লিখুন',
              decidedAt: '2026-11-04T10:00:00Z',
              workStageCode: null,
            },
          }),
        ),
      ),
    );
    openReview();
    expect(await screen.findByText('মিডিয়া: সংশোধনে ফেরত')).toBeInTheDocument();
    expect(screen.getByText('ফেরতের কারণ: পরিবারের ছবি তোলা যাবে কি না লিখুন')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'আবার পাঠান' })).toBeInTheDocument();
  });

  it('offers nothing to send when the record does not allow it', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({ status: 'reviewed', availableActions: ['approve'], mayReferToMedia: false }),
        ),
      ),
    );
    openReview();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'মিডিয়া টিমে পাঠান' })).not.toBeInTheDocument();
  });
});

describe('the father’s or husband’s name on the record', () => {
  /** The label beside the father's or husband's name among the answers. */
  const labelOf = async () => (await screen.findByText('নমুনা পিতা')).closest('div')!;

  it.each([
    ['husband', 'স্বামীর নাম'],
    ['father', 'পিতার নাম'],
  ])('is called by the relation the record carries: %s', async (code, label) => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ guardianRelationCode: code })),
      ),
    );
    openReview();
    expect(within(await labelOf()).getByText(label)).toBeInTheDocument();
  });

  it('keeps the form’s own label where the relation is not known', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ guardianRelationCode: null })),
      ),
    );
    openReview();
    const line = await labelOf();
    expect(within(line).queryByText('স্বামীর নাম')).not.toBeInTheDocument();
    expect(within(line).queryByText('পিতার নাম')).not.toBeInTheDocument();
  });
});

describe('a person without an identity document or a mobile', () => {
  const NO_DOCUMENT = bn.common.person.no_document;
  const THROUGH_VOLUNTEER = bn.common.person.through_volunteer;
  const BLOCK_MATCH = bn.applications.office.signals.flag.blocked_name_match;
  const CANDIDATE = '01900000-0000-7000-8000-0000000000b9';
  const withoutNumbers = record().answers.filter(
    (a) => a.fieldKey !== 'nid_or_birth_reg' && a.fieldKey !== 'mobile',
  );

  it('marks the row of the list with the two chips, and no other row', async () => {
    refreshAs(EXECUTIVE);
    serve([
      row(A1, { hasDocument: false, hasMobile: false }),
      row(A2, { beneficiaryName: 'দ্বিতীয় জন', hasDocument: true, hasMobile: true }),
    ]);
    openList();
    const light = (await screen.findByRole('link', { name: 'নমুনা উপকারভোগী' })).closest('tr')!;
    expect(within(light).getByText(NO_DOCUMENT)).toBeInTheDocument();
    expect(within(light).getByText(THROUGH_VOLUNTEER)).toBeInTheDocument();
    const full = screen.getByRole('link', { name: 'দ্বিতীয় জন' }).closest('tr')!;
    expect(within(full).queryByText(NO_DOCUMENT)).not.toBeInTheDocument();
    expect(within(full).queryByText(THROUGH_VOLUNTEER)).not.toBeInTheDocument();
  });

  it('shows the chip on the record and the volunteer in the place of the mobile answer', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            identityKind: 'none',
            hasDocument: false,
            hasMobile: false,
            answers: withoutNumbers,
          }),
        ),
      ),
    );
    openReview();
    expect(await screen.findByText(NO_DOCUMENT)).toBeInTheDocument();
    const answers = screen.getByRole('region', { name: 'basic_info' });
    expect(within(answers).getByText(THROUGH_VOLUNTEER)).toBeInTheDocument();
    expect(screen.queryByText('null')).not.toBeInTheDocument();
  });

  it('shows neither on the record of a person who has both, nor on one the server said nothing of', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ hasDocument: true, hasMobile: true })),
      ),
    );
    const first = openReview();
    expect(await screen.findByText('01711111111')).toBeInTheDocument();
    expect(screen.queryByText(NO_DOCUMENT)).not.toBeInTheDocument();
    expect(screen.queryByText(THROUGH_VOLUNTEER)).not.toBeInTheDocument();
    first.unmount();
    // a reader who may not know: the mobile answer is withheld and nothing stands in its place
    resetClientForTests();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ hasDocument: null, hasMobile: null, answers: withoutNumbers })),
      ),
    );
    openReview();
    expect(await screen.findByText('নমুনা পিতা')).toBeInTheDocument();
    expect(screen.queryByText(NO_DOCUMENT)).not.toBeInTheDocument();
    expect(screen.queryByText(THROUGH_VOLUNTEER)).not.toBeInTheDocument();
  });

  it('tells the official why an entry that looks like a blocked person waits, with that profile to compare, and makes a new person on their word', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    const waiting = (flags: string[]) =>
      record({
        status: 'needs_verification',
        identityKind: null,
        beneficiaryId: null,
        flags,
        candidateBeneficiaryId: flags.includes('blocked_name_match') ? CANDIDATE : null,
        answers: withoutNumbers,
        availableActions: ['verify_link', 'verify_create', 'reject_unverified'],
      });
    let flags = ['blocked_name_match'];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () => envelope(waiting(flags))),
      http.get(`*/api/v1/projects/${PROJECT}/volunteers`, () =>
        HttpResponse.json({
          data: [],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null },
        }),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(record({ status: 'submitted', availableActions: [] }), '"v2"');
      }),
    );
    const view = openReview();
    // on the record, before the dialog opens
    expect(await screen.findByText(BLOCK_MATCH)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'যাচাই করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    expect(within(dialog).getByText(BLOCK_MATCH)).toBeInTheDocument();
    expect(
      within(dialog).getByRole('link', { name: bn.applications.office.verify.blocked_profile }),
    ).toHaveAttribute('href', `/admin/beneficiaries/${CANDIDATE}`);
    await user.click(within(dialog).getByRole('button', { name: 'তৈরি করুন' }));
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'verify_create', body: {} });
    view.unmount();
    // an entry without a number that matched nobody says nothing of a block
    flags = ['public_entry'];
    resetClientForTests();
    openReview();
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const plain = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    expect(
      within(plain).getByText('এন্ট্রির তথ্য দিয়ে নতুন প্রোফাইল তৈরি হবে।'),
    ).toBeInTheDocument();
    expect(screen.queryByText(BLOCK_MATCH)).not.toBeInTheDocument();
  });

  it('shows the match the server finds when a new profile is asked for an entry that waits for another reason, with the profile to compare, and makes the person at the second press', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    serve();
    let flags = ['late_sync'];
    const sent: { action: string; version: string | null }[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'needs_verification',
            identityKind: null,
            beneficiaryId: null,
            flags,
            candidateBeneficiaryId: flags.includes('blocked_name_match') ? CANDIDATE : null,
            answers: withoutNumbers,
            availableActions: ['verify_link', 'verify_create', 'reject_unverified'],
          }),
          flags.includes('blocked_name_match') ? '"v2"' : '"v1"',
        ),
      ),
      http.get(`*/api/v1/projects/${PROJECT}/volunteers`, () =>
        HttpResponse.json({
          data: [],
          meta: { requestId: 'r', nextCursor: null, prevCursor: null },
        }),
      ),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, ({ params, request }) => {
        sent.push({ action: String(params.action), version: request.headers.get('if-match') });
        if (flags.includes('blocked_name_match'))
          return envelope(record({ status: 'submitted', availableActions: [] }), '"v3"');
        // the server found the match: the entry stays waiting and now carries it
        flags = ['late_sync', 'blocked_name_match'];
        return apiError(409, 'application.verify_blocked_match', BLOCK_MATCH);
      }),
    );
    openReview();
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
    expect(within(dialog).queryByText(BLOCK_MATCH)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'তৈরি করুন' }));
    // the dialog stays open with the line and the blocked person's profile to compare
    expect(await within(dialog).findByText(BLOCK_MATCH)).toBeInTheDocument();
    expect(
      await within(dialog).findByRole('link', {
        name: bn.applications.office.verify.blocked_profile,
      }),
    ).toHaveAttribute('href', `/admin/beneficiaries/${CANDIDATE}`);
    expect(within(dialog).getByText(bn.applications.office.verify.create_other_help)).toBeVisible();
    expect(sent).toEqual([{ action: 'verify_create', version: '"v1"' }]);
    // the official compared the two: the second press carries the version the entry has now
    await user.click(within(dialog).getByRole('button', { name: 'তৈরি করুন' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ action: 'verify_create', version: '"v2"' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' })).not.toBeInTheDocument(),
    );
  });
});

describe('the zakat assessment', () => {
  const ALEM = '01900000-0000-7000-8000-0000000000d7';
  const NISAB = '01900000-0000-7000-8000-0000000000d8';
  const zakat = (over: Record<string, unknown> = {}) => ({
    totalAssets: '50000.00',
    totalDebts: '8000.00',
    netAssets: '42000.00',
    nisab: { versionId: NISAB, value: '60000.00', effectiveFrom: '2026-11-01' },
    proposal: 'eligible',
    decision: null,
    decidedBy: null,
    decidedAt: null,
    comment: null,
    mayDecide: true,
    ...over,
  });
  const officer = { id: 'u-executive', name: 'নমুনা কর্মকর্তা', mobile: '01700000001' };
  const alem = { id: ALEM, name: 'নমুনা আলেম', mobile: '01700000002' };
  const serveZakat = (z: unknown, more: Record<string, unknown> = {}) =>
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ zakat: z, implementingOfficer: officer, approvingAlem: null, ...more })),
      ),
    );
  /** The panel: the card under its heading. */
  const panel = async (title: string = bn.applications.office.zakat.title) =>
    (await screen.findByRole('heading', { level: 2, name: title })).closest('section')!;

  it('shows the totals against the nisab with the proposal, and the officer by name', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveZakat(zakat({ mayDecide: false }));
    const view = openReview();
    const card = await panel();
    expect(within(card).getByText('৳ 50,000')).toBeInTheDocument();
    expect(within(card).getByText('৳ 8,000')).toBeInTheDocument();
    expect(within(card).getByText('৳ 42,000')).toBeInTheDocument();
    expect(within(card).getByText(/৳ 60,000/)).toBeInTheDocument();
    expect(within(card).getByText('যাকাত পাওয়ার যোগ্য')).toBeInTheDocument();
    expect(within(card).getByText('এখনো সিদ্ধান্ত হয়নি')).toBeInTheDocument();
    expect(within(card).getByText(/নমুনা কর্মকর্তা/)).toBeInTheDocument();
    // only the approving আলেম decides
    expect(within(card).queryByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' })).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  it('sends the আলেম’s choice and comment with the version read, and tells it is kept', async () => {
    // the Official দায়ী opens the review page to decide
    refreshAs(DAEE);
    serve();
    serveZakat(zakat());
    const sent: { body: unknown; ifMatch: string | null }[] = [];
    server.use(
      http.put(`*/api/v1/applications/${A1}/zakat-decision`, async ({ request }) => {
        sent.push({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return envelope(
          record({
            zakat: zakat({
              decision: 'not_eligible',
              decidedBy: { id: ALEM, name: alem.name },
              decidedAt: '2026-12-11T06:00:00Z',
              comment: 'জমি আছে',
            }),
            implementingOfficer: officer,
            approvingAlem: alem,
          }),
          '"v2"',
        );
      }),
    );
    const user = userEvent.setup();
    openReview();
    await user.click(within(await panel()).getByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' }));
    const dialog = await screen.findByRole('dialog', { name: 'যাকাতের সিদ্ধান্ত' });
    await user.click(within(dialog).getByRole('radio', { name: 'যাকাত পাওয়ার যোগ্য নন' }));
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'জমি আছে');
    await user.click(within(dialog).getByRole('button', { name: 'সিদ্ধান্ত দিন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      body: { decision: 'not_eligible', comment: 'জমি আছে' },
      ifMatch: '"v1"',
    });
    expect(await screen.findByText('যাকাতের সিদ্ধান্ত রাখা হয়েছে।')).toBeInTheDocument();
  });

  it('shows a decided assessment with who decided, when and why', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveZakat(
      zakat({
        decision: 'eligible',
        decidedBy: { id: ALEM, name: alem.name },
        decidedAt: '2026-12-11T06:00:00Z',
        comment: 'ঋণ বেশি',
        mayDecide: false,
      }),
      { approvingAlem: alem },
    );
    openReview('en');
    const card = await panel('Zakat assessment');
    // the proposal and the decision agree
    expect(within(card).getAllByText('Eligible for zakat')).toHaveLength(2);
    expect(within(card).getAllByText(/নমুনা আলেম/).length).toBeGreaterThan(0);
    expect(within(card).getByText('ঋণ বেশি')).toBeInTheDocument();
    expect(within(card).queryByText('Not decided yet')).toBeNull();
  });

  it('says the nisab is not set, with no proposal and no decision', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveZakat(zakat({ nisab: null, proposal: null, mayDecide: true }));
    openReview();
    const card = await panel();
    expect(within(card).getByText(bn.applications.office.zakat.nisab_missing)).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' })).toBeNull();
  });

  it('is absent from a record without an assessment', async () => {
    refreshAs(EXECUTIVE);
    serve();
    openReview();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 2, name: bn.applications.office.zakat.title }),
    ).toBeNull();
  });
});

describe('the people of a house', () => {
  const PAID = '01900000-0000-7000-8000-0000000000f5';
  const DAEE = '01900000-0000-7000-8000-0000000000f6';
  const serveHouse = (more: Record<string, unknown> = {}, etag = '"v1"') => {
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'approved',
            stage: null,
            isHouse: true,
            stagedWork: 'construction',
            paidVolunteer: null,
            daee: { userId: DAEE, name: 'নমুনা দায়ী', since: '2026-12-10' },
            mayAssignDaee: true,
            mayAssignWorkers: true,
            ...more,
          }),
          etag,
        ),
      ),
      http.get(`*/api/v1/projects/${PROJECT}/house-worker-candidates`, () =>
        envelope({
          paidVolunteers: [{ userId: PAID, name: 'নমুনা পেইড', activeCount: 1, fits: 1 }],
          daees: [{ userId: DAEE, name: 'নমুনা দায়ী', activeCount: 1, fits: 1 }],
        }),
      ),
    );
  };
  const card = async () =>
    (await screen.findByRole('heading', { level: 2, name: 'ঘরের কর্মী' })).closest('section')!;

  it('shows the one missing, gives them, and says why a changed house was refused before the next try', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveHouse();
    const sent: { ifMatch: string; body: Record<string, unknown> }[] = [];
    server.use(
      http.put(`*/api/v1/projects/${PROJECT}/house-workers`, async ({ request }) => {
        const body = (await request.json()) as {
          houses: { clientUuid: string; ifMatch: string }[];
        } & Record<string, unknown>;
        const house = body.houses[0]!;
        sent.push({ ifMatch: house.ifMatch, body });
        const stale = sent.length === 1;
        // somebody else changed the house in between; its record now answers the newer version
        if (stale) serveHouse({}, '"v2"');
        return envelope({
          results: [
            {
              clientUuid: house.clientUuid,
              result: stale ? 'failed' : 'done',
              code: stale ? 'conflict.stale_version' : null,
              serverId: A1,
              status: 'approved',
              stage: null,
            },
          ],
        });
      }),
    );
    const user = userEvent.setup();
    const view = openReview();
    const panel = await card();
    expect(within(panel).getByText('পেইড ভলান্টিয়ার এখনো ঠিক হয়নি।')).toBeVisible();
    expect(within(panel).getByText(/নমুনা দায়ী \(10-12-2026 থেকে\)/)).toBeVisible();
    // the self-reliance card of the family's দায়ী stays away from a house
    expect(screen.queryByRole('heading', { level: 2, name: 'পরিবারের দায়ী' })).toBeNull();
    const give = async () => {
      await user.click(within(panel).getByRole('button', { name: 'কর্মী ঠিক করুন' }));
      const dialog = await screen.findByRole('dialog', { name: 'ঘরের কর্মী ঠিক করুন' });
      await user.click(await within(dialog).findByRole('radio', { name: /নমুনা পেইড/ }));
      await user.click(within(dialog).getByRole('button', { name: 'সংরক্ষণ করুন' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await give();
    expect(await within(panel).findByText(bn.errors.conflict.stale_version)).toBeInTheDocument();
    await give();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((s) => s.ifMatch)).toEqual(['"v1"', '"v2"']);
    expect(sent[1]!.body).toMatchObject({ paidVolunteerUserId: PAID });
    expect(await screen.findByText('ঘরের কর্মী ঠিক করা হয়েছে।')).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it('shows no button to a reader who may not give them', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveHouse({ mayAssignWorkers: false });
    openReview();
    const panel = await card();
    expect(within(panel).queryByRole('button', { name: 'কর্মী ঠিক করুন' })).toBeNull();
  });

  it('gives a tube well its one paid volunteer, and says the work needs none', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveHouse({ isHouse: false, stagedWork: 'advance_voucher', daee: null, mayAssignDaee: false });
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.put(`*/api/v1/projects/${PROJECT}/house-workers`, async ({ request }) => {
        const body = (await request.json()) as { houses: { clientUuid: string }[] };
        sent.push(body);
        return envelope({
          results: [
            {
              clientUuid: body.houses[0]!.clientUuid,
              result: 'done',
              code: null,
              serverId: A1,
              status: 'approved',
              stage: null,
            },
          ],
        });
      }),
    );
    const user = userEvent.setup();
    const view = openReview();
    const panel = (
      await screen.findByRole('heading', { level: 2, name: 'কলের পেইড ভলান্টিয়ার' })
    ).closest('section')!;
    expect(
      within(panel).getByText('কোনো পেইড ভলান্টিয়ার দেওয়া হয়নি। না দিলেও কলের কাজ চলবে।'),
    ).toBeVisible();
    expect(within(panel).queryByText(bn.construction.office.column.local_daee)).toBeNull();
    expect(within(panel).queryByText(bn.construction.people.before_start)).toBeNull();
    await user.click(within(panel).getByRole('button', { name: 'পেইড ভলান্টিয়ার ঠিক করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'কলের পেইড ভলান্টিয়ার ঠিক করুন' });
    await user.click(await within(dialog).findByRole('radio', { name: /নমুনা পেইড/ }));
    await user.click(within(dialog).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).not.toHaveProperty('daeeUserId');
    expect(await screen.findByText('কলের পেইড ভলান্টিয়ার ঠিক করা হয়েছে।')).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });
});

describe('the family’s দায়ী and the exams', () => {
  const MALE = '01900000-0000-7000-8000-0000000000f1';
  const FEMALE = '01900000-0000-7000-8000-0000000000f2';
  const candidate = (over: Record<string, unknown>) => ({
    userId: MALE,
    name: 'নমুনা দায়ী',
    type: 'local_daee',
    gender: 'male',
    activeCount: 2,
    current: false,
    allowed: true,
    ...over,
  });
  const result = (over: Record<string, unknown>) => ({
    id: '01900000-0000-7000-8000-0000000000f4',
    projectId: PROJECT,
    type: 'initial',
    heldOn: '2026-12-01',
    score: null,
    passed: true,
    conductedBy: { id: 'u-daee', name: 'নমুনা অফিসিয়াল দায়ী' },
    recordedAt: '2026-12-01T06:00:00Z',
    ...over,
  });
  const exams = (over: Record<string, unknown> = {}) => ({
    results: [],
    latestFinal: null,
    mayRecord: false,
    ...over,
  });
  const serveRecord = (more: Record<string, unknown>) =>
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'approved', stage: 'training', ...more })),
      ),
    );
  const card = async (title: string) =>
    (await screen.findByRole('heading', { level: 2, name: title })).closest('section')!;

  it('keeps a male দায়ী from a female beneficiary with the reason, and sends the one chosen', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveRecord({ stage: null, daee: null, mayAssignDaee: true, exams: exams() });
    const sent: { body: unknown; ifMatch: string | null }[] = [];
    server.use(
      http.get(`*/api/v1/projects/${PROJECT}/daee-candidates`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('applicationId')).toBe(A1);
        return envelope([
          candidate({ allowed: false }),
          candidate({
            userId: FEMALE,
            name: 'নমুনা মহিলা দায়ী',
            gender: 'female',
            activeCount: 0,
          }),
        ]);
      }),
      http.put(`*/api/v1/applications/${A1}/daee`, async ({ request }) => {
        sent.push({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return envelope(
          record({
            status: 'approved',
            stage: 'training',
            daee: { userId: FEMALE, name: 'নমুনা মহিলা দায়ী', since: '2026-12-12' },
            mayAssignDaee: true,
            exams: exams(),
          }),
          '"v2"',
        );
      }),
    );
    const user = userEvent.setup();
    const view = openReview();
    const panel = await card('পরিবারের দায়ী');
    expect(within(panel).getByText(bn.applications.office.daee.none)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'দায়ী দিন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিবারের দায়ী' });
    const male = await within(dialog).findByRole('radio', {
      name: /মহিলা উপকারভোগীর জন্য মহিলা দায়ী লাগবে/,
    });
    expect(male).toBeDisabled();
    const female = within(dialog).getByRole('radio', { name: /নমুনা মহিলা দায়ী/ });
    expect(female).toBeEnabled();
    expect(within(dialog).getByText(/এখন 0টি পরিবার/)).toBeInTheDocument();
    await user.click(female);
    await user.click(within(dialog).getByRole('button', { name: 'দায়ী দিন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ body: { volunteerUserId: FEMALE }, ifMatch: '"v1"' });
    expect(await screen.findByText('পরিবারের দায়ী রাখা হয়েছে।')).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it('reads the দায়ীs afresh on every opening, so a corrected gender counts at once', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveRecord({ stage: null, daee: null, mayAssignDaee: true, exams: exams() });
    let gender = 'male';
    server.use(
      http.get(`*/api/v1/projects/${PROJECT}/daee-candidates`, () =>
        envelope([candidate({ gender, allowed: gender === 'female' })]),
      ),
    );
    const user = userEvent.setup();
    openReview();
    const panel = await card('পরিবারের দায়ী');
    await user.click(within(panel).getByRole('button', { name: 'দায়ী দিন' }));
    let dialog = await screen.findByRole('dialog', { name: 'পরিবারের দায়ী' });
    expect(await within(dialog).findByRole('radio', { name: /পুরুষ/ })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    gender = 'female';
    await user.click(within(panel).getByRole('button', { name: 'দায়ী দিন' }));
    dialog = await screen.findByRole('dialog', { name: 'পরিবারের দায়ী' });
    expect(await within(dialog).findByRole('radio', { name: /মহিলা/ })).toBeEnabled();
    expect(within(dialog).queryByRole('radio', { name: /পুরুষ/ })).not.toBeInTheDocument();
  });

  it('shows the family’s দায়ী since the day, with no button for a reader without the right', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveRecord({
      daee: { userId: FEMALE, name: 'নমুনা মহিলা দায়ী', since: '2026-12-02' },
      mayAssignDaee: false,
      exams: exams(),
    });
    openReview();
    const panel = await card('পরিবারের দায়ী');
    expect(within(panel).getByText('নমুনা মহিলা দায়ী')).toBeInTheDocument();
    expect(within(panel).getByText(/2026/)).toBeInTheDocument();
    expect(within(panel).queryByRole('button')).toBeNull();
  });

  it('sends the beneficiary’s result once, with one client id and no one else to choose', async () => {
    refreshAs(DAEE);
    serve();
    serveRecord({
      daee: { userId: FEMALE, name: 'নমুনা মহিলা দায়ী', since: '2026-12-02' },
      mayAssignDaee: false,
      exams: exams({ mayRecord: true }),
    });
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post(`*/api/v1/applications/${A1}/exam-results`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        sent.push(body);
        return HttpResponse.json(
          {
            data: result({
              type: body.type,
              heldOn: body.heldOn,
              passed: body.passed,
              score: body.score,
            }),
            meta: { requestId: 'r' },
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    openReview();
    const panel = await card('পরীক্ষার ফল');
    expect(within(panel).getByText(bn.applications.office.exams.none)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'পরীক্ষার ফল লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরীক্ষার ফল লিখুন' });
    // no initial yet, so the initial comes first
    expect(within(dialog).getByRole('radio', { name: 'প্রাথমিক' })).toBeChecked();
    // only the beneficiary sits the exam, so the dialog names them and offers no one else
    expect(within(dialog).getByText('উপকারভোগী: নমুনা উপকারভোগী')).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    await user.click(within(dialog).getByRole('radio', { name: 'পাস' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: /নম্বর/ }), '75.5');
    await user.click(within(dialog).getByRole('button', { name: 'ফল রাখুন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      clientUuid: expect.any(String),
      type: 'initial',
      heldOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      passed: true,
      score: 75.5,
    });
    expect(await screen.findByText('পরীক্ষার ফল লেখা হয়েছে।')).toBeInTheDocument();
  });

  it('takes a mark of two decimals and refuses a third', async () => {
    refreshAs(DAEE);
    serve();
    serveRecord({ exams: exams({ mayRecord: true }) });
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post(`*/api/v1/applications/${A1}/exam-results`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        sent.push(body);
        return HttpResponse.json(
          {
            data: result({ score: body.score }),
            meta: { requestId: 'r' },
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    openReview();
    await user.click(
      within(await card('পরীক্ষার ফল')).getByRole('button', { name: 'পরীক্ষার ফল লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'পরীক্ষার ফল লিখুন' });
    await user.click(within(dialog).getByRole('radio', { name: 'পাস' }));
    const score = within(dialog).getByRole('spinbutton', { name: /নম্বর/ });
    await user.type(score, '4.355');
    await user.click(within(dialog).getByRole('button', { name: 'ফল রাখুন' }));
    expect(await within(dialog).findByText(bn.errors.validation.out_of_range)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    // 0.29 is two decimals, though 0.29 * 100 is not a whole number in floating point
    await user.clear(score);
    await user.type(score, '0.29');
    await user.click(within(dialog).getByRole('button', { name: 'ফল রাখুন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ score: 0.29 });
    expect(sent[0]).not.toHaveProperty('familyMemberId');
  });

  it('asks pass or fail before sending, and never sends without it', async () => {
    refreshAs(DAEE);
    serve();
    serveRecord({ exams: exams({ mayRecord: true }) });
    let posts = 0;
    server.use(
      http.post(`*/api/v1/applications/${A1}/exam-results`, () => {
        posts += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const user = userEvent.setup();
    openReview();
    await user.click(
      within(await card('পরীক্ষার ফল')).getByRole('button', { name: 'পরীক্ষার ফল লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'পরীক্ষার ফল লিখুন' });
    await user.click(within(dialog).getByRole('button', { name: 'ফল রাখুন' }));
    expect(await within(dialog).findByText(bn.errors.validation.required)).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('reads a failed final and then a passed retake as passed, the results side by side', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveRecord({
      stage: 'final_exam',
      exams: exams({
        results: [
          result({ id: '01900000-0000-7000-8000-000000000101', heldOn: '2026-11-20' }),
          result({
            id: '01900000-0000-7000-8000-000000000102',
            type: 'final',
            heldOn: '2026-12-01',
            passed: false,
            score: 30,
          }),
          result({
            id: '01900000-0000-7000-8000-000000000103',
            type: 'final',
            heldOn: '2026-12-10',
            passed: true,
            score: 70,
          }),
        ],
        latestFinal: { heldOn: '2026-12-10', passed: true },
      }),
    });
    openReview();
    const panel = await card('পরীক্ষার ফল');
    // the beneficiary's latest final decides
    const latest = within(panel).getByText('সমাপনী পরীক্ষার শেষ ফল').closest('div')!.parentElement!;
    expect(within(latest).getByText('পাস')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'পরীক্ষার ফল লিখুন' })).toBeNull();
    const table = within(panel).getByRole('table', { name: 'উপকারভোগীর পরীক্ষার ফল' });
    const rows = within(table).getAllByRole('row');
    // the header and the beneficiary's one row: the initial beside the finals
    expect(rows).toHaveLength(2);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['প্রাথমিক', 'সমাপনী']);
    expect(within(rows[1]!).getByText('30 নম্বর')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('70 নম্বর')).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText('পাস')).toHaveLength(2);
    expect(within(rows[1]!).getAllByText('ফেল')).toHaveLength(1);
  });

  it('is absent from a record without the exams', async () => {
    refreshAs(EXECUTIVE);
    serve();
    openReview();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'পরীক্ষার ফল' })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: 'পরিবারের দায়ী' })).toBeNull();
  });
});

describe('the field visits', () => {
  const VISIT = '01900000-0000-7000-8000-0000000000e1';
  const ACTIVITY = '01900000-0000-7000-8000-0000000000e2';
  const visit = (over: Record<string, unknown> = {}) => ({
    id: VISIT,
    applicationId: A1,
    activityId: ACTIVITY,
    visitedBy: { id: 'u-executive', name: 'নমুনা কর্মকর্তা' },
    visitedOn: '2026-12-11',
    recordedAt: '2026-12-11T06:00:00Z',
    comment: 'ঘর ভাঙা, আয়ের উৎস নেই',
    recommendation: 'approve',
    photos: [],
    ...over,
  });
  const serveVisits = (visits: unknown, mayVisit: boolean) =>
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () => envelope(record({ visits, mayVisit }))),
    );
  const panel = async () =>
    (
      await screen.findByRole('heading', { level: 2, name: bn.applications.office.visit.title })
    ).closest('section')!;

  it('lists each visit with who went, the recommendation and what they found', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveVisits([visit()], false);
    const view = openReview();
    const card = await panel();
    expect(within(card).getByText(/নমুনা কর্মকর্তা/)).toBeInTheDocument();
    expect(within(card).getByText('অনুমোদনের পরামর্শ')).toBeInTheDocument();
    expect(within(card).getByText('ঘর ভাঙা, আয়ের উৎস নেই')).toBeInTheDocument();
    expect(within(card).getByText('ছবি নেই')).toBeInTheDocument();
    // a reader the visit permission does not reach records none
    expect(within(card).queryByRole('button', { name: 'পরিদর্শন লিখুন' })).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  it('records a visit with its recommendation, then offers the photos', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveVisits([], true);
    const sent: unknown[] = [];
    server.use(
      http.post(`*/api/v1/applications/${A1}/visits`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(
          { data: visit({ recommendation: 'revisit' }), meta: { requestId: 'r' } },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    openReview();
    const card = await panel();
    expect(within(card).getByText('এখনো কোনো পরিদর্শন লেখা হয়নি।')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'পরিদর্শন লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'সরেজমিন পরিদর্শন লিখুন' });
    await user.click(within(dialog).getByRole('radio', { name: 'আবার যেতে হবে' }));
    await user.type(
      within(dialog).getByRole('textbox', { name: /যা দেখলেন/ }),
      'বাড়িতে কেউ ছিল না',
    );
    await user.click(within(dialog).getByRole('button', { name: 'জমা দিন' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      clientUuid: expect.stringMatching(/^[0-9a-f-]{36}$/),
      recommendation: 'revisit',
      comment: 'বাড়িতে কেউ ছিল না',
    });
    expect(
      await screen.findByText('পরিদর্শন লেখা হয়েছে। এবার ছবি যোগ করতে পারেন।'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('dialog', { name: 'পরিদর্শনের ছবি' })).toBeInTheDocument();
  });

  it('reads the record once more after the photos are in, not on every drawing', async () => {
    refreshAs(EXECUTIVE);
    serve();
    let reads = 0;
    let photos: string[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () => {
        reads += 1;
        return envelope(
          record({
            visits: [visit({ visitedBy: { id: ME.id, name: 'আমি' }, photos })],
            mayVisit: true,
          }),
        );
      }),
    );
    const uploads = fakeUploadServer();
    const preview = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const user = userEvent.setup();
    openReview();
    const card = await panel();
    expect(within(card).getByText('ছবি নেই')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'ছবি যোগ করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিদর্শনের ছবি' });
    const before = reads;
    photos = ['01900000-0000-7000-8000-0000000000f1'];
    await user.upload(
      within(dialog).getByLabelText('গ্যালারি থেকে নিন'),
      new File([new Uint8Array([137, 80, 78, 71])], 'ghor.png', { type: 'image/png' }),
    );
    await waitFor(() => expect(uploads.finalized).toBe(1));
    await waitFor(() => expect(reads).toBe(before + 1));
    // the read lands and stays the only one
    await new Promise((settle) => setTimeout(settle, 300));
    expect(reads).toBe(before + 1);
    await user.click(within(dialog).getAllByRole('button', { name: 'বন্ধ করুন' }).at(-1)!);
    expect(within(await panel()).queryByText('ছবি নেই')).toBeNull();
    preview.mockRestore();
    vi.mocked(URL.revokeObjectURL).mockRestore();
  });

  it('reads the record again for the photo that is in when another is refused', async () => {
    refreshAs(EXECUTIVE);
    serve();
    let reads = 0;
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () => {
        reads += 1;
        return envelope(
          record({ visits: [visit({ visitedBy: { id: ME.id, name: 'আমি' } })], mayVisit: true }),
        );
      }),
    );
    const uploads = fakeUploadServer();
    let creates = 0;
    server.use(
      http.post('*/api/v1/upload-sessions', () => {
        creates += 1;
        return creates === 2
          ? apiError(409, 'file.duplicate', 'এই ছবি আগেই দেওয়া হয়েছে।')
          : undefined;
      }),
    );
    const preview = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const user = userEvent.setup();
    openReview();
    await user.click(within(await panel()).getByRole('button', { name: 'ছবি যোগ করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিদর্শনের ছবি' });
    const before = reads;
    const photo = (name: string) =>
      new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });
    await user.upload(within(dialog).getByLabelText('গ্যালারি থেকে নিন'), [
      photo('ghor.png'),
      photo('uthan.png'),
    ]);
    await waitFor(() => expect(uploads.finalized).toBe(1));
    await waitFor(() => expect(reads).toBe(before + 1));
    preview.mockRestore();
    vi.mocked(URL.revokeObjectURL).mockRestore();
  });

  it('shows the visit as a step of the timeline beside the current state', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveVisits([visit()], false);
    server.use(
      http.get(`*/api/v1/applications/${A1}/timeline`, () =>
        envelope([
          {
            id: 't1',
            at: '2026-11-02T10:00:00Z',
            action: 'application.submit',
            from: 'draft',
            to: 'submitted',
            automatic: false,
            actor: { id: 'u1', name: 'নমুনা স্বেচ্ছাসেবক' },
            reason: null,
            comment: null,
            message: null,
          },
          {
            id: 't2',
            at: '2026-12-11T06:00:00Z',
            action: 'application.visit_recorded',
            from: null,
            to: 'submitted',
            automatic: false,
            actor: { id: 'u-executive', name: 'নমুনা কর্মকর্তা' },
            reason: null,
            comment: 'ঘর ভাঙা',
            message: null,
          },
        ]),
      ),
    );
    openReview();
    const timeline = (
      await screen.findByRole('heading', { level: 2, name: bn.applications.office.timeline })
    ).closest('section')!;
    expect(await within(timeline).findByText('সরেজমিন পরিদর্শন')).toBeInTheDocument();
    expect(within(timeline).getByText('ঘর ভাঙা')).toBeInTheDocument();
  });

  it('is not shown to a reader outside the office', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveVisits(null, false);
    openReview();
    await screen.findByRole('heading', { level: 2, name: bn.applications.office.answers });
    expect(
      screen.queryByRole('heading', { level: 2, name: bn.applications.office.visit.title }),
    ).toBeNull();
  });
});

describe('a tree planting application', () => {
  const visit = (over: Record<string, unknown> = {}) => ({
    id: '01900000-0000-7000-8000-0000000000e3',
    applicationId: A1,
    activityId: '01900000-0000-7000-8000-0000000000e4',
    visitedBy: { id: 'u-volunteer', name: 'নমুনা স্বেচ্ছাসেবক' },
    visitedOn: '2026-12-11',
    recordedAt: '2026-12-11T06:00:00Z',
    comment: 'স্কুলের মাঠে জায়গা আছে',
    recommendation: 'approve',
    recommendedUnits: 30,
    photos: [],
    ...over,
  });
  const tree = (over: Record<string, unknown> = {}) =>
    record({
      status: 'reviewed',
      kindCode: 'educational_institution',
      requestedUnits: 40,
      approvedUnits: null,
      visits: [visit()],
      mayVisit: false,
      visitRecorded: true,
      mayAskRevisit: true,
      revisit: null,
      availableActions: ['approve', 'reject', 'waitlist'],
      ...over,
    });
  const serveTree = (over: Record<string, unknown> = {}) => {
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () => envelope(tree(over))),
      http.post(`*/api/v1/applications/${A1}/actions/:action`, async ({ params, request }) => {
        acted.push({ action: String(params.action), body: await request.json() });
        return envelope(tree({ status: 'approved', availableActions: [] }), '"v2"');
      }),
    );
  };
  const panel = async () =>
    (
      await screen.findByRole('heading', { level: 2, name: bn.applications.office.visit.title })
    ).closest('section')!;

  it('keeps the approval off while the field visit is pending', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveTree({ visitRecorded: false, visits: [] });
    openReview();
    expect(await screen.findByText('সরেজমিন যাচাই বাকি')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'অনুমোদন করুন' })).toBeDisabled();
    // the other moves stay open
    expect(screen.getByRole('button', { name: 'অপেক্ষমাণ তালিকায় রাখুন' })).toBeEnabled();
  });

  it('asks the saplings an approval fixes, starting from what the visit recommends', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveTree();
    const user = userEvent.setup();
    openReview();
    // the visit shows its number
    expect(within(await panel()).getByText('সুপারিশ 30টি চারা')).toBeInTheDocument();
    expect(screen.queryByText('সরেজমিন যাচাই বাকি')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    const field = within(dialog).getByRole('textbox', { name: /অনুমোদিত চারা/ });
    expect(field).toHaveValue('30');
    expect(
      within(dialog).getByText(
        'সরেজমিন পরিদর্শনের সুপারিশ 30টি চারা। আবেদনে চাওয়া হয়েছে 40টি চারা।',
      ),
    ).toBeInTheDocument();
    // the approval room counts the saplings typed
    await waitFor(() => expect(roomCounts.at(-1)).toBe(30));
    const confirm = within(dialog).getByRole('button', { name: 'অনুমোদন করুন' });
    await user.clear(field);
    expect(confirm).toBeDisabled();
    await user.type(field, '25');
    await waitFor(() => expect(roomCounts.at(-1)).toBe(25));
    await user.click(confirm);
    await waitFor(() => expect(acted).toHaveLength(1));
    expect(acted[0]).toEqual({ action: 'approve', body: { approvedUnits: 25 } });
  });

  it('warns in saplings when an approval passes the target', async () => {
    refreshAs(EXECUTIVE);
    serve();
    room = { target: 500, approved: 490, targetRoom: 10, warnings: ['over_target'] };
    serveTree();
    const user = userEvent.setup();
    openReview();
    await user.click(await screen.findByRole('button', { name: 'অনুমোদন করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'আবেদন অনুমোদন করুন' });
    expect(
      await within(dialog).findByText('এই 30টি চারার মধ্যে 20টি লক্ষ্যের বাইরে যাবে।'),
    ).toBeInTheDocument();
  });

  it('records the office’s own visit with the saplings it recommends and its photos', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveTree({ visits: [], mayVisit: true, visitRecorded: false });
    const sent: unknown[] = [];
    server.use(
      http.post(`*/api/v1/applications/${A1}/visits`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(
          { data: visit({ recommendedUnits: 35 }), meta: { requestId: 'r' } },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    openReview();
    await user.click(within(await panel()).getByRole('button', { name: 'পরিদর্শন লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'সরেজমিন পরিদর্শন লিখুন' });
    // the number is asked only with an approval
    expect(within(dialog).queryByRole('textbox', { name: /কয়টি চারার সুপারিশ/ })).toBeNull();
    await user.click(within(dialog).getByRole('radio', { name: 'অনুমোদনের পরামর্শ' }));
    await user.type(
      within(dialog).getByRole('textbox', { name: /যা দেখলেন/ }),
      'জায়গা আছে, পানির ব্যবস্থাও আছে',
    );
    const send = within(dialog).getByRole('button', { name: 'জমা দিন' });
    expect(send).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: /কয়টি চারার সুপারিশ/ }), '35');
    const photos = within(dialog).getByRole('textbox', { name: /কয়টি ছবি দেবেন/ });
    expect(photos).toHaveValue('1');
    await user.clear(photos);
    await user.type(photos, '2');
    await user.click(send);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      clientUuid: expect.stringMatching(/^[0-9a-f-]{36}$/),
      recommendation: 'approve',
      comment: 'জায়গা আছে, পানির ব্যবস্থাও আছে',
      recommendedUnits: 35,
      photoCount: 2,
    });
    expect(await screen.findByRole('dialog', { name: 'পরিদর্শনের ছবি' })).toBeInTheDocument();
  });

  it('asks for another visit with what to look at, and shows the open request', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveTree();
    let asked: { ifMatch: string | null; body: unknown } | null = null;
    server.use(
      http.post(`*/api/v1/applications/${A1}/revisit-request`, async ({ request }) => {
        asked = { ifMatch: request.headers.get('If-Match'), body: await request.json() };
        server.use(
          http.get(`*/api/v1/applications/${A1}`, () =>
            envelope(
              tree({
                visitRecorded: false,
                revisit: {
                  requestedAt: '2026-12-12T05:00:00Z',
                  requestedBy: { id: ME.id, name: 'নমুনা কর্মকর্তা' },
                  comment: 'জমির মাপ আবার দেখুন',
                },
              }),
            ),
          ),
        );
        return envelope(tree());
      }),
    );
    const user = userEvent.setup();
    const view = openReview();
    await user.click(within(await panel()).getByRole('button', { name: 'আবার যাচাই করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'আবার সরেজমিন যাচাই চান' });
    const send = within(dialog).getByRole('button', { name: 'যাচাই চান' });
    expect(send).toBeDisabled();
    await user.type(
      within(dialog).getByRole('textbox', { name: /কী আবার দেখতে হবে/ }),
      'জমির মাপ আবার দেখুন',
    );
    await user.click(send);
    await waitFor(() => expect(asked).not.toBeNull());
    expect(asked).toEqual({
      ifMatch: expect.any(String),
      body: { comment: 'জমির মাপ আবার দেখুন' },
    });
    expect(
      await screen.findByText('আবার যাচাই চাওয়া হয়েছে। আবেদনের স্বেচ্ছাসেবককে জানানো হয়েছে।'),
    ).toBeInTheDocument();
    const card = await panel();
    expect(await within(card).findByText('আবার যাচাই চাওয়া হয়েছে')).toBeInTheDocument();
    expect(within(card).getByText('জমির মাপ আবার দেখুন')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'অনুমোদন করুন' })).toBeDisabled();
    await expectNoAxeViolations(view.container);
  });

  it('offers no request for another visit to a reader who may not ask', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveTree({ mayAskRevisit: false });
    openReview();
    const card = await panel();
    expect(within(card).queryByRole('button', { name: 'আবার যাচাই করুন' })).toBeNull();
  });
});

describe('the purchase evidence', () => {
  const PLACARD = '01900000-0000-7000-8000-0000000000f1';
  const V1 = '01900000-0000-7000-8000-0000000000f2';
  const PHOTO = '01900000-0000-7000-8000-0000000000f5';
  const VOLUNTEER = { id: '01900000-0000-7000-8000-0000000000f3', name: 'নমুনা স্বেচ্ছাসেবক' };
  const RPM = { id: '01900000-0000-7000-8000-0000000000f4', name: 'নমুনা আরপিএম' };
  const CHECKED = { by: RPM, at: '2026-12-06T06:00:00Z' };
  const placard = {
    activityId: PLACARD,
    by: VOLUNTEER,
    at: '2026-12-05T06:00:00Z',
    comment: 'গরু কেনা হয়েছে',
    photos: [PHOTO],
    verified: null as typeof CHECKED | null,
    mayVerify: true,
    mayReturn: true,
  };
  const voucher = {
    id: V1,
    kind: 'purchase',
    amount: '24000.00',
    status: 'submitted',
    submittedBy: VOLUNTEER.id,
    createdAt: '2026-12-05T06:10:00Z',
    photos: [PHOTO],
    verified: null as typeof CHECKED | null,
    returned: null,
    mayVerify: true,
    mayReturn: true,
  };
  const evidence = (over: Record<string, unknown> = {}) => ({
    applicationId: A1,
    stage: 'purchase',
    paid: { amount: '25000.00', paidOn: '2026-12-01' },
    placard,
    returnedPlacards: [],
    vouchers: [voucher],
    vouchersTotal: '24000.00',
    difference: { kind: 'less', amount: '1000.00', actualExpense: '25000.00' },
    photosComplete: true,
    toResend: { placard: false, vouchers: 0 },
    completed: null,
    locked: false,
    maySubmit: false,
    mayComplete: false,
    ...over,
  });
  const serveEvidence = (e: unknown, stage = 'purchase') =>
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () => envelope(record({ stage }))),
      http.get(`*/api/v1/applications/${A1}/evidence`, () => HttpResponse.json({ data: e })),
    );
  const panel = async () =>
    (
      await screen.findByRole('heading', {
        level: 2,
        name: bn.applications.office.evidence.title,
      })
    ).closest('section')!;

  it('shows the vouchers against the support paid, naming what was spent less', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveEvidence(evidence());
    const view = openReview();
    const card = await panel();
    expect(
      within(card).getByText('সহায়তা দেওয়া হয়েছে: ৳ 25,000, 01-12-2026'),
    ).toBeInTheDocument();
    expect(within(card).getByText('গরু কেনা হয়েছে')).toBeInTheDocument();
    expect(within(card).getByText('৳ 24,000')).toBeInTheDocument();
    // each photo opens large
    expect(within(card).getByRole('button', { name: /প্লেকার্ডের ছবি 1/ })).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: /ভাউচারের ছবি: ৳ 24,000/ }),
    ).toBeInTheDocument();
    // nothing is complete before each item is verified
    expect(within(card).queryByRole('button', { name: 'প্রমাণ সম্পূর্ণ' })).toBeNull();
    expect(within(card).getByText('মোট ভাউচার: ৳ 24,000')).toBeInTheDocument();
    expect(
      within(card).getByText('৳ 1,000 কম খরচ হয়েছে, এটি উপকারভোগীর ব্যক্তিগত খরচ।'),
    ).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it('names what the family added of their own', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveEvidence(
      evidence({
        vouchers: [{ ...voucher, amount: '27500.00' }],
        vouchersTotal: '27500.00',
        difference: { kind: 'more', amount: '2500.00', actualExpense: '25000.00' },
      }),
    );
    openReview();
    const card = await panel();
    expect(within(card).getByText('উপকারভোগী নিজে ৳ 2,500 যোগ করেছেন।')).toBeInTheDocument();
  });

  it('waits for a photo only while one is on its way, and says when nothing waits', async () => {
    refreshAs(EXECUTIVE);
    serve();
    // the placard went back to the volunteer and the voucher is verified: nothing is missing a
    // photo, and no voucher waits for a decision
    serveEvidence(
      evidence({
        placard: null,
        returnedPlacards: [
          {
            ...placard,
            mayVerify: false,
            mayReturn: false,
            returned: { ...CHECKED, reason: 'অস্পষ্ট' },
          },
        ],
        vouchers: [{ ...voucher, status: 'verified', verified: CHECKED, mayVerify: false }],
        photosComplete: false,
      }),
    );
    openReview();
    const card = await panel();
    expect(within(card).getByText('যাচাইয়ের অপেক্ষায় কোনো ভাউচার নেই।')).toBeInTheDocument();
    expect(within(card).queryByText(/সব ছবি এখনো সার্ভারে আসেনি/)).toBeNull();
  });

  it('names a photo still on its way', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveEvidence(evidence({ vouchers: [{ ...voucher, photos: [] }], photosComplete: false }));
    openReview();
    const card = await panel();
    expect(within(card).getByText(/সব ছবি এখনো সার্ভারে আসেনি/)).toBeInTheDocument();
    expect(within(card).queryByText('যাচাইয়ের অপেক্ষায় কোনো ভাউচার নেই।')).toBeNull();
  });

  /** The server's side of the decisions: each one moves the version and is read again. */
  const serveDecisions = (states: Record<string, unknown>[]) => {
    let at = 0;
    const sent: { path: string; version: string | null; body: unknown }[] = [];
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ stage: states[at]!.stage as string }), `"v${at + 1}"`),
      ),
      http.get(`*/api/v1/applications/${A1}/evidence`, () =>
        HttpResponse.json({ data: states[at] }),
      ),
      http.post(`*/api/v1/applications/${A1}/evidence/*`, async ({ request }) => {
        const text = await request.text();
        sent.push({
          path: new URL(request.url).pathname.split('/evidence/')[1]!,
          version: request.headers.get('If-Match'),
          body: text ? (JSON.parse(text) as unknown) : null,
        });
        at += 1;
        return HttpResponse.json({ data: states[at] });
      }),
    );
    return sent;
  };
  const item = async (name: string) => within(await panel()).getByRole('group', { name });
  const VOUCHER = '৳ 24,000-এর ভাউচার';
  const checkedPlacard = { ...placard, verified: CHECKED, mayVerify: false, mayReturn: false };
  const checkedVoucher = {
    ...voucher,
    status: 'verified',
    verified: CHECKED,
    mayVerify: false,
    mayReturn: false,
  };

  it('verifies the placard alone, then the voucher, and completes once both are', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const sent = serveDecisions([
      evidence(),
      evidence({ placard: checkedPlacard }),
      evidence({ placard: checkedPlacard, vouchers: [checkedVoucher], mayComplete: true }),
      evidence({
        stage: 'verified',
        placard: checkedPlacard,
        vouchers: [checkedVoucher],
        locked: true,
        completed: CHECKED,
      }),
    ]);
    const user = userEvent.setup();
    openReview();
    await user.click(within(await item('প্লেকার্ড')).getByRole('button', { name: 'যাচাই করুন' }));
    let dialog = await screen.findByRole('alertdialog', { name: 'প্লেকার্ড যাচাই করবেন?' });
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    expect(await screen.findByText('যাচাই হয়েছে।')).toBeInTheDocument();
    // only the placard is locked: the voucher still waits for its own decision
    await waitFor(async () =>
      expect(
        within(await item('প্লেকার্ড')).getByText('নমুনা আরপিএম 06-12-2026-এ যাচাই করেছেন।'),
      ).toBeInTheDocument(),
    );
    expect(
      within(await item('প্লেকার্ড')).queryByRole('button', { name: 'যাচাই করুন' }),
    ).toBeNull();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    await user.click(within(await item(VOUCHER)).getByRole('button', { name: 'যাচাই করুন' }));
    dialog = await screen.findByRole('alertdialog', { name: `${VOUCHER} যাচাই করবেন?` });
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    await user.click(await within(await panel()).findByRole('button', { name: 'প্রমাণ সম্পূর্ণ' }));
    dialog = await screen.findByRole('alertdialog', { name: 'প্রমাণ সম্পূর্ণ করবেন?' });
    expect(
      within(dialog).getByText('দেওয়া সহায়তার পুরো ৳ 25,000 প্রকল্পের খরচ হিসেবে ধরা হবে।'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'প্রমাণ সম্পূর্ণ' }));
    expect(
      await within(await panel()).findByText(
        'প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না। নমুনা আরপিএম 06-12-2026-এ সম্পূর্ণ করেছেন।',
      ),
    ).toBeInTheDocument();
    // the server refuses a decision with no body, so each sends an empty one
    expect(sent).toEqual([
      { path: `${PLACARD}/verify`, version: '"v1"', body: {} },
      { path: `${V1}/verify`, version: '"v2"', body: {} },
      { path: 'complete', version: '"v3"', body: {} },
    ]);
  });

  it('sends a voucher back with a reason, which stays to read with what still has to come', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const sent = serveDecisions([
      evidence(),
      evidence({
        vouchers: [
          {
            ...voucher,
            status: 'rejected',
            returned: { ...CHECKED, reason: 'ছবি ঝাপসা' },
            mayVerify: false,
            mayReturn: false,
          },
        ],
        vouchersTotal: '0.00',
        toResend: { placard: false, vouchers: 1 },
      }),
    ]);
    const user = userEvent.setup();
    const view = openReview();
    await user.click(within(await item(VOUCHER)).getByRole('button', { name: 'ফেরত পাঠান' }));
    const dialog = await screen.findByRole('alertdialog', { name: `${VOUCHER} ফেরত পাঠাবেন?` });
    // it never goes back without its reason
    expect(within(dialog).getByRole('button', { name: 'ফেরত পাঠান' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/কী ঠিক করতে হবে/), 'ছবি ঝাপসা');
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত পাঠান' }));
    expect(await screen.findByText('কারণ: ছবি ঝাপসা')).toBeInTheDocument();
    expect(sent).toEqual([
      { path: `${V1}/return`, version: '"v1"', body: { reason: 'ছবি ঝাপসা' } },
    ]);
    const card = await panel();
    expect(within(card).getByText('ফেরত পাঠানোর পর আবার আসেনি: 1টি ভাউচার')).toBeInTheDocument();
    // what came back counts in no total
    expect(within(card).queryByText(/মোট ভাউচার/)).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  it('says when the evidence could not be read, and reads it again', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveEvidence(evidence());
    let down = true;
    server.use(
      http.get(`*/api/v1/applications/${A1}/evidence`, () =>
        down ? apiError(400, 'server.error', 'down') : undefined,
      ),
    );
    const user = userEvent.setup();
    openReview();
    const card = await panel();
    expect(within(card).getByText('কেনাকাটার প্রমাণ আনা যায়নি।')).toBeInTheDocument();
    down = false;
    await user.click(within(card).getByRole('button', { name: 'আবার চেষ্টা করুন' }));
    expect(await item('প্লেকার্ড')).toBeInTheDocument();
  });

  it('tells a stale version to reload, and offers nothing to one who may not decide', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveEvidence(evidence({ vouchers: [{ ...voucher, mayVerify: false, mayReturn: false }] }));
    server.use(
      http.post(`*/api/v1/applications/${A1}/evidence/${PLACARD}/verify`, () =>
        apiError(412, 'request.stale', 'stale'),
      ),
    );
    const user = userEvent.setup();
    openReview();
    expect(within(await item(VOUCHER)).queryByRole('button', { name: 'ফেরত পাঠান' })).toBeNull();
    await user.click(within(await item('প্লেকার্ড')).getByRole('button', { name: 'যাচাই করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'প্লেকার্ড যাচাই করবেন?' });
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    expect(await screen.findByText(bn.applications.office.stale)).toBeInTheDocument();
  });

  it('is not shown before the support is paid, nor on a stage without evidence', async () => {
    refreshAs(EXECUTIVE);
    serve();
    serveEvidence(evidence({ paid: null, stage: 'payment' }), 'payment');
    openReview();
    await screen.findByRole('heading', { level: 2, name: bn.applications.office.answers });
    expect(
      screen.queryByRole('heading', { level: 2, name: bn.applications.office.evidence.title }),
    ).toBeNull();
  });

  describe('of a tube well', () => {
    const SETTLEMENT = {
      advances: '20000.00',
      verified: '24000.00',
      actualExpense: '24000.00',
      returned: '0.00',
      short: '4000.00',
      settled: false,
    };
    const well = (over: Record<string, unknown> = {}) =>
      evidence({
        stage: 'voucher_submitted',
        paid: null,
        placard: null,
        vouchers: [{ ...voucher, kind: 'construction' }],
        difference: null,
        settlement: SETTLEMENT,
        mayCloseNotInstalled: false,
        ...over,
      });
    /** The tube well's record and evidence as the server has them; each step answers the next. */
    const serveWell = (states: Record<string, unknown>[], refusal?: Record<string, unknown>) => {
      let at = 0;
      const sent: { path: string; version: string | null; body: unknown }[] = [];
      server.use(
        http.get(`*/api/v1/applications/${A1}`, () =>
          envelope(
            record({
              status: 'implementation',
              stage: states[at]!.stage as string,
              stagedWork: 'advance_voucher',
            }),
            `"v${at + 1}"`,
          ),
        ),
        http.get(`*/api/v1/applications/${A1}/evidence`, () =>
          HttpResponse.json({ data: states[at] }),
        ),
        // the progress of the tube well is its own card's, read elsewhere
        http.get(`*/api/v1/applications/${A1}/construction`, () =>
          HttpResponse.json({ error: { code: 'not_found', message: 'নেই' } }, { status: 404 }),
        ),
        http.post(`*/api/v1/applications/${A1}/evidence/*`, async ({ request }) => {
          const text = await request.text();
          sent.push({
            path: new URL(request.url).pathname.split('/evidence/')[1]!,
            version: request.headers.get('If-Match'),
            body: text ? (JSON.parse(text) as unknown) : null,
          });
          if (refusal) return HttpResponse.json({ error: refusal }, { status: 409 });
          at += 1;
          return HttpResponse.json({ data: states[at] });
        }),
      );
      return sent;
    };
    const wellPanel = async () =>
      (await screen.findByRole('heading', { level: 2, name: 'ভাউচার ও হিসাব' })).closest(
        'section',
      )!;

    it('shows the vouchers and how they stand to the advances, with no placard', async () => {
      refreshAs(EXECUTIVE);
      serve();
      serveWell([well()]);
      const view = openReview();
      const card = await wellPanel();
      expect(within(card).queryByText('প্লেকার্ড')).toBeNull();
      const figures = within(card).getByRole('list', { name: 'অগ্রিমের হিসাব' });
      expect(figures).toHaveTextContent('মোট অগ্রিম৳ 20,000');
      expect(figures).toHaveTextContent('যাচাই করা ভাউচার৳ 24,000');
      expect(
        within(card).getByText(
          'যাচাই করা ভাউচার অগ্রিমের চেয়ে ৳ 4,000 বেশি। আরও ৳ 4,000 অগ্রিম পাঠাতে হবে, তারপর কাজ সম্পূর্ণ করা যাবে।',
        ),
      ).toBeInTheDocument();
      // a voucher waits, so the work is not complete, and the card says why
      expect(within(card).queryByRole('button', { name: 'কাজ সম্পূর্ণ' })).toBeNull();
      expect(
        within(card).getByText(
          '1টি ভাউচার যাচাইয়ের অপেক্ষায়। সেগুলোর সিদ্ধান্তের পর কাজ সম্পূর্ণ করা যাবে।',
        ),
      ).toBeInTheDocument();
      await expectNoAxeViolations(view.container);
    });

    it('offers no completion while every voucher is verified but the advances fall short', async () => {
      refreshAs(EXECUTIVE);
      serve();
      serveWell([
        well({
          vouchers: [
            {
              ...voucher,
              kind: 'construction',
              status: 'verified',
              verified: CHECKED,
              mayVerify: false,
              mayReturn: false,
            },
          ],
          mayComplete: false,
        }),
      ]);
      openReview();
      const card = await wellPanel();
      expect(
        within(card).getByText(
          'যাচাই করা ভাউচার অগ্রিমের চেয়ে ৳ 4,000 বেশি। আরও ৳ 4,000 অগ্রিম পাঠাতে হবে, তারপর কাজ সম্পূর্ণ করা যাবে।',
        ),
      ).toBeInTheDocument();
      expect(within(card).queryByRole('button', { name: 'কাজ সম্পূর্ণ' })).toBeNull();
    });

    it('says what more must be sent when the server refuses the completion for a short advance', async () => {
      refreshAs(EXECUTIVE);
      serve();
      const checked = {
        ...voucher,
        kind: 'construction',
        status: 'verified',
        verified: CHECKED,
        mayVerify: false,
        mayReturn: false,
      };
      const sent = serveWell(
        [
          well({
            vouchers: [checked],
            settlement: { ...SETTLEMENT, short: '0.00' },
            mayComplete: true,
          }),
        ],
        {
          code: 'payment.advance_short',
          message:
            'যাচাই করা ভাউচার পাঠানো অগ্রিমের চেয়ে 4000.00 টাকা বেশি। আগে এই টাকা পাঠিয়ে অগ্রিম হিসেবে রেকর্ড করুন।',
          params: { amount: '4000.00' },
        },
      );
      const user = userEvent.setup();
      openReview();
      await user.click(
        await within(await wellPanel()).findByRole('button', { name: 'কাজ সম্পূর্ণ' }),
      );
      const dialog = await screen.findByRole('alertdialog', { name: 'কলের কাজ সম্পূর্ণ করবেন?' });
      expect(
        within(dialog).getByText('যাচাই করা ভাউচারের ৳ 24,000 প্রকৃত খরচ হিসেবে ধরা হবে।'),
      ).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'কাজ সম্পূর্ণ' }));
      expect(
        await within(await wellPanel()).findByText(
          'আরও ৳ 4,000 অগ্রিম পাঠাতে হবে, তারপর কাজ সম্পূর্ণ করা যাবে।',
        ),
      ).toBeInTheDocument();
      expect(sent).toEqual([{ path: 'complete', version: '"v1"', body: {} }]);
    });

    it('says the work of a tube well is complete once it completes', async () => {
      refreshAs(EXECUTIVE);
      serve();
      const checked = {
        ...voucher,
        kind: 'construction',
        status: 'verified',
        verified: CHECKED,
        mayVerify: false,
        mayReturn: false,
      };
      const ready = well({
        vouchers: [checked],
        settlement: { ...SETTLEMENT, short: '0.00' },
        mayComplete: true,
      });
      serveWell([ready, { ...ready, completed: CHECKED, mayComplete: false }]);
      const user = userEvent.setup();
      openReview();
      await user.click(
        await within(await wellPanel()).findByRole('button', { name: 'কাজ সম্পূর্ণ' }),
      );
      const dialog = await screen.findByRole('alertdialog', { name: 'কলের কাজ সম্পূর্ণ করবেন?' });
      await user.click(within(dialog).getByRole('button', { name: 'কাজ সম্পূর্ণ' }));
      expect(await screen.findByText('কাজ সম্পূর্ণ হয়েছে।')).toBeInTheDocument();
      expect(screen.queryByText('প্রমাণ সম্পূর্ণ হয়েছে।')).toBeNull();
    });

    it('closes stopped work as not installed only with a reason', async () => {
      refreshAs(EXECUTIVE);
      serve();
      const checked = {
        ...voucher,
        kind: 'construction',
        status: 'verified',
        verified: CHECKED,
        mayVerify: false,
        mayReturn: false,
      };
      const sent = serveWell([
        well({
          stage: 'work_started',
          vouchers: [checked],
          settlement: {
            ...SETTLEMENT,
            verified: '12000.00',
            actualExpense: '12000.00',
            returned: '8000.00',
            short: '0.00',
          },
          mayCloseNotInstalled: true,
        }),
        well({
          stage: 'work_started',
          vouchers: [checked],
          settlement: {
            ...SETTLEMENT,
            verified: '12000.00',
            actualExpense: '12000.00',
            returned: '8000.00',
            short: '0.00',
            settled: true,
          },
          locked: true,
          completed: CHECKED,
        }),
      ]);
      const user = userEvent.setup();
      openReview();
      const card = await wellPanel();
      expect(within(card).getByRole('list', { name: 'অগ্রিমের হিসাব' })).toHaveTextContent(
        'ফেরত আসবে৳ 8,000',
      );
      await user.click(within(card).getByRole('button', { name: 'বসানো হয়নি' }));
      const dialog = await screen.findByRole('alertdialog', {
        name: 'কাজটি বসানো হয়নি বলে বন্ধ করবেন?',
      });
      const confirm = within(dialog).getByRole('button', { name: 'বসানো হয়নি' });
      expect(confirm).toBeDisabled();
      await user.type(
        within(dialog).getByRole('textbox', { name: /কেন বসানো হয়নি/ }),
        'পানির স্তর পাওয়া যায়নি',
      );
      await user.click(confirm);
      expect(await screen.findByText('কাজটি বসানো হয়নি বলে বন্ধ হয়েছে।')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(sent).toEqual([
        { path: 'not-installed', version: '"v1"', body: { reason: 'পানির স্তর পাওয়া যায়নি' } },
      ]);
      expect(
        await within(await wellPanel()).findByText('অগ্রিমের হিসাব মেলানো হয়েছে।'),
      ).toBeInTheDocument();
    });
  });
});

describe('the construction of a house', () => {
  const id = (n: number) => `01900000-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;
  const t = bn.construction.progress;
  const RAFIQ = { userId: id(1), name: 'রফিক হাসান' };
  const stage = (
    key: string,
    label: string,
    status: string,
    days: (string | null)[] = [null, null],
  ) => ({
    key,
    label: { bn: label, en: key },
    status,
    startedAt: days[0],
    completedAt: days[1],
  });
  const update = (n: number, over: Record<string, unknown> = {}) => ({
    id: id(n),
    stage: 'foundation',
    outcome: 'in_progress',
    on: '2026-12-10',
    at: '2026-12-10T06:00:00Z',
    by: RAFIQ,
    comment: null,
    photoCount: 0,
    photoFileIds: [],
    withdrawn: null,
    mayWithdraw: false,
    ...over,
  });
  const house = (over: Record<string, unknown> = {}) => ({
    applicationId: A1,
    status: 'implementation',
    currentStage: 'walls',
    stages: [
      stage('foundation', 'ভিত্তি', 'completed', ['2026-12-08T06:00:00Z', '2026-12-10T06:00:00Z']),
      stage('walls', 'দেয়াল', 'in_progress', ['2026-12-10T06:00:00Z', null]),
      stage('final_photo', 'শেষ ছবি', 'pending'),
    ],
    updates: [
      update(12, { stage: 'walls', comment: 'ইট এসেছে', on: '2026-12-11' }),
      update(11, { outcome: 'stage_done', photoCount: 1, photoFileIds: [id(40)] }),
      update(10, {
        on: '2026-12-09',
        withdrawn: { at: '2026-12-09T08:00:00Z', by: RAFIQ, reason: null },
      }),
    ],
    mayRecord: true,
    mayStepBack: true,
    missing: { stages: 2, photosOf: [], photosWaiting: 0, openIssues: 0 },
    stuckIssueOpen: false,
    vouchers: [],
    mayAddVoucher: true,
    mayComplete: true,
    outcome: null,
    completed: null,
    successions: [],
    mayDecideSuccession: false,
    familyMembers: [],
    etag: 'h1',
    ...over,
  });
  /** The house as the server has it now; each write is kept and may change it. */
  const serveHouse = (first: Record<string, unknown>, work = 'construction') => {
    const state = {
      work,
      house: first,
      sent: [] as { method: string; path: string; ifMatch: string | null; body: unknown }[],
      answer: null as (() => Response) | null,
      next: null as Record<string, unknown> | null,
    };
    const write = async ({ request }: { request: Request }) => {
      state.sent.push({
        method: request.method,
        path: new URL(request.url).pathname.split('/construction')[1]!,
        ifMatch: request.headers.get('If-Match'),
        body: await request.json(),
      });
      if (state.answer) return state.answer();
      state.house = state.next ?? state.house;
      return HttpResponse.json({ data: state.house });
    };
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: state.house.status,
            stage: state.house.currentStage,
            isHouse: state.work === 'construction',
            stagedWork: state.work,
            paidVolunteer: { ...RAFIQ, since: '2026-12-01' },
            daee: null,
          }),
        ),
      ),
      http.get(`*/api/v1/applications/${A1}/construction`, () =>
        HttpResponse.json({ data: state.house }),
      ),
      http.put(`*/api/v1/applications/${A1}/construction`, write),
      http.post(`*/api/v1/applications/${A1}/construction/*`, write),
      http.get(`*/api/v1/projects/${PROJECT}/issues/summary`, () =>
        HttpResponse.json({
          data: {
            counts: { new: 0, in_progress: 0, resolved: 0 },
            types: [
              { code: 'material_shortage', label: { bn: 'মালামাল কম', en: 'Material shortage' } },
            ],
            mayRaise: true,
          },
        }),
      ),
    );
    return state;
  };
  const card = async (name = 'নির্মাণের অগ্রগতি') =>
    (await screen.findByRole('heading', { level: 2, name })).closest('section')!;
  const open = (first: Record<string, unknown> = house(), work = 'construction') => {
    refreshAs(EXECUTIVE);
    serve();
    const state = serveHouse(first, work);
    return { state, view: openReview(), user: userEvent.setup() };
  };
  const photoFile = () =>
    new File([new Uint8Array([137, 80, 78, 71])], 'ghor.png', { type: 'image/png' });
  const withPreviews = async (run: () => Promise<void>) => {
    const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const gone = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      await run();
    } finally {
      made.mockRestore();
      gone.mockRestore();
    }
  };

  it('shows each stage with its days, its updates and who wrote them', async () => {
    const { view, user } = open();
    const c = await card();
    const steps = within(within(c).getByRole('list', { name: 'ঘরের ধাপ' })).getAllByRole(
      'listitem',
    );
    expect(steps[0]).toHaveTextContent('08-12-2026 থেকে 10-12-2026');
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(steps[1]).toHaveTextContent('10-12-2026 থেকে চলছে');
    expect(within(c).getByText('ইট এসেছে')).toBeInTheDocument();
    const done = within(c).getByRole('group', { name: 'ভিত্তি, 10-12-2026, রফিক হাসান' });
    expect(within(done).getByText(t.outcome.stage_done)).toBeInTheDocument();
    expect(within(done).getByRole('button', { name: /ভিত্তি ধাপের ছবি 1/ })).toBeInTheDocument();
    // one taken back stays in the history, folded
    await user.click(within(c).getByRole('button', { name: /আগের আপডেট/ }));
    expect(
      await within(c).findByText('09-12-2026 তারিখে ফিরিয়ে নেওয়া হয়েছে (রফিক হাসান)।'),
    ).toBeInTheDocument();
    expect(within(c).getByText('2টি ধাপ শেষ হয়নি')).toBeInTheDocument();
    expect(within(c).queryByRole('button', { name: t.complete })).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  it('names the open problems beside the stages, with the way to them', async () => {
    open(house({ missing: { stages: 0, photosOf: ['walls'], photosWaiting: 1, openIssues: 2 } }));
    const c = await card();
    expect(within(c).getByRole('link', { name: /2টি সমস্যা মেটেনি/ })).toHaveAttribute(
      'href',
      `/admin/projects/${PROJECT}/issues`,
    );
    expect(within(c).getByText('ছবি নেই: দেয়াল')).toBeInTheDocument();
    expect(within(c).getByText('1টি ছবি এখনো আসেনি')).toBeInTheDocument();
  });

  it('offers nothing to a reader who only follows the house, and hides its vouchers', async () => {
    open(
      house({
        mayRecord: false,
        mayStepBack: false,
        mayComplete: false,
        vouchers: null,
        mayAddVoucher: false,
      }),
    );
    const c = await card();
    for (const name of [t.record, t.complete, t.step_back.action, t.voucher.add])
      expect(within(c).queryByRole('button', { name })).toBeNull();
    expect(within(c).queryByText(t.voucher.title)).toBeNull();
    expect(within(c).queryByText(t.missing.title)).toBeNull();
  });

  it('records a stuck stage only with its problem', async () => {
    const { state, user } = open();
    await user.click(within(await card()).getByRole('button', { name: t.record }));
    const dialog = await screen.findByRole('dialog', { name: 'অগ্রগতি: দেয়াল' });
    await user.click(within(dialog).getByRole('radio', { name: t.outcome.blocked }));
    await user.click(within(dialog).getByRole('button', { name: t.dialog.send }));
    expect(await within(dialog).findAllByText(bn.errors.validation.required)).toHaveLength(2);
    expect(state.sent).toEqual([]);
    await user.click(within(dialog).getByRole('combobox', { name: /কী ধরনের সমস্যা/ }));
    await user.click(await screen.findByRole('option', { name: 'মালামাল কম' }));
    await user.type(within(dialog).getByRole('textbox', { name: /কী হয়েছে/ }), 'রড আসেনি');
    await user.click(within(dialog).getByRole('button', { name: t.dialog.send }));
    expect(await screen.findByText(t.done.record)).toBeInTheDocument();
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0]).toMatchObject({
      method: 'PUT',
      body: {
        stage: 'walls',
        outcome: 'blocked',
        photoCount: 0,
        issue: { typeCode: 'material_shortage', description: 'রড আসেনি' },
      },
    });
  });

  it('asks no second problem while the first is open', async () => {
    const { state, user } = open(house({ stuckIssueOpen: true }));
    await user.click(within(await card()).getByRole('button', { name: t.record }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: t.outcome.blocked }));
    expect(within(dialog).queryByRole('textbox', { name: /কী হয়েছে/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: t.dialog.send }));
    await waitFor(() => expect(state.sent).toHaveLength(1));
    expect(state.sent[0]!.body).not.toHaveProperty('issue');
  });

  it('finishes a stage only with a photo, which follows its update', async () => {
    await withPreviews(async () => {
      const uploads = fakeUploadServer();
      const { state, user } = open();
      state.next = house({
        currentStage: 'final_photo',
        updates: [
          update(13, {
            stage: 'walls',
            outcome: 'stage_done',
            photoCount: 1,
            by: { userId: EXECUTIVE.id, name: 'নমুনা অফিস' },
          }),
        ],
      });
      await user.click(within(await card()).getByRole('button', { name: t.record }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('radio', { name: t.outcome.stage_done }));
      await user.click(within(dialog).getByRole('button', { name: t.dialog.send }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        bn.errors.validation.stage_photo,
      );
      expect(state.sent).toEqual([]);
      await user.upload(within(dialog).getByLabelText('গ্যালারি থেকে নিন'), photoFile());
      await user.click(within(dialog).getByRole('button', { name: t.dialog.send }));
      await waitFor(() => expect(uploads.finalized).toBe(1));
      expect(uploads.creates[0]).toMatchObject({
        kind: 'construction_proof',
        entityType: 'activity',
        entityId: id(13),
      });
      expect(state.sent[0]!.body).toMatchObject({ outcome: 'stage_done', photoCount: 1 });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });
  });

  it('moves the house back to a finished stage with a reason', async () => {
    const { state, user } = open();
    state.next = house({ currentStage: 'foundation' });
    await user.click(within(await card()).getByRole('button', { name: t.step_back.action }));
    const dialog = await screen.findByRole('alertdialog', { name: 'ভিত্তি ধাপে ফিরিয়ে নেবেন?' });
    await user.type(within(dialog).getByRole('textbox', { name: /কেন ফিরিয়ে/ }), 'ফাটল দেখা গেছে');
    await user.click(within(dialog).getByRole('button', { name: t.step_back.action }));
    expect(await screen.findByText('ঘরটি আগের ধাপে ফিরিয়ে নেওয়া হয়েছে।')).toBeInTheDocument();
    expect(state.sent).toEqual([
      {
        method: 'POST',
        path: '/step-back',
        ifMatch: 'h1',
        body: { stage: 'foundation', reason: 'ফাটল দেখা গেছে' },
      },
    ]);
  });

  it('takes back the writer’s own update', async () => {
    const { state, user } = open(
      house({ updates: [update(12, { stage: 'walls', mayWithdraw: true })] }),
    );
    await user.click(within(await card()).getByRole('button', { name: t.withdraw.action }));
    const dialog = await screen.findByRole('alertdialog', { name: t.withdraw.title });
    await user.click(within(dialog).getByRole('button', { name: t.withdraw.action }));
    expect(await screen.findByText(t.done.withdraw)).toBeInTheDocument();
    expect(state.sent[0]!.path).toBe(`/updates/${id(12)}/withdraw`);
  });

  it('completes a finished house, and says in words what a refusal misses', async () => {
    const ready = {
      currentStage: null,
      missing: { stages: 0, photosOf: [], photosWaiting: 0, openIssues: 0 },
    };
    const { state, user } = open(house(ready));
    const details = [{ field: 'construction', message: 'এই ঘরের 1টি সমস্যা এখনও মেটেনি।' }];
    state.answer = () =>
      HttpResponse.json(
        {
          error: {
            code: 'house.issues_open',
            messageKey: 'errors.house.issues_open',
            message: 'ঘরটি এখন সম্পূর্ণ করা যাবে না।',
            requestId: 'r',
            details: details.map((d) => ({ code: 'house.issues_open', ...d })),
          },
        },
        { status: 409 },
      );
    const complete = async () => {
      await user.click(within(await card()).getByRole('button', { name: t.complete }));
      const dialog = await screen.findByRole('alertdialog', { name: t.complete_dialog.title });
      expect(within(dialog).getByText(t.complete_dialog.cost)).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: t.complete }));
    };
    await complete();
    expect(await within(await card()).findByRole('alert')).toHaveTextContent(details[0]!.message);
    // somebody else changed the house in between
    state.answer = () => apiError(412, 'conflict.stale_version', 'stale');
    await complete();
    expect(await screen.findByText(bn.applications.office.stale)).toBeInTheDocument();
    state.answer = null;
    state.next = house({
      ...ready,
      status: 'completed',
      mayRecord: false,
      mayStepBack: false,
      mayComplete: false,
      completed: { at: '2026-12-16T06:00:00Z', by: { userId: EXECUTIVE.id, name: 'নমুনা অফিস' } },
    });
    await complete();
    expect(await screen.findByText(t.done.complete)).toBeInTheDocument();
    expect(
      await screen.findByText('নমুনা অফিস 16-12-2026 তারিখে ঘরটি সম্পূর্ণ করেছেন।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t.complete })).toBeNull();
  });

  describe('after its owner died or moved away', () => {
    const s = bn.construction.succession;
    const SALMA = {
      id: id(60),
      name: 'সালমা খাতুন',
      relationship: { bn: 'স্বামী/স্ত্রী', en: 'Spouse' },
    };
    const decision = (over: Record<string, unknown> = {}) => ({
      id: id(70),
      status: 'deceased',
      outcome: 'family_member',
      receiver: { name: SALMA.name, relationship: SALMA.relationship },
      at: '2026-12-16T06:00:00Z',
      by: { userId: id(2), name: 'নমুনা পিএম' },
      reason: 'স্ত্রী একই বাড়িতে থাকেন',
      ...over,
    });
    const start = async (over: Record<string, unknown> = {}) => {
      server.use(
        http.get('*/api/v1/reference-lists/relationship', () =>
          HttpResponse.json({
            data: [
              { code: 'self', label: { bn: 'নিজে', en: 'Self' }, sortOrder: 1, active: true },
              { code: 'son', label: { bn: 'ছেলে', en: 'Son' }, sortOrder: 2, active: true },
            ],
            meta: { limit: 2, nextCursor: null, prevCursor: null },
          }),
        ),
      );
      const opened = open(house({ mayDecideSuccession: true, familyMembers: [SALMA], ...over }));
      await opened.user.click(within(await card()).getByRole('button', { name: s.action }));
      return { ...opened, dialog: await screen.findByRole('dialog', { name: s.title }) };
    };

    it('gives the house to a member of the family, and shows who decided and why', async () => {
      const { state, user, dialog } = await start();
      const press = (name: string) => user.click(within(dialog).getByRole('radio', { name }));
      await user.click(within(dialog).getByRole('button', { name: s.send }));
      // what happened, what becomes of the house and the reason are each asked
      expect(await within(dialog).findAllByText(bn.errors.validation.required)).toHaveLength(3);
      expect(state.sent).toEqual([]);
      await press(bn.distribution.status.deceased);
      await press(s.outcome.family_member);
      await press('সালমা খাতুন (স্বামী/স্ত্রী)');
      await user.type(within(dialog).getByRole('textbox', { name: /কেন এই/ }), 'একই বাড়িতে থাকেন');
      await expectNoAxeViolations(dialog);
      state.next = house({
        successions: [
          decision(),
          decision({
            id: id(71),
            receiver: { name: 'রহিম', relationship: null },
            at: '2026-12-12T06:00:00Z',
          }),
        ],
      });
      await user.click(within(dialog).getByRole('button', { name: s.send }));
      expect(await screen.findByText(t.done.succession)).toBeInTheDocument();
      // and where the official is looking, naming the decision
      expect(
        await screen.findByText('সিদ্ধান্ত সংরক্ষণ হয়েছে: ঘরটি পাবেন সালমা খাতুন।'),
      ).toBeInTheDocument();
      expect(state.sent).toEqual([
        {
          method: 'POST',
          path: '/succession',
          ifMatch: 'h1',
          body: {
            status: 'deceased',
            outcome: 'family_member',
            familyMemberId: SALMA.id,
            reason: 'একই বাড়িতে থাকেন',
          },
        },
      ]);
      const c = await card();
      expect(
        await within(c).findByText(/ঘরটি পাবেন সালমা খাতুন \(স্বামী\/স্ত্রী\)।/),
      ).toBeInTheDocument();
      expect(within(c).getByText('16-12-2026, নমুনা পিএম')).toBeInTheDocument();
      expect(within(c).getByRole('button', { name: s.earlier })).toBeInTheDocument();
    });

    it('takes a name and a relation for someone the list does not hold', async () => {
      const { state, user, dialog } = await start({ familyMembers: [] });
      await user.click(
        within(dialog).getByRole('radio', { name: bn.distribution.status.relocated }),
      );
      await user.click(within(dialog).getByRole('radio', { name: s.outcome.family_member }));
      await user.type(within(dialog).getByRole('textbox', { name: /তাঁর নাম/ }), 'রহিম');
      await user.type(within(dialog).getByRole('textbox', { name: /কেন এই/ }), 'ছেলে থাকবেন');
      await user.click(within(dialog).getByRole('button', { name: s.send }));
      expect(await within(dialog).findAllByText(bn.errors.validation.required)).toHaveLength(1);
      await user.click(within(dialog).getByRole('combobox', { name: /সম্পর্ক/ }));
      // the owner is never the one who receives the house
      expect(screen.queryByRole('option', { name: 'নিজে' })).toBeNull();
      await user.click(await screen.findByRole('option', { name: 'ছেলে' }));
      await user.click(within(dialog).getByRole('button', { name: s.send }));
      await waitFor(() => expect(state.sent).toHaveLength(1));
      expect(state.sent[0]!.body).toEqual({
        status: 'relocated',
        outcome: 'family_member',
        name: 'রহিম',
        relationshipCode: 'son',
        reason: 'ছেলে থাকবেন',
      });
    });

    it('closes a house that is not built, with what that means said first', async () => {
      const { state, user, dialog } = await start();
      await user.click(
        within(dialog).getByRole('radio', { name: bn.distribution.status.deceased }),
      );
      await user.click(within(dialog).getByRole('radio', { name: s.outcome.not_built }));
      expect(within(dialog).getByText(s.note.not_built)).toBeInTheDocument();
      await user.type(within(dialog).getByRole('textbox', { name: /কেন এই/ }), 'কেউ নেই');
      state.next = house({
        status: 'closed',
        outcome: 'not_built',
        mayRecord: false,
        mayStepBack: false,
        mayComplete: false,
        successions: [decision({ outcome: 'not_built', receiver: null })],
      });
      await user.click(within(dialog).getByRole('button', { name: s.send }));
      const c = await card();
      expect(await within(c).findByText(/ঘরটি আর তৈরি হবে না।/)).toBeInTheDocument();
      expect(state.sent[0]!.body).toEqual({
        status: 'deceased',
        outcome: 'not_built',
        reason: 'কেউ নেই',
      });
      expect(within(c).queryByRole('button', { name: s.action })).toBeNull();
    });
  });

  it('keeps vouchers as photos or PDF, for the officials who may see them', async () => {
    await withPreviews(async () => {
      const uploads = fakeUploadServer();
      const { state, user } = open();
      const c = await card();
      expect(within(c).getByText(t.voucher.none)).toBeInTheDocument();
      await user.click(within(c).getByRole('button', { name: t.voucher.add }));
      const dialog = await screen.findByRole('dialog', { name: t.voucher.add });
      state.house = house({
        vouchers: [{ fileId: id(50), mime: 'application/pdf', at: '2026-12-16T06:00:00Z' }],
      });
      await user.upload(
        within(dialog).getByLabelText('ফাইল বেছে নিন'),
        new File(['%PDF-1.7'], 'voucher.pdf', { type: 'application/pdf' }),
      );
      await waitFor(() => expect(uploads.finalized).toBe(1));
      expect(uploads.creates[0]).toMatchObject({
        kind: 'voucher',
        entityType: 'application',
        entityId: A1,
      });
      await user.click(
        within(dialog).getAllByRole('button', { name: bn.common.action.close }).at(-1)!,
      );
      let read = 0;
      server.use(
        http.get(`*/api/v1/files/${id(50)}/content`, () => {
          read += 1;
          return new HttpResponse('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } });
        }),
      );
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      await user.click(await screen.findByRole('button', { name: 'ভাউচার PDF 1, 16-12-2026' }));
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
      expect(read).toBe(1);
      click.mockRestore();
    });
  });

  it('is not shown while the house waits for its people', async () => {
    open(house({ status: 'approved', currentStage: null }));
    await screen.findByRole('heading', { level: 2, name: bn.applications.office.answers });
    expect(screen.queryByRole('heading', { level: 2, name: 'নির্মাণের অগ্রগতি' })).toBeNull();
  });

  describe('of a tube well', () => {
    const well = (over: Record<string, unknown> = {}) =>
      house({
        status: 'approved',
        currentStage: 'work_started',
        stages: [
          stage('work_started', 'কাজ শুরু', 'in_progress', ['2026-12-10T06:00:00Z', null]),
          stage('work_completed', 'কাজ শেষ', 'pending'),
        ],
        updates: [],
        missing: { stages: 2, photosOf: [], photosWaiting: 0, openIssues: 0 },
        vouchers: null,
        mayAddVoucher: false,
        mayComplete: false,
        ...over,
      });

    it('shows its stages once the first advance is sent, in words of a tube well', async () => {
      const { view } = open(well(), 'advance_voucher');
      const c = await card('কলের কাজের অগ্রগতি');
      expect(within(c).getByRole('list', { name: 'কলের কাজের ধাপ' })).toBeInTheDocument();
      expect(within(c).queryByRole('button', { name: t.complete })).toBeNull();
      await expectNoAxeViolations(view.container);
    });

    it('is not shown before any advance is sent', async () => {
      open(well({ currentStage: null }), 'advance_voucher');
      await screen.findByRole('heading', { level: 2, name: bn.applications.office.answers });
      expect(screen.queryByRole('heading', { level: 2, name: 'কলের কাজের অগ্রগতি' })).toBeNull();
    });

    it('says when the tube well was completed', async () => {
      open(
        well({
          status: 'completed',
          outcome: 'installed',
          completed: { at: '2026-12-16T06:00:00Z', by: null },
        }),
        'advance_voucher',
      );
      const c = await card('কলের কাজের অগ্রগতি');
      expect(
        within(c).getByText('16-12-2026 তারিখে কলের কাজ সম্পূর্ণ হয়েছে।'),
      ).toBeInTheDocument();
    });
  });
});

describe('the application open beside the list', () => {
  afterEach(() => vi.unstubAllGlobals());
  const PANEL = 'খোলা আবেদন';

  it('opens a row beside the list on a wide screen, with its moves, and closes again', async () => {
    stubScreen(1280);
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'under_review',
            availableActions: ['send_for_approval', 'reject'],
            totalScore: 42,
            scoreItems: [{ key: 'income', label: null, points: 42, max_points: 60 }],
          }),
        ),
      ),
    );
    const user = userEvent.setup();
    openList();
    const link = await screen.findByRole('link', { name: 'নমুনা উপকারভোগী' });
    // the whole table first: the area has its column
    expect(screen.getByRole('columnheader', { name: 'এলাকা' })).toBeInTheDocument();
    await user.click(link);
    const panel = await screen.findByRole('region', { name: PANEL });
    expect(
      await within(panel).findByRole('heading', { level: 2, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(within(panel).getByText('WC-2026-00012')).toBeInTheDocument();
    // the score as a bar against the most its parts could give
    const bar = within(panel).getByRole('progressbar', { name: 'স্কোর 42 / 60' });
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(bar).toHaveAttribute('aria-valuemax', '60');
    // the moves at the panel's foot, the one forward first
    const moves = within(panel).getByRole('group', { name: 'সিদ্ধান্ত' });
    expect(
      within(moves)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['অনুমোদনের জন্য পাঠান', 'প্রত্যাখ্যান করুন']);
    expect(within(panel).getByRole('link', { name: 'পুরো আবেদন খুলুন' })).toHaveAttribute(
      'href',
      `/admin/applications/${A1}`,
    );
    // beside it the list keeps who and the state, and marks the open row
    expect(screen.queryByRole('columnheader', { name: 'এলাকা' })).toBeNull();
    expect(screen.getByRole('link', { name: 'নমুনা উপকারভোগী' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await user.click(within(panel).getByRole('button', { name: 'বন্ধ করুন' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: PANEL })).toBeNull());
    expect(screen.getByRole('columnheader', { name: 'এলাকা' })).toBeInTheDocument();
  });

  it('takes a move in the panel with its reason, and tells a refused one in the server’s words', async () => {
    stubScreen(1280);
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({ status: 'reviewed', availableActions: ['send_for_approval', 'waitlist'] }),
        ),
      ),
    );
    const user = userEvent.setup();
    openList(`/admin/projects/${PROJECT}/applications?open=${A1}`);
    const panel = await screen.findByRole('region', { name: PANEL });
    await user.click(
      await within(panel).findByRole('button', { name: 'অপেক্ষমাণ তালিকায় রাখুন' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'অপেক্ষমাণ তালিকায় রাখুন' });
    await user.type(within(dialog).getByRole('textbox', { name: /অফিসের কারণ/ }), 'কোটা পূর্ণ');
    await user.click(within(dialog).getByRole('button', { name: 'অপেক্ষমাণ তালিকায় রাখুন' }));
    await waitFor(() =>
      expect(acted).toEqual([{ action: 'waitlist', body: { reason: 'কোটা পূর্ণ' } }]),
    );
    expect(
      await within(panel).findByText('আবেদনটি অপেক্ষমাণ তালিকায় রাখা হয়েছে।'),
    ).toBeInTheDocument();
    // the list was read again after the move
    await waitFor(() => expect(listCalls.length).toBeGreaterThan(1));
    // the next row of the list is one press away
    server.use(
      http.get(`*/api/v1/applications/${A2}`, () =>
        envelope(record({ id: A2, appNo: 'WC-2026-00013', beneficiaryName: 'দ্বিতীয় জন' })),
      ),
    );
    await user.click(within(panel).getByRole('button', { name: 'পরের আবেদন' }));
    expect(
      await within(panel).findByRole('heading', { level: 2, name: 'দ্বিতীয় জন' }),
    ).toBeInTheDocument();
    // the notice belonged to the first application, and the last row has no next
    expect(within(panel).queryByText('আবেদনটি অপেক্ষমাণ তালিকায় রাখা হয়েছে।')).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'পরের আবেদন' })).toBeNull();
    await user.click(screen.getByRole('link', { name: 'নমুনা উপকারভোগী' }));
    await within(panel).findByRole('heading', { level: 2, name: 'নমুনা উপকারভোগী' });
    await user.click(within(panel).getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }));
    expect(await within(panel).findByText('এই কাজের অনুমতি আপনার নেই।')).toBeInTheDocument();
    // the refusal stays with its own move: the next move's dialog opens without it
    await user.click(within(panel).getByRole('button', { name: 'অপেক্ষমাণ তালিকায় রাখুন' }));
    const next = await screen.findByRole('dialog', { name: 'অপেক্ষমাণ তালিকায় রাখুন' });
    expect(within(next).queryByText('এই কাজের অনুমতি আপনার নেই।')).toBeNull();
  });

  it('opens nothing for a value of the address that is no id of an application', async () => {
    stubScreen(1280);
    refreshAs(EXECUTIVE);
    serve();
    openList(`/admin/projects/${PROJECT}/applications?open=..%2Fusers`);
    await screen.findByRole('link', { name: 'নমুনা উপকারভোগী' });
    expect(screen.queryByRole('region', { name: PANEL })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'এলাকা' })).toBeInTheDocument();
  });

  it('opens the review page from a row on a narrower screen', async () => {
    stubScreen(1024);
    refreshAs(EXECUTIVE);
    serve();
    openList(`/admin/projects/${PROJECT}/applications?open=${A1}`);
    const link = await screen.findByRole('link', { name: 'নমুনা উপকারভোগী' });
    expect(link).toHaveAttribute('href', `/admin/applications/${A1}`);
    expect(link).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('region', { name: PANEL })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'এলাকা' })).toBeInTheDocument();
  });
});

describe('the moves of the review page', () => {
  it('names the person, the number and the state in the head, and keeps the moves in one bar', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(
          record({
            status: 'reviewed',
            availableActions: ['return_to_review', 'reject', 'waitlist', 'approve'],
          }),
        ),
      ),
    );
    openReview();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' }),
    ).toBeInTheDocument();
    expect(screen.getByText('WC-2026-00012')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'আবেদনের তথ্য' })).toBeInTheDocument();
    // the order of the cycle, whatever order the server named them in
    const bar = screen.getByRole('group', { name: 'সিদ্ধান্ত' });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      'অনুমোদন করুন',
      'অপেক্ষমাণ তালিকায় রাখুন',
      'প্রত্যাখ্যান করুন',
      'পুনর্বিবেচনার জন্য পাঠান',
    ]);
  });

  it('draws no bar where the official has no move', async () => {
    refreshAs(EXECUTIVE);
    serve();
    server.use(
      http.get(`*/api/v1/applications/${A1}`, () =>
        envelope(record({ status: 'approved', availableActions: [] })),
      ),
    );
    openReview();
    await screen.findByRole('heading', { level: 1, name: 'নমুনা উপকারভোগী' });
    expect(screen.queryByRole('group', { name: 'সিদ্ধান্ত' })).toBeNull();
  });
});
