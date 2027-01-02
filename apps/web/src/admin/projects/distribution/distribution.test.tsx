import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Outlet } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { componentsOf } from '../../../../test/msw/handlers';
import { server } from '../../../../test/msw/server';
import { fakeUploadServer } from '../../../../test/upload-server';
import { resetClientForTests } from '../../../api/client';
import type * as Uploads from '../../../lib/uploads';
import { DistributionPage } from './DistributionPage';

// The office's distribution tab: the stock account of the project and of each volunteer, the
// packages sent with their receipts, the dispatch with the courier office from the profile, the
// verification of a remaining figure and a row recorded for a volunteer. Test data only.
// jsdom draws no canvas: the photo goes up as picked, with no metadata of its own
vi.mock('../../../lib/compress', () => ({ compressImage: vi.fn(async (file: File) => file) }));
vi.mock('../../../lib/photo-meta', () => ({ readPhotoMeta: vi.fn(async () => ({})) }));
// a part that does not arrive is tried again at once, not after the field's pauses
vi.mock('../../../lib/uploads', async (importOriginal) => {
  const actual = await importOriginal<typeof Uploads>();
  return {
    ...actual,
    uploadFile: (...[blob, target, options]: Parameters<typeof actual.uploadFile>) =>
      actual.uploadFile(blob, target, { ...options, sleep: async () => undefined }),
  };
});

const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PM: Me = { ...ME, roles: ['program_manager'] };
const ID = '01900000-0000-7000-8000-0000000000c1';
const id = (n: number) => `01900000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;
const KARIM = id(1);
const RAHIM = id(2);

const cells = (over: Record<string, number | boolean> = {}) => ({
  sent: 0,
  received: 0,
  distributed: 0,
  remaining: 0,
  damaged: 0,
  shortage: 0,
  difference: 0,
  balanced: true,
  ...over,
});
const STOCK = {
  total: cells({
    sent: 70,
    received: 68,
    distributed: 60,
    remaining: 6,
    difference: 2,
    balanced: false,
  }),
  volunteers: [
    {
      volunteerId: KARIM,
      volunteerName: 'করিম উদ্দিন',
      ...cells({
        sent: 50,
        received: 48,
        distributed: 40,
        remaining: 6,
        difference: 2,
        balanced: false,
      }),
      remainder: {
        quantity: 6,
        note: 'মসজিদের গুদামে রাখা',
        reportedAt: '2026-12-01T10:00:00Z',
        verifiedAt: null,
        verifiedByName: null,
        version: 'r7',
      },
    },
    {
      volunteerId: RAHIM,
      volunteerName: 'রহিম মিয়া',
      ...cells({ sent: 20, received: 20, distributed: 20 }),
      remainder: null,
    },
  ],
};
const DISPATCH = {
  id: id(10),
  projectId: ID,
  volunteerId: KARIM,
  volunteerName: 'করিম উদ্দিন',
  quantity: 50,
  dispatchedOn: '2026-11-25',
  courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'চাঁদপুর সদর' },
  note: null,
  recordedAt: '2026-11-25T05:00:00Z',
  receipt: null,
};
const PROJECT = {
  id: ID,
  code: 'WNT',
  year: 2026,
  name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
  workflowKey: 'distribution',
  components: componentsOf('distribution'),
};

let writes: { path: string; body: unknown; headers: Record<string, string | null> }[];
let dayReads: URLSearchParams[];

/** A row of the day list. */
const dayRow = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(60 + n),
  on: '2026-11-25',
  outcome: 'distributed',
  units: null,
  application: {
    id: id(70 + n),
    appNo: `APP-2026-0000${n}`,
    kindCode: null,
    name: `উপকারভোগী ${n}`,
    village: null,
  },
  volunteer: { id: KARIM, name: 'করিম উদ্দিন' },
  ...over,
});

function serve() {
  writes = [];
  dayReads = [];
  server.use(
    http.get(`*/api/v1/projects/${ID}/distribution-days`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      dayReads.push(query);
      const page = Number(query.get('page') ?? '1');
      // 60 rows in all: a page of 50, then the last 10
      const rows = Array.from({ length: page === 1 ? 50 : 10 }, (_, i) =>
        dayRow((page - 1) * 50 + i + 1),
      );
      return HttpResponse.json({
        data: query.get('from') ? rows.slice(0, 1) : rows,
        meta: { total: query.get('from') ? 1 : 60 },
      });
    }),
    http.get(`*/api/v1/projects/${ID}/stock`, () => HttpResponse.json({ data: STOCK, meta: {} })),
    http.get(`*/api/v1/projects/${ID}/dispatches`, () =>
      HttpResponse.json({ data: [DISPATCH], meta: { nextCursor: null } }),
    ),
    http.get(`*/api/v1/projects/${ID}/volunteers`, () =>
      HttpResponse.json({
        data: [
          { id: id(20), volunteerId: KARIM, displayName: 'করিম উদ্দিন', consentStatus: 'accepted' },
          { id: id(21), volunteerId: id(3), displayName: 'নতুন জন', consentStatus: 'pending' },
          { id: id(22), volunteerId: RAHIM, displayName: 'রহিম মিয়া', consentStatus: 'accepted' },
        ],
        meta: { nextCursor: null, prevCursor: null },
      }),
    ),
    http.get(`*/api/v1/volunteers/${KARIM}`, () =>
      HttpResponse.json({
        data: {
          id: KARIM,
          courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'চাঁদপুর সদর' },
        },
        meta: {},
      }),
    ),
    http.get(`*/api/v1/volunteers/${RAHIM}`, () =>
      HttpResponse.json({ data: { id: RAHIM, courierAddress: null }, meta: {} }),
    ),
    http.post(`*/api/v1/projects/${ID}/dispatches`, async ({ request }) => {
      const body = (await request.json()) as { quantity: number };
      writes.push({
        path: 'dispatch',
        body,
        headers: { key: request.headers.get('idempotency-key') },
      });
      return HttpResponse.json(
        { data: { ...DISPATCH, id: id(11), quantity: body.quantity }, meta: {} },
        { status: 201 },
      );
    }),
    http.post(`*/api/v1/projects/${ID}/stock/:volunteerId/verify`, async ({ request, params }) => {
      writes.push({
        path: `verify ${String(params.volunteerId)}`,
        body: await request.json(),
        headers: { ifMatch: request.headers.get('if-match') },
      });
      return HttpResponse.json({ data: STOCK.volunteers[0], meta: {} });
    }),
    http.get(`*/api/v1/projects/${ID}/applications`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      writes.push({
        path: 'waiting',
        body: Object.fromEntries(query),
        headers: {},
      });
      return HttpResponse.json({
        data: [
          {
            id: id(30),
            appNo: 'APP-2026-000031',
            beneficiaryName: 'আমেনা খাতুন',
            stage: 'package_received',
            outcome: null,
          },
          {
            id: id(31),
            appNo: 'APP-2026-000032',
            beneficiaryName: 'জমিলা বেগম',
            stage: 'distributed',
            outcome: 'distributed',
          },
          {
            id: id(32),
            appNo: 'APP-2026-000033',
            beneficiaryName: 'রহিমা খাতুন',
            stage: 'package_received',
            outcome: 'damaged',
          },
        ],
        meta: { nextCursor: null, prevCursor: null },
      });
    }),
    http.get(`*/api/v1/projects/${ID}/components`, () =>
      HttpResponse.json({
        data: [
          {
            componentKey: 'dispatch_receive',
            settings: {
              package_items: [{ code: 'blanket', name: { bn: 'কম্বল', en: 'Blanket' } }],
            },
          },
        ],
        meta: {},
      }),
    ),
    http.put('*/api/v1/applications/:applicationId/distribution', async ({ request, params }) => {
      writes.push({
        path: `row ${String(params.applicationId)}`,
        body: await request.json(),
        headers: {},
      });
      return HttpResponse.json({ data: { id: id(40), groupActivityId: null }, meta: {} });
    }),
  );
}

const open = (status = 'active') =>
  renderApp(<Outlet context={{ project: { ...PROJECT, status }, etag: '"p1"' }} />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${ID}/distribution`,
    children: [{ path: 'distribution', element: <DistributionPage /> }],
  });
const stockTable = () => screen.findByRole('table', { name: 'স্বেচ্ছাসেবকদের মজুদের হিসাব' });

beforeEach(() => {
  resetClientForTests();
});

describe("the office's distribution tab", () => {
  it('shows the project account, each volunteer and the packages sent, without accessibility violations', async () => {
    refreshAs(RPM);
    serve();
    const { container } = open();
    expect(await screen.findByRole('heading', { name: 'প্রকল্পের মোট হিসাব' })).toBeInTheDocument();
    expect(await screen.findByText('70')).toBeInTheDocument();
    // the project's account and Karim's both miss two packages
    expect(screen.getAllByText('হিসাব মেলেনি · 2')).toHaveLength(2);
    const table = await stockTable();
    const karim = within(table).getByRole('row', { name: /করিম উদ্দিন/ });
    expect(within(karim).getByText('6 · যাচাই বাকি')).toBeInTheDocument();
    const rahim = within(table).getByRole('row', { name: /রহিম মিয়া/ });
    expect(within(rahim).getByText('এখনো জমা হয়নি')).toBeInTheDocument();
    expect(within(rahim).getByText('হিসাব মিলেছে')).toBeInTheDocument();
    const sent = await screen.findByRole('table', { name: 'পাঠানো মাল' });
    expect(within(sent).getByText('রিসিভের অপেক্ষায়')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('sends packages with the courier office of the profile, changed by the official', async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'মাল পাঠান' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /স্বেচ্ছাসেবক/ }));
    // only a volunteer who accepted the project's rules is offered
    expect(screen.queryByRole('option', { name: 'নতুন জন' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'করিম উদ্দিন' }));
    const address = await within(dialog).findByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ });
    await waitFor(() => expect(address).toHaveValue('চাঁদপুর সদর'));
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ার অফিস/ })).toHaveValue(
      'সুন্দরবন কুরিয়ার',
    );
    await user.clear(address);
    await user.type(address, 'হাজীগঞ্জ বাজার');
    await user.type(within(dialog).getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }), '30');
    await user.click(within(dialog).getByRole('button', { name: 'পাঠান' }));
    await waitFor(() => expect(writes.filter((w) => w.path === 'dispatch')).toHaveLength(1));
    const [sent] = writes.filter((w) => w.path === 'dispatch');
    expect(sent!.body).toMatchObject({
      volunteerId: KARIM,
      quantity: 30,
      courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'হাজীগঞ্জ বাজার' },
    });
    expect(sent!.headers.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      await screen.findByText('করিম উদ্দিন-কে 30টি প্যাকেট পাঠানো হয়েছে।'),
    ).toBeInTheDocument();
  });

  it('takes the office a volunteer without one on the profile was last sent to', async () => {
    refreshAs(RPM);
    serve();
    const toRahim = (n: number, address: string, recordedAt: string) => ({
      ...DISPATCH,
      id: id(n),
      volunteerId: RAHIM,
      volunteerName: 'রহিম মিয়া',
      courierAddress: { name: 'এসএ পরিবহন', address },
      dispatchedOn: recordedAt.slice(0, 10),
      recordedAt,
    });
    const asked: Record<string, string>[] = [];
    server.use(
      http.get(`*/api/v1/projects/${ID}/dispatches`, ({ request }) => {
        const query = Object.fromEntries(new URL(request.url).searchParams);
        // the page's own list holds none of his; his newest comes when he is named
        if (!query.volunteerId)
          return HttpResponse.json({ data: [DISPATCH], meta: { nextCursor: null } });
        asked.push(query);
        return HttpResponse.json({
          data:
            query.volunteerId === RAHIM ? [toRahim(13, 'শাহরাস্তি', '2026-11-28T05:00:00Z')] : [],
          meta: { nextCursor: null },
        });
      }),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'মাল পাঠান' }));
    const dialog = await screen.findByRole('dialog');
    const volunteer = await within(dialog).findByRole('combobox', { name: /স্বেচ্ছাসেবক/ });
    await user.click(volunteer);
    await user.click(screen.getByRole('option', { name: 'রহিম মিয়া' }));
    const address = await within(dialog).findByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ });
    // his newest, asked of the server by his name
    await waitFor(() => expect(address).toHaveValue('শাহরাস্তি'));
    expect(asked).toEqual([{ volunteerId: RAHIM, limit: '1' }]);
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ার অফিস/ })).toHaveValue(
      'এসএ পরিবহন',
    );
    expect(
      within(dialog).getByText('আগের বার এই ঠিকানায় পাঠানো হয়েছিল; দরকার হলে বদলান।'),
    ).toBeInTheDocument();
    // a volunteer with one on the profile keeps the profile's
    await user.click(volunteer);
    await user.click(screen.getByRole('option', { name: 'করিম উদ্দিন' }));
    // the fields are drawn again once his profile is read
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ })).toHaveValue(
        'চাঁদপুর সদর',
      ),
    );
    expect(
      within(dialog).getByText('স্বেচ্ছাসেবকের প্রোফাইল থেকে নেওয়া; দরকার হলে বদলান।'),
    ).toBeInTheDocument();
  }, 15_000);

  it("never shows a volunteer's courier office for another volunteer chosen after them", async () => {
    refreshAs(RPM);
    serve();
    // the second volunteer's profile cannot be read
    server.use(
      http.get(`*/api/v1/volunteers/${RAHIM}`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'পাওয়া যায়নি' } },
          { status: 404 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'মাল পাঠান' }));
    const dialog = await screen.findByRole('dialog');
    const volunteer = await within(dialog).findByRole('combobox', { name: /স্বেচ্ছাসেবক/ });
    await user.click(volunteer);
    await user.click(screen.getByRole('option', { name: 'করিম উদ্দিন' }));
    const address = await within(dialog).findByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ });
    await waitFor(() => expect(address).toHaveValue('চাঁদপুর সদর'));
    await user.click(volunteer);
    await user.click(screen.getByRole('option', { name: 'রহিম মিয়া' }));
    expect(
      await within(dialog).findByText(
        'স্বেচ্ছাসেবকের প্রোফাইলে কুরিয়ারের ঠিকানা নেই। ঠিকানা লিখুন।',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ })).toHaveValue('');
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ার অফিস/ })).toHaveValue('');
  });

  it('verifies a remaining figure as it was read', async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর অবশিষ্ট যাচাই করুন' }),
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('6টি প্যাকেট অবশিষ্ট')).toBeInTheDocument();
    expect(within(dialog).getByText('সেগুলো যা করেছেন: মসজিদের গুদামে রাখা')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    await waitFor(() =>
      expect(writes.filter((w) => w.path.startsWith('verify'))).toEqual([
        { path: `verify ${KARIM}`, body: {}, headers: { ifMatch: 'r7' } },
      ]),
    );
    expect(
      await screen.findByText('করিম উদ্দিন-এর অবশিষ্টের হিসাব যাচাই হয়েছে।'),
    ).toBeInTheDocument();
  });

  it("records a row for a volunteer's waiting application, without a photo", async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    // a package given whole waits for nothing
    expect(screen.queryByRole('option', { name: /জমিলা বেগম/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'APP-2026-000031 · আমেনা খাতুন' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    await user.click(screen.getByRole('option', { name: 'আসেননি' }));
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    // an absence needs its reason
    expect(writes.filter((w) => w.path.startsWith('row'))).toHaveLength(0);
    await user.type(
      await within(dialog).findByRole('textbox', { name: /কারণ/ }),
      'বাড়িতে ছিলেন না',
    );
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    await waitFor(() => expect(writes.filter((w) => w.path.startsWith('row'))).toHaveLength(1));
    const [row] = writes.filter((w) => w.path.startsWith('row'));
    expect(row!.path).toBe(`row ${id(30)}`);
    expect(row!.body).toMatchObject({
      outcome: 'absent',
      reason: 'বাড়িতে ছিলেন না',
      photoCount: 0,
    });
    expect(writes.find((w) => w.path === 'waiting')!.body).toMatchObject({
      status: 'implementation',
      ownerVolunteerId: KARIM,
    });
    expect(
      await screen.findByText('করিম উদ্দিন-এর আবেদনের বিতরণ লেখা হয়েছে।'),
    ).toBeInTheDocument();
  });

  it('records damaged goods with their photo, then sends the photo to the row', async () => {
    refreshAs(RPM);
    serve();
    const uploads = fakeUploadServer();
    uploads.virusScan = 'skipped';
    // jsdom keeps no object URLs: the preview is a name
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    await user.click(screen.getByRole('option', { name: 'APP-2026-000031 · আমেনা খাতুন' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    await user.click(screen.getByRole('option', { name: 'নষ্ট বা হারানো' }));
    await user.type(
      await within(dialog).findByRole('textbox', { name: /কারণ/ }),
      'গুদামে ইঁদুরে কেটেছে',
    );
    // the damage photo is asked before anything is written
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    expect(
      await within(dialog).findByText('নষ্ট বা হারানো মালের অন্তত একটি ছবি দিন।'),
    ).toBeInTheDocument();
    expect(writes.filter((w) => w.path.startsWith('row'))).toHaveLength(0);
    await user.upload(
      within(dialog).getByLabelText('গ্যালারি থেকে নিন'),
      new File([new Uint8Array(64)], 'damage.jpg', { type: 'image/jpeg' }),
    );
    // nothing goes up before the row is written
    expect(uploads.creates).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    expect(
      await screen.findByText('করিম উদ্দিন-এর আবেদনের বিতরণ লেখা হয়েছে।'),
    ).toBeInTheDocument();
    const rows = writes.filter((w) => w.path.startsWith('row'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.body).toMatchObject({
      outcome: 'damaged',
      reason: 'গুদামে ইঁদুরে কেটেছে',
      photoCount: 1,
    });
    expect(uploads.finalized).toBe(1);
    expect(uploads.creates[0]).toMatchObject({
      kind: 'distribution_proof',
      entityType: 'activity',
      entityId: id(40),
      slot: 'distribution_proof',
      source: 'gallery',
    });
  });

  it('keeps the dialog on a photo that did not go, and sends it again without a second row', async () => {
    refreshAs(RPM);
    serve();
    const uploads = fakeUploadServer();
    uploads.virusScan = 'skipped';
    uploads.alwaysDrop.add(1);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    await user.click(screen.getByRole('option', { name: 'APP-2026-000031 · আমেনা খাতুন' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    await user.click(screen.getByRole('option', { name: 'নষ্ট বা হারানো' }));
    await user.type(await within(dialog).findByRole('textbox', { name: /কারণ/ }), 'ভিজে গেছে');
    await user.upload(
      within(dialog).getByLabelText('গ্যালারি থেকে নিন'),
      new File([new Uint8Array(64)], 'damage.jpg', { type: 'image/jpeg' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    expect(
      await within(dialog).findByText(
        'বিতরণ লেখা হয়েছে, কিন্তু ছবি যায়নি। আবার পাঠান, অথবা পরে সতর্কবার্তা থেকে যোগ করুন।',
      ),
    ).toBeInTheDocument();
    uploads.alwaysDrop.clear();
    await user.click(await within(dialog).findByRole('button', { name: /আবার/ }));
    expect(
      await screen.findByText('করিম উদ্দিন-এর আবেদনের বিতরণ লেখা হয়েছে।'),
    ).toBeInTheDocument();
    expect(writes.filter((w) => w.path.startsWith('row'))).toHaveLength(1);
    expect(uploads.finalized).toBe(1);
  });

  it('offers no damaged goods on an application whose goods were already counted damaged', async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    await user.click(screen.getByRole('option', { name: 'APP-2026-000033 · রহিমা খাতুন' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    expect(screen.getByRole('option', { name: 'আসেননি' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'নষ্ট বা হারানো' })).not.toBeInTheDocument();
  });

  it('shows a PM the accounts without the stock actions', async () => {
    refreshAs(PM);
    serve();
    open();
    const table = await stockTable();
    expect(await within(table).findByText('করিম উদ্দিন')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'মাল পাঠান' })).not.toBeInTheDocument();
    expect(
      within(table).queryByRole('button', { name: /অবশিষ্ট যাচাই করুন/ }),
    ).not.toBeInTheDocument();
  });

  it('sends no packages on a closing project but still verifies a figure', async () => {
    refreshAs(RPM);
    serve();
    open('closing');
    const table = await stockTable();
    expect(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর অবশিষ্ট যাচাই করুন' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'মাল পাঠান' })).not.toBeInTheDocument();
    expect(
      within(table).queryByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    ).not.toBeInTheDocument();
  });

  it('lists what was given out by day, page by page, and narrows it to a span of days', async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    const days = await screen.findByRole('table', { name: 'কোন দিন কী দেওয়া হলো' });
    expect(await within(days).findByText('উপকারভোগী 1')).toBeInTheDocument();
    expect(within(days).getAllByText('বিতরণ হয়েছে').length).toBeGreaterThan(0);
    // no kind on a session that hands out packages
    expect(within(days).queryByRole('columnheader', { name: 'ধরন' })).toBeNull();
    expect(screen.getByText('1–50 দেখানো হচ্ছে · মোট 60টি')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /পরের/ }));
    expect(await within(days).findByText('উপকারভোগী 51')).toBeInTheDocument();
    expect(dayReads.at(-1)?.get('page')).toBe('2');
    const from = screen.getByRole('group', { name: /^শুরুর তারিখ/ });
    await user.click(within(from).getAllByRole('spinbutton')[0]!);
    await user.keyboard('20112026');
    await waitFor(() => expect(dayReads.at(-1)?.get('from')).toBe('2026-11-20'));
    // a new span starts again from its first page
    expect(dayReads.at(-1)?.get('page')).toBe('1');
    expect(await screen.findByText('1–1 দেখানো হচ্ছে · মোট 1টি')).toBeInTheDocument();
  });
});

describe('the distribution tab of a tree planting session', () => {
  const openTree = () =>
    renderApp(
      <Outlet
        context={{
          project: {
            ...PROJECT,
            workflowKey: 'open_application_visit',
            components: componentsOf('open_application_visit'),
            status: 'active',
          },
          etag: '"p1"',
        }}
      />,
      'bn',
      {
        path: '/admin/projects/:projectId',
        initialPath: `/admin/projects/${ID}/distribution`,
        children: [{ path: 'distribution', element: <DistributionPage /> }],
      },
    );

  it('sends and counts saplings, and names the kind and the saplings of each day', async () => {
    refreshAs(RPM);
    serve();
    server.use(
      http.get(`*/api/v1/projects/${ID}/distribution-days`, () =>
        HttpResponse.json({
          data: [
            dayRow(1, {
              units: 25,
              outcome: 'partial',
              application: {
                id: id(71),
                appNo: 'TP-2026-00001',
                kindCode: 'educational_institution',
                name: 'নমুনা বিদ্যালয়',
                village: null,
              },
            }),
          ],
          meta: { total: 1 },
        }),
      ),
      http.get('*/api/v1/reference-lists/application_kind_default', () =>
        HttpResponse.json({
          data: [
            {
              code: 'educational_institution',
              label: { bn: 'শিক্ষাপ্রতিষ্ঠান', en: 'Educational institution' },
            },
          ],
          meta: {},
        }),
      ),
    );
    const user = userEvent.setup();
    const { container } = openTree();
    const days = await screen.findByRole('table', { name: 'কোন দিন কী দেওয়া হলো' });
    expect(await within(days).findByText('শিক্ষাপ্রতিষ্ঠান')).toBeInTheDocument();
    expect(within(days).getByText('25টি চারা')).toBeInTheDocument();
    const sent = await screen.findByRole('table', { name: 'পাঠানো মাল' });
    expect(within(sent).getByRole('columnheader', { name: 'চারা' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'মাল পাঠান' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /চারার সংখ্যা/ })).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('records the saplings given for a volunteer, and tells a number past what is left at its field', async () => {
    refreshAs(RPM);
    serve();
    let refuse = true;
    server.use(
      http.get(`*/api/v1/projects/${ID}/applications`, () =>
        HttpResponse.json({
          data: [
            {
              id: id(30),
              appNo: 'TP-2026-00031',
              beneficiaryName: 'নমুনা বাগান',
              stage: 'package_received',
              outcome: null,
              approvedUnits: 30,
            },
          ],
          meta: { nextCursor: null, prevCursor: null },
        }),
      ),
      http.put('*/api/v1/applications/:applicationId/distribution', async ({ request }) => {
        const body = await request.json();
        writes.push({ path: 'row', body, headers: {} });
        if (refuse) {
          refuse = false;
          return HttpResponse.json(
            {
              error: {
                code: 'validation.failed',
                message: 'invalid',
                details: [{ path: 'units', code: 'validation.units_over_left', message: 'over' }],
              },
            },
            { status: 422 },
          );
        }
        return HttpResponse.json({ data: { id: id(40), groupActivityId: null }, meta: {} });
      }),
    );
    const user = userEvent.setup();
    openTree();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    await user.click(screen.getByRole('option', { name: 'TP-2026-00031 · নমুনা বাগান' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    // no package items on saplings
    expect(screen.queryByRole('option', { name: 'আংশিক পেয়েছেন' })).toBeNull();
    await user.click(screen.getByRole('option', { name: 'বিতরণ হয়েছে' }));
    const field = within(dialog).getByRole('textbox', { name: /কতটি চারা দেওয়া হলো/ });
    expect(field).toHaveValue('30');
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    expect(
      await within(dialog).findByText(
        'এই আবেদনের যত চারা বাকি আছে, তার চেয়ে বেশি দেওয়া যায় না।',
      ),
    ).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '20');
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    expect(
      await screen.findByText('করিম উদ্দিন-এর আবেদনের বিতরণ লেখা হয়েছে।'),
    ).toBeInTheDocument();
    const rows = writes.filter((w) => w.path === 'row');
    expect(rows.map((r) => r.body)).toEqual([
      expect.objectContaining({ outcome: 'distributed', units: 30 }),
      expect.objectContaining({ outcome: 'distributed', units: 20 }),
    ]);
    expect(rows[1]!.body).not.toHaveProperty('items');
  });

  it('offers the rest or a loss for saplings partly given, and nothing else', async () => {
    refreshAs(RPM);
    serve();
    server.use(
      http.get(`*/api/v1/projects/${ID}/applications`, () =>
        HttpResponse.json({
          data: [
            {
              id: id(31),
              appNo: 'TP-2026-00032',
              beneficiaryName: 'নমুনা বাগান',
              stage: 'distributed',
              outcome: 'partial',
              approvedUnits: 30,
            },
          ],
          meta: { nextCursor: null, prevCursor: null },
        }),
      ),
    );
    const user = userEvent.setup();
    openTree();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    await user.click(screen.getByRole('option', { name: 'TP-2026-00032 · নমুনা বাগান' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    expect(screen.getByRole('option', { name: 'বিতরণ হয়েছে' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'নষ্ট বা হারানো' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'মাল কম পড়েছে' })).toBeNull();
  });
});
