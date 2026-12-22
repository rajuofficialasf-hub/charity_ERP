import type { OutboxState } from '@css/shared/sync';
import { uuidv7, type VisitRecommendation, visitRecordSchema } from '@css/shared';
import type { VisitSet } from '../api/schemas/sync';
import { offlineDb, type OutboxRow } from './db';
import { readSecret } from './outbox';
import * as photoQueue from './photo-queue';
import { cachedVisitSets, META, metaString } from './snapshot';
import { syncEngine } from './sync-engine';

/**
 * The field visits of a tree planting volunteer on the phone (docs/architecture/OFFLINE_SYNC.md,
 * site visit): a visit goes through the outbox with every photo it announces, so a visit made on
 * the site without network waits, and its photos follow the activity the server names.
 */

/** The slot of a visit's photos. */
export const VISIT_PHOTO_SLOT = 'visit_photo';

/** The visits of one project the last pull gave the person, or null when it gave none. */
export async function visitSetOf(projectId: string): Promise<VisitSet | null> {
  return (await cachedVisitSets()).find((s) => s.projectId === projectId) ?? null;
}

/** A visit the person made, as the phone holds it until the server takes it. */
export interface QueuedVisit {
  clientUuid: string;
  applicationId: string;
  recommendation: VisitRecommendation;
  recommendedUnits: number | null;
  state: OutboxState;
  failureCode: string | null;
  /**
   * The visit is not in the last pull yet: it waits, is on its way, or the server took it after
   * that pull. Once a pull after it came, the server's word on the application stands.
   */
  ahead: boolean;
  createdAt: Date;
}

/** The visits of a project the phone holds, oldest first. */
export async function queuedVisitsOf(projectId: string): Promise<QueuedVisit[]> {
  return held((r) => r.projectId === projectId);
}

/** The visits of an application the phone holds, oldest first. */
export async function queuedVisits(applicationId: string): Promise<QueuedVisit[]> {
  return held((r) => r.target === applicationId);
}

async function held(which: (row: OutboxRow) => boolean): Promise<QueuedVisit[]> {
  const rows = await offlineDb()
    .outbox.filter((r) => r.kind === 'site_visit' && which(r))
    .toArray();
  const pulledAt = await metaString(META.pulledAt);
  const queued = await Promise.all(
    rows.map(async (r): Promise<QueuedVisit> => {
      const payload = visitRecordSchema
        .omit({ clientUuid: true })
        .parse((await readSecret(r)).payload);
      return {
        clientUuid: r.clientUuid,
        applicationId: r.target!,
        recommendation: payload.recommendation,
        recommendedUnits: payload.recommendedUnits ?? null,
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
  return queued.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/**
 * Keeps a visit with its photos, checked against the shared rules first, and starts a flush. The
 * saplings go with an approval only; the photos the visit announces are the ones it carries.
 */
export async function queueVisit(input: {
  projectId: string;
  applicationId: string;
  comment: string;
  recommendation: VisitRecommendation;
  recommendedUnits?: number;
  photos: readonly photoQueue.TakenPhoto[];
  now?: Date;
}): Promise<string> {
  const clientUuid = uuidv7();
  const { clientUuid: _id, ...payload } = visitRecordSchema.parse({
    clientUuid,
    comment: input.comment,
    recommendation: input.recommendation,
    ...(input.recommendation === 'approve' && input.recommendedUnits !== undefined
      ? { recommendedUnits: input.recommendedUnits }
      : {}),
    photoCount: input.photos.length,
  });
  await photoQueue.keepWithPhotos(
    {
      clientUuid,
      kind: 'site_visit',
      projectId: input.projectId,
      target: input.applicationId,
      payload,
      ...(input.now ? { now: input.now } : {}),
    },
    input.photos.map((photo) => ({
      slot: VISIT_PHOTO_SLOT,
      ...photo,
      place: photoQueue.VISIT_PHOTO_PLACE,
    })),
  );
  void syncEngine.flush('write').catch(() => undefined);
  return clientUuid;
}
