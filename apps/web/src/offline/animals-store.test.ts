import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnimalOnPhone } from '../api/schemas/sync';
import { slotsOf } from './animals-store';
import { closeOfflineDb, OFFLINE_DB_NAME, offlineDb } from './db';
import { afterSignIn, forgetKeys } from './keys';
import { add, ANIMAL_PHOTO_PLACE, uploadDue } from './photo-queue';
import { META } from './snapshot';

// The photos of a Qurbani animal on the phone: one photo per slot stands, the newest, and a photo
// the server dropped since it went up is to take again. Test data only.

const USER = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const SESSION = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4b01';
const COW = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4e11';
const facts = { name: 'cow.jpg', mime: 'image/jpeg', source: 'camera' as const };
const T0 = new Date('2026-12-28T08:00:00Z');

const cow = (photos: AnimalOnPhone['photos'] = []): AnimalOnPhone => ({
  animalId: COW,
  type: 'cow',
  number: 1,
  totalShares: 7,
  taken: 7,
  spot: null,
  photos,
  missingPhotos: (['animal', 'meat', 'packet'] as const).filter((k) => !photos.includes(k)),
  photosSent: false,
});

const photo = async (slot: string, createdAt: Date) => {
  const id = await add({
    clientUuid: COW,
    slot,
    blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
    facts,
    place: ANIMAL_PHOTO_PLACE,
  });
  await offlineDb().photos.update(id, { createdAt });
  return id;
};

beforeEach(async () => {
  await afterSignIn({ sessionId: SESSION, userId: USER, deviceKey: 'k'.repeat(43) });
});
afterEach(async () => {
  forgetKeys();
  closeOfflineDb();
  await Dexie.delete(OFFLINE_DB_NAME);
  vi.restoreAllMocks();
});

describe('the photos of an animal on the phone', () => {
  it('never sends an older photo of a slot taken again, so it cannot replace the newer one', async () => {
    const older = await photo('meat', T0);
    const newer = await photo('meat', new Date(T0.getTime() + 60_000));
    // the newer one already went up while the older one waited for its next try
    await offlineDb().photos.update(newer, { state: 'uploaded', fileId: COW });
    const sent = vi.fn();
    const { http, HttpResponse } = await import('msw');
    const { server } = await import('../../test/msw/server');
    server.use(
      http.post('*/api/v1/upload-sessions', () => {
        sent();
        return HttpResponse.error();
      }),
    );
    expect(await uploadDue(() => new Date(T0.getTime() + 120_000))).toBe(0);
    expect(sent).not.toHaveBeenCalled();
    expect(await offlineDb().photos.get(older)).toBeUndefined();
    expect((await offlineDb().photos.get(newer))?.state).toBe('uploaded');
  });

  it('takes a photo the server no longer holds after a later pull as missing again', async () => {
    const id = await photo('animal', T0);
    await offlineDb().photos.update(id, {
      state: 'uploaded',
      uploadedAt: new Date(T0.getTime() + 1_000),
    });
    const state = async (animal: AnimalOnPhone) =>
      (await slotsOf([animal])).get(COW)!.find((s) => s.kind === 'animal')!.state;
    // no pull since it went up: it stands as sent
    await offlineDb().meta.put({ key: META.pulledAt, value: T0.toISOString() });
    expect(await state(cow())).toBe('sent');
    // a pull after it that still names it
    await offlineDb().meta.put({
      key: META.pulledAt,
      value: new Date(T0.getTime() + 5_000).toISOString(),
    });
    expect(await state(cow(['animal']))).toBe('sent');
    // a pull after it that no longer names it: the allocation was cancelled meanwhile
    expect(await state(cow())).toBe('missing');
  });
});
