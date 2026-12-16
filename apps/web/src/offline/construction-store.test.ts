import Dexie from 'dexie';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, pair } from '../../test/auth';
import { EMPTY_SNAPSHOT } from '../../test/msw/handlers';
import { server } from '../../test/msw/server';
import { fakeUploadServer } from '../../test/upload-server';
import { login, resetClientForTests } from '../api/client';
import type { ConstructionSet } from '../api/schemas/sync';
import { overview, syncOfServerRecords } from './applications-store';
import {
  cachedConstructionOf,
  HOUSE_PHOTO_SLOT,
  queuedUpdates,
  queueUpdate,
  retakeHouseOf,
  retakeHousePhoto,
  takeBackUpdate,
} from './construction-store';
import { closeOfflineDb, OFFLINE_DB_NAME, offlineDb } from './db';
import { currentDataKey, forgetKeys } from './keys';
import { readSecret } from './outbox';
import * as photoQueue from './photo-queue';
import { applySnapshot } from './snapshot';
import { SyncEngine } from './sync-engine';
import type * as Engine from './sync-engine';
import type { SnapshotView } from './sync-api';

// the screens' own flush is the singleton's; each test drives a fresh engine by hand
vi.mock('./sync-engine', async (original) => ({
  ...(await original<typeof Engine>()),
  syncEngine: { flush: vi.fn().mockResolvedValue(undefined) },
}));

const SESSION = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4b01';
const PROJECT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c01';
const HOUSE = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4e01';
const OTHER = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4e02';
const ACTIVITIES = [
  '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4f01',
  '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4f02',
] as const;
const T0 = new Date('2026-12-16T10:00:00Z');
const later = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const tokenOf = (sid: string) => `h.${btoa(JSON.stringify({ sid }))}.s`;

const engine = (now = T0) =>
  new SyncEngine({
    now: () => now,
    setTimer: () => 0,
    clearTimer: () => undefined,
    random: () => 0.5,
    online: () => true,
    sleep: async () => undefined,
  });

const photo = (size = 1000) => ({
  blob: new Blob([new Uint8Array(size)], { type: 'image/jpeg' }),
  facts: {
    name: 'roof.jpg',
    mime: 'image/jpeg',
    source: 'camera' as const,
    capturedAt: '2026-12-16T09:55:00.000Z',
    gps: { lat: 23.81, lng: 90.41 },
  },
});

const write = (
  update: Partial<Parameters<typeof queueUpdate>[0]['update']> = {},
  over: Partial<Parameters<typeof queueUpdate>[0]> = {},
) =>
  queueUpdate({
    projectId: PROJECT,
    applicationId: HOUSE,
    update: { stage: 'foundation', outcome: 'in_progress', on: '2026-12-16', ...update },
    photos: [],
    now: T0,
    ...over,
  });

const house = (applicationId: string, beneficiaryName: string) => ({
  applicationId,
  appNo: 'HOU-2026-00001',
  beneficiaryName,
  village: 'চরপাড়া',
  status: 'implementation',
  stages: [{ key: 'foundation', status: 'in_progress' as const }],
  currentStage: 'foundation',
  mayRecord: true,
  stuckIssueOpen: false,
  lastUpdate: null,
});
const PROJECT_ITEM = {
  projectId: PROJECT,
  name: { bn: 'ঘর নির্মাণ', en: 'Houses' },
  consentStatus: 'accepted',
} as unknown as SnapshotView['projects'][number];
const set = (...houses: ConstructionSet['houses']): ConstructionSet => ({
  projectId: PROJECT,
  photoSource: 'camera_only',
  stages: [{ key: 'foundation', label: { bn: 'ভিত্তি', en: 'Foundation' } }],
  issueTypes: [],
  houses,
});
/** The data set with these houses, as a pull at T0 stores it. */
const hold = (view: Partial<SnapshotView>, at = T0) =>
  applySnapshot({ ...EMPTY_SNAPSHOT, projects: [PROJECT_ITEM], ...view } as SnapshotView, at);

type Answer = { result: string; code?: string; serverId?: string };
/** A batch handler answering the records in turn; `seen` keeps each batch's records. */
function batch(answers: Answer[], seen: Record<string, unknown>[][] = []) {
  let next = 0;
  return http.post('*/api/v1/sync/batch', async ({ request }) => {
    const { records } = (await request.json()) as { records: { clientUuid: string }[] };
    seen.push(records);
    return HttpResponse.json({
      data: {
        serverTime: T0.toISOString(),
        results: records.map((r) => ({ clientUuid: r.clientUuid, ...answers[next++] })),
      },
      meta: {},
    });
  });
}
/** The data set the pull of a flush finds. */
const pulls = (view: Partial<SnapshotView>) =>
  http.get('*/api/v1/sync/snapshot', () =>
    HttpResponse.json({ data: { ...EMPTY_SNAPSHOT, projects: [], ...view }, meta: {} }),
  );

beforeEach(async () => {
  resetClientForTests();
  document.cookie = 'css_csrf=nonce.mac; path=/';
  server.use(
    http.post('*/api/v1/auth/login', () =>
      HttpResponse.json({
        data: pair({ ...ME, kind: 'volunteer' as const }, tokenOf(SESSION)),
        meta: {},
      }),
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

describe('an update of a house on the phone', () => {
  it('keeps the order of two updates of one house, and sends the photo to the first one', async () => {
    const fake = fakeUploadServer();
    const seen: Record<string, unknown>[][] = [];
    server.use(
      pulls({}),
      batch(
        ACTIVITIES.map((serverId) => ({ result: 'synced', serverId })),
        seen,
      ),
    );
    const first = await write({ outcome: 'stage_done' }, { photos: [photo()] });
    // written at the same instant: the second still names the first as what it waits for
    const second = await write({ stage: 'walls', comment: 'ইট এসেছে' });
    expect((await offlineDb().outbox.get(second))?.dependencies).toEqual([first]);
    expect((await queuedUpdates(PROJECT)).map((u) => u.state)).toEqual(['pending', 'pending']);
    expect(fake.creates).toHaveLength(0);

    await engine().flush('open');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject([
      {
        clientUuid: first,
        kind: 'construction_update',
        target: HOUSE,
        payload: { stage: 'foundation', outcome: 'stage_done', photoCount: 1 },
      },
      { clientUuid: second, payload: { stage: 'walls', comment: 'ইট এসেছে', photoCount: 0 } },
    ]);
    // the record names no form version, and its payload not its own id again
    expect(seen[0]![0]).not.toHaveProperty('formVersionId');
    expect(seen[0]![0]!.payload).not.toHaveProperty('clientUuid');
    expect(fake.creates).toEqual([
      expect.objectContaining({
        kind: 'construction_proof',
        entityType: 'activity',
        entityId: ACTIVITIES[0],
        slot: HOUSE_PHOTO_SLOT,
      }),
    ]);
    // the house is not the volunteer's application: no badge of one speaks of it
    expect((await syncOfServerRecords()).size).toBe(0);
  });

  it('refuses the shape the server would refuse, and keeps nothing', async () => {
    await expect(write({ outcome: 'stage_done' })).rejects.toThrow('stage_photo');
    await expect(
      write({ outcome: 'in_progress', issue: { typeCode: 'x', description: 'y' } }),
    ).rejects.toThrow('issue');
    expect(await offlineDb().outbox.count()).toBe(0);
  });

  it('takes back a waiting update whose photo could not be kept, never one already on its way', async () => {
    const add = vi.spyOn(photoQueue, 'add').mockRejectedValueOnce(new Error('disk'));
    const photos = [photo()];
    await expect(write({ outcome: 'stage_done' }, { photos })).rejects.toThrow('disk');
    expect(await offlineDb().outbox.count()).toBe(0);
    add.mockImplementationOnce(async ({ clientUuid }) => {
      await offlineDb().outbox.update(clientUuid, { state: 'syncing' });
      throw new Error('disk');
    });
    await expect(write({ outcome: 'stage_done' }, { photos })).rejects.toThrow('disk');
    expect((await offlineDb().outbox.toArray()).map((r) => r.state)).toEqual(['syncing']);
    add.mockRestore();
  });

  it('keeps no update when its photos do not fit', async () => {
    const blob = photo().blob;
    Object.defineProperty(blob, 'size', { value: 10 ** 12 });
    await expect(
      write({ outcome: 'stage_done' }, { photos: [{ ...photo(), blob }] }),
    ).rejects.toThrow('photo');
    expect(await offlineDb().outbox.count()).toBe(0);
    expect(await offlineDb().photos.count()).toBe(0);
  });

  it('keeps a refused one with its reason, named by the house, and a new one does not wait for it', async () => {
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'))] });
    server.use(batch([{ result: 'failed', code: 'house.stage_not_current' }]));
    const refused = await write();
    await engine().flush('open');
    expect(await queuedUpdates(PROJECT)).toMatchObject([
      { clientUuid: refused, state: 'failed', failureCode: 'house.stage_not_current' },
    ]);
    const { records } = await overview();
    expect(records).toMatchObject([
      {
        kind: 'construction_update',
        beneficiaryName: 'রহিমা বেগম',
        href: `/my-projects/${PROJECT}/construction`,
      },
    ]);
    const next = await write({ stage: 'walls' }, { now: later(5) });
    expect((await offlineDb().outbox.get(next))?.dependencies).toEqual([]);
  });
});

describe('an update taken back', () => {
  it('leaves the phone alone when it was never sent, and not while it is on its way', async () => {
    const id = await write({ outcome: 'stage_done' }, { photos: [photo()] });
    await offlineDb().outbox.update(id, { state: 'syncing' });
    await expect(takeBackUpdate(HOUSE, { clientUuid: id, serverId: null })).rejects.toThrow(
      'on_its_way',
    );
    expect(await offlineDb().photos.count()).toBe(1);
    await offlineDb().outbox.update(id, { state: 'pending' });
    await takeBackUpdate(HOUSE, { clientUuid: id, serverId: null });
    expect(await offlineDb().outbox.count()).toBe(0);
    expect(await offlineDb().photos.count()).toBe(0);
  });

  it('asks the server for one it holds, and then drops the photos still waiting', async () => {
    const serverId = ACTIVITIES[0];
    let refuse = true;
    const asked: string[] = [];
    server.use(
      batch([{ result: 'synced', serverId }]),
      pulls({}),
      http.post('*/api/v1/upload-sessions', () => HttpResponse.error()),
      http.post('*/api/v1/applications/:id/construction/updates/:update/withdraw', (call) => {
        asked.push(`${String(call.params.id)}/${String(call.params.update)}`);
        return refuse
          ? HttpResponse.json(
              { error: { code: 'house.withdraw_day_over', message: 'x', requestId: 'r' } },
              { status: 409 },
            )
          : HttpResponse.json({ data: {}, meta: {} });
      }),
    );
    const id = await write({ outcome: 'stage_done' }, { photos: [photo()] });
    await engine().flush('open');
    const sent = { clientUuid: id, serverId };
    // a refusal keeps the update and its photo as they were
    await expect(takeBackUpdate(HOUSE, sent)).rejects.toMatchObject({
      code: 'house.withdraw_day_over',
    });
    expect(await offlineDb().photos.count()).toBe(1);
    refuse = false;
    await takeBackUpdate(HOUSE, sent);
    expect(asked).toEqual([`${HOUSE}/${serverId}`, `${HOUSE}/${serverId}`]);
    expect(await offlineDb().outbox.count()).toBe(0);
    expect(await offlineDb().photos.count()).toBe(0);
  });

  it('is ahead of the houses the phone holds until a pull after it', async () => {
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'))] });
    server.use(batch([{ result: 'synced', serverId: ACTIVITIES[0] }]), pulls({}));
    await write();
    expect((await queuedUpdates(PROJECT))[0]!.ahead).toBe(true);
    // the last pull is too fresh for another one: the houses do not know the update yet
    await engine(later(1)).flush('open');
    expect((await queuedUpdates(PROJECT))[0]).toMatchObject({ state: 'synced', ahead: true });
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'))] }, later(2));
    expect((await queuedUpdates(PROJECT))[0]!.ahead).toBe(false);
  });
});

describe('a refused photo of an update', () => {
  it('is taken again from its project’s page, for the same update', async () => {
    const id = await write({ outcome: 'stage_done' }, { photos: [photo()] });
    const [old] = await offlineDb().photos.toArray();
    expect(await retakeHouseOf(PROJECT, old!.id)).toBeNull();
    expect(await retakeHousePhoto(old!.id, photo())).toBe(false);
    await offlineDb().photos.update(old!.id, { state: 'failed', failureCode: 'file.infected' });
    expect((await overview()).photos.refused).toMatchObject([
      { id: old!.id, retakeHref: `/my-projects/${PROJECT}/construction?retake=${old!.id}` },
    ]);
    // the house's row tells it from a photo that still goes by itself
    expect((await queuedUpdates(PROJECT))[0]).toMatchObject({
      photosWaiting: 0,
      photosRefused: [{ id: old!.id, failureCode: 'file.infected' }],
    });
    expect(await retakeHouseOf(PROJECT, old!.id)).toBe(HOUSE);
    expect(await retakeHouseOf(OTHER, old!.id)).toBeNull();
    expect(await retakeHousePhoto(old!.id, photo())).toBe(true);
    expect(await offlineDb().photos.toArray()).toMatchObject([
      { clientUuid: id, slot: HOUSE_PHOTO_SLOT, kind: 'construction_proof', state: 'pending' },
    ]);
  });
});

describe('the houses the phone holds', () => {
  it('come sealed with the data set and go with it', async () => {
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'), house(OTHER, 'করিম মিয়া'))] });
    expect((await cachedConstructionOf(PROJECT))?.houses).toHaveLength(2);
    const stored = JSON.stringify(await offlineDb().meta.get('construction'));
    expect(stored).not.toContain('রহিমা');
    await hold({ construction: [set(house(OTHER, 'করিম মিয়া'))] });
    expect((await cachedConstructionOf(PROJECT))?.houses.map((h) => h.applicationId)).toEqual([
      OTHER,
    ]);
    await hold({ projects: [], construction: [] });
    expect(await cachedConstructionOf(PROJECT)).toBeNull();
  });

  it('a house given to somebody else takes its photos and words, and leaves the reason', async () => {
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'), house(OTHER, 'করিম মিয়া'))] });
    const gone = await write(
      {
        outcome: 'blocked',
        comment: 'অসুস্থ',
        issue: { typeCode: 'other', description: 'টাকা নেই' },
      },
      { photos: [photo()] },
    );
    const kept = await write({}, { applicationId: OTHER, photos: [photo()] });
    await hold({ construction: [set(house(OTHER, 'করিম মিয়া'))] }, later(10));
    const row = (await offlineDb().outbox.get(gone))!;
    expect(row).toMatchObject({ state: 'failed', failureCode: 'sync.not_permitted' });
    expect((await readSecret(row)).payload).toEqual({
      stage: 'foundation',
      outcome: 'blocked',
      on: '2026-12-16',
      photoCount: 1,
    });
    expect((await offlineDb().photos.toArray()).map((p) => p.clientUuid)).toEqual([kept]);
    expect((await offlineDb().photoSizes.toArray()).map((p) => p.clientUuid)).toEqual([kept]);
    expect((await offlineDb().outbox.get(kept))?.state).toBe('pending');
    expect((await overview()).records.find((r) => r.clientUuid === gone)?.beneficiaryName).toBe(
      null,
    );
  });

  it('keeps the updates while the rules of the project wait for a consent', async () => {
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'))] });
    const waiting = await write({ comment: 'চলছে' }, { photos: [photo()] });
    await hold({ projects: [], construction: [], waitingConsentProjectIds: [PROJECT] });
    expect(await offlineDb().outbox.get(waiting)).toMatchObject({ state: 'pending' });
    expect(await offlineDb().photos.count()).toBe(1);
  });

  it('keeps the photo of an update the server took, which it still accepts from its writer', async () => {
    fakeUploadServer();
    server.use(
      batch([{ result: 'synced', serverId: ACTIVITIES[0] }]),
      pulls({}),
      http.post('*/api/v1/upload-sessions', () => HttpResponse.error()),
    );
    await write({ outcome: 'stage_done' }, { photos: [photo()] });
    await engine().flush('manual');
    expect(await cachedConstructionOf(PROJECT)).toBeNull();
    expect(await offlineDb().photos.count()).toBe(1);
  });

  it('leave the phone when the server gives the person no data set any more', async () => {
    await hold({ construction: [set(house(HOUSE, 'রহিমা বেগম'))] });
    server.use(
      http.get('*/api/v1/sync/snapshot', () =>
        HttpResponse.json(
          { error: { code: 'permission.denied', message: 'x', requestId: 'r' } },
          { status: 403 },
        ),
      ),
    );
    await engine(later(600)).flush('manual');
    expect(await cachedConstructionOf(PROJECT)).toBeNull();
  });
});
