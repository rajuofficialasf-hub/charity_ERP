import Dexie from 'dexie';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PURGE_AFTER_DAYS } from '@css/shared/sync';
import { ME, pair } from '../../test/auth';
import { EMPTY_SNAPSHOT } from '../../test/msw/handlers';
import { server } from '../../test/msw/server';
import { fakeUploadServer } from '../../test/upload-server';
import { login, resetClientForTests } from '../api/client';
import { wipeLocalData } from '../lib/wipe';
import { syncOfServerRecords } from './applications-store';
import { closeOfflineDb, OFFLINE_DB_NAME, offlineDb } from './db';
import {
  cachedDistributionOf,
  GROUP_PHOTO_SLOT,
  groupPhotoTakenOn,
  queuedRows,
  queueRow,
  retakePhoto,
  retakeTarget,
  ROW_PHOTO_SLOT,
} from './distribution-store';
import { refused, retryNow } from './photo-queue';
import { currentDataKey, forgetKeys } from './keys';
import { purge, remove, waitingCount } from './outbox';
import { applySnapshot } from './snapshot';
import { SyncEngine } from './sync-engine';
import type * as Engine from './sync-engine';

// the screens' own flush is the singleton's; each test drives a fresh engine by hand
vi.mock('./sync-engine', async (original) => ({
  ...(await original<typeof Engine>()),
  syncEngine: { flush: vi.fn().mockResolvedValue(undefined) },
}));

const SESSION = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4b01';
const PROJECT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c01';
const APP = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4e01';
const ACTIVITY = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4f01';
const GROUP = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4f02';
const T0 = new Date('2026-11-20T10:00:00Z');
const tokenOf = (sid: string) => `h.${btoa(JSON.stringify({ sid }))}.s`;
const volunteer = { ...ME, kind: 'volunteer' as const };

const engine = () =>
  new SyncEngine({
    now: () => T0,
    setTimer: () => 0,
    clearTimer: () => undefined,
    random: () => 0.5,
    online: () => true,
    sleep: async () => undefined,
  });

const photo = () => ({
  blob: new Blob([new Uint8Array(1000)], { type: 'image/jpeg' }),
  facts: {
    name: 'door.jpg',
    mime: 'image/jpeg',
    source: 'camera' as const,
    capturedAt: '2026-11-20T09:55:00.000Z',
    gps: { lat: 23.81, lng: 90.41 },
  },
});

const handOver = () =>
  queueRow({
    projectId: PROJECT,
    applicationId: APP,
    row: { outcome: 'distributed', on: '2026-11-20' },
    photos: [photo()],
    now: T0,
  });

/** A batch handler answering each row with the given result. */
function batch(result: object, seen: string[][] = []) {
  return http.post('*/api/v1/sync/batch', async ({ request }) => {
    const body = (await request.json()) as {
      records: { clientUuid: string; kind: string; target: string; formVersionId?: string }[];
    };
    seen.push(body.records.map((r) => `${r.kind}:${r.target}:${r.formVersionId ?? '-'}`));
    return HttpResponse.json({
      data: {
        serverTime: T0.toISOString(),
        results: body.records.map((r) => ({ clientUuid: r.clientUuid, ...result })),
      },
      meta: {},
    });
  });
}

beforeEach(async () => {
  resetClientForTests();
  document.cookie = 'css_csrf=nonce.mac; path=/';
  server.use(
    http.post('*/api/v1/auth/login', () =>
      HttpResponse.json({ data: pair(volunteer, tokenOf(SESSION)), meta: {} }),
    ),
  );
  await login('a', 'b');
  expect(currentDataKey()).not.toBeNull();
});
afterEach(async () => {
  document.cookie = 'css_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  forgetKeys();
  closeOfflineDb();
  await Dexie.delete(OFFLINE_DB_NAME);
});

describe('a distribution row on the phone', () => {
  it('sends the row first, then uploads its photo as proof on the activity the server named', async () => {
    const fake = fakeUploadServer();
    const seen: string[][] = [];
    server.use(batch({ result: 'synced', serverId: ACTIVITY, status: 'implementation' }, seen));
    const clientUuid = await handOver();
    // nothing leaves before the row: the photo waits for the activity's id
    expect(fake.creates).toHaveLength(0);
    expect(await queuedRows(PROJECT)).toMatchObject([
      { clientUuid, applicationId: APP, outcome: 'distributed', state: 'pending' },
    ]);

    await engine().flush('manual');
    expect(seen).toEqual([[`distribution_row:${APP}:-`]]);
    expect(await offlineDb().outbox.get(clientUuid)).toMatchObject({
      state: 'synced',
      serverId: ACTIVITY,
    });
    expect(fake.creates).toEqual([
      expect.objectContaining({
        kind: 'distribution_proof',
        entityType: 'activity',
        entityId: ACTIVITY,
        slot: ROW_PHOTO_SLOT,
        source: 'camera',
        capturedAt: '2026-11-20T09:55:00.000Z',
      }),
    ]);
    expect(fake.finalized).toBe(1);
  });

  it('keeps a refused photo for the person, and takes its new one before the refused one goes', async () => {
    const fake = fakeUploadServer();
    server.use(batch({ result: 'synced', serverId: ACTIVITY, status: 'implementation' }));
    let refuse = true;
    server.use(
      http.post('*/api/v1/upload-sessions/:id/finalize', () => {
        if (!refuse) return undefined;
        refuse = false;
        return HttpResponse.json(
          {
            error: {
              code: 'file.duplicate',
              messageKey: 'errors.file.duplicate',
              message: 'একই ফাইল এই প্রকল্পে আগেই আছে।',
              requestId: 'req_dup',
            },
          },
          { status: 409 },
        );
      }),
    );
    const clientUuid = await handOver();
    await engine().flush('manual');
    // refused for good: it waits for the person, not for the network
    const [first] = await refused();
    expect(first).toMatchObject({
      clientUuid,
      slot: ROW_PHOTO_SLOT,
      failureCode: 'file.duplicate',
    });
    expect(await retakeTarget(PROJECT, first!.id)).toMatchObject({ applicationId: APP });
    expect(await retakeTarget('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c99', first!.id)).toBeNull();

    expect(await retakePhoto({ photoId: first!.id, photo: photo() })).toBe(true);
    const left = await offlineDb().photos.where('clientUuid').equals(clientUuid).toArray();
    expect(left.map((p) => p.state)).toEqual(['pending']);
    expect(left[0]!.id).not.toBe(first!.id);
    expect(await offlineDb().photoSizes.get(first!.id)).toBeUndefined();
    expect(await refused()).toEqual([]);

    await engine().flush('manual');
    expect((await offlineDb().photos.get(left[0]!.id))?.state).toBe('uploaded');
    // the refusal came from the stand-in above; the fake server finalized the new photo
    expect(fake.finalized).toBe(1);
  });

  it("takes nothing again for a photo sent again meanwhile, or one that is not a row's own", async () => {
    fakeUploadServer();
    server.use(batch({ result: 'synced', serverId: ACTIVITY, status: 'implementation' }));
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
    const clientUuid = await handOver();
    await engine().flush('manual');
    const [first] = await refused();
    // the same refused photo under the day's group slot is no row's own to take again
    const row = await offlineDb().photos.get(first!.id);
    await offlineDb().photos.put({ ...row!, slot: GROUP_PHOTO_SLOT });
    expect(await retakeTarget(PROJECT, first!.id)).toBeNull();
    await offlineDb().photos.put(row!);

    // sent again from the sync centre before the shutter: the new photo is not kept
    await retryNow(first!.id);
    expect(await retakeTarget(PROJECT, first!.id)).toBeNull();
    expect(await retakePhoto({ photoId: first!.id, photo: photo() })).toBe(false);
    const left = await offlineDb().photos.where('clientUuid').equals(clientUuid).toArray();
    expect(left.map((p) => p.id)).toEqual([first!.id]);
  });

  it("uploads the day's group photo to the day's activity, apart from the row's own photos", async () => {
    const fake = fakeUploadServer();
    server.use(
      batch({
        result: 'synced',
        serverId: ACTIVITY,
        groupActivityId: GROUP,
        status: 'implementation',
      }),
    );
    expect(await groupPhotoTakenOn(PROJECT, '2026-11-20')).toBe(false);
    const clientUuid = await queueRow({
      projectId: PROJECT,
      applicationId: APP,
      row: { outcome: 'distributed', on: '2026-11-20' },
      photos: [],
      groupPhoto: photo(),
      now: T0,
    });
    expect(await groupPhotoTakenOn(PROJECT, '2026-11-20')).toBe(true);
    expect(await groupPhotoTakenOn(PROJECT, '2026-11-21')).toBe(false);

    await engine().flush('manual');
    expect(fake.creates).toEqual([
      expect.objectContaining({
        kind: 'distribution_proof',
        entityType: 'activity',
        entityId: GROUP,
        slot: GROUP_PHOTO_SLOT,
      }),
    ]);
    expect(await offlineDb().outbox.get(clientUuid)).toMatchObject({
      serverId: ACTIVITY,
      groupActivityId: GROUP,
    });
  });

  it('asks the group photo again once the row that carried it is dropped', async () => {
    const clientUuid = await queueRow({
      projectId: PROJECT,
      applicationId: APP,
      row: { outcome: 'distributed', on: '2026-11-20' },
      photos: [],
      groupPhoto: photo(),
      now: T0,
    });
    expect(await groupPhotoTakenOn(PROJECT, '2026-11-20')).toBe(true);
    await remove(clientUuid);
    expect(await groupPhotoTakenOn(PROJECT, '2026-11-20')).toBe(false);
    expect(await offlineDb().photos.where('clientUuid').equals(clientUuid).count()).toBe(0);
  });

  it("keeps a refused row failed with its reason, off the application's own sync badge", async () => {
    const fake = fakeUploadServer();
    server.use(batch({ result: 'failed', code: 'distribution.no_package_in_hand' }));
    const clientUuid = await handOver();

    await engine().flush('manual');
    expect(await offlineDb().outbox.get(clientUuid)).toMatchObject({
      state: 'failed',
      failureCode: 'distribution.no_package_in_hand',
      serverId: null,
    });
    expect(fake.creates).toHaveLength(0);
    expect(await offlineDb().photos.where('clientUuid').equals(clientUuid).count()).toBe(1);
    // the row's own list shows it; the application screens' badge is not the row's
    expect((await syncOfServerRecords()).has(APP)).toBe(false);
  });

  it('refuses a row that breaks the rules before it waits', async () => {
    await expect(
      queueRow({
        projectId: PROJECT,
        applicationId: APP,
        row: { outcome: 'absent', on: '2026-11-20' },
        photos: [],
      }),
    ).rejects.toThrow();
    expect(await offlineDb().outbox.count()).toBe(0);
  });

  it('drops a confirmed row once its photo went and its time passed', async () => {
    fakeUploadServer();
    server.use(batch({ result: 'synced', serverId: ACTIVITY, status: 'implementation' }));
    const clientUuid = await handOver();
    await engine().flush('manual');

    expect(await purge(T0)).toBe(0);
    const later = new Date(T0.getTime() + (PURGE_AFTER_DAYS + 1) * 24 * 3600 * 1000);
    expect(await purge(later)).toBe(1);
    expect(await offlineDb().outbox.get(clientUuid)).toBeUndefined();
    expect(await offlineDb().photos.where('clientUuid').equals(clientUuid).count()).toBe(0);
  });

  it('counts waiting rows and photos for the logout warning, and a wipe removes them', async () => {
    await handOver();
    expect(await waitingCount()).toBe(1);
    expect(await offlineDb().photos.count()).toBe(1);

    await wipeLocalData();
    expect(await offlineDb().outbox.count()).toBe(0);
    expect(await offlineDb().photos.count()).toBe(0);
  });
});

describe('the distribution data set on the phone', () => {
  it('keeps each project of the pull, sealed, and replaces it with the next', async () => {
    const set = {
      projectId: PROJECT,
      countsUnits: false,
      photoRule: 'individual' as const,
      photoSource: 'camera_only' as const,
      packageItems: [{ code: 'rice', label: { bn: 'চাল', en: 'Rice' } }],
      waiting: [
        {
          applicationId: APP,
          appNo: 'IFT-1',
          beneficiaryName: 'রহিমা খাতুন',
          village: 'চরপাড়া',
          outcome: null,
          kindCode: null,
          approvedUnits: null,
          givenUnits: null,
        },
      ],
      dispatches: [],
    };
    await applySnapshot({ ...EMPTY_SNAPSHOT, distribution: [set] }, T0);
    expect(await cachedDistributionOf(PROJECT)).toEqual(set);
    // the stored value holds no name in the clear
    const stored = await offlineDb().meta.get('distribution');
    expect(JSON.stringify(stored)).not.toContain('রহিমা');

    await applySnapshot({ ...EMPTY_SNAPSHOT, distribution: [] }, T0);
    expect(await cachedDistributionOf(PROJECT)).toBeNull();
  });
});
