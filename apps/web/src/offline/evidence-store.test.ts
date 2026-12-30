import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, TEST_SESSION_ID } from '../../test/auth';
import { resetClientForTests } from '../api/client';
import { overview } from './applications-store';
import { closeOfflineDb, OFFLINE_DB_NAME, offlineDb } from './db';
import { queuedEvidence, queuePlacard, queueVoucher, retakeEvidencePhoto } from './evidence-store';
import { afterSignIn, forgetKeys } from './keys';
import type * as Engine from './sync-engine';

// The placard and the vouchers of a purchase on the phone, when the server refuses a photo: the
// record says so, and a new photo goes to the same record. Test data only.

vi.mock('./sync-engine', async (original) => ({
  ...(await original<typeof Engine>()),
  syncEngine: { flush: vi.fn().mockResolvedValue(undefined) },
}));

const PROJECT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c11';
const APPLICATION = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4e11';
const T0 = new Date('2026-12-20T10:00:00Z');

const photo = () => ({
  blob: new Blob([new Uint8Array(1000)], { type: 'image/jpeg' }),
  facts: { name: 'voucher.jpg', mime: 'image/jpeg', source: 'camera' as const },
});

beforeEach(async () => {
  resetClientForTests();
  refreshAs({ ...ME, kind: 'volunteer' });
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
});
afterEach(async () => {
  forgetKeys();
  closeOfflineDb();
  await Dexie.delete(OFFLINE_DB_NAME);
});

describe('a refused photo of the evidence', () => {
  it('shows on its voucher and is taken again for the same voucher', async () => {
    const id = await queueVoucher({
      projectId: PROJECT,
      applicationId: APPLICATION,
      amount: '800',
      photo: photo(),
      now: T0,
    });
    expect(await queuedEvidence(APPLICATION)).toMatchObject([
      { clientUuid: id, kind: 'voucher', photosWaiting: 1, photosRefused: [] },
    ]);
    const [old] = await offlineDb().photos.toArray();
    // nothing refused yet, so nothing to take again
    expect(await retakeEvidencePhoto(old!.id, photo())).toBe(false);

    await offlineDb().photos.update(old!.id, { state: 'failed', failureCode: 'file.duplicate' });
    expect(await queuedEvidence(APPLICATION)).toMatchObject([
      { photosWaiting: 0, photosRefused: [{ id: old!.id, failureCode: 'file.duplicate' }] },
    ]);
    expect((await overview()).photos.refused).toMatchObject([
      {
        id: old!.id,
        retakeHref: `/my-projects/${PROJECT}/evidence/${APPLICATION}?retake=${old!.id}`,
      },
    ]);

    expect(await retakeEvidencePhoto(old!.id, photo())).toBe(true);
    expect(await offlineDb().photos.toArray()).toMatchObject([
      { clientUuid: id, kind: 'voucher', entityType: 'voucher', state: 'pending' },
    ]);
    expect(await queuedEvidence(APPLICATION)).toMatchObject([
      { photosWaiting: 1, photosRefused: [] },
    ]);
  });

  it('takes a placard photo again to the placard', async () => {
    const id = await queuePlacard({
      projectId: PROJECT,
      applicationId: APPLICATION,
      photo: photo(),
      now: T0,
    });
    const [old] = await offlineDb().photos.toArray();
    await offlineDb().photos.update(old!.id, { state: 'failed', failureCode: 'file.infected' });
    expect(await retakeEvidencePhoto(old!.id, photo())).toBe(true);
    expect(await offlineDb().photos.toArray()).toMatchObject([
      { clientUuid: id, kind: 'placard_photo', entityType: 'activity', state: 'pending' },
    ]);
  });
});
