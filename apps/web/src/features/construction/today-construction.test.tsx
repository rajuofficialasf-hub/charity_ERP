import type { Me } from '@css/shared/auth';
import { isoDateInDhaka } from '@css/shared/format';
import type * as Ui from '@/ui';
import type { CameraCaptureProps } from '@/ui';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { fakeUploadServer } from '../../../test/upload-server';
import { resetClientForTests } from '../../api/client';
import type { ConstructionSet, SnapshotView } from '../../api/schemas/sync';
import { queuedUpdates } from '../../offline/construction-store';
import { offlineDb } from '../../offline/db';
import { afterSignIn } from '../../offline/keys';
import { readSecret } from '../../offline/outbox';
import { applySnapshot } from '../../offline/snapshot';
import { TodayConstructionPage } from './TodayConstructionPage';

// "আজকের নির্মাণ" on the paid volunteer's phone: a stage going on, done or stuck, what each asks,
// and an update taken back. Test data only.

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
                capturedAt: '2026-12-16T04:00:00.000Z',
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
vi.mock('../distribution/row-photo', () => ({
  fromCamera: async () => ({
    blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
    facts: {
      name: 'shot.jpg',
      mime: 'image/jpeg',
      source: 'camera',
      capturedAt: '2026-12-16T04:00:00.000Z',
    },
  }),
  fromGallery: async () => {
    throw new Error('not in these tests');
  },
}));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_paid'] };
const PROJECT = '01900000-0000-7000-8000-0000000000e1';
const HOUSE = '01900000-0000-7000-8000-0000000000e2';
const UPDATE = '01900000-0000-7000-8000-0000000000e3';
const T0 = new Date('2026-12-01T10:00:00Z');
// the day the page itself reads, fixed so that no midnight falls inside a test
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T06:00:00Z') });
afterAll(() => vi.useRealTimers());
const TODAY = isoDateInDhaka(new Date());

type House = ConstructionSet['houses'][number];
const house = (change: Partial<House> = {}): House => ({
  applicationId: HOUSE,
  appNo: 'HOU-2026-00001',
  beneficiaryName: 'আবদুল করিম',
  village: 'চরপাড়া',
  status: 'implementation',
  stages: [
    { key: 'earth', status: 'in_progress' },
    { key: 'roof', status: 'pending' },
  ],
  currentStage: 'earth',
  mayRecord: true,
  stuckIssueOpen: false,
  receiverName: null,
  money: null,
  lastUpdate: null,
  ...change,
});
const set = (...houses: House[]): ConstructionSet => ({
  projectId: PROJECT,
  stagedWork: 'construction',
  photoSource: 'camera_only',
  stages: [
    { key: 'earth', label: { bn: 'মাটি ভরাট', en: 'Earth filling' } },
    { key: 'roof', label: { bn: 'ছাদ', en: 'Roof' } },
  ],
  issueTypes: [{ code: 'material', label: { bn: 'মালামাল', en: 'Material' } }],
  houses,
});

/** The phone holds these houses, as after a pull, and the server answers the same. */
async function seedPhone(construction: ConstructionSet[], more: Partial<SnapshotView> = {}) {
  const view = { ...EMPTY_SNAPSHOT, construction, ...more };
  server.use(http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })));
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
  await applySnapshot(view, T0);
}
/** The batch endpoint answering every record the same way. */
const answerBatch = (result: Record<string, unknown>) =>
  server.use(
    http.post('*/api/v1/sync/batch', async ({ request }) => {
      const { records } = (await request.json()) as { records: { clientUuid: string }[] };
      return HttpResponse.json({
        data: {
          serverTime: new Date().toISOString(),
          results: records.map((r) => ({ clientUuid: r.clientUuid, ...result })),
        },
        meta: {},
      });
    }),
  );
const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

const open = (query = '') =>
  renderInShell(
    [{ path: 'my-projects/:projectId/construction', element: <TodayConstructionPage /> }],
    `/my-projects/${PROJECT}/construction${query}`,
  );
/** The house's row, once the phone's store is read. */
const row = async () =>
  (await screen.findByText('আবদুল করিম', {}, { timeout: 5000 })).closest('li')!;
const payloadOf = async () => {
  const rows = await offlineDb().outbox.toArray();
  expect(rows).toHaveLength(1);
  return (await readSecret(rows[0]!)).payload;
};

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
  // jsdom has no object URLs: the small previews get a stand-in address
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("today's construction", () => {
  it('names whoever receives the house in the owner’s place', async () => {
    await seedPhone([set(house({ receiverName: 'সালমা খাতুন' }))]);
    open();
    const r = await row();
    await userEvent.click(within(r).getByRole('button', { expanded: false }));
    expect(within(r).getByText('ঘরটি এখন পাবেন সালমা খাতুন।')).toBeVisible();
  });

  it('offers to tell a problem only of a house the person may tell one of', async () => {
    const other = '01900000-0000-7000-8000-0000000000e4';
    const houses = set(house(), house({ applicationId: other, beneficiaryName: 'করিমন নেসা' }));
    await seedPhone([houses], {
      issues: [
        {
          projectId: PROJECT,
          photoSource: 'camera_only',
          types: houses.issueTypes,
          houses: [{ applicationId: HOUSE, appNo: null, beneficiaryName: 'আবদুল করিম' }],
        },
      ],
    });
    open();
    const r = await row();
    await userEvent.click(within(r).getByRole('button', { expanded: false }));
    expect(await within(r).findByRole('link', { name: 'সমস্যা জানান' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/issues?house=${HOUSE}`,
    );
    const another = screen.getByText('করিমন নেসা').closest('li')!;
    await userEvent.click(within(another).getByRole('button', { expanded: false }));
    expect(within(another).queryByRole('link', { name: 'সমস্যা জানান' })).toBeNull();
  });

  it('says so when the phone holds no house of the project', async () => {
    await seedPhone([]);
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'আজকের নির্মাণ' })).toBeVisible();
    expect(
      await screen.findByText('এই প্রকল্পে আপনার দেখার কোনো ঘর নেই।', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it('keeps a stage going on without network, and lets it be taken back', async () => {
    await seedPhone([set(house())]);
    offline();
    const user = userEvent.setup();
    const { container } = open();
    const own = await row();
    expect(within(own).getByText('HOU-2026-00001 · চরপাড়া')).toBeInTheDocument();
    expect(within(own).getByText('মাটি ভরাট: চলছে')).toBeInTheDocument();
    // the head of the page: no house has the day's update yet
    const ring = () =>
      within(screen.getByRole('region', { name: 'আজকের নির্মাণ' })).getByRole('progressbar');
    expect(ring()).toHaveAccessibleName('1টি ঘরের মধ্যে 0টির আজকের অগ্রগতি লেখা হয়েছে');
    expect(ring()).toHaveTextContent('0/1');
    await user.click(within(own).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    expect(within(own).getByRole('radio', { name: 'চলছে' })).toBeChecked();
    await user.type(within(own).getByLabelText(/মন্তব্য/), 'অর্ধেক হয়েছে');
    await expectNoAxeViolations(container);
    await user.click(within(own).getByRole('button', { name: 'সংরক্ষণ করুন' }));

    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    expect(await payloadOf()).toEqual({
      stage: 'earth',
      outcome: 'in_progress',
      on: TODAY,
      comment: 'অর্ধেক হয়েছে',
      photoCount: 0,
    });
    await waitFor(() => expect(ring()).toHaveTextContent('1/1'));
    expect(ring()).toHaveAccessibleName('1টি ঘরের মধ্যে 1টির আজকের অগ্রগতি লেখা হয়েছে');
    // not sent yet: it goes from the phone alone, with no network
    await user.click(await within(await row()).findByRole('button', { name: 'ফিরিয়ে নিন' }));
    const ask = await screen.findByRole('alertdialog', { name: 'আপডেটটি ফিরিয়ে নেবেন?' });
    expect(within(ask).getByText(/এখনো অফিসে যায়নি/)).toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'ফিরিয়ে নিন' }));
    expect(await screen.findByText('আপডেটটি ফিরিয়ে নেওয়া হয়েছে।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);
  });

  it('asks a photo for a finished stage alone, and opens the next stage at once', async () => {
    await seedPhone([set(house())]);
    offline();
    const user = userEvent.setup();
    open();
    const own = await row();
    await user.click(within(own).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    await user.click(within(own).getByRole('radio', { name: 'শেষ' }));
    await user.click(within(own).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await within(own).findByRole('alert')).toHaveTextContent(
      'ধাপ শেষ হলে অন্তত একটি ছবি দিন।',
    );
    expect(await offlineDb().outbox.count()).toBe(0);

    await user.click(within(own).getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'কাজের ছবি: আবদুল করিম' })).getByRole('button'),
    );
    expect(await within(own).findByRole('img', { name: 'ছবি 1' })).toBeInTheDocument();
    await user.click(within(own).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await within(await row()).findByText('ছাদ: চলছে')).toBeInTheDocument();
    expect(within(await row()).getByText('1টি ছবি পাঠানো বাকি')).toBeInTheDocument();
    expect(await payloadOf()).toMatchObject({ outcome: 'stage_done', photoCount: 1 });
  });

  it('asks the problem of a stuck stage once', async () => {
    await seedPhone([set(house())]);
    offline();
    const user = userEvent.setup();
    open();
    let own = await row();
    await user.click(within(own).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    await user.click(within(own).getByRole('radio', { name: 'আটকে আছে' }));
    await user.click(within(own).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    // both the type and the words are missing
    await waitFor(() => expect(within(own).getByLabelText(/কী হয়েছে/)).toBeInvalid());
    expect(await offlineDb().outbox.count()).toBe(0);

    await user.click(within(own).getByRole('combobox', { name: /কী ধরনের সমস্যা/ }));
    await user.click(await screen.findByRole('option', { name: 'মালামাল' }));
    await user.type(within(own).getByLabelText(/কী হয়েছে/), 'ইট আসেনি');
    await user.click(within(own).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('মাটি ভরাট: আটকে আছে')).toBeInTheDocument();
    expect(await payloadOf()).toMatchObject({
      outcome: 'blocked',
      issue: { typeCode: 'material', description: 'ইট আসেনি' },
    });

    own = await row();
    await user.click(within(own).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    await user.click(within(own).getByRole('radio', { name: 'আটকে আছে' }));
    expect(within(own).getByText(/আগের সমস্যাটি এখনো মেটেনি/)).toBeInTheDocument();
    expect(within(own).queryByLabelText(/কী হয়েছে/)).toBeNull();
  });

  it('offers no stuck stage where the project keeps no list of problems', async () => {
    await seedPhone([{ ...set(house()), issueTypes: [] }]);
    const user = userEvent.setup();
    open();
    const own = await row();
    await user.click(within(own).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    expect(within(own).getAllByRole('radio')).toHaveLength(2);
    expect(within(own).queryByRole('radio', { name: 'আটকে আছে' })).toBeNull();
  });

  it('takes back an update the office holds on its own day, only with network', async () => {
    const last = {
      id: UPDATE,
      stage: 'earth',
      outcome: 'stage_done' as const,
      on: TODAY,
      own: true,
    };
    const stood = house({
      stages: [
        { key: 'earth', status: 'completed' },
        { key: 'roof', status: 'in_progress' },
      ],
      currentStage: 'roof',
      lastUpdate: last,
    });
    await seedPhone([set(stood)]);
    const asked: string[] = [];
    server.use(
      http.post(
        '*/api/v1/applications/:id/construction/updates/:updateId/withdraw',
        ({ params }) => {
          asked.push(`${String(params.id)}:${String(params.updateId)}`);
          return HttpResponse.json(
            {
              error: {
                code: 'house.withdraw_not_latest',
                message: 'শুধু সবচেয়ে নতুন অগ্রগতিটি ফিরিয়ে নেওয়া যায়।',
                requestId: 'r-1',
              },
            },
            { status: 409 },
          );
        },
      ),
    );
    const net = offline();
    const user = userEvent.setup();
    const { unmount } = open();
    expect(await within(await row()).findByText(/ফিরিয়ে নিতে নেট লাগবে/)).toBeInTheDocument();
    expect(
      within(await row()).getByRole('button', { name: 'ফিরিয়ে নিন', hidden: true }),
    ).toBeDisabled();
    unmount();

    net.mockReturnValue(true);
    open();
    await user.click(within(await row()).getByRole('button', { name: 'বিস্তারিত দেখুন' }));
    await user.click(within(await row()).getByRole('button', { name: 'ফিরিয়ে নিন' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'ফিরিয়ে নিন' }),
    );
    // the server's refusal is said on the house, in its own words
    expect(await within(await row()).findByRole('alert')).toHaveTextContent(
      'শুধু সবচেয়ে নতুন অগ্রগতিটি ফিরিয়ে নেওয়া যায়।',
    );
    expect(asked).toEqual([`${HOUSE}:${UPDATE}`]);
  });

  it('offers no taking back of another day’s update or another person’s', async () => {
    const last = {
      id: UPDATE,
      stage: 'earth',
      outcome: 'in_progress' as const,
      on: TODAY,
      own: false,
    };
    await seedPhone([
      set(
        house({ lastUpdate: last }),
        house({
          applicationId: UPDATE,
          beneficiaryName: 'হাবিবুর রহমান',
          lastUpdate: { ...last, on: '2026-12-01', own: true },
        }),
      ),
    ]);
    open();
    await row();
    expect(screen.queryByRole('button', { name: 'ফিরিয়ে নিন', hidden: true })).toBeNull();
  });

  it('tells why an update was refused, and lets it go', async () => {
    await seedPhone([set(house())]);
    answerBatch({ result: 'failed', code: 'house.stage_not_current' });
    const user = userEvent.setup();
    open();
    await user.click(within(await row()).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    await user.click(within(await row()).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(
      await within(await row()).findByText(/কাজটি এখন আর এই ধাপে নেই/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    await user.click(within(await row()).getByRole('button', { name: 'মুছে দিন' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'মুছে দিন' }),
    );
    expect(await screen.findByText('আপডেটটি মুছে দেওয়া হয়েছে।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);
  });

  it('opens the camera for a photo the office refused, and keeps the new one for the same update', async () => {
    await seedPhone([set(house())]);
    const uploads = fakeUploadServer();
    answerBatch({ result: 'synced', serverId: UPDATE });
    const user = userEvent.setup();
    const first = open();
    await user.click(within(await row()).getByRole('button', { name: 'অগ্রগতি লিখুন' }));
    await user.click(within(await row()).getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button'));
    await within(await row()).findByRole('img', { name: 'ছবি 1' });
    await user.click(within(await row()).getByRole('button', { name: 'সংরক্ষণ করুন' }));
    await waitFor(() => expect(uploads.creates).toHaveLength(1), { timeout: 5000 });
    await waitFor(async () =>
      expect((await offlineDb().photos.toArray()).map((p) => p.state)).toEqual(['uploaded']),
    );
    first.unmount();
    const [photo] = await offlineDb().photos.toArray();
    await offlineDb().photos.update(photo!.id, { state: 'failed', failureCode: 'file.infected' });

    open();
    const back = await row();
    expect(await within(back).findByText('1টি ছবি ফেরত এসেছে')).toBeInTheDocument();
    expect(within(back).queryByText(/পাঠানো বাকি/)).toBeNull();
    await user.click(within(back).getByRole('button', { name: 'বিস্তারিত দেখুন' }));
    await user.click(within(back).getByRole('link', { name: 'আবার ছবি তুলুন' }));
    await user.click(
      within(
        await screen.findByRole('dialog', { name: 'কাজের ছবি: আবদুল করিম' }, { timeout: 5000 }),
      ).getByRole('button'),
    );
    expect(
      await screen.findByText('নতুন ছবি রাখা হয়েছে। নেট এলে অফিসে যাবে।'),
    ).toBeInTheDocument();
    const kept = await offlineDb().photos.toArray();
    expect(kept.map((p) => p.clientUuid)).toEqual([photo!.clientUuid]);
    expect(kept[0]!.id).not.toBe(photo!.id);
    expect((await queuedUpdates(PROJECT))[0]!.serverId).toBe(UPDATE);
  });
});

describe('the work of a tube well', () => {
  const WAITING = '01900000-0000-7000-8000-0000000000e5';
  const well = (change: Partial<House> = {}): House =>
    house({
      appNo: 'SW-2026-00001',
      stages: [
        { key: 'work_started', status: 'pending' },
        { key: 'work_completed', status: 'pending' },
      ],
      currentStage: 'work_started',
      money: { advances: '10000.00', vouchers: '4000.00', outstanding: '0.00', returned: false },
      ...change,
    });
  const wells = (...houses: House[]): ConstructionSet => ({
    ...set(...houses),
    stagedWork: 'advance_voucher',
    stages: [
      { key: 'work_started', label: { bn: 'কাজ শুরু', en: 'Work started' } },
      { key: 'work_completed', label: { bn: 'কাজ শেষ', en: 'Work finished' } },
    ],
  });

  it('speaks of tube wells, shows the money of each, and takes no update before the advance', async () => {
    await seedPhone([
      wells(
        well(),
        well({
          applicationId: WAITING,
          beneficiaryName: 'করিমন নেসা',
          status: 'approved',
          mayRecord: false,
          money: { advances: '0.00', vouchers: '0.00', outstanding: '0.00', returned: false },
        }),
      ),
    ]);
    const user = userEvent.setup();
    const { container } = open();
    const own = await row();
    expect(screen.getByRole('heading', { level: 1, name: 'আজকের কলের কাজ' })).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'আজকের কলের কাজ' })).getByRole('progressbar'),
    ).toHaveAccessibleName('2টি কলের মধ্যে 0টির আজকের অগ্রগতি লেখা হয়েছে');
    expect(screen.getByRole('list', { name: 'আমার কল' })).toBeInTheDocument();
    await user.click(within(own).getByRole('button', { expanded: false }));
    expect(within(own).getByText('অগ্রিম ৳ 10,000 · ভাউচার ৳ 4,000')).toBeVisible();
    expect(within(own).getByRole('button', { name: 'অগ্রগতি লিখুন' })).toBeInTheDocument();

    const waiting = screen.getByText('করিমন নেসা').closest('li')!;
    expect(within(waiting).queryByRole('button', { name: 'অগ্রগতি লিখুন' })).toBeNull();
    await user.click(within(waiting).getByRole('button', { expanded: false }));
    expect(
      within(waiting).getByText('এখনো অগ্রিম আসেনি, তাই কাজের অগ্রগতি লেখা যাবে না।'),
    ).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it('says what is still to give back once the office completed the work', async () => {
    await seedPhone([
      wells(
        well({
          status: 'completed',
          stages: [
            { key: 'work_started', status: 'completed' },
            { key: 'work_completed', status: 'completed' },
          ],
          currentStage: null,
          mayRecord: false,
          money: {
            advances: '20000.00',
            vouchers: '17500.00',
            outstanding: '2500.00',
            returned: false,
          },
        }),
      ),
    ]);
    const user = userEvent.setup();
    open();
    const own = await row();
    await user.click(within(own).getByRole('button', { expanded: false }));
    expect(within(own).getByText('অফিস কাজটি সম্পূর্ণ করেছে।')).toBeVisible();
    expect(within(own).getByText('ফেরত দিতে হবে ৳ 2,500')).toBeVisible();
  });

  it('keeps a tube well the office closed as not installed for the money to give back', async () => {
    await seedPhone([
      wells(
        well({
          status: 'closed',
          stages: [
            { key: 'work_started', status: 'completed' },
            { key: 'work_completed', status: 'in_progress' },
          ],
          currentStage: 'work_completed',
          mayRecord: false,
          money: { advances: '8000.00', vouchers: '0.00', outstanding: '8000.00', returned: false },
        }),
      ),
    ]);
    const user = userEvent.setup();
    open();
    const own = await row();
    expect(within(own).getByText('কল বসানো হয়নি')).toBeVisible();
    expect(within(own).queryByRole('button', { name: 'অগ্রগতি লিখুন' })).not.toBeInTheDocument();
    await user.click(within(own).getByRole('button', { expanded: false }));
    expect(
      within(own).getByText(
        'অফিস কাজটি বন্ধ করেছে, কল বসানো হয়নি। অগ্রিমের বাকি টাকা অফিসে ফেরত দিন।',
      ),
    ).toBeVisible();
    expect(within(own).getByText('ফেরত দিতে হবে ৳ 8,000')).toBeVisible();
    expect(within(own).queryByText(/এখনো অগ্রিম আসেনি/)).not.toBeInTheDocument();
    expect(within(own).queryByRole('link', { name: 'সমস্যা জানান' })).not.toBeInTheDocument();
  });
});
