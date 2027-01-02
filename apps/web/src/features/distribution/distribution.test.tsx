import { isoDateInDhaka } from '@css/shared/format';
import type { Me } from '@css/shared/auth';
import type * as Ui from '@/ui';
import type { CameraCaptureProps } from '@/ui';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { fakeUploadServer } from '../../../test/upload-server';
import { resetClientForTests } from '../../api/client';
import type { DistributionSet } from '../../api/schemas';
import { offlineDb } from '../../offline/db';
import { afterSignIn } from '../../offline/keys';
import { queueRow } from '../../offline/distribution-store';
import { readSecret } from '../../offline/outbox';
import { applySnapshot } from '../../offline/snapshot';
import { ReceivePage } from './ReceivePage';
import { TodayPage } from './TodayPage';

// The volunteer's distribution screens: the packages received, today's rows kept on the phone
// with what each outcome asks, and the packages left at the end. Test data only.

// jsdom has no camera: the shutter hands the page a photo at once
vi.mock('@/ui', async (original) => {
  const ui = await original<typeof Ui>();
  return {
    ...ui,
    CameraCapture: ({ open, label, onCapture, onClose }: CameraCaptureProps) =>
      open ? (
        <div role="dialog" aria-label={label}>
          <button
            type="button"
            onClick={() =>
              onCapture({
                file: new File([new Uint8Array(64)], 'shot.jpg', { type: 'image/jpeg' }),
                capturedAt: '2026-12-03T04:00:00.000Z',
                gps: { lat: 23.81, lng: 90.41, accuracy: 10 },
              })
            }
          >
            shutter
          </button>
          <button type="button" onClick={onClose}>
            close
          </button>
        </div>
      ) : null,
  };
});
// the photo is kept as taken: jsdom draws no canvas to make it smaller
const slowPhone = vi.hoisted(() => ({ photoReady: Promise.resolve() }));
vi.mock('./row-photo', () => ({
  fromCamera: async () => {
    await slowPhone.photoReady;
    return {
      blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
      facts: {
        name: 'shot.jpg',
        mime: 'image/jpeg',
        source: 'camera',
        capturedAt: '2026-12-03T04:00:00.000Z',
      },
    };
  },
  fromGallery: async () => {
    throw new Error('not in these tests');
  },
}));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const PROJECT = '01900000-0000-7000-8000-0000000000d1';
const RAHIMA = '01900000-0000-7000-8000-0000000000d2';
const KARIM = '01900000-0000-7000-8000-0000000000d3';
const DISPATCH = '01900000-0000-7000-8000-0000000000d4';
const T0 = new Date('2026-12-01T10:00:00Z');

const set = (change: Partial<DistributionSet> = {}): DistributionSet => ({
  projectId: PROJECT,
  countsUnits: false,
  photoRule: 'individual',
  photoSource: 'camera_only',
  packageItems: [
    { code: 'blanket', label: { bn: 'কম্বল', en: 'Blanket' } },
    { code: 'sweater', label: { bn: 'সোয়েটার', en: 'Sweater' } },
  ],
  waiting: [
    {
      applicationId: RAHIMA,
      appNo: 'WC-2026-00001',
      beneficiaryName: 'রহিমা খাতুন',
      village: 'চরপাড়া',
      outcome: null,
      kindCode: null,
      approvedUnits: null,
      givenUnits: null,
    },
    {
      applicationId: KARIM,
      appNo: 'WC-2026-00002',
      beneficiaryName: 'করিম মিয়া',
      village: 'চরপাড়া',
      outcome: null,
      kindCode: null,
      approvedUnits: null,
      givenUnits: null,
    },
  ],
  dispatches: [],
  ...change,
});

/** The phone holds the project's data set, as after a pull, and the server answers the same. */
async function seedPhone(data: DistributionSet) {
  const view = { ...EMPTY_SNAPSHOT, distribution: [data] };
  server.use(http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })));
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
  await applySnapshot(view, T0);
}

/** The batch endpoint taking every row, with the kind and target of each posted record. */
function acceptBatch(posted: string[]) {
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
            serverId: '01900000-0000-7000-8000-0000000000d9',
            status: 'implementation',
            groupActivityId: null,
          })),
        },
        meta: {},
      });
    }),
  );
}

const rowOf = (name: string) => screen.getByText(name).closest('li')!;

const openToday = () =>
  renderInShell(
    [{ path: 'my-projects/:projectId/distribution', element: <TodayPage /> }],
    `/my-projects/${PROJECT}/distribution`,
  );

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
  // jsdom has no object URLs: the row's small previews of its photos get a stand-in address
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("today's distribution", () => {
  it('lists the applications waiting for a package from the phone, without network', async () => {
    await seedPhone(set());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { container } = openToday();
    expect(await screen.findByRole('heading', { level: 1, name: 'আজকের বিতরণ' })).toBeVisible();
    // the first open loads the phone's store module, which takes a moment in the test runner
    await screen.findByText('রহিমা খাতুন', {}, { timeout: 5000 });
    const list = screen.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
    expect(within(list).getByText('রহিমা খাতুন')).toBeInTheDocument();
    expect(within(list).getByText('WC-2026-00001 · চরপাড়া')).toBeInTheDocument();
    expect(within(list).getByText('করিম মিয়া')).toBeInTheDocument();
    // the head of the page: the way back, who is left, and how far the day is
    const head = screen.getByRole('region', { name: 'আজকের বিতরণ' });
    expect(within(head).getByRole('link', { name: 'আমার প্রকল্পে ফিরে যান' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}`,
    );
    expect(within(head).getByText('বাকি 2 জন')).toBeInTheDocument();
    expect(
      within(head).getByRole('progressbar', { name: '2 জনের মধ্যে 0 জনের কাজ শেষ' }),
    ).toHaveTextContent('0/2');
    await expectNoAxeViolations(container);
  });

  it('keeps a received row with its photo, and sends every changed row in one save', async () => {
    await seedPhone(set());
    const posted: string[] = [];
    acceptBatch(posted);
    const uploads = fakeUploadServer();
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');

    // one press says the person received the package and opens the camera for the photo
    await user.click(
      within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }),
    );
    // the photo the rule asks is missing until the camera takes it
    expect(within(rowOf('রহিমা খাতুন')).getAllByText('ছবি লাগবে').length).toBeGreaterThan(0);
    await user.click(
      within(screen.getByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' })).getByRole(
        'button',
        { name: 'shutter' },
      ),
    );
    await waitFor(() =>
      expect(within(rowOf('রহিমা খাতুন')).getAllByText('ছবি তোলা হয়েছে').length).toBeGreaterThan(
        0,
      ),
    );

    // "absent" stands beside "later" under the main action, without opening the menu
    await user.click(within(rowOf('করিম মিয়া')).getByRole('button', { name: 'আসেননি' }));
    await user.type(within(rowOf('করিম মিয়া')).getByLabelText(/কারণ/), 'বাড়িতে ছিলেন না');

    expect(screen.getByText('2টি সারি সংরক্ষণের অপেক্ষায়')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('সংরক্ষণ হয়েছে। অফিসে পাঠানো হচ্ছে।')).toBeInTheDocument();
    await waitFor(() =>
      expect([...posted].sort()).toEqual([
        `distribution_row:${RAHIMA}`,
        `distribution_row:${KARIM}`,
      ]),
    );
    // a package handed over leaves the list of the waiting; an absent person still waits for it
    const saved = await screen.findByRole('list', { name: 'এই ফোনে সংরক্ষিত' });
    expect(within(saved).getByText('রহিমা খাতুন')).toBeInTheDocument();
    expect(within(saved).queryByText('করিম মিয়া')).toBeNull();
    const waiting = screen.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
    expect(within(waiting).queryByText('রহিমা খাতুন')).toBeNull();
    expect(within(waiting).getByText('আজ: আসেননি')).toBeInTheDocument();
    // the head counts the one whose package is handed over, and the one still to come
    const head = screen.getByRole('region', { name: 'আজকের বিতরণ' });
    expect(within(head).getByText('বাকি 1 জন')).toBeInTheDocument();
    expect(
      within(head).getByRole('progressbar', { name: '2 জনের মধ্যে 1 জনের কাজ শেষ' }),
    ).toHaveTextContent('1/2');
    // the photo follows its row to the activity the server named
    await waitFor(() =>
      expect(uploads.creates).toEqual([
        expect.objectContaining({ kind: 'distribution_proof', entityType: 'activity' }),
      ]),
    );
  });

  it('holds the save while a slow phone still prepares the photo just taken', async () => {
    let ready = () => {};
    slowPhone.photoReady = new Promise((resolve) => (ready = resolve));
    await seedPhone(set({ photoRule: 'group' }));
    acceptBatch([]);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'পেয়েছেন' }));
    await user.click(screen.getByRole('button', { name: 'দলীয় ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'আজকের দলীয় ছবি' })).getByRole('button', {
        name: 'shutter',
      }),
    );

    // the camera has closed, the photo is not ready yet
    expect(screen.queryByRole('dialog')).toBeNull();
    const save = screen.getByRole('button', { name: /সংরক্ষণ করুন/ });
    expect(save).toBeDisabled();

    ready();
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(await screen.findByText('সংরক্ষণ হয়েছে। অফিসে পাঠানো হচ্ছে।')).toBeInTheDocument();
  });

  it('takes at most ten photos of a row, counts them and lets one go at a time', async () => {
    await seedPhone(set());
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    // the first photo comes with the press of "received"
    await user.click(
      within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }),
    );
    const take = () => within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'ছবি তুলুন' });
    for (let n = 1; n <= 10; n += 1) {
      if (n > 1) await user.click(take());
      await user.click(
        within(screen.getByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' })).getByRole(
          'button',
          { name: 'shutter' },
        ),
      );
      await waitFor(() =>
        expect(
          within(rowOf('রহিমা খাতুন')).getAllByRole('img', { name: /^ছবি \d+$/ }),
        ).toHaveLength(n),
      );
    }
    // the tenth photo closes the camera for this row, and says why
    expect(take()).toBeDisabled();
    expect(within(rowOf('রহিমা খাতুন')).getByText('10টি ছবি তোলা হয়েছে')).toBeInTheDocument();
    expect(
      within(rowOf('রহিমা খাতুন')).getByText('এক সারিতে সর্বোচ্চ 10টি ছবি।'),
    ).toBeInTheDocument();
    // one photo goes, and the camera opens again
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'ছবি 3 বাদ দিন' }));
    expect(within(rowOf('রহিমা খাতুন')).getAllByRole('img', { name: /^ছবি \d+$/ })).toHaveLength(9);
    expect(within(rowOf('রহিমা খাতুন')).getByText('9টি ছবি তোলা হয়েছে')).toBeInTheDocument();
    expect(take()).toBeEnabled();
  });

  it('opens the camera for a refused photo from the sync centre, and keeps the new one in its place', async () => {
    await seedPhone(set());
    acceptBatch([]);
    fakeUploadServer();
    // the office refuses the row's photo as a copy of one it holds
    server.use(
      http.post('*/api/v1/upload-sessions/:id/finalize', () =>
        HttpResponse.json(
          {
            error: {
              code: 'file.duplicate',
              messageKey: 'errors.file.duplicate',
              message: 'একই ফাইল এই প্রকল্পে আগেই আছে।',
              requestId: 'req_dup',
            },
          },
          { status: 409 },
        ),
      ),
    );
    const photo = {
      blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
      facts: { name: 'old.jpg', mime: 'image/jpeg', source: 'camera' as const },
    };
    const clientUuid = await queueRow({
      projectId: PROJECT,
      applicationId: RAHIMA,
      row: { outcome: 'distributed', on: isoDateInDhaka(new Date()) },
      photos: [photo],
    });
    const [old] = await offlineDb().photos.where('clientUuid').equals(clientUuid).toArray();
    await waitFor(
      async () => expect((await offlineDb().photos.get(old!.id))?.state).toBe('failed'),
      {
        timeout: 5000,
      },
    );
    const user = userEvent.setup();
    renderInShell(
      [{ path: 'my-projects/:projectId/distribution', element: <TodayPage /> }],
      `/my-projects/${PROJECT}/distribution?retake=${old!.id}`,
    );
    const camera = await screen.findByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' });
    await user.click(within(camera).getByRole('button', { name: 'shutter' }));
    expect(
      await screen.findByText('নতুন ছবি রাখা হয়েছে। নেট এলে অফিসে যাবে।'),
    ).toBeInTheDocument();
    // the refused photo went only once the new one was kept for the same row
    expect(await offlineDb().photos.get(old!.id)).toBeUndefined();
    const now = await offlineDb().photos.where('clientUuid').equals(clientUuid).toArray();
    expect(now).toHaveLength(1);
    expect(now[0]!.id).not.toBe(old!.id);
  });

  it('keeps nothing and says so when the refused photo was sent again before the shutter', async () => {
    await seedPhone(set());
    acceptBatch([]);
    fakeUploadServer();
    server.use(
      http.post('*/api/v1/upload-sessions/:id/finalize', () =>
        HttpResponse.json(
          {
            error: {
              code: 'file.duplicate',
              messageKey: 'errors.file.duplicate',
              message: 'একই ফাইল এই প্রকল্পে আগেই আছে।',
              requestId: 'req_dup',
            },
          },
          { status: 409 },
        ),
      ),
    );
    const clientUuid = await queueRow({
      projectId: PROJECT,
      applicationId: RAHIMA,
      row: { outcome: 'distributed', on: isoDateInDhaka(new Date()) },
      photos: [
        {
          blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
          facts: { name: 'old.jpg', mime: 'image/jpeg', source: 'camera' as const },
        },
      ],
    });
    const [old] = await offlineDb().photos.where('clientUuid').equals(clientUuid).toArray();
    await waitFor(
      async () => expect((await offlineDb().photos.get(old!.id))?.state).toBe('failed'),
      { timeout: 5000 },
    );
    const user = userEvent.setup();
    renderInShell(
      [{ path: 'my-projects/:projectId/distribution', element: <TodayPage /> }],
      `/my-projects/${PROJECT}/distribution?retake=${old!.id}`,
    );
    const camera = await screen.findByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' });
    // meanwhile the photo goes back into the queue, as "আবার পাঠান" in the sync centre does
    const row = await offlineDb().photos.get(old!.id);
    await offlineDb().photos.put({ ...row!, state: 'pending', failureCode: null });
    await user.click(within(camera).getByRole('button', { name: 'shutter' }));
    expect(
      await screen.findByText('ছবিটি আর এই ফোনে নেই, অথবা আগেই বদলানো হয়েছে।'),
    ).toBeInTheDocument();
    expect(screen.queryByText('নতুন ছবি রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeNull();
    const now = await offlineDb().photos.where('clientUuid').equals(clientUuid).toArray();
    expect(now.map((p) => p.id)).toEqual([old!.id]);
  });

  it('says so when the photo to take again is no longer on the phone', async () => {
    await seedPhone(set());
    renderInShell(
      [{ path: 'my-projects/:projectId/distribution', element: <TodayPage /> }],
      `/my-projects/${PROJECT}/distribution?retake=01900000-0000-7000-8000-0000000000df`,
    );
    expect(
      await screen.findByText('ছবিটি আর এই ফোনে নেই, অথবা আগেই বদলানো হয়েছে।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refuses to save a received row without the photo its rule asks', async () => {
    await seedPhone(set());
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    await user.click(
      within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }),
    );
    // the camera is closed without a photo: the row stays chosen, with its photo still asked
    await user.click(
      within(screen.getByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' })).getByRole(
        'button',
        {
          name: 'close',
        },
      ),
    );
    expect(within(rowOf('রহিমা খাতুন')).getAllByText('ছবি লাগবে').length).toBeGreaterThan(0);
    expect(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
    // the main action opens the camera again, and closing it once more changes nothing
    await user.click(
      within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }),
    );
    await user.click(
      within(screen.getByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' })).getByRole(
        'button',
        { name: 'close' },
      ),
    );
    expect(within(rowOf('রহিমা খাতুন')).getAllByText('ছবি লাগবে').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(
      await screen.findByText('1টি সারিতে তথ্য বাকি। সারিগুলো খুলে পূরণ করুন।'),
    ).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);
  });

  it('asks a reason of an absent row and keeps it offline', async () => {
    await seedPhone(set());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('করিম মিয়া');
    await user.click(within(rowOf('করিম মিয়া')).getByRole('button', { name: 'আসেননি' }));
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText(/1টি সারিতে তথ্য বাকি/)).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);

    await user.type(within(rowOf('করিম মিয়া')).getByLabelText(/কারণ/), 'অসুস্থ');
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(1);
  });

  it('asks the day of a later row, and keeps the day with it', async () => {
    await seedPhone(set());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('করিম মিয়া');
    await user.click(within(rowOf('করিম মিয়া')).getByRole('button', { name: 'পরে নেবেন' }));
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText(/1টি সারিতে তথ্য বাকি/)).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);

    const day = within(rowOf('করিম মিয়া')).getByRole('group', { name: /কবে নেবেন/ });
    await user.click(within(day).getAllByRole('spinbutton')[0]!);
    await user.keyboard('15012030');
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    const [row] = await offlineDb().outbox.toArray();
    expect((await readSecret(row!)).payload).toMatchObject({
      outcome: 'later',
      laterDate: '2030-01-15',
    });
  });

  it('keeps a shortage row without a reason, shown as short of packages', async () => {
    await seedPhone(set());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('করিম মিয়া');
    await user.click(within(rowOf('করিম মিয়া')).getByRole('button', { name: /করিম মিয়া/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'মাল কম পড়েছে' }));
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    const [row] = await offlineDb().outbox.toArray();
    const { payload } = await readSecret(row!);
    expect(payload).toMatchObject({ outcome: 'shortage' });
    expect(payload).not.toHaveProperty('reason');
    expect(await within(rowOf('করিম মিয়া')).findByText('আজ: মাল কম পড়েছে')).toBeInTheDocument();
    const waiting = screen.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
    expect(within(waiting).getByText('করিম মিয়া')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'এই ফোনে সংরক্ষিত' })).toBeNull();
  });

  it("keeps a person with damaged goods waiting, with today's outcome and no second damage", async () => {
    await seedPhone(set());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /রহিমা খাতুন/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'নষ্ট বা হারানো' }));
    await user.type(within(rowOf('রহিমা খাতুন')).getByLabelText(/কারণ/), 'পানিতে ভিজে গেছে');
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'প্রমাণের ছবি: রহিমা খাতুন' })).getByRole(
        'button',
        { name: 'shutter' },
      ),
    );
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();

    expect(await within(rowOf('রহিমা খাতুন')).findByText('আজ: নষ্ট বা হারানো')).toBeInTheDocument();
    const waiting = screen.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
    expect(within(waiting).getByText('রহিমা খাতুন')).toBeInTheDocument();
    expect(screen.queryByText('এই প্রকল্পে প্যাকেটের অপেক্ষায় কেউ নেই।')).toBeNull();
    expect(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'আসেননি' })).toBeEnabled();
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /আরও কাজ/ }));
    expect(await screen.findByRole('menuitem', { name: 'মাল কম পড়েছে' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'নষ্ট বা হারানো' })).toBeNull();
  });

  it('keeps an application waiting after an absent row of an earlier day not yet sent', async () => {
    await seedPhone(set());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await queueRow({
      projectId: PROJECT,
      applicationId: KARIM,
      row: { outcome: 'absent', reason: 'বাড়িতে ছিলেন না', on: isoDateInDhaka(yesterday) },
      photos: [],
      now: yesterday,
    });
    openToday();
    const waiting = await screen.findByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
    expect(within(waiting).getByText('রহিমা খাতুন')).toBeInTheDocument();
    // the person still waits for the package; the row is not of today, and waits to be sent
    const karim = rowOf('করিম মিয়া');
    expect(
      within(karim)
        .getAllByText('আসেননি')
        .some((el) => !el.closest('button')),
    ).toBe(true);
    expect(within(karim).queryByText('আজ: আসেননি')).toBeNull();
    expect(screen.queryByRole('list', { name: 'এই ফোনে সংরক্ষিত' })).toBeNull();
  });

  it('shows the package items of a partial row', async () => {
    await seedPhone(set());
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /রহিমা খাতুন/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'আংশিক পেয়েছেন' }));
    const items = within(rowOf('রহিমা খাতুন')).getByRole('group', {
      name: /যা পেয়েছেন, তাতে টিক দিন/,
    });
    expect(within(items).getByRole('checkbox', { name: 'কম্বল' })).toBeInTheDocument();
    expect(within(items).getByRole('checkbox', { name: 'সোয়েটার' })).toBeInTheDocument();
  });

  it('asks a reason and a photo of a damaged row', async () => {
    await seedPhone(set());
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /রহিমা খাতুন/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'নষ্ট বা হারানো' }));
    const row = rowOf('রহিমা খাতুন');
    expect(within(row).getByLabelText(/কারণ/)).toBeRequired();
    expect(within(row).getByRole('button', { name: 'ছবি তুলুন' })).toBeInTheDocument();
  });

  it('offers damaged goods once on an application', async () => {
    const waiting = set().waiting.map((w) =>
      w.applicationId === RAHIMA ? { ...w, outcome: 'damaged' as const } : w,
    );
    await seedPhone(set({ waiting }));
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    expect(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'আসেননি' })).toBeEnabled();
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /আরও কাজ/ }));
    expect(await screen.findByRole('menuitem', { name: 'মাল কম পড়েছে' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'নষ্ট বা হারানো' })).toBeNull();
  });

  it("asks the day's group photo on a gathered distribution before the save", async () => {
    await seedPhone(set({ photoRule: 'group' }));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন');
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('checkbox', { name: 'রহিমা খাতুন' }));
    await user.click(within(rowOf('করিম মিয়া')).getByRole('checkbox', { name: 'করিম মিয়া' }));
    await user.click(screen.getByRole('button', { name: 'বাছাই করা সবাই পেয়েছেন' }));
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(
      await screen.findByText('আজকের দলীয় ছবি তুলুন, তারপর সংরক্ষণ করুন।'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'দলীয় ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'আজকের দলীয় ছবি' })).getByRole('button', {
        name: 'shutter',
      }),
    );
    expect(await screen.findByText('দলীয় ছবিটি এই সংরক্ষণের সঙ্গে যাবে')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(2);
    // one group photo for the day, carried by one row
    expect(await offlineDb().photos.count()).toBe(1);
    expect(await screen.findByText('আজকের দলীয় ছবি তোলা হয়েছে')).toBeInTheDocument();
  });

  it('says the phone holds no data set for the project', async () => {
    await seedPhone(set({ projectId: '01900000-0000-7000-8000-0000000000df' }));
    openToday();
    expect(
      await screen.findByText('এই প্রকল্পের বিতরণের তথ্য ফোনে নেই। নেট পেলে একবার সিঙ্ক করুন।'),
    ).toBeInTheDocument();
  });
});

/** A tree planting session: a private garden with 15 saplings left, an institution with 30. */
const saplings = (): DistributionSet =>
  set({
    countsUnits: true,
    packageItems: [],
    waiting: [
      {
        ...set().waiting[0]!,
        kindCode: 'personal_garden',
        approvedUnits: 40,
        givenUnits: 25,
      },
      {
        ...set().waiting[1]!,
        kindCode: 'educational_institution',
        approvedUnits: 30,
        givenUnits: 0,
      },
    ],
  });

describe("today's saplings on tree planting", () => {
  it('starts a row at the saplings left, says how many wait, and refuses more than are left', async () => {
    await seedPhone(saplings());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    const { container } = openToday();
    await screen.findByText('রহিমা খাতুন', {}, { timeout: 5000 });
    const list = screen.getByRole('list', { name: 'চারার অপেক্ষায়' });
    expect(within(list).getByText('WC-2026-00001 · চরপাড়া · 15টি চারা বাকি')).toBeInTheDocument();

    // a private garden's photo is the garden with its placard
    await user.click(
      within(rowOf('রহিমা খাতুন')).getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }),
    );
    await user.click(
      within(
        screen.getByRole('dialog', { name: 'প্ল্যাকার্ডসহ বাগানের ছবি: রহিমা খাতুন' }),
      ).getByRole('button', { name: 'shutter' }),
    );
    const field = within(rowOf('রহিমা খাতুন')).getByRole('textbox', {
      name: /কতটি চারা দেওয়া হলো/,
    });
    expect(field).toHaveValue('15');
    expect(within(rowOf('রহিমা খাতুন')).getByText('বাকি আছে 15টি চারা।')).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '16');
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(
      await within(rowOf('রহিমা খাতুন')).findByText('বাকি আছে 15টি চারা, এর বেশি দেওয়া যায় না।'),
    ).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);

    await user.clear(field);
    await user.type(field, '10');
    expect(
      within(rowOf('রহিমা খাতুন')).getByText('5টি চারা পরে দেওয়ার জন্য বাকি থাকবে।'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    const [row] = await offlineDb().outbox.toArray();
    expect((await readSecret(row!)).payload).toMatchObject({ outcome: 'distributed', units: 10 });
    expect((await readSecret(row!)).payload).not.toHaveProperty('items');
    // the garden still waits for the rest, with the five left
    expect(
      await within(screen.getByRole('list', { name: 'চারার অপেক্ষায়' })).findByText(
        'WC-2026-00001 · চরপাড়া · 5টি চারা বাকি',
      ),
    ).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("asks an institution's group photo, and the number of a damage", async () => {
    await seedPhone(saplings());
    const user = userEvent.setup();
    openToday();
    await screen.findByText('করিম মিয়া', {}, { timeout: 5000 });
    await user.click(
      within(rowOf('করিম মিয়া')).getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' }),
    );
    expect(screen.getByRole('dialog', { name: 'গ্রুপ ছবি: করিম মিয়া' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'close' }));
    expect(
      within(rowOf('করিম মিয়া')).getByRole('button', { name: 'গ্রুপ ছবি তুলুন' }),
    ).toBeInTheDocument();

    // no package items on saplings: a part given is a smaller number, not a partial package
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /রহিমা খাতুন/ }));
    expect(screen.queryByRole('menuitem', { name: 'আংশিক পেয়েছেন' })).toBeNull();
    await user.click(await screen.findByRole('menuitem', { name: 'নষ্ট বা হারানো' }));
    const damaged = within(rowOf('রহিমা খাতুন')).getByRole('textbox', {
      name: /কতটি চারা নষ্ট হলো/,
    });
    expect(damaged).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    expect(
      await within(rowOf('রহিমা খাতুন')).findByText('চারার সংখ্যা লিখুন।'),
    ).toBeInTheDocument();
  });

  it('records saplings lost after a part was given, and nothing else but the rest', async () => {
    const partlyGiven = saplings();
    partlyGiven.waiting[0] = { ...partlyGiven.waiting[0]!, outcome: 'partial' };
    await seedPhone(partlyGiven);
    const user = userEvent.setup();
    openToday();
    await screen.findByText('রহিমা খাতুন', {}, { timeout: 5000 });
    await user.click(within(rowOf('রহিমা খাতুন')).getByRole('button', { name: /রহিমা খাতুন/ }));
    expect(await screen.findByRole('menuitem', { name: 'নষ্ট বা হারানো' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'মাল কম পড়েছে' })).toBeNull();
  });

  it('names saplings on the receive page', async () => {
    await seedPhone(saplings());
    server.use(
      http.get(`*/api/v1/me/projects/${PROJECT}/dispatches`, () =>
        HttpResponse.json({ data: [], meta: {} }),
      ),
      http.get(`*/api/v1/me/projects/${PROJECT}/stock`, () =>
        HttpResponse.json({ data: stock, meta: {} }),
      ),
    );
    openReceive();
    expect(
      await screen.findByText(
        'এই প্রকল্পে আপনাকে এখনো কোনো চারা পাঠানো হয়নি।',
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('অবশিষ্ট চারা')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'চারা রিসিভ' })).toBeVisible();
  });
});

const dispatch = {
  id: DISPATCH,
  projectId: PROJECT,
  volunteerId: ME.id,
  volunteerName: 'নমুনা স্বেচ্ছাসেবক',
  quantity: 50,
  dispatchedOn: '2026-11-28',
  courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'কুড়িগ্রাম সদর' },
  note: null,
  recordedAt: '2026-11-28T08:00:00.000Z',
  receipt: null,
};
const stock = {
  volunteerId: ME.id,
  volunteerName: 'নমুনা স্বেচ্ছাসেবক',
  sent: 50,
  received: 48,
  distributed: 40,
  remaining: 8,
  damaged: 0,
  shortage: 0,
  difference: 0,
  balanced: false,
  remainder: null,
};

const openReceive = () =>
  renderInShell(
    [{ path: 'my-projects/:projectId/receive', element: <ReceivePage /> }],
    `/my-projects/${PROJECT}/receive`,
  );

/** The project as the volunteer's own read gives it, with its state. */
const projectIs = (status: string) =>
  server.use(
    http.get(`*/api/v1/me/projects/${PROJECT}`, () =>
      HttpResponse.json({ data: { projectId: PROJECT, status }, meta: {} }),
    ),
  );

describe('the packages received', () => {
  beforeEach(() => projectIs('active'));

  it("shows a closed project's packages to read, with no receipt and no remaining figure to write", async () => {
    projectIs('closed');
    server.use(
      http.get(`*/api/v1/me/projects/${PROJECT}/dispatches`, () =>
        HttpResponse.json({ data: [dispatch], meta: {} }),
      ),
      http.get(`*/api/v1/me/projects/${PROJECT}/stock`, () =>
        HttpResponse.json({ data: stock, meta: {} }),
      ),
    );
    openReceive();
    expect(await screen.findByRole('heading', { name: 'প্যাকেট এসেছে' })).toBeInTheDocument();
    expect(
      await screen.findByText('প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'রিসিভ নিশ্চিত করুন' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'অবশিষ্ট জমা দিন' })).toBeNull();
  });

  it('opens with the dispatches received of those sent, and the receipt as its main action', async () => {
    server.use(
      http.get(`*/api/v1/me/projects/${PROJECT}/dispatches`, () =>
        HttpResponse.json({
          data: [
            dispatch,
            {
              ...dispatch,
              id: '01900000-0000-7000-8000-0000000000d9',
              receipt: {
                receivedQuantity: 50,
                receivedOn: '2026-11-29',
                plannedOn: '2026-11-30',
                shortfallReason: null,
                receivedAt: '2026-11-29T10:00:00.000Z',
              },
            },
          ],
          meta: {},
        }),
      ),
      http.get(`*/api/v1/me/projects/${PROJECT}/stock`, () =>
        HttpResponse.json({ data: stock, meta: {} }),
      ),
    );
    openReceive();
    expect(await screen.findByRole('heading', { name: 'প্যাকেট এসেছে' })).toBeInTheDocument();
    const head = screen.getByRole('region', { name: 'প্যাকেট রিসিভ' });
    expect(within(head).getByRole('heading', { level: 1, name: 'প্যাকেট রিসিভ' })).toBeVisible();
    expect(within(head).getByRole('link', { name: 'আমার প্রকল্পে ফিরে যান' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}`,
    );
    expect(
      await within(head).findByRole('progressbar', {
        name: '2 বার প্যাকেট পাঠানো হয়েছে, 1 বার রিসিভ হয়েছে',
      }),
    ).toHaveTextContent('1/2');
    expect(await screen.findByRole('button', { name: 'রিসিভ নিশ্চিত করুন' })).toHaveStyle({
      minHeight: '52px',
    });
  });

  it('confirms a dispatch with fewer packages and the reason', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.get(`*/api/v1/me/projects/${PROJECT}/dispatches`, () =>
        HttpResponse.json({ data: [dispatch], meta: {} }),
      ),
      http.get(`*/api/v1/me/projects/${PROJECT}/stock`, () =>
        HttpResponse.json({ data: stock, meta: {} }),
      ),
      http.post(`*/api/v1/dispatches/${DISPATCH}/receive`, async ({ request }) => {
        const body = (await request.json()) as {
          receivedQuantity: number;
          receivedOn: string;
          plannedOn: string;
          shortfallReason?: string;
        };
        bodies.push({ ...body, key: request.headers.get('Idempotency-Key') !== null });
        return HttpResponse.json({
          data: {
            ...dispatch,
            receipt: {
              receivedQuantity: body.receivedQuantity,
              receivedOn: body.receivedOn,
              plannedOn: body.plannedOn,
              shortfallReason: body.shortfallReason ?? null,
              receivedAt: '2026-12-01T10:00:00.000Z',
            },
          },
          meta: {},
        });
      }),
    );
    const user = userEvent.setup();
    const { container } = openReceive();
    expect(await screen.findByRole('heading', { name: 'প্যাকেট এসেছে' })).toBeInTheDocument();
    await expectNoAxeViolations(container);
    const count = screen.getByLabelText(/কয়টি প্যাকেট পেয়েছেন/);
    await user.clear(count);
    await user.type(count, '48');
    await user.type(await screen.findByLabelText(/কম পাওয়ার কারণ/), 'পথে দুটো ভিজে নষ্ট');
    await user.click(screen.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }));
    expect(await screen.findByText('রিসিভ নিশ্চিত হয়েছে।')).toBeInTheDocument();
    expect(bodies).toEqual([
      expect.objectContaining({
        receivedQuantity: 48,
        shortfallReason: 'পথে দুটো ভিজে নষ্ট',
        key: true,
      }),
    ]);
    expect(screen.getAllByText('রিসিভ হয়েছে').length).toBeGreaterThan(0);
  });

  it('writes the packages left at the end', async () => {
    const puts: unknown[] = [];
    server.use(
      http.get(`*/api/v1/me/projects/${PROJECT}/dispatches`, () =>
        HttpResponse.json({ data: [], meta: {} }),
      ),
      http.get(`*/api/v1/me/projects/${PROJECT}/stock`, () =>
        HttpResponse.json({ data: stock, meta: {} }),
      ),
      http.put(`*/api/v1/me/projects/${PROJECT}/remaining`, async ({ request }) => {
        const body = (await request.json()) as { quantity: number; note?: string };
        puts.push(body);
        return HttpResponse.json(
          {
            data: {
              ...stock,
              remainder: {
                quantity: body.quantity,
                note: body.note ?? null,
                reportedAt: '2026-12-01T10:00:00.000Z',
                verifiedAt: null,
                verifiedByName: null,
                version: '1',
              },
            },
            meta: {},
          },
          { headers: { ETag: '"1"' } },
        );
      }),
    );
    const user = userEvent.setup();
    openReceive();
    expect(
      await screen.findByText('এই প্রকল্পে আপনাকে এখনো কোনো প্যাকেট পাঠানো হয়নি।'),
    ).toBeInTheDocument();
    await user.type(await screen.findByRole('textbox', { name: /^অবশিষ্ট প্যাকেট/ }), '8');
    await user.type(screen.getByLabelText(/সেগুলো কী করেছেন/), 'অফিসে ফেরত দিয়েছি');
    await user.click(screen.getByRole('button', { name: 'অবশিষ্ট জমা দিন' }));
    expect(await screen.findByText('অবশিষ্টের হিসাব জমা হয়েছে।')).toBeInTheDocument();
    expect(puts).toEqual([{ quantity: 8, note: 'অফিসে ফেরত দিয়েছি' }]);
    expect(screen.getByText('অফিসের যাচাইয়ের অপেক্ষায়')).toBeInTheDocument();
  });
});
