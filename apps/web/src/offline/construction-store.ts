import { uuidv7 } from '@css/shared';
import { type ConstructionUpdateBody, constructionUpdateSchema } from '@css/shared/construction';
import type { OutboxState, RowResult } from '@css/shared/sync';
import type { ConstructionSet } from '../api/schemas/sync';
import { withdrawUpdate } from '../features/construction/progress-api';
import { removeLocal } from './applications-store';
import { offlineDb } from './db';
import { enqueue, readSecret, remove } from './outbox';
import * as photoQueue from './photo-queue';
import { cachedConstruction, META, metaString } from './snapshot';
import { syncEngine } from './sync-engine';

/**
 * The houses of a paid volunteer on the phone (docs/architecture/OFFLINE_SYNC.md, the progress of
 * a house): the cached set of each construction project, and the one save path of an update. An
 * update always goes through the outbox, so one written without network waits like any record, and
 * its photos wait in the photo queue for the update's activity, which the server names when it
 * takes the update. Several updates of one house go in the order they were written.
 */

/** The slot a photo of an update travels under. */
export const HOUSE_PHOTO_SLOT = 'construction_proof';

/** One construction project of the last pull, or null when the phone holds no house of it. */
export async function cachedConstructionOf(projectId: string): Promise<ConstructionSet | null> {
  return (await cachedConstruction()).find((c) => c.projectId === projectId) ?? null;
}

/** An update the person wrote, as the phone holds it until the server takes it. */
export interface QueuedUpdate {
  clientUuid: string;
  applicationId: string;
  stage: string;
  outcome: ConstructionUpdateBody['outcome'];
  on: string;
  state: OutboxState;
  failureCode: string | null;
  failureParams: RowResult['params'] | null;
  /** The server's id of the update, once it took the record. */
  serverId: string | null;
  /** Whether the data set the phone holds was pulled before the server took the update. */
  ahead: boolean;
  /** How many of its photos have yet to go up by themselves. */
  photosWaiting: number;
  /** Its photos the server refused, which wait for the person to take them again. */
  photosRefused: { id: string; failureCode: string | null }[];
  createdAt: Date;
}

/** The updates of a project the phone holds, oldest first. */
export async function queuedUpdates(projectId: string): Promise<QueuedUpdate[]> {
  const rows = await offlineDb()
    .outbox.where('projectId')
    .equals(projectId)
    .filter((r) => r.kind === 'construction_update')
    .toArray();
  const pulledAt = await metaString(META.pulledAt);
  const photos = await photoQueue.waitingByRecord();
  const refused = await photoQueue.refused();
  const queued = await Promise.all(
    rows.map(async (r): Promise<QueuedUpdate> => {
      const { payload } = await readSecret(r);
      const update = constructionUpdateSchema.parse({ ...payload, clientUuid: r.clientUuid });
      const photosRefused = refused
        .filter((p) => p.clientUuid === r.clientUuid)
        .map(({ id, failureCode }) => ({ id, failureCode }));
      return {
        clientUuid: r.clientUuid,
        applicationId: r.target!,
        stage: update.stage,
        outcome: update.outcome,
        on: update.on,
        state: r.state,
        failureCode: r.failureCode ?? null,
        failureParams: r.failureParams ?? null,
        serverId: r.serverId ?? null,
        ahead:
          r.state === 'pending' ||
          r.state === 'syncing' ||
          (r.state === 'synced' && (!pulledAt || r.syncedAt! > new Date(pulledAt))),
        photosWaiting: (photos.get(r.clientUuid) ?? 0) - photosRefused.length,
        photosRefused,
        createdAt: r.createdAt,
      };
    }),
  );
  return queued.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** The house's last update still on its way; a refused one holds nothing back. */
async function lastOnItsWay(projectId: string, applicationId: string): Promise<string | null> {
  const rows = (await queuedUpdates(projectId)).filter(
    (u) => u.applicationId === applicationId && (u.state === 'pending' || u.state === 'syncing'),
  );
  return rows.at(-1)?.clientUuid ?? null;
}

/** A photo of an update as the camera gave it. */
export interface HousePhoto {
  blob: Blob;
  facts: photoQueue.PhotoFacts;
}

/**
 * Keeps one update of a house with its photos and starts a flush. It is checked against the shared
 * rules first, so one the server would refuse for its shape never waits. If the photo queue cannot
 * take the photos, an update still waiting goes too, so none waits for photos it does not have.
 */
export async function queueUpdate(input: {
  projectId: string;
  applicationId: string;
  update: Omit<ConstructionUpdateBody, 'clientUuid' | 'photoCount'>;
  photos: readonly HousePhoto[];
  now?: Date;
}): Promise<string> {
  const clientUuid = uuidv7();
  const { clientUuid: _id, ...payload } = constructionUpdateSchema.parse({
    ...input.update,
    clientUuid,
    photoCount: input.photos.length,
  });
  const size = input.photos.reduce((sum, p) => sum + p.blob.size, 0);
  if (size && !(await photoQueue.hasRoomFor(size))) throw new Error(photoQueue.PHOTO_BUDGET_FULL);
  const before = await lastOnItsWay(input.projectId, input.applicationId);
  await enqueue({
    clientUuid,
    kind: 'construction_update',
    projectId: input.projectId,
    target: input.applicationId,
    dependencies: before ? [before] : [],
    payload,
    ...(input.now ? { now: input.now } : {}),
  });
  try {
    for (const photo of input.photos)
      await photoQueue.add({
        clientUuid,
        slot: HOUSE_PHOTO_SLOT,
        blob: photo.blob,
        facts: photo.facts,
        place: photoQueue.CONSTRUCTION_PHOTO,
      });
  } catch (error) {
    // a flush may already have sent the update: the server holds it then, so it stays
    if ((await offlineDb().outbox.get(clientUuid))?.state === 'pending') await remove(clientUuid);
    throw error;
  }
  void syncEngine.flush('write').catch(() => undefined);
  return clientUuid;
}

/**
 * The person takes back their last update of a house. One the server has not seen just leaves the
 * phone; one it holds is taken back there, which needs the network, and its photos still waiting
 * go with it, since the server takes none for it any more.
 */
export async function takeBackUpdate(
  applicationId: string,
  update: { clientUuid: string | null; serverId: string | null },
): Promise<void> {
  if (!update.serverId) {
    if (update.clientUuid) await removeLocal(update.clientUuid);
    return;
  }
  await withdrawUpdate(applicationId, update.serverId);
  const sent = await offlineDb()
    .outbox.filter((r) => r.kind === 'construction_update' && r.serverId === update.serverId)
    .toArray();
  for (const row of sent) await remove(row.clientUuid);
  await syncEngine.flush('manual', { snapshot: true });
}

/** The house whose refused photo of this project is to be taken again, or null when there is none. */
export async function retakeHouseOf(projectId: string, photoId: string): Promise<string | null> {
  const db = offlineDb();
  const photo = await db.photos.get(photoId);
  if (!photo || !photoQueue.isRefused(photo)) return null;
  const row = await db.outbox.get(photo.clientUuid);
  return row?.kind === 'construction_update' && row.projectId === projectId ? row.target : null;
}

/** Takes a refused photo of an update again; false when there is none to replace. */
export async function retakeHousePhoto(photoId: string, photo: HousePhoto): Promise<boolean> {
  if (!(await photoQueue.replaceRefused(photoId, photo, photoQueue.CONSTRUCTION_PHOTO)))
    return false;
  void syncEngine.flush('write').catch(() => undefined);
  return true;
}
