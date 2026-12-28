import type { Me } from '@css/shared/auth';
import type * as Ui from '@/ui';
import type { CameraCaptureProps } from '@/ui';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import type { SnapshotView } from '../../api/schemas';
import { offlineDb } from '../../offline/db';
import { afterSignIn } from '../../offline/keys';
import { applySnapshot } from '../../offline/snapshot';
import { AnimalPhotosPage } from './AnimalPhotos';
import { MyAnimalsPage } from './MyAnimalsPage';

// The Qurbani volunteer's animals on the phone: the animals given to them, and the three photos of
// one taken with the in-app camera, kept without network. Test data only.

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
                capturedAt: '2026-12-28T04:00:00.000Z',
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
vi.mock('../distribution/row-photo', () => ({
  fromCamera: async () => ({
    blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
    facts: {
      name: 'shot.jpg',
      mime: 'image/jpeg',
      source: 'camera',
      capturedAt: '2026-12-28T04:00:00.000Z',
    },
  }),
  fromGallery: async () => {
    throw new Error('not in these tests');
  },
}));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const PROJECT = '01900000-0000-7000-8000-0000000000e1';
const COW = '01900000-0000-7000-8000-0000000000e2';
const GOAT = '01900000-0000-7000-8000-0000000000e3';
const T0 = new Date('2026-12-28T10:00:00Z');
const place = (id: string, nameBn: string, nameEn: string) => ({ id, nameBn, nameEn });
const SPOT = {
  district: place('01900000-0000-7000-8000-0000000000f1', 'ঢাকা', 'Dhaka'),
  upazila: place('01900000-0000-7000-8000-0000000000f2', 'সাভার', 'Savar'),
  union: place('01900000-0000-7000-8000-0000000000f3', 'আশুলিয়া', 'Ashulia'),
};

const cow = (over: Record<string, unknown> = {}) => ({
  animalId: COW,
  type: 'cow',
  number: 1,
  totalShares: 7,
  taken: 6,
  spot: SPOT,
  photos: [],
  missingPhotos: ['animal', 'meat', 'packet'],
  photosSent: false,
  ...over,
});
const goat = (over: Record<string, unknown> = {}) => ({
  animalId: GOAT,
  type: 'goat',
  number: 2,
  totalShares: 1,
  taken: 1,
  spot: SPOT,
  photos: ['animal', 'meat', 'packet'],
  missingPhotos: [],
  photosSent: false,
  ...over,
});

async function seedPhone(animals: unknown[] = [cow(), goat()]) {
  const view = {
    ...EMPTY_SNAPSHOT,
    animals: [{ projectId: PROJECT, animals }],
  } as unknown as SnapshotView;
  server.use(http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })));
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
  await applySnapshot(view, T0);
}

const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

const openList = () =>
  renderInShell(
    [{ path: 'my-projects/:projectId/animals', element: <MyAnimalsPage /> }],
    `/my-projects/${PROJECT}/animals`,
  );
const openAnimal = (id: string) =>
  renderInShell(
    [{ path: 'my-projects/:projectId/animals/:animalId', element: <AnimalPhotosPage /> }],
    `/my-projects/${PROJECT}/animals/${id}`,
  );

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Qurbani animals on the phone', () => {
  it('lists the animals given to the volunteer with their shares, place and photos left', async () => {
    await seedPhone();
    offline();
    const { container } = openList();
    expect(await screen.findByRole('heading', { level: 1, name: 'আমার পশু' })).toBeVisible();
    await screen.findByText('গরু-1', {}, { timeout: 5000 });
    expect(screen.getByText('ছাগল-2')).toBeInTheDocument();
    expect(screen.getByText('7টি ভাগের 6টি নেওয়া হয়েছে')).toBeInTheDocument();
    expect(screen.getAllByText('কোরবানির জায়গা: আশুলিয়া, সাভার, ঢাকা')).toHaveLength(2);
    expect(screen.getByText('3টি ছবি বাকি')).toBeInTheDocument();
    expect(screen.getByText('3টি ছবি পাঠানো হয়েছে')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ছবি তুলুন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/animals/${COW}`,
    );
    expect(screen.getByRole('link', { name: 'দেখুন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/animals/${GOAT}`,
    );
    await expectNoAxeViolations(container);
  });

  it('keeps a photo taken without network on the phone, for the animal itself', async () => {
    await seedPhone();
    offline();
    const user = userEvent.setup();
    const { container } = openAnimal(COW);
    await screen.findByRole('heading', { level: 2, name: 'গরু-1' }, { timeout: 5000 });
    expect(screen.getByText(/নেটওয়ার্ক নেই/)).toBeInTheDocument();
    expect(screen.getAllByText('তোলা বাকি')).toHaveLength(3);

    const meat = screen.getByRole('heading', { level: 3, name: 'মাংসের ছবি' }).closest('section')!;
    await user.click(within(meat as HTMLElement).getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'গরু-1: মাংসের ছবি' })).getByRole('button'),
    );
    expect(await screen.findByText('ফোনে আছে, নেট এলে যাবে')).toBeInTheDocument();
    expect(screen.getAllByText('তোলা বাকি')).toHaveLength(2);
    // taken again, only the newest waits
    await user.click(within(meat as HTMLElement).getByRole('button', { name: 'আবার তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'গরু-1: মাংসের ছবি' })).getByRole('button'),
    );
    // the camera's button waits while the new photo is kept and the older one goes
    await within(meat as HTMLElement).findByRole('button', { name: 'আবার তুলুন' });
    await vi.waitFor(async () => expect(await offlineDb().photos.count()).toBe(1));
    const photos = await offlineDb().photos.toArray();
    expect(photos.map((p) => [p.clientUuid, p.slot, p.kind, p.entityType, p.state])).toEqual([
      [COW, 'meat', 'animal_photo', 'animal', 'pending'],
    ]);
    // a photo of an animal goes straight to it: no record waits before it
    expect(await offlineDb().outbox.count()).toBe(0);
    await expectNoAxeViolations(container);
  });

  it('shows the photos the server holds as sent, and takes none once they went to the donors', async () => {
    await seedPhone([goat({ photosSent: true })]);
    offline();
    openAnimal(GOAT);
    await screen.findByRole('heading', { level: 2, name: 'ছাগল-2' }, { timeout: 5000 });
    expect(screen.getAllByText('পাঠানো হয়েছে')).toHaveLength(3);
    expect(screen.getByText('3টি ছবি পাঠানো হয়েছে')).toBeInTheDocument();
    expect(screen.getByText(/ছবিগুলো দাতাদের কাছে চলে গেছে/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /তুলুন/ })).not.toBeInTheDocument();
  });

  it('says so when the animal is no longer the volunteer’s', async () => {
    await seedPhone([goat()]);
    offline();
    openAnimal(COW);
    expect(
      await screen.findByText('এই পশুটি এখন আর আপনার তালিকায় নেই।', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  });
});
