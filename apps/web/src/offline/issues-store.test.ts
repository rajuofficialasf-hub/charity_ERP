import Dexie from 'dexie';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, TEST_SESSION_ID } from '../../test/auth';
import { EMPTY_SNAPSHOT } from '../../test/msw/handlers';
import { server } from '../../test/msw/server';
import { fakeUploadServer } from '../../test/upload-server';
import { resetClientForTests } from '../api/client';
import type { IssueSet } from '../api/schemas/sync';
import { overview } from './applications-store';
import { closeOfflineDb, OFFLINE_DB_NAME, offlineDb } from './db';
import { cachedIssueSetOf, queuedIssues, queueIssue, retakeIssuePhoto } from './issues-store';
import { afterSignIn, forgetKeys } from './keys';
import { applySnapshot, forgetHouses } from './snapshot';
import { SyncEngine } from './sync-engine';
import type * as Engine from './sync-engine';
import type { SnapshotView } from './sync-api';

// A problem told on the phone: how it waits, goes and comes back, and what stays of it once the
// person no longer works on the project. Test data only.

// the screens' own flush is the singleton's; each test drives a fresh engine by hand
vi.mock('./sync-engine', async (original) => ({
  ...(await original<typeof Engine>()),
  syncEngine: { flush: vi.fn().mockResolvedValue(undefined) },
}));

const PROJECT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c01';
const HOUSE = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4e01';
const ISSUE = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4f01';
const T0 = new Date('2026-12-16T10:00:00Z');

const SET: IssueSet = {
  projectId: PROJECT,
  photoSource: 'camera_only',
  types: [{ code: 'material', label: { bn: 'মালামাল', en: 'Material' } }],
  houses: [{ applicationId: HOUSE, appNo: 'HOU-2026-00001', beneficiaryName: 'রহিমা বেগম' }],
};
const PROJECT_ITEM = {
  projectId: PROJECT,
  name: { bn: 'ঘর নির্মাণ', en: 'Houses' },
  consentStatus: 'accepted',
} as unknown as SnapshotView['projects'][number];
const hold = (view: Partial<SnapshotView> = {}) =>
  applySnapshot(
    { ...EMPTY_SNAPSHOT, projects: [PROJECT_ITEM], issues: [SET], ...view } as SnapshotView,
    T0,
  );
const photo = () => ({
  blob: new Blob([new Uint8Array(1000)], { type: 'image/jpeg' }),
  facts: { name: 'brick.jpg', mime: 'image/jpeg', source: 'camera' as const },
});
const tell = (over: Partial<Parameters<typeof queueIssue>[0]> = {}) =>
  queueIssue({
    projectId: PROJECT,
    applicationId: HOUSE,
    told: { typeCode: 'material', description: '  ইট আসেনি  ' },
    photos: [],
    now: T0,
    ...over,
  });
const flush = () =>
  new SyncEngine({
    now: () => T0,
    setTimer: () => 0,
    clearTimer: () => undefined,
    random: () => 0.5,
    online: () => true,
    sleep: async () => undefined,
  }).flush('open');

beforeEach(async () => {
  resetClientForTests();
  refreshAs({ ...ME, kind: 'volunteer' });
  document.cookie = 'css_csrf=nonce.mac; path=/';
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
});
afterEach(async () => {
  document.cookie = 'css_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  forgetKeys();
  closeOfflineDb();
  await Dexie.delete(OFFLINE_DB_NAME);
});

describe('a problem told on the phone', () => {
  it('waits sealed, goes with its house named, and its photo follows to the issue', async () => {
    await hold();
    const fake = fakeUploadServer();
    const seen: Record<string, unknown>[] = [];
    server.use(
      http.get('*/api/v1/sync/snapshot', () =>
        HttpResponse.json({
          data: { ...EMPTY_SNAPSHOT, projects: [], issues: [SET] },
          meta: {},
        }),
      ),
      http.post('*/api/v1/sync/batch', async ({ request }) => {
        const { records } = (await request.json()) as { records: { clientUuid: string }[] };
        seen.push(...records);
        return HttpResponse.json({
          data: {
            serverTime: T0.toISOString(),
            results: records.map((r) => ({
              clientUuid: r.clientUuid,
              result: 'synced',
              serverId: ISSUE,
              status: 'new',
            })),
          },
          meta: {},
        });
      }),
    );
    const id = await tell({ photos: [photo()] });
    expect(await queuedIssues(PROJECT)).toMatchObject([
      {
        clientUuid: id,
        applicationId: HOUSE,
        typeCode: 'material',
        description: 'ইট আসেনি',
        state: 'pending',
        photosWaiting: 1,
      },
    ]);
    expect(JSON.stringify(await offlineDb().outbox.get(id))).not.toContain('ইট');
    expect(fake.creates).toHaveLength(0);

    await flush();
    expect(seen).toMatchObject([
      {
        clientUuid: id,
        kind: 'issue_raise',
        projectId: PROJECT,
        target: HOUSE,
        payload: { typeCode: 'material', description: 'ইট আসেনি' },
      },
    ]);
    expect(seen[0]).not.toHaveProperty('formVersionId');
    expect(fake.creates).toEqual([
      expect.objectContaining({
        kind: 'issue_photo',
        entityType: 'issue',
        entityId: ISSUE,
        slot: 'issue_photo',
      }),
    ]);
  });

  it('refuses a shape the server would refuse, and keeps nothing', async () => {
    await expect(tell({ told: { typeCode: 'material', description: ' ' } })).rejects.toMatchObject({
      name: 'ZodError',
    });
    expect(await offlineDb().outbox.count()).toBe(0);
  });

  it('is listed in the sync centre by its house, or as the whole project’s', async () => {
    await hold();
    const ofHouse = await tell();
    const ofProject = await tell({ applicationId: null });
    const { records } = await overview();
    const href = `/my-projects/${PROJECT}/issues`;
    expect(records.find((r) => r.clientUuid === ofHouse)).toMatchObject({
      kind: 'issue_raise',
      beneficiaryName: 'রহিমা বেগম',
      wholeProject: false,
      href,
    });
    expect(records.find((r) => r.clientUuid === ofProject)).toMatchObject({
      beneficiaryName: null,
      wholeProject: true,
      href,
    });
  });

  it('takes a refused photo again for the same problem', async () => {
    await hold();
    const id = await tell({ photos: [photo()] });
    const [old] = await offlineDb().photos.toArray();
    expect(await retakeIssuePhoto(old!.id, photo())).toBe(false);
    await offlineDb().photos.update(old!.id, { state: 'failed', failureCode: 'file.infected' });
    expect((await overview()).photos.refused).toMatchObject([
      { id: old!.id, retakeHref: `/my-projects/${PROJECT}/issues?retake=${old!.id}` },
    ]);
    expect(await retakeIssuePhoto(old!.id, photo())).toBe(true);
    expect(await offlineDb().photos.toArray()).toMatchObject([
      { clientUuid: id, kind: 'issue_photo', entityType: 'issue', state: 'pending' },
    ]);
  });
});

describe('what telling a problem needs', () => {
  it('comes sealed with the data set, and goes with the last of the work', async () => {
    await hold();
    expect(await cachedIssueSetOf(PROJECT)).toEqual(SET);
    expect(JSON.stringify(await offlineDb().meta.get('issues'))).not.toContain('রহিমা');
    await forgetHouses();
    expect(await cachedIssueSetOf(PROJECT)).toBeNull();
  });

  it('leaves no words and no photo of a problem once the project is not the person’s', async () => {
    await hold();
    const id = await tell({ photos: [photo()] });
    // the rules of the project wait for a consent: the work comes back with it
    await hold({ projects: [], issues: [], waitingConsentProjectIds: [PROJECT] });
    expect(await offlineDb().photos.count()).toBe(1);
    await hold({ projects: [], issues: [] });
    expect(await queuedIssues(PROJECT)).toMatchObject([
      {
        clientUuid: id,
        typeCode: 'material',
        description: '',
        state: 'failed',
        failureCode: 'sync.not_permitted',
      },
    ]);
    expect(await offlineDb().photos.count()).toBe(0);
  });
});
