import { uuidv7 } from '@css/shared';
import { ISSUE_PHOTO, type IssueCreateBody, issueRaisePayloadSchema } from '@css/shared/issues';
import type { OutboxState, RowResult } from '@css/shared/sync';
import type { IssueSet } from '../api/schemas/sync';
import { offlineDb } from './db';
import { readSecret } from './outbox';
import * as photoQueue from './photo-queue';
import { cachedIssueSets } from './snapshot';
import { syncEngine } from './sync-engine';

/**
 * The problems a volunteer tells from the site (docs/architecture/OFFLINE_SYNC.md, a problem told
 * on the site): what the form needs from the last pull, and the one save path of a problem. It
 * always goes through the outbox, so one told without network waits like any record, and its
 * photos wait in the photo queue for the issue the server makes of it.
 */

/** What telling a problem of the project needs, or null where the person may tell none. */
export async function cachedIssueSetOf(projectId: string): Promise<IssueSet | null> {
  return (await cachedIssueSets()).find((s) => s.projectId === projectId) ?? null;
}

/** A problem the person told, as the phone holds it until the server has it with its photos. */
export interface QueuedIssue extends photoQueue.PhotosLeft {
  clientUuid: string;
  /** The house it is about; null for the whole project. */
  applicationId: string | null;
  typeCode: string;
  /** Empty once the work on the project ended, when the phone let the words go. */
  description: string;
  state: OutboxState;
  failureCode: string | null;
  failureParams: RowResult['params'] | null;
  createdAt: Date;
}

/** The problems of a project the phone holds, newest first. */
export async function queuedIssues(projectId: string): Promise<QueuedIssue[]> {
  const rows = await offlineDb()
    .outbox.where('projectId')
    .equals(projectId)
    .filter((r) => r.kind === 'issue_raise')
    .toArray();
  const left = await photoQueue.photosLeft();
  const queued = await Promise.all(
    rows.map(async (r): Promise<QueuedIssue> => {
      const { payload } = await readSecret(r);
      const told = issueRaisePayloadSchema.partial().parse(payload);
      return {
        clientUuid: r.clientUuid,
        applicationId: r.target,
        typeCode: told.typeCode ?? '',
        description: told.description ?? '',
        state: r.state,
        failureCode: r.failureCode ?? null,
        failureParams: r.failureParams ?? null,
        ...left(r.clientUuid),
        createdAt: r.createdAt,
      };
    }),
  );
  return queued.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * Keeps one problem with its photos and starts a flush. It is checked against the shared rules
 * first, so one the server would refuse for its shape never waits.
 */
export async function queueIssue(input: {
  projectId: string;
  applicationId: string | null;
  told: Pick<IssueCreateBody, 'typeCode' | 'description'>;
  photos: readonly photoQueue.TakenPhoto[];
  now?: Date;
}): Promise<string> {
  const clientUuid = uuidv7();
  await photoQueue.keepWithPhotos(
    {
      clientUuid,
      kind: 'issue_raise',
      projectId: input.projectId,
      target: input.applicationId,
      payload: issueRaisePayloadSchema.parse(input.told),
      ...(input.now ? { now: input.now } : {}),
    },
    input.photos.map((photo) => ({
      slot: ISSUE_PHOTO,
      ...photo,
      place: photoQueue.ISSUE_PHOTO_PLACE,
    })),
  );
  void syncEngine.flush('write').catch(() => undefined);
  return clientUuid;
}

/** Takes a refused photo of a problem again; false when there is none to replace. */
export async function retakeIssuePhoto(
  photoId: string,
  photo: photoQueue.TakenPhoto,
): Promise<boolean> {
  if (!(await photoQueue.replaceRefused(photoId, photo, photoQueue.ISSUE_PHOTO_PLACE)))
    return false;
  void syncEngine.flush('write').catch(() => undefined);
  return true;
}
