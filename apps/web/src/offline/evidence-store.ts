import { uuidv7 } from '@css/shared';
import {
  evidencePlacardPayloadSchema,
  evidenceVoucherPayloadSchema,
  isEvidenceStage,
} from '@css/shared';
import type { OutboxState } from '@css/shared/sync';
import type { ApplicationSummary } from '../api/schemas';
import { offlineDb } from './db';
import { enqueue, readSecret, remove } from './outbox';
import * as photoQueue from './photo-queue';
import { cachedApplications, cachedConstruction } from './snapshot';
import { syncEngine } from './sync-engine';

/**
 * The purchase evidence of a self-reliance family on the phone (docs/architecture/OFFLINE_SYNC.md,
 * purchase evidence): the placard and the vouchers go through the outbox like any record, so
 * evidence taken without network waits, and each photo waits in the photo queue for the id the
 * server names when it takes its record.
 */

/** The slot of the placard's photo, and of a voucher's. */
export const PLACARD_SLOT = 'placard_photo';
export const VOUCHER_SLOT = 'voucher';

/** What the evidence screens read of an application. */
export type EvidenceApplication = Pick<
  ApplicationSummary,
  'id' | 'projectId' | 'appNo' | 'beneficiaryName' | 'status' | 'stage' | 'evidenceReturned'
>;

/**
 * The applications of a project, as the phone holds them, whose evidence is taken: a family whose
 * support is paid, or a tube well the person holds from its first advance on. A paid volunteer
 * holds wells that another volunteer brought, which are none of their own applications, so those
 * come from the construction set.
 */
export async function paidApplications(projectId: string): Promise<EvidenceApplication[]> {
  const [applications, sets] = await Promise.all([cachedApplications(), cachedConstruction()]);
  const wells = sets
    .filter((s) => s.projectId === projectId && s.stagedWork === 'advance_voucher')
    .flatMap((s) => s.houses)
    .filter((h) => h.money && Number(h.money.advances) > 0);
  const held = new Set(wells.map((h) => h.applicationId));
  const own: EvidenceApplication[] = applications.filter(
    (a) => a.projectId === projectId && (held.has(a.id) || isEvidenceStage(a.stage)),
  );
  const ownIds = new Set(own.map((a) => a.id));
  const others = wells
    .filter((h) => !ownIds.has(h.applicationId))
    .map((h): EvidenceApplication => ({
      id: h.applicationId,
      projectId,
      appNo: h.appNo,
      beneficiaryName: h.beneficiaryName,
      status: h.status,
      // a finished well's vouchers are read, never added
      stage: h.status === 'completed' || h.status === 'closed' ? 'verified' : null,
      evidenceReturned: h.money?.returned ?? false,
    }));
  return [...own, ...others];
}

/** A photo as the camera or the gallery gave it. */
export interface EvidencePhoto {
  blob: Blob;
  facts: photoQueue.PhotoFacts;
}

/**
 * A placard or a voucher the person took, as the phone holds it until the server takes it, with
 * its photo still to go or refused by the server, which waits to be taken again.
 */
export interface QueuedEvidence extends photoQueue.PhotosLeft {
  clientUuid: string;
  kind: 'placard' | 'voucher';
  /** The voucher's amount in taka; null for a placard. */
  amount: string | null;
  state: OutboxState;
  failureCode: string | null;
  /** The server's id of the placard's activity or the voucher, once it took the record. */
  serverId: string | null;
  createdAt: Date;
}

/** The placard and the vouchers of an application the phone holds, oldest first. */
export async function queuedEvidence(applicationId: string): Promise<QueuedEvidence[]> {
  const rows = await offlineDb()
    .outbox.filter(
      (r) =>
        r.target === applicationId &&
        (r.kind === 'evidence_placard' || r.kind === 'evidence_voucher'),
    )
    .toArray();
  const left = await photoQueue.photosLeft();
  const queued = await Promise.all(
    rows.map(async (r): Promise<QueuedEvidence> => {
      const voucher = r.kind === 'evidence_voucher';
      const amount = voucher
        ? evidenceVoucherPayloadSchema.parse((await readSecret(r)).payload).amount
        : null;
      return {
        clientUuid: r.clientUuid,
        kind: voucher ? 'voucher' : 'placard',
        amount,
        state: r.state,
        failureCode: r.failureCode ?? null,
        serverId: r.serverId ?? null,
        ...left(r.clientUuid),
        createdAt: r.createdAt,
      };
    }),
  );
  return queued.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/**
 * Keeps a record with its photo and starts a flush. If the queue cannot take the photo, the record
 * still waiting goes too, so a placard or a voucher never waits for a photo it does not have.
 */
async function keep(input: {
  kind: 'evidence_placard' | 'evidence_voucher';
  projectId: string;
  applicationId: string;
  payload: Record<string, unknown>;
  photo: EvidencePhoto;
  now?: Date;
}): Promise<string> {
  // a full photo queue refuses before the record is kept: a record without its photo, once sent,
  // could be neither completed nor taken back from the phone
  if (!(await photoQueue.hasRoomFor(input.photo.blob.size)))
    throw new Error(photoQueue.PHOTO_BUDGET_FULL);
  const clientUuid = uuidv7();
  await enqueue({
    clientUuid,
    kind: input.kind,
    projectId: input.projectId,
    target: input.applicationId,
    payload: input.payload,
    ...(input.now ? { now: input.now } : {}),
  });
  const placard = input.kind === 'evidence_placard';
  try {
    await photoQueue.add({
      clientUuid,
      slot: placard ? PLACARD_SLOT : VOUCHER_SLOT,
      blob: input.photo.blob,
      facts: input.photo.facts,
      place: placard ? photoQueue.PLACARD_PHOTO : photoQueue.VOUCHER_PHOTO,
    });
  } catch (error) {
    // a flush may already have sent the record: the server holds it then, so it stays
    if ((await offlineDb().outbox.get(clientUuid))?.state === 'pending') await remove(clientUuid);
    throw error;
  }
  void syncEngine.flush('write').catch(() => undefined);
  return clientUuid;
}

/** Keeps the placard of a purchase with its photo, checked against the shared rules first. */
export async function queuePlacard(input: {
  projectId: string;
  applicationId: string;
  comment?: string;
  photo: EvidencePhoto;
  now?: Date;
}): Promise<string> {
  const payload = evidencePlacardPayloadSchema.parse(
    input.comment?.trim() ? { comment: input.comment.trim() } : {},
  );
  return keep({ ...input, kind: 'evidence_placard', payload });
}

/** Keeps a voucher of a purchase with its photo, checked against the shared rules first. */
export async function queueVoucher(input: {
  projectId: string;
  applicationId: string;
  amount: string;
  photo: EvidencePhoto;
  now?: Date;
}): Promise<string> {
  const payload = evidenceVoucherPayloadSchema.parse({ amount: input.amount });
  return keep({ ...input, kind: 'evidence_voucher', payload });
}

/**
 * Takes a refused photo of a placard or a voucher again, to the same record; false when the phone
 * holds no such refused photo any more.
 */
export async function retakeEvidencePhoto(photoId: string, photo: EvidencePhoto): Promise<boolean> {
  const db = offlineDb();
  const old = await db.photos.get(photoId);
  const row = old ? await db.outbox.get(old.clientUuid) : undefined;
  if (row?.kind !== 'evidence_placard' && row?.kind !== 'evidence_voucher') return false;
  const place =
    row.kind === 'evidence_placard' ? photoQueue.PLACARD_PHOTO : photoQueue.VOUCHER_PHOTO;
  if (!(await photoQueue.replaceRefused(photoId, photo, place))) return false;
  void syncEngine.flush('write').catch(() => undefined);
  return true;
}
