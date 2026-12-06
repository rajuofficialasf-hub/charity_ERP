import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell } from '../../../test/auth';
import { server } from '../../../test/msw/server';
import { fakeUploadServer } from '../../../test/upload-server';
import { resetClientForTests } from '../../api/client';
import type { Claim } from '../../api/schemas';
import { ClaimDetailPage } from './ClaimDetail';
import { ClaimsPage } from './ClaimsPage';

// The volunteer's expense claims on the phone: the list with each state, a draft filled and sent,
// a voucher photo or the reason there is none, a claim sent back, and no sending offline. Test
// data only.

// jsdom draws no canvas: the photo goes up as picked, with no metadata of its own
vi.mock('../../lib/compress', () => ({ compressImage: vi.fn(async (file: File) => file) }));
vi.mock('../../lib/photo-meta', () => ({ readPhotoMeta: vi.fn(async () => ({})) }));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const PROJECT = '01900000-0000-7000-8000-0000000000e1';
const CLAIM = '01900000-0000-7000-8000-0000000000e2';
const VOLUNTEER_ID = '01900000-0000-7000-8000-0000000000e3';
// the id the fake upload server gives every stored file
const VOUCHER = '0190a1b2-c3d4-7e5f-8a9b-ffffffffffff';

const project = (change: Record<string, unknown> = {}) => ({
  projectId: PROJECT,
  code: 'IFT',
  year: 2026,
  name: { bn: 'ইফতার বিতরণ', en: 'Iftar distribution' },
  status: 'active',
  applyFrom: null,
  applyTo: null,
  perVolunteerLimit: null,
  dawahEnabled: false,
  via: 'assignment',
  permissionSet: 'application_distribution',
  isPaid: false,
  consentStatus: 'accepted',
  rulesVersion: 1,
  applicationsCounted: 0,
  applicationsLeft: null,
  leadsTeam: false,
  expenseCategories: ['vehicle_hire', 'food', 'banner'],
  rules: { version: 1, parts: [] },
  ...change,
});

const claim = (change: Partial<Claim> = {}): Claim => ({
  id: CLAIM,
  projectId: PROJECT,
  volunteerId: VOLUNTEER_ID,
  volunteerName: 'রহিম উদ্দিন',
  status: 'draft',
  total: '0.00',
  verifiedTotal: null,
  items: [],
  submittedAt: null,
  returnedReason: null,
  rejectedReason: null,
  decidedAt: null,
  decidedByName: null,
  createdAt: '2026-12-04T10:00:00.000Z',
  version: '"v1"',
  ...change,
});

const category = (code: string, bn: string, en: string, sortOrder: number) => ({
  code,
  label: { bn, en },
  active: true,
  sortOrder,
  system: false,
  kind: null,
});
const CATEGORIES = [
  category('vehicle_hire', 'গাড়ি ভাড়া', 'Vehicle hire', 2),
  category('food', 'খাবার', 'Food', 3),
  category('banner', 'ব্যানার', 'Banner', 5),
];

/** What the pages read and what they wrote, in order. */
function serve({
  claims = [claim()],
  one = claim(),
  detail = project(),
}: { claims?: Claim[]; one?: Claim; detail?: ReturnType<typeof project> } = {}) {
  const writes: { what: string; body: unknown; ifMatch?: string | null }[] = [];
  let current = one;
  server.use(
    http.get(`*/api/v1/me/projects/${PROJECT}`, () =>
      HttpResponse.json({ data: detail, meta: {} }),
    ),
    http.get('*/api/v1/reference-lists/expense_category_default', () =>
      HttpResponse.json({ data: CATEGORIES, meta: {} }),
    ),
    http.get('*/api/v1/me/expense-claims', () =>
      HttpResponse.json({ data: claims, meta: { nextCursor: null } }),
    ),
    http.get(`*/api/v1/me/expense-claims/${CLAIM}`, () =>
      HttpResponse.json({ data: current, meta: {} }),
    ),
    http.post(`*/api/v1/projects/${PROJECT}/expense-claims`, async ({ request }) => {
      writes.push({ what: 'create', body: await request.json() });
      return HttpResponse.json({ data: current, meta: {} }, { status: 201 });
    }),
    http.put(`*/api/v1/expense-claims/${CLAIM}`, async ({ request }) => {
      const body = (await request.json()) as {
        items: {
          categoryCode: string;
          amount: string;
          description?: string;
          voucherFileId?: string;
        }[];
      };
      writes.push({ what: 'items', body, ifMatch: request.headers.get('If-Match') });
      const total = body.items.reduce((sum, i) => sum + Number(i.amount), 0).toFixed(2);
      current = {
        ...current,
        version: '"v2"',
        total,
        items: body.items.map((i, n) => ({
          id: `01900000-0000-7000-8000-00000000f00${n}`,
          categoryCode: i.categoryCode,
          amount: Number(i.amount).toFixed(2),
          description: i.description ?? null,
          voucherFileId: i.voucherFileId ?? null,
          verifiedAmount: null,
          verifiedReason: null,
        })),
      };
      return HttpResponse.json({ data: current, meta: {} });
    }),
    http.post(`*/api/v1/expense-claims/${CLAIM}/submit`, async ({ request }) => {
      writes.push({ what: 'submit', body: await request.json() });
      current = {
        ...current,
        status: 'submitted',
        submittedAt: '2026-12-05T08:00:00.000Z',
        returnedReason: null,
      };
      return HttpResponse.json({ data: current, meta: {} });
    }),
  );
  return writes;
}

const ROUTES = [
  { path: 'my-projects/:projectId/expenses', element: <ClaimsPage /> },
  { path: 'my-projects/:projectId/expenses/:claimId', element: <ClaimDetailPage /> },
];
const openList = () => renderInShell(ROUTES, `/my-projects/${PROJECT}/expenses`);
const openClaim = () => renderInShell(ROUTES, `/my-projects/${PROJECT}/expenses/${CLAIM}`);

/** An item's part of the form, by its name. */
const item = (number: number) => screen.findByRole('group', { name: `খাত ${number}` });

async function choose(user: ReturnType<typeof userEvent.setup>, part: HTMLElement, name: string) {
  await user.click(within(part).getByRole('combobox', { name: /খাত/ }));
  await user.click(await screen.findByRole('option', { name }));
}

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the volunteer's expense claims", () => {
  it('lists the claims of the project with each state, and starts a new one', async () => {
    const states = ['draft', 'submitted', 'returned', 'verified', 'rejected', 'paid'] as const;
    const writes = serve({
      claims: states.map((status, n) =>
        claim({
          id: `01900000-0000-7000-8000-0000000000a${n}`,
          status,
          total: `${(n + 1) * 100}.00`,
          items: [
            {
              id: `01900000-0000-7000-8000-0000000000b${n}`,
              categoryCode: 'food',
              amount: `${(n + 1) * 100}.00`,
              description: 'চা',
              voucherFileId: null,
              verifiedAmount: null,
              verifiedReason: null,
            },
          ],
        }),
      ),
    });
    const user = userEvent.setup();
    const { container } = openList();
    expect(await screen.findByRole('heading', { level: 1, name: 'খরচের দাবি' })).toBeVisible();
    await screen.findByRole('heading', { name: 'দাবি · ৳ 100' });
    for (const label of [
      'খসড়া',
      'পাঠানো হয়েছে',
      'সংশোধনে ফেরত',
      'যাচাই হয়েছে',
      'প্রত্যাখ্যাত',
      'পরিশোধিত',
    ])
      expect(screen.getByText(label)).toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'নতুন দাবি' }));
    expect(await item(1)).toBeInTheDocument();
    expect(writes).toEqual([{ what: 'create', body: {} }]);
  });

  it('adds and removes items, and the total follows what is typed', async () => {
    serve();
    const user = userEvent.setup();
    const { container } = openClaim();
    const first = await item(1);
    await choose(user, first, 'গাড়ি ভাড়া');
    await user.type(within(first).getByLabelText(/টাকার অঙ্ক/), '500');
    expect(screen.getByText('৳ 500')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'আরেকটি খাত যোগ করুন' }));
    const second = await item(2);
    await user.type(within(second).getByLabelText(/টাকার অঙ্ক/), '300');
    expect(screen.getByText('৳ 800')).toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'খাত 2 বাদ দিন' }));
    expect(screen.queryByRole('group', { name: 'খাত 2' })).not.toBeInTheDocument();
    expect(screen.getByText('৳ 500')).toBeInTheDocument();
    // the only item left cannot be removed
    expect(screen.queryByRole('button', { name: 'খাত 1 বাদ দিন' })).not.toBeInTheDocument();
  });

  it('asks the reason of an item without a voucher photo, and sends nothing until it is given', async () => {
    const writes = serve();
    const user = userEvent.setup();
    openClaim();
    const first = await item(1);
    await choose(user, first, 'খাবার');
    await user.type(within(first).getByLabelText(/টাকার অঙ্ক/), '200');
    await user.click(screen.getByRole('button', { name: 'দাবি পাঠান' }));
    expect(
      await within(first).findByText('ভাউচারের ছবি দিন, না থাকলে বিবরণে কারণ লিখুন।'),
    ).toBeInTheDocument();
    expect(writes).toEqual([]);

    await user.type(within(first).getByLabelText(/বিবরণ/), 'দোকানে রসিদ ছিল না');
    await user.click(screen.getByRole('button', { name: 'দাবি পাঠান' }));
    expect(
      await screen.findByText('দাবিটি অফিসে পাঠানো হয়েছে। যাচাই হলে আপনাকে জানানো হবে।'),
    ).toBeInTheDocument();
    expect(writes).toEqual([
      {
        what: 'items',
        body: {
          items: [{ categoryCode: 'food', amount: '200', description: 'দোকানে রসিদ ছিল না' }],
        },
        ifMatch: '"v1"',
      },
      { what: 'submit', body: {} },
    ]);
    // a sent claim shows its items as they stand, no longer as a form
    expect(screen.getByText('পাঠানো হয়েছে')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'দাবি পাঠান' })).not.toBeInTheDocument();
    expect(screen.getByText('ভাউচার নেই')).toBeInTheDocument();
  });

  it('uploads a voucher photo onto the claim and sends it with the item', async () => {
    const writes = serve();
    const uploads = fakeUploadServer();
    uploads.virusScan = 'skipped';
    // jsdom keeps no object URLs: the preview is a name
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const user = userEvent.setup();
    openClaim();
    const first = await item(1);
    await choose(user, first, 'ব্যানার');
    await user.type(within(first).getByLabelText(/টাকার অঙ্ক/), '300');
    const input = within(first).getByLabelText('গ্যালারি থেকে নিন');
    await user.upload(input, new File([new Uint8Array(64)], 'voucher.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(uploads.finalized).toBe(1));
    expect(uploads.creates[0]).toMatchObject({
      kind: 'voucher',
      entityType: 'expense_claim',
      entityId: CLAIM,
      slot: 'voucher',
    });
    await user.click(screen.getByRole('button', { name: 'খসড়া রাখুন' }));
    expect(await screen.findByText('খসড়া রাখা হয়েছে।')).toBeInTheDocument();
    expect(writes).toEqual([
      {
        what: 'items',
        body: { items: [{ categoryCode: 'banner', amount: '300', voucherFileId: VOUCHER }] },
        ifMatch: '"v1"',
      },
    ]);
  });

  it('waits to keep or send the claim while a voucher photo is uploading', async () => {
    const writes = serve();
    const uploads = fakeUploadServer();
    uploads.virusScan = 'skipped';
    let release = () => {};
    uploads.hold = new Promise((done) => {
      release = done;
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const user = userEvent.setup();
    openClaim();
    const first = await item(1);
    await choose(user, first, 'ব্যানার');
    await user.type(within(first).getByLabelText(/টাকার অঙ্ক/), '300');
    const input = within(first).getByLabelText('গ্যালারি থেকে নিন');
    await user.upload(input, new File([new Uint8Array(64)], 'voucher.jpg', { type: 'image/jpeg' }));
    const send = screen.getByRole('button', { name: 'দাবি পাঠান' });
    const keep = screen.getByRole('button', { name: 'খসড়া রাখুন' });
    const waiting = 'ভাউচারের ছবি আপলোড শেষ হলে খসড়া রাখা ও দাবি পাঠানো যাবে।';
    await waitFor(() => expect(send).toBeDisabled());
    expect(keep).toBeDisabled();
    expect(screen.getByText(waiting)).toBeInTheDocument();
    expect(writes).toEqual([]);
    release();
    await waitFor(() => expect(uploads.finalized).toBe(1));
    await waitFor(() => expect(send).toBeEnabled());
    expect(keep).toBeEnabled();
    expect(screen.queryByText(waiting)).not.toBeInTheDocument();
  });

  it('shows the reason of a claim sent back and opens it for correction', async () => {
    const returned = claim({
      status: 'returned',
      total: '450.00',
      submittedAt: '2026-12-04T12:00:00.000Z',
      returnedReason: 'ব্যানারের রসিদ পরিষ্কার নয়',
      items: [
        {
          id: '01900000-0000-7000-8000-0000000000c1',
          categoryCode: 'banner',
          amount: '450.00',
          description: 'ব্যানার ছাপা',
          voucherFileId: null,
          verifiedAmount: null,
          verifiedReason: null,
        },
      ],
    });
    const writes = serve({ one: returned });
    const user = userEvent.setup();
    openClaim();
    expect(await screen.findByText('ব্যানারের রসিদ পরিষ্কার নয়')).toBeInTheDocument();
    expect(screen.getByText('সংশোধনের জন্য ফেরত এসেছে')).toBeInTheDocument();
    const first = await item(1);
    expect(within(first).getByLabelText(/টাকার অঙ্ক/)).toHaveValue('450.00');
    await user.clear(within(first).getByLabelText(/টাকার অঙ্ক/));
    await user.type(within(first).getByLabelText(/টাকার অঙ্ক/), '400');
    await user.click(screen.getByRole('button', { name: 'দাবি পাঠান' }));
    await screen.findByText('দাবিটি অফিসে পাঠানো হয়েছে। যাচাই হলে আপনাকে জানানো হবে।');
    expect(writes.map((w) => w.what)).toEqual(['items', 'submit']);
    expect(writes[0]!.body).toEqual({
      items: [{ categoryCode: 'banner', amount: '400', description: 'ব্যানার ছাপা' }],
    });
  });

  it('shows the office decision on a verified claim, with no form', async () => {
    serve({
      one: claim({
        status: 'verified',
        total: '500.00',
        verifiedTotal: '450.00',
        submittedAt: '2026-12-04T12:00:00.000Z',
        items: [
          {
            id: '01900000-0000-7000-8000-0000000000d1',
            categoryCode: 'vehicle_hire',
            amount: '500.00',
            description: null,
            voucherFileId: VOUCHER,
            verifiedAmount: '450.00',
            verifiedReason: 'ভাড়ার হার 450 টাকা',
          },
        ],
      }),
    });
    openClaim();
    expect(await screen.findByText('যাচাই: ৳ 450 · ভাড়ার হার 450 টাকা')).toBeInTheDocument();
    expect(await screen.findByText('গাড়ি ভাড়া')).toBeInTheDocument();
    expect(screen.getByText('ভাউচারের ছবি আছে')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'দাবি পাঠান' })).not.toBeInTheDocument();
  });

  it('keeps the send button off without network', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    serve();
    openClaim();
    await item(1);
    expect(screen.getByRole('button', { name: 'দাবি পাঠান' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'খসড়া রাখুন' })).toBeDisabled();
    expect(screen.getByText('নেটওয়ার্ক ছাড়া দাবি পাঠানো যায় না।')).toBeInTheDocument();
  });

  it('offers no new claim on a project that is not running', async () => {
    serve({ claims: [], detail: project({ status: 'closing' }) });
    openList();
    expect(
      await screen.findByText('প্রকল্পটি এখন চলমান নয়, তাই নতুন দাবি করা যায় না।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'নতুন দাবি' })).not.toBeInTheDocument();
    expect(screen.getByText('এই প্রকল্পে আপনার কোনো খরচের দাবি নেই।')).toBeInTheDocument();
  });
});
