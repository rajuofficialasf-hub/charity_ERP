import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { componentsOf } from '../../../../test/msw/handlers';
import { server } from '../../../../test/msw/server';
import { fakeUploadServer } from '../../../../test/upload-server';
import { resetClientForTests } from '../../../api/client';
import { tabsFor } from '../frame/tabs';
import { AnimalsPage } from './AnimalsPage';

vi.mock('../../../lib/compress', () => ({ compressImage: vi.fn(async (file: File) => file) }));
vi.mock('../../../lib/photo-meta', () => ({ readPhotoMeta: vi.fn(async () => ({})) }));

// The animal tab of a Qurbani session: the animals with their volunteer and spot, the ticked
// animals' donors told in one press (the advance notice, then the photo email with the photos the
// office saw), an animal opened with its photos, one replaced from a file, and an allocation
// cancelled with a reason. Made-up donors and volunteers only.
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const EXECUTIVE: Me = { ...ME, roles: ['project_executive'] };
const ID = '01900000-0000-7000-8000-0000000000d1';
const id = (n: number) => `01900000-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`;
const place = (n: number, name: string) => ({ id: id(80 + n), nameBn: name, nameEn: name });
const SPOT = {
  district: place(1, 'ঢাকা'),
  upazila: place(2, 'সাভার'),
  union: place(3, 'আশুলিয়া'),
};
const VOLUNTEER = { id: id(70), name: 'হাসান আলী', mobile: '01711000070' };

const animal = (n: number, over: object = {}) => ({
  id: id(n),
  projectId: ID,
  type: 'cow',
  number: n,
  totalShares: 7,
  taken: 7,
  free: 0,
  full: true,
  state: 'animal_allocated',
  volunteer: VOLUNTEER,
  spot: SPOT,
  shares: [
    { donorId: id(40 + n), name: `ডোনার ${n}`, shares: 4 },
    { donorId: id(50 + n), name: `ডোনার ${n}খ`, shares: 3 },
  ],
  photos: [],
  messages: [],
  ...over,
});
const PHOTOS = (n: number) =>
  (['animal', 'meat', 'packet'] as const).map((kind, i) => ({ kind, fileId: id(n * 3 + i) }));
const ANIMALS = [
  animal(1),
  animal(2, {
    taken: 4,
    free: 3,
    full: false,
    shares: [{ donorId: id(42), name: 'ডোনার 2', shares: 4 }],
  }),
  animal(3, { state: 'imported', volunteer: null, spot: null }),
  animal(4, {
    state: 'notified',
    photos: PHOTOS(4),
    messages: [{ kind: 'pre_notification', status: 'sent', count: 2 }],
  }),
];

let listed: Record<string, string>[];
let sent: { key: string | null; body: unknown }[];
let deallocated: { id: string; body: unknown }[];

beforeEach(() => {
  resetClientForTests();
  listed = [];
  sent = [];
  deallocated = [];
  server.use(
    http.get(`*/api/v1/projects/${ID}/animals`, ({ request }) => {
      listed.push(Object.fromEntries(new URL(request.url).searchParams));
      return HttpResponse.json({
        data: ANIMALS,
        meta: { nextCursor: null, prevCursor: null, total: ANIMALS.length },
      });
    }),
    http.post(`*/api/v1/projects/${ID}/donor-messages`, async ({ request }) => {
      sent.push({ key: request.headers.get('idempotency-key'), body: await request.json() });
      return HttpResponse.json({ data: { animals: 2, queued: 5, noAddress: 1 }, meta: {} });
    }),
    http.post('*/api/v1/animals/:animalId/deallocate', async ({ request, params }) => {
      deallocated.push({ id: String(params.animalId), body: await request.json() });
      const found = ANIMALS.find((a) => a.id === params.animalId)!;
      return HttpResponse.json({
        data: { ...found, volunteer: null, spot: null, state: 'imported' },
        meta: {},
      });
    }),
    http.get('*/api/v1/animals/:animalId/photos', ({ params }) =>
      HttpResponse.json({
        data: {
          animalId: params.animalId,
          photos: [
            {
              kind: 'animal',
              fileId: id(12),
              mime: 'image/jpeg',
              source: 'camera',
              capturedAt: '2026-06-17T05:00:00.000Z',
              uploadedAt: '2026-06-17T05:01:00.000Z',
              uploadedByName: 'হাসান আলী',
              // a copy that runs without a scanner skips the scan
              virusScan: 'skipped',
              flags: [],
            },
          ],
          missing: ['meat', 'packet'],
          sent: false,
        },
        meta: {},
      }),
    ),
  );
});

const open = async (me: Me = RPM, search = '') => {
  refreshAs(me);
  const view = renderApp(<AnimalsPage />, 'bn', {
    path: '/admin/projects/:projectId/animals',
    initialPath: `/admin/projects/${ID}/animals${search}`,
  });
  await screen.findByRole('row', { name: /গরু-1/ });
  return view;
};
const tick = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  user.click(within(screen.getByRole('row', { name })).getByRole('checkbox'));

describe('the tabs of a Qurbani session', () => {
  it('has the animal tab on a Qurbani session only', () => {
    const keys = (workflowKey: 'qurbani' | 'distribution') =>
      tabsFor(EXECUTIVE, { workflowKey, components: componentsOf(workflowKey) }).map(
        (tab) => tab.key,
      );
    expect(keys('qurbani')).toContain('animals');
    expect(keys('distribution')).not.toContain('animals');
  });
});

describe('AnimalsPage', () => {
  it('lists each animal with its shares, volunteer, spot and step', async () => {
    const { container } = await open();
    const cow2 = screen.getByRole('row', { name: /গরু-2/ });
    expect(within(cow2).getByText('4/7 ভাগ')).toBeInTheDocument();
    expect(within(cow2).getByText('3টি ভাগ খালি')).toBeInTheDocument();
    expect(within(cow2).getByText('হাসান আলী')).toBeInTheDocument();
    expect(within(cow2).getByText('01711000070')).toBeInTheDocument();
    expect(within(cow2).getByText('আশুলিয়া, সাভার, ঢাকা')).toBeInTheDocument();
    const cow3 = screen.getByRole('row', { name: /গরু-3/ });
    expect(within(cow3).getByText('কাউকে দেওয়া হয়নি')).toBeInTheDocument();
    expect(within(cow3).getByText('বরাদ্দ বাকি')).toBeInTheDocument();
    const cow4 = screen.getByRole('row', { name: /গরু-4/ });
    expect(within(cow4).getByText('আগাম বার্তা: পাঠানো হয়েছে (2)')).toBeInTheDocument();
    expect(within(cow4).getByText('ছবি 3/3')).toBeInTheDocument();
    await expectNoAxeViolations(container);
    // the accessibility sweep of a whole table runs past the default time in a full run
  }, 15_000);

  it('keeps the filters in the address and asks the spot by its deepest level', async () => {
    await open(RPM, `?type=cow&full=no&divisionId=${id(80)}&districtId=${id(81)}`);
    await waitFor(() =>
      expect(listed.at(-1)).toMatchObject({ type: 'cow', full: 'no', spotId: id(81) }),
    );
    expect(listed.at(-1)).not.toHaveProperty('districtId');
  });

  it('sends the advance notice for the animals given, naming the ones left out and the free shares', async () => {
    const user = userEvent.setup();
    await open();
    await tick(user, /গরু-1/);
    await tick(user, /গরু-2/);
    await tick(user, /গরু-3/);
    await user.click(screen.getByRole('button', { name: 'আগাম বার্তা পাঠান' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'আগাম বার্তা পাঠান' }));
    expect(dialog.getByText('2টি পশুর 3জন ডোনার বার্তা পাবেন।')).toBeInTheDocument();
    expect(
      dialog.getByText('এই গরুগুলোর সব ভাগ পূর্ণ হয়নি: গরু-2 (3টি ভাগ খালি)।'),
    ).toBeInTheDocument();
    expect(dialog.getByText(/1টি পশু বাদ যাবে.*গরু-3/)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: '2টি পশুর ডোনারদের পাঠান' }));
    expect(
      await screen.findByText(
        '2টি পশুর ডোনারদের 5টি বার্তা পাঠানো হচ্ছে। 1জন ডোনারের ইমেইল বা মোবাইল নম্বর নেই, তাই তাঁদের বার্তা যায়নি।',
      ),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({ kind: 'pre_notification', animalIds: [id(1), id(2)] });
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows no spot as chosen while only a division is picked, which narrows nothing', async () => {
    await open(RPM, `?divisionId=${id(80)}`);
    await waitFor(() => expect(listed.at(-1)).not.toHaveProperty('spotId'));
    expect(screen.queryByText('কোরবানির জায়গা বাছাই করা')).not.toBeInTheDocument();
  });

  it('reads the ticked animals again after a refused photo email, so the next press sends the photos there now', async () => {
    const replaced = PHOTOS(9);
    let refuse = true;
    server.use(
      http.post(`*/api/v1/projects/${ID}/donor-messages`, async ({ request }) => {
        sent.push({ key: request.headers.get('idempotency-key'), body: await request.json() });
        if (!refuse)
          return HttpResponse.json({ data: { animals: 1, queued: 2, noAddress: 0 }, meta: {} });
        refuse = false;
        return HttpResponse.json(
          {
            error: {
              code: 'qurbani.photos_changed',
              messageKey: 'errors.qurbani.photos_changed',
              message: 'ছবি বদলেছে। আবার দেখে পাঠান।',
              requestId: 'req_x',
            },
          },
          { status: 409 },
        );
      }),
      // once the press is refused, every read finds the photo the office replaced
      http.get(`*/api/v1/projects/${ID}/animals`, () => {
        const data = refuse
          ? ANIMALS
          : ANIMALS.map((x) => (x.id === id(4) ? { ...x, photos: replaced } : x));
        return HttpResponse.json({
          data,
          meta: { nextCursor: null, prevCursor: null, total: data.length },
        });
      }),
      http.get('*/api/v1/animals/:animalId', ({ params }) =>
        HttpResponse.json({
          data: { ...ANIMALS.find((a) => a.id === params.animalId)!, photos: replaced },
          meta: {},
        }),
      ),
    );
    const user = userEvent.setup();
    await open();
    await tick(user, /গরু-4/);
    await user.click(screen.getByRole('button', { name: 'ছবি পাঠান' }));
    let dialog = within(await screen.findByRole('dialog', { name: 'ছবি পাঠান' }));
    await user.click(dialog.getByRole('button', { name: '1টি পশুর ডোনারদের পাঠান' }));
    expect(await dialog.findByText('ছবি বদলেছে। আবার দেখে পাঠান।')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'বাতিল' }));
    await user.click(screen.getByRole('button', { name: 'ছবি পাঠান' }));
    dialog = within(await screen.findByRole('dialog', { name: 'ছবি পাঠান' }));
    await user.click(dialog.getByRole('button', { name: '1টি পশুর ডোনারদের পাঠান' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toMatchObject({ fileIds: replaced.map((p) => p.fileId) });
  });

  it('sends the photo email with the photos the office saw', async () => {
    const user = userEvent.setup();
    await open();
    await tick(user, /গরু-4/);
    await user.click(screen.getByRole('button', { name: 'ছবি পাঠান' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'ছবি পাঠান' }));
    expect(dialog.getAllByRole('button', { name: /গরু-4/ })).toHaveLength(3);
    await user.click(dialog.getByRole('button', { name: '1টি পশুর ডোনারদের পাঠান' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      kind: 'animal_photos',
      animalIds: [id(4)],
      fileIds: PHOTOS(4).map((p) => p.fileId),
    });
  });

  it('opens an animal with its donors and photos and replaces a photo from a file', async () => {
    const uploads = fakeUploadServer();
    uploads.virusScan = 'skipped';
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const user = userEvent.setup();
    await open(EXECUTIVE);
    // a Project Executive gives animals and replaces photos but does not tell the donors
    expect(screen.queryByRole('button', { name: 'আগাম বার্তা পাঠান' })).not.toBeInTheDocument();
    const cow1 = screen.getByRole('row', { name: /গরু-1/ });
    await user.click(within(cow1).getByRole('button', { name: 'দেখুন' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'গরু-1' }));
    expect(dialog.getByText('ডোনার 1: 4 ভাগ')).toBeInTheDocument();
    expect(await dialog.findByText('2টি ছবি এখনো আসেনি: মাংস, প্যাকেট।')).toBeInTheDocument();
    expect(dialog.getByText(/অ্যাপের ক্যামেরা/)).toBeInTheDocument();
    // a skipped scan waits for nothing
    expect(dialog.queryByText('স্ক্যানের অপেক্ষায়')).toBeNull();
    // a Project Executive does not cancel an allocation
    expect(dialog.queryByRole('button', { name: 'বরাদ্দ বাতিল করুন' })).not.toBeInTheDocument();
    await user.click(dialog.getAllByRole('button', { name: 'ছবি বদলান' })[0]!);
    await user.upload(
      dialog.getByLabelText('গ্যালারি থেকে নিন'),
      new File([new Uint8Array(64)], 'cow.jpg', { type: 'image/jpeg' }),
    );
    await waitFor(() =>
      expect(uploads.creates[0]).toMatchObject({
        kind: 'animal_photo',
        entityType: 'animal',
        entityId: id(1),
        slot: 'animal',
        source: 'gallery',
      }),
    );
  });

  it('cancels an allocation with a reason', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(
      within(screen.getByRole('row', { name: /গরু-1/ })).getByRole('button', { name: 'দেখুন' }),
    );
    const detail = within(await screen.findByRole('dialog', { name: 'গরু-1' }));
    await user.click(detail.getByRole('button', { name: 'বরাদ্দ বাতিল করুন' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'গরু-1: বরাদ্দ বাতিল' }));
    await user.type(dialog.getByRole('textbox'), 'স্বেচ্ছাসেবক অসুস্থ');
    await user.click(dialog.getByRole('button', { name: 'বরাদ্দ বাতিল করুন' }));
    expect(await screen.findByText('গরু-1-এর বরাদ্দ বাতিল হয়েছে।')).toBeInTheDocument();
    expect(deallocated).toEqual([{ id: id(1), body: { reason: 'স্বেচ্ছাসেবক অসুস্থ' } }]);
  });
});
