import type { Me } from '@css/shared/auth';
import type * as Ui from '@/ui';
import type { CameraCaptureProps } from '@/ui';
import { expectNoAxeViolations } from '@/ui/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { fakeUploadServer } from '../../../test/upload-server';
import { resetClientForTests } from '../../api/client';
import type { ApplicationEvidence, SnapshotView } from '../../api/schemas';
import { offlineDb } from '../../offline/db';
import { afterSignIn } from '../../offline/keys';
import { readSecret } from '../../offline/outbox';
import { applySnapshot } from '../../offline/snapshot';
import { syncEngine } from '../../offline/sync-engine';
import { EvidenceFormPage } from './EvidenceForm';
import { EvidencePage } from './EvidencePage';

// The volunteer's purchase evidence of the self-reliance families: the paid families as the phone
// holds them, the placard and the vouchers kept with their photos without network, and evidence
// the office sent back or completed read as it stands. Test data only.

// jsdom has no camera: the shutter hands the page a photo at once
vi.mock('@/ui', async (original) => {
  const ui = await original<typeof Ui>();
  return {
    ...ui,
    CameraCapture: ({ open, label, onCapture }: CameraCaptureProps) =>
      open ? (
        <div role="dialog" aria-label={label}>
          <button
            type="button"
            onClick={() =>
              onCapture({
                file: new File([new Uint8Array(64)], 'shot.jpg', { type: 'image/jpeg' }),
                capturedAt: '2026-12-14T04:00:00.000Z',
                gps: { lat: 23.81, lng: 90.41, accuracy: 10 },
              })
            }
          >
            shutter
          </button>
        </div>
      ) : null,
  };
});
// the photo is kept as taken: jsdom draws no canvas to make it smaller
const slowPhone = vi.hoisted(() => ({ photoReady: Promise.resolve() }));
vi.mock('../distribution/row-photo', () => ({
  fromCamera: async () => {
    await slowPhone.photoReady;
    return {
      blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
      facts: {
        name: 'shot.jpg',
        mime: 'image/jpeg',
        source: 'camera',
        capturedAt: '2026-12-14T04:00:00.000Z',
      },
    };
  },
  fromGallery: async () => {
    throw new Error('not in these tests');
  },
}));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const PROJECT = '01900000-0000-7000-8000-0000000000e1';
const PAID = '01900000-0000-7000-8000-0000000000e2';
const SENT = '01900000-0000-7000-8000-0000000000e3';
const DONE = '01900000-0000-7000-8000-0000000000e4';
const EXAM = '01900000-0000-7000-8000-0000000000e5';
const ACTIVITY = '01900000-0000-7000-8000-0000000000e9';
const T0 = new Date('2026-12-14T10:00:00Z');

const summary = (id: string, name: string, stage: string | null, appNo: string) => ({
  id,
  appNo,
  projectId: PROJECT,
  beneficiaryId: null,
  beneficiaryName: name,
  ownerVolunteerId: null,
  status: 'implementation',
  stage,
  outcome: null,
  flags: [],
  districtId: '01900000-0000-7000-8000-0000000000f1',
  unionId: '01900000-0000-7000-8000-0000000000f2',
  submittedAt: '2026-11-01T10:00:00Z',
  waitingDays: 0,
  evidenceReturned: false,
});

/** The phone holds four families of the project: three paid, one still before its exam. */
const FAMILIES = [
  summary(PAID, 'রহিমা খাতুন', 'payment', 'SR-2026-00001'),
  summary(SENT, 'করিম মিয়া', 'purchase', 'SR-2026-00002'),
  summary(DONE, 'সালমা বেগম', 'verified', 'SR-2026-00003'),
  summary(EXAM, 'জমির উদ্দিন', 'exam', 'SR-2026-00004'),
];
async function seedPhone(
  applications: ReturnType<typeof summary>[] = FAMILIES,
  construction: unknown[] = [],
) {
  const view = {
    ...EMPTY_SNAPSHOT,
    construction,
    applications,
    applicationIds: applications.map((a) => a.id),
  } as unknown as SnapshotView;
  server.use(http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })));
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
  await applySnapshot(view, T0);
}

/** The office's decision, as the volunteer reads it. */
const CHECKED = { by: { id: ME.id, name: 'আরপিএম ঢাকা' }, at: '2026-12-05T10:00:00.000Z' };

const evidence = (change: Partial<ApplicationEvidence> = {}): ApplicationEvidence => ({
  applicationId: DONE,
  stage: 'verified',
  paid: { amount: '25000.00', paidOn: '2026-12-01' },
  placard: {
    activityId: ACTIVITY,
    by: { id: ME.id, name: 'স্বেচ্ছাসেবক' },
    at: '2026-12-02T10:00:00.000Z',
    comment: null,
    photos: ['01900000-0000-7000-8000-0000000000ea'],
    verified: CHECKED,
    mayVerify: false,
    mayReturn: false,
  },
  returnedPlacards: [],
  vouchers: [
    {
      id: '01900000-0000-7000-8000-0000000000eb',
      kind: 'purchase',
      amount: '25000.00',
      status: 'verified',
      submittedBy: ME.id,
      createdAt: '2026-12-02T10:00:00.000Z',
      photos: ['01900000-0000-7000-8000-0000000000ec'],
      verified: CHECKED,
      returned: null,
      mayVerify: false,
      mayReturn: false,
    },
  ],
  vouchersTotal: '25000.00',
  difference: { kind: 'equal', amount: '0.00', actualExpense: '25000.00' },
  photosComplete: true,
  toResend: { placard: false, vouchers: 0 },
  completed: CHECKED,
  locked: true,
  maySubmit: false,
  mayComplete: false,
  ...change,
});

const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

const openList = () =>
  renderInShell(
    [{ path: 'my-projects/:projectId/evidence', element: <EvidencePage /> }],
    `/my-projects/${PROJECT}/evidence`,
  );
const openFamily = (id: string) =>
  renderInShell(
    [{ path: 'my-projects/:projectId/evidence/:applicationId', element: <EvidenceFormPage /> }],
    `/my-projects/${PROJECT}/evidence/${id}`,
  );

/** Takes a photo with the camera that the button of this name opens. */
async function takePhoto(user: ReturnType<typeof userEvent.setup>, button: string, camera: string) {
  await user.click(screen.getByRole('button', { name: button }));
  await user.click(within(screen.getByRole('dialog', { name: camera })).getByRole('button'));
  await screen.findByText('ছবি তোলা হয়েছে');
}

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('purchase evidence', () => {
  it('lists the paid families from the phone, without network', async () => {
    await seedPhone();
    offline();
    const { container } = openList();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'কেনাকাটার প্রমাণ' }),
    ).toBeVisible();
    await screen.findByText('রহিমা খাতুন', {}, { timeout: 5000 });
    expect(screen.getByText('প্রমাণ বাকি')).toBeInTheDocument();
    expect(screen.getByText('করিম মিয়া')).toBeInTheDocument();
    expect(screen.getByText('যাচাইয়ের অপেক্ষায়')).toBeInTheDocument();
    expect(screen.getByText('সালমা বেগম')).toBeInTheDocument();
    expect(screen.getByText('সম্পূর্ণ')).toBeInTheDocument();
    // a family before its exam has nothing to send yet
    expect(screen.queryByText('জমির উদ্দিন')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'প্রমাণ জমা দিন' })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'দেখুন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/evidence/${DONE}`,
    );
    await expectNoAxeViolations(container);
  });

  it('keeps the placard and a voucher with their photos on the phone without network', async () => {
    await seedPhone();
    offline();
    const user = userEvent.setup();
    const { container } = openFamily(PAID);
    await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 });
    expect(screen.getByText(/নেটওয়ার্ক নেই/)).toBeInTheDocument();

    // no placard goes without its photo
    await user.click(screen.getByRole('button', { name: 'প্লেকার্ড জমা দিন' }));
    expect(await screen.findByText('আগে ছবি তুলুন।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);

    await takePhoto(user, 'প্লেকার্ডের ছবি তুলুন', 'রহিমা খাতুন: প্লেকার্ডের ছবি');
    await user.type(screen.getByLabelText('মন্তব্য (ঐচ্ছিক)'), 'বাজার থেকে কেনা');
    await user.click(screen.getByRole('button', { name: 'প্লেকার্ড জমা দিন' }));
    expect(
      await screen.findByText('প্লেকার্ড এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
    ).toBeInTheDocument();
    // the placard is in, so its form is gone
    expect(screen.queryByRole('button', { name: 'প্লেকার্ড জমা দিন' })).not.toBeInTheDocument();

    // a voucher without its amount never waits
    await takePhoto(user, 'ভাউচারের ছবি তুলুন', 'রহিমা খাতুন: ভাউচারের ছবি');
    await user.click(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' }));
    expect(
      await screen.findByText('0-এর বেশি টাকার অঙ্ক সংখ্যায় লিখুন, যেমন 2500 বা 2500.50।'),
    ).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(1);
    await user.type(screen.getByLabelText('ভাউচারের টাকা'), '24000');
    await user.click(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' }));
    expect(
      await screen.findByText('ভাউচার এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
    ).toBeInTheDocument();
    expect(await screen.findByText('৳ 24,000')).toBeInTheDocument();

    const rows = await offlineDb().outbox.orderBy('createdAt').toArray();
    expect(rows.map((r) => [r.kind, r.target, r.state])).toEqual([
      ['evidence_placard', PAID, 'pending'],
      ['evidence_voucher', PAID, 'pending'],
    ]);
    expect((await readSecret(rows[0]!)).payload).toEqual({ comment: 'বাজার থেকে কেনা' });
    expect((await readSecret(rows[1]!)).payload).toEqual({ amount: '24000' });
    const photos = await offlineDb().photos.toArray();
    expect(
      photos
        .map((p) => [p.clientUuid, p.slot, p.kind, p.entityType])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    ).toEqual([
      [rows[0]!.clientUuid, 'placard_photo', 'placard_photo', 'activity'],
      [rows[1]!.clientUuid, 'voucher', 'voucher', 'voucher'],
    ]);
    await expectNoAxeViolations(container);
    // two photos, two forms and the accessibility check take longer than 5 s on a busy machine
  }, 20_000);

  it('waits for a photo a slow phone still prepares, and keeps the voucher with it', async () => {
    await seedPhone();
    offline();
    const user = userEvent.setup();
    openFamily(PAID);
    await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 });
    let ready = () => {};
    slowPhone.photoReady = new Promise((resolve) => (ready = resolve));
    await user.type(screen.getByLabelText('ভাউচারের টাকা'), '500');
    await user.click(screen.getByRole('button', { name: 'ভাউচারের ছবি তুলুন' }));
    await user.click(screen.getByRole('button', { name: 'shutter' }));

    // the camera has closed, the photo is not ready yet
    await user.click(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' }));
    expect(screen.queryByText('আগে ছবি তুলুন।')).not.toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);

    ready();
    expect(
      await screen.findByText('ভাউচার এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
    ).toBeInTheDocument();
    expect(await offlineDb().photos.count()).toBe(1);
  });

  it('keeps nothing when the phone has no room for the photo, and says so', async () => {
    await seedPhone();
    offline();
    // the photo queue already holds all this phone allows
    await offlineDb().photoSizes.put({ id: 'full', clientUuid: 'other', size: 10 ** 12 });
    const user = userEvent.setup();
    openFamily(PAID);
    await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 });
    await takePhoto(user, 'ভাউচারের ছবি তুলুন', 'রহিমা খাতুন: ভাউচারের ছবি');
    await user.type(screen.getByLabelText('ভাউচারের টাকা'), '24000');
    await user.click(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' }));
    expect(await screen.findByText('রাখা যায়নি। আবার চেষ্টা করুন।')).toBeInTheDocument();
    // no voucher waits without its photo, and the amount stays to try again
    expect(await offlineDb().outbox.count()).toBe(0);
    expect(screen.getByLabelText('ভাউচারের টাকা')).toHaveValue('24000');
  });

  it('sends what the phone kept once online, and each photo to the id the server named', async () => {
    await seedPhone();
    const posted: string[] = [];
    // the first answers were read before the records arrived
    let arrived = false;
    server.use(
      http.post('*/api/v1/sync/batch', async ({ request }) => {
        const body = (await request.json()) as {
          records: { clientUuid: string; kind: string; target: string }[];
        };
        posted.push(...body.records.map((r) => `${r.kind}:${r.target}`));
        return HttpResponse.json({
          data: {
            serverTime: new Date().toISOString(),
            results: body.records.map((r) => ({
              clientUuid: r.clientUuid,
              result: 'synced',
              serverId: ACTIVITY,
              status: 'payment',
            })),
          },
          meta: {},
        });
      }),
      http.get(`*/api/v1/applications/${PAID}/evidence`, () =>
        HttpResponse.json({
          data: evidence({
            applicationId: PAID,
            stage: 'payment',
            ...(arrived ? {} : { placard: null }),
            vouchers: [],
            vouchersTotal: '0.00',
            completed: null,
            locked: false,
            maySubmit: true,
          }),
          meta: {},
        }),
      ),
    );
    const uploads = fakeUploadServer();
    const user = userEvent.setup();
    openFamily(PAID);
    await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 });
    expect(
      await screen.findByText('সহায়তা দেওয়া হয়েছে: ৳ 25,000, 01-12-2026'),
    ).toBeInTheDocument();
    await takePhoto(user, 'প্লেকার্ডের ছবি তুলুন', 'রহিমা খাতুন: প্লেকার্ডের ছবি');
    await user.click(screen.getByRole('button', { name: 'প্লেকার্ড জমা দিন' }));
    await waitFor(() => expect(posted).toEqual([`evidence_placard:${PAID}`]));
    await waitFor(() =>
      expect(uploads.creates).toEqual([
        expect.objectContaining({
          kind: 'placard_photo',
          entityType: 'activity',
          entityId: ACTIVITY,
          slot: 'placard_photo',
          source: 'camera',
        }),
      ]),
    );
    // the sent placard stays shown while the server's answer is older than it: no second form
    await waitFor(async () =>
      expect((await offlineDb().outbox.toArray()).map((r) => r.state)).toEqual(['synced']),
    );
    expect(await screen.findByText('পাঠানো হয়েছে')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'প্লেকার্ড জমা দিন' })).not.toBeInTheDocument();
    // the next finished sync reads the server's evidence again, with nothing pressed
    arrived = true;
    await act(() => syncEngine.flush('manual'));
    expect(await screen.findByText('প্লেকার্ডের ছবি দেওয়া হয়েছে')).toBeInTheDocument();
    expect(screen.queryByText('পাঠানো হয়েছে')).not.toBeInTheDocument();
  });

  it('says what came back and why, and takes only that again', async () => {
    await seedPhone();
    const returned = { ...CHECKED, reason: 'ছবি ঝাপসা' };
    const voucher = evidence().vouchers[0]!;
    server.use(
      http.get(`*/api/v1/applications/${SENT}/evidence`, () =>
        HttpResponse.json({
          data: evidence({
            applicationId: SENT,
            stage: 'purchase',
            placard: null,
            returnedPlacards: [
              {
                activityId: ACTIVITY,
                by: { id: ME.id, name: 'স্বেচ্ছাসেবক' },
                at: '2026-12-02T10:00:00.000Z',
                comment: null,
                photos: [],
                returned,
              },
            ],
            vouchers: [
              voucher,
              {
                ...voucher,
                id: '01900000-0000-7000-8000-0000000000ed',
                amount: '900.00',
                status: 'rejected',
                verified: null,
                returned: { ...returned, reason: 'টাকার অঙ্ক পড়া যায় না' },
              },
            ],
            toResend: { placard: true, vouchers: 1 },
            completed: null,
            locked: false,
            maySubmit: true,
          }),
          meta: {},
        }),
      ),
    );
    const { container } = openFamily(SENT);
    await screen.findByRole('heading', { level: 2, name: 'করিম মিয়া' }, { timeout: 5000 });
    expect(
      await screen.findByText(/অফিস ফেরত পাঠিয়েছে: প্লেকার্ড, 1টি ভাউচার।/),
    ).toBeInTheDocument();
    expect(screen.getByText('ফেরত পাঠানোর কারণ: ছবি ঝাপসা')).toBeInTheDocument();
    expect(screen.getByText('ফেরত পাঠানোর কারণ: টাকার অঙ্ক পড়া যায় না')).toBeInTheDocument();
    // the placard's form is open again, the verified voucher stands, the total leaves out the other
    expect(screen.getByRole('button', { name: 'প্লেকার্ড জমা দিন' })).toBeInTheDocument();
    expect(screen.getByText('যাচাই হয়েছে')).toBeInTheDocument();
    expect(screen.getByText('মোট ভাউচার: ৳ 25,000')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('says which photo the server did not take, leaves its voucher out of the total, and takes it again', async () => {
    await seedPhone();
    const sent = '01900000-0000-7000-8000-0000000000ee';
    const voucher = evidence().vouchers[0]!;
    server.use(
      http.get(`*/api/v1/applications/${SENT}/evidence`, () =>
        HttpResponse.json({
          data: evidence({
            applicationId: SENT,
            stage: 'purchase',
            vouchers: [
              voucher,
              {
                ...voucher,
                id: sent,
                amount: '800.00',
                status: 'submitted',
                verified: null,
                photos: [],
              },
            ],
            vouchersTotal: '25800.00',
            completed: null,
            locked: false,
          }),
          meta: {},
        }),
      ),
    );
    // the voucher goes through the page and the server takes it; then its photo is refused
    server.use(
      http.post('*/api/v1/sync/batch', async ({ request }) => {
        const body = (await request.json()) as { records: { clientUuid: string }[] };
        return HttpResponse.json({
          data: {
            serverTime: new Date().toISOString(),
            results: body.records.map((r) => ({
              clientUuid: r.clientUuid,
              result: 'synced',
              serverId: sent,
              status: 'purchase',
            })),
          },
          meta: {},
        });
      }),
    );
    const uploads = fakeUploadServer();
    const user = userEvent.setup();
    const first = openFamily(SENT);
    await screen.findByRole('heading', { level: 2, name: 'করিম মিয়া' }, { timeout: 5000 });
    await takePhoto(user, 'ভাউচারের ছবি তুলুন', 'করিম মিয়া: ভাউচারের ছবি');
    await user.type(screen.getByLabelText('ভাউচারের টাকা'), '800');
    await user.click(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' }));
    await waitFor(async () =>
      expect((await offlineDb().photos.toArray()).map((p) => p.state)).toEqual(['uploaded']),
    );
    first.unmount();
    const [row] = await offlineDb().outbox.toArray();
    const id = row!.clientUuid;
    const [old] = await offlineDb().photos.toArray();
    await offlineDb().photos.update(old!.id, { state: 'failed', failureCode: 'file.duplicate' });
    const { container } = openFamily(SENT);
    await screen.findByRole('heading', { level: 2, name: 'করিম মিয়া' }, { timeout: 5000 });
    expect(
      await screen.findByText('ছবি যায়নি: একই ফাইল এই প্রকল্পে আগেই আছে।'),
    ).toBeInTheDocument();
    // the voucher is marked by its missing photo, not as waiting for the office
    expect(screen.getByText('ছবি যায়নি')).toBeInTheDocument();
    expect(screen.queryByText('যাচাইয়ের অপেক্ষায়')).not.toBeInTheDocument();
    // the voucher waits for its photo, so the total counts only the other one
    expect(screen.getByText('মোট ভাউচার: ৳ 25,000')).toBeInTheDocument();
    expect(screen.getByText('ছবি না যাওয়া 1টি ভাউচার মোটে ধরা হয়নি।')).toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('link', { name: 'আবার ছবি তুলুন' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'করিম মিয়া: নতুন ছবি' })).getByRole(
        'button',
      ),
    );
    expect(
      await screen.findByText('নতুন ছবি রাখা হয়েছে। নেট এলে অফিসে যাবে।'),
    ).toBeInTheDocument();
    const photos = await offlineDb().photos.toArray();
    expect(photos.map((p) => [p.clientUuid, p.kind, p.entityType])).toEqual([
      [id, 'voucher', 'voucher'],
    ]);
    expect(photos[0]!.id).not.toBe(old!.id);
    await waitFor(() => expect(screen.queryByText(/ছবি যায়নি/)).not.toBeInTheDocument());
    expect(screen.getByText('মোট ভাউচার: ৳ 25,800')).toBeInTheDocument();
    await waitFor(() => expect(uploads.creates).toHaveLength(2));
    expect(uploads.creates[1]).toMatchObject({
      kind: 'voucher',
      entityType: 'voucher',
      entityId: sent,
    });
  }, 20_000);

  it('says so when the photo of a retake link is no longer on the phone', async () => {
    await seedPhone();
    server.use(
      http.get(`*/api/v1/applications/${SENT}/evidence`, () =>
        HttpResponse.json({
          data: evidence({
            applicationId: SENT,
            stage: 'purchase',
            completed: null,
            locked: false,
          }),
          meta: {},
        }),
      ),
    );
    renderInShell(
      [{ path: 'my-projects/:projectId/evidence/:applicationId', element: <EvidenceFormPage /> }],
      `/my-projects/${PROJECT}/evidence/${SENT}?retake=01900000-0000-7000-8000-0000000000ff`,
    );
    await screen.findByRole('heading', { level: 2, name: 'করিম মিয়া' }, { timeout: 5000 });
    expect(
      await screen.findByText('ছবিটি আর এই ফোনে নেই, অথবা আগেই বদলানো হয়েছে।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('marks a family of which something came back', async () => {
    await seedPhone([
      { ...summary(SENT, 'করিম মিয়া', 'purchase', 'SR-2026-00002'), evidenceReturned: true },
    ]);
    offline();
    openList();
    expect(await screen.findByText('ফেরত এসেছে', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('যাচাইয়ের অপেক্ষায়')).not.toBeInTheDocument();
  });

  it('asks the server for a family the phone does not hold yet', async () => {
    await seedPhone([]);
    const view = {
      ...EMPTY_SNAPSHOT,
      applications: [summary(PAID, 'রহিমা খাতুন', 'payment', 'SR-2026-00001')],
      applicationIds: [PAID],
    };
    server.use(
      http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })),
      http.get(`*/api/v1/applications/${PAID}/evidence`, () =>
        HttpResponse.json({
          data: evidence({
            applicationId: PAID,
            stage: 'payment',
            placard: null,
            vouchers: [],
            completed: null,
            locked: false,
          }),
          meta: {},
        }),
      ),
    );
    openFamily(PAID);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it('reads complete evidence as it stands, with nothing to change', async () => {
    await seedPhone();
    server.use(
      http.get(`*/api/v1/applications/${DONE}/evidence`, () =>
        HttpResponse.json({ data: evidence(), meta: {} }),
      ),
    );
    const { container } = openFamily(DONE);
    await screen.findByRole('heading', { level: 2, name: 'সালমা বেগম' }, { timeout: 5000 });
    expect(
      await screen.findByText(/প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না।.*আরপিএম ঢাকা/),
    ).toBeInTheDocument();
    expect(screen.getByText('প্লেকার্ডের ছবি দেওয়া হয়েছে')).toBeInTheDocument();
    expect(screen.getByText('মোট ভাউচার: ৳ 25,000')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'প্লেকার্ডের ছবি তুলুন' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ভাউচার যোগ করুন' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('ভাউচারের টাকা')).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('reads a verified family as locked from the phone alone, without network', async () => {
    await seedPhone();
    offline();
    openFamily(DONE);
    await screen.findByRole('heading', { level: 2, name: 'সালমা বেগম' }, { timeout: 5000 });
    expect(screen.getByText('প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না।')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ভাউচার যোগ করুন' })).not.toBeInTheDocument();
  });
});

describe('the vouchers of a tube well', () => {
  const WELL = PAID;
  const WAITING = EXAM;
  /** The volunteer's two tube wells as the phone holds them: one has its advance, one waits. */
  const WELLS = [
    summary(WELL, 'রহিমা খাতুন', 'work_started', 'SW-2026-00001'),
    summary(WAITING, 'জমির উদ্দিন', 'fund_sent', 'SW-2026-00002'),
  ];
  const held = (id: string, advances: string) => ({
    applicationId: id,
    appNo: null,
    beneficiaryName: null,
    village: null,
    status: 'implementation',
    stages: [],
    currentStage: null,
    mayRecord: false,
    stuckIssueOpen: false,
    money: { advances, vouchers: '0.00', outstanding: '0.00', returned: false },
    receiverName: null,
    lastUpdate: null,
  });
  const SAFE_WATER = [
    {
      projectId: PROJECT,
      stagedWork: 'advance_voucher',
      photoSource: 'camera_only',
      stages: [],
      issueTypes: [],
      houses: [held(WELL, '10000.00'), held(WAITING, '0.00')],
    },
  ];
  const wellEvidence = (change: Partial<ApplicationEvidence> = {}) =>
    evidence({
      applicationId: WELL,
      stage: 'work_started',
      paid: null,
      placard: null,
      vouchers: [],
      vouchersTotal: '0.00',
      difference: null,
      toResend: { placard: false, vouchers: 0 },
      completed: null,
      locked: false,
      maySubmit: true,
      settlement: {
        advances: '10000.00',
        verified: '0.00',
        actualExpense: '0.00',
        returned: '0.00',
        short: '0.00',
        settled: false,
      },
      ...change,
    });

  it('lists the tube wells whose advance came, from the phone, without network', async () => {
    await seedPhone(WELLS, SAFE_WATER);
    offline();
    const { container } = openList();
    expect(await screen.findByRole('heading', { level: 1, name: 'কলের ভাউচার' })).toBeVisible();
    await screen.findByText('রহিমা খাতুন', {}, { timeout: 5000 });
    expect(screen.getByText('কাজ চলছে')).toBeInTheDocument();
    expect(screen.queryByText('জমির উদ্দিন')).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('lists the tube wells a paid volunteer holds, which another volunteer brought, from the phone', async () => {
    const theirs = {
      ...held(WELL, '10000.00'),
      appNo: 'SW-2026-00003',
      beneficiaryName: 'নাসির উদ্দিন',
    };
    await seedPhone([], [{ ...SAFE_WATER[0]!, houses: [theirs, held(WAITING, '0.00')] }]);
    offline();
    const { unmount } = openList();
    expect(await screen.findAllByText('নাসির উদ্দিন', {}, { timeout: 5000 })).toHaveLength(1);
    expect(screen.getByText('SW-2026-00003')).toBeInTheDocument();
    expect(screen.getByText('কাজ চলছে')).toBeInTheDocument();
    expect(screen.queryByText('জমির উদ্দিন')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'প্রমাণ জমা দিন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/evidence/${WELL}`,
    );
    unmount();
    openFamily(WELL);
    await screen.findByRole('heading', { level: 2, name: 'নাসির উদ্দিন' }, { timeout: 5000 });
    expect(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' })).toBeInTheDocument();
  }, 20_000);

  it("marks a held well's voucher sent back, and opens a finished one only to read", async () => {
    const back = {
      ...held(WELL, '10000.00'),
      beneficiaryName: 'নাসির উদ্দিন',
      money: { advances: '10000.00', vouchers: '4000.00', outstanding: '0.00', returned: true },
    };
    const done = {
      ...held(WAITING, '6000.00'),
      beneficiaryName: 'হাসান আলী',
      status: 'completed',
    };
    await seedPhone([], [{ ...SAFE_WATER[0]!, houses: [back, done] }]);
    offline();
    const { unmount } = openList();
    await screen.findByText('নাসির উদ্দিন', {}, { timeout: 5000 });
    expect(screen.getByText('ফেরত এসেছে')).toBeInTheDocument();
    expect(screen.getByText('সম্পূর্ণ')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'দেখুন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/evidence/${WAITING}`,
    );
    unmount();
    openFamily(WAITING);
    await screen.findByRole('heading', { level: 2, name: 'হাসান আলী' }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'ভাউচার যোগ করুন' })).not.toBeInTheDocument();
  }, 20_000);

  it('keeps a voucher with its photo without network, and asks no placard', async () => {
    await seedPhone(WELLS, SAFE_WATER);
    offline();
    const user = userEvent.setup();
    openFamily(WELL);
    await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 });
    expect(screen.getByRole('link', { name: 'কলের তালিকায় ফিরুন' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'প্লেকার্ড জমা দিন' })).not.toBeInTheDocument();
    await takePhoto(user, 'ভাউচারের ছবি তুলুন', 'রহিমা খাতুন: ভাউচারের ছবি');
    await user.type(screen.getByLabelText('ভাউচারের টাকা'), '4000');
    await user.click(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' }));
    expect(
      await screen.findByText('ভাউচার এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
    ).toBeInTheDocument();
    const rows = await offlineDb().outbox.toArray();
    expect(rows.map((r) => [r.kind, r.target])).toEqual([['evidence_voucher', WELL]]);
    expect(await offlineDb().photos.count()).toBe(1);
  }, 20_000);

  it('shows why a voucher came back and asks a new one, with the advance it stands against', async () => {
    await seedPhone(WELLS, SAFE_WATER);
    const voucher = evidence().vouchers[0]!;
    server.use(
      http.get(`*/api/v1/applications/${WELL}/evidence`, () =>
        HttpResponse.json({
          data: wellEvidence({
            vouchers: [
              {
                ...voucher,
                amount: '3000.00',
                status: 'rejected',
                verified: null,
                returned: { ...CHECKED, reason: 'ভাউচারে দোকানের নাম নেই' },
              },
            ],
            toResend: { placard: false, vouchers: 1 },
          }),
          meta: {},
        }),
      ),
    );
    const { container } = openFamily(WELL);
    await screen.findByRole('heading', { level: 2, name: 'রহিমা খাতুন' }, { timeout: 5000 });
    expect(
      await screen.findByText('অফিস 1টি ভাউচার ফেরত পাঠিয়েছে। কারণ দেখে নতুন ভাউচার দিন।'),
    ).toBeInTheDocument();
    expect(screen.getByText('ফেরত পাঠানোর কারণ: ভাউচারে দোকানের নাম নেই')).toBeInTheDocument();
    expect(screen.getByText('অগ্রিম পাওয়া গেছে: ৳ 10,000')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ভাউচার যোগ করুন' })).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });
});
