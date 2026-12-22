import { uuidv7 } from '@css/shared';
import { type DistributionRowBody, distributionRowBodySchema } from '@css/shared/distribution';
import type { OutboxState } from '@css/shared/sync';
import type { DistributionSet } from '../api/schemas/sync';
import { openJson, type Sealed } from './crypto';
import { offlineDb } from './db';
import { requireDataKey } from './keys';
import { enqueue, groupPhotoKey, readSecret, remove } from './outbox';
import * as photoQueue from './photo-queue';
import { cachedApplication, META, metaString } from './snapshot';
import { syncEngine } from './sync-engine';

/**
 * Today's distribution on the phone (docs/architecture/OFFLINE_SYNC.md, distribution rows): the
 * cached data set of each distribution project, and the one save path of a row. A row always goes
 * through the outbox, so a row taken without network waits like an application, and its photos
 * wait in the photo queue for the row's activity, which the server names when it takes the row.
 */

/** The slot a row's proof photo travels under. */
export const ROW_PHOTO_SLOT = 'distribution_proof';
/** The slot of the day's group photo, which travels with the day's first handed-over row. */
export const GROUP_PHOTO_SLOT = 'distribution_group';

/** The meta key that remembers the last day this phone took a project's group photo. */
/** Whether this phone took the project's group photo on that distribution day. */
export async function groupPhotoTakenOn(projectId: string, on: string): Promise<boolean> {
  return (await offlineDb().meta.get(groupPhotoKey(projectId)))?.value === on;
}

/** The distribution projects of the last pull, opened with the data key. */
export async function cachedDistribution(): Promise<DistributionSet[]> {
  const row = await offlineDb().meta.get(META.distribution);
  if (!row) return [];
  return openJson<DistributionSet[]>(requireDataKey(), row.value as Sealed);
}

/** One distribution project of the last pull, or null when the phone holds none. */
export async function cachedDistributionOf(projectId: string): Promise<DistributionSet | null> {
  return (await cachedDistribution()).find((d) => d.projectId === projectId) ?? null;
}

/** A row the person took, as the phone holds it until the server takes it. */
export interface QueuedRow {
  clientUuid: string;
  applicationId: string;
  /** The person's name as the phone holds the application, if it does. */
  beneficiaryName: string | null;
  outcome: DistributionRowBody['outcome'];
  /** On work counted in units, how many the row gave or damaged. */
  units: number | null;
  state: OutboxState;
  failureCode: string | null;
  /** Whether the data set the phone holds was pulled before the server took the row. */
  ahead: boolean;
  createdAt: Date;
}

/** The rows of a project the phone holds, newest first. */
export async function queuedRows(projectId: string): Promise<QueuedRow[]> {
  const rows = await offlineDb()
    .outbox.where('projectId')
    .equals(projectId)
    .filter((r) => r.kind === 'distribution_row')
    .toArray();
  const pulledAt = await metaString(META.pulledAt);
  const queued = await Promise.all(
    rows.map(async (r): Promise<QueuedRow> => {
      const { payload } = await readSecret(r);
      const { outcome, units } = distributionRowBodySchema.parse({
        ...payload,
        clientUuid: r.clientUuid,
      });
      const cached = await cachedApplication(r.target!).catch(() => null);
      return {
        clientUuid: r.clientUuid,
        applicationId: r.target!,
        beneficiaryName: cached?.summary.beneficiaryName ?? null,
        outcome,
        units: units ?? null,
        state: r.state,
        failureCode: r.failureCode ?? null,
        ahead:
          r.state === 'pending' ||
          r.state === 'syncing' ||
          (r.state === 'synced' && (!pulledAt || r.syncedAt! > new Date(pulledAt))),
        createdAt: r.createdAt,
      };
    }),
  );
  return queued.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** A photo of a row as the camera gave it. */
export interface RowPhoto {
  blob: Blob;
  facts: photoQueue.PhotoFacts;
}

/**
 * Keeps one row of today's distribution with its photos and starts a flush. The row is checked
 * against the shared rules first, so a row the server would refuse for its shape never waits.
 * The photos join the queue after the row; if the queue cannot take them, a row still waiting
 * goes too, so a row never waits for photos it does not have. The day's group photo, when given,
 * travels with this row to the day's activity and is not one of the row's own photos.
 */
export async function queueRow(input: {
  projectId: string;
  applicationId: string;
  row: Omit<DistributionRowBody, 'clientUuid' | 'photoCount'>;
  photos: readonly RowPhoto[];
  groupPhoto?: RowPhoto;
  now?: Date;
}): Promise<string> {
  const clientUuid = uuidv7();
  const { clientUuid: _id, ...payload } = distributionRowBodySchema.parse({
    ...input.row,
    clientUuid,
    photoCount: input.photos.length,
  });
  await enqueue({
    clientUuid,
    kind: 'distribution_row',
    projectId: input.projectId,
    target: input.applicationId,
    payload,
    ...(input.now ? { now: input.now } : {}),
  });
  try {
    for (const photo of input.photos)
      await photoQueue.add({
        clientUuid,
        slot: ROW_PHOTO_SLOT,
        blob: photo.blob,
        facts: photo.facts,
        place: photoQueue.DISTRIBUTION_PHOTO,
      });
    if (input.groupPhoto) {
      await photoQueue.add({
        clientUuid,
        slot: GROUP_PHOTO_SLOT,
        blob: input.groupPhoto.blob,
        facts: input.groupPhoto.facts,
        place: photoQueue.GROUP_PHOTO,
      });
      await offlineDb().meta.put({ key: groupPhotoKey(input.projectId), value: input.row.on });
    }
  } catch (error) {
    // a flush may already have sent the row: the server holds it then, so it stays
    if ((await offlineDb().outbox.get(clientUuid))?.state === 'pending') await remove(clientUuid);
    throw error;
  }
  void syncEngine.flush('write').catch(() => undefined);
  return clientUuid;
}

/** A refused photo of a saved row, as the camera that takes it again needs it. */
export interface RetakeTarget {
  photoId: string;
  applicationId: string;
  beneficiaryName: string | null;
}

/** The saved row of a refused proof photo of this project, or null when there is none. */
export async function retakeTarget(
  projectId: string,
  photoId: string,
): Promise<RetakeTarget | null> {
  const db = offlineDb();
  const photo = await db.photos.get(photoId);
  if (!photo || !photoQueue.isRefused(photo) || photo.slot !== ROW_PHOTO_SLOT) return null;
  const row = await db.outbox.get(photo.clientUuid);
  if (!row || row.kind !== 'distribution_row' || row.projectId !== projectId) return null;
  const cached = await cachedApplication(row.target!).catch(() => null);
  return {
    photoId,
    applicationId: row.target!,
    beneficiaryName: cached?.summary.beneficiaryName ?? null,
  };
}

/** Takes a refused proof photo of a saved row again; false when there is none to replace. */
export async function retakePhoto(input: { photoId: string; photo: RowPhoto }): Promise<boolean> {
  const { photoId, photo } = input;
  if (!(await photoQueue.replaceRefused(photoId, photo, photoQueue.DISTRIBUTION_PHOTO)))
    return false;
  void syncEngine.flush('write').catch(() => undefined);
  return true;
}
