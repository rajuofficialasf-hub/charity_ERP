import type { Logger } from 'pino';
import { attachPendingPhoto } from '../applications/pending-photos.js';
import { z } from 'zod';
import { uuidv7 } from '@css/shared';
import {
  COVER_UPLOAD_SLOT,
  type CoverRecordType,
  type FileType,
  isCoverRecord,
  kindAllowedOn,
  officialOnlyKind,
  maxSizeOf,
  type ProjectRecordType,
  sameFileType,
  UPLOAD_RULES,
  type UploadSessionCreate,
  uploadSessionCreateSchema,
} from '@css/shared/files';
import { ISSUE_ENTITY } from '@css/shared/issues';
import type { AccessService } from '../access/service.js';
import { holdsPermission, type Scope, VISITED_WORKFLOW } from '../access/scope.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import { ISSUE_VIEW_PERMISSION } from './issues.js';
import { DISTRIBUTION_PHOTO, type DistributionCompletion } from './distribution-photos.js';
import {
  type EvidenceStages,
  itemDecided,
  PLACARD_PHOTO,
  PURCHASE_ACTIVITY,
} from '../applications/evidence.js';
import { reachesApplication } from '../applications/callers.js';
import {
  type ApplicationVisitsService,
  VISIT_ACTIVITY,
  VISIT_PHOTO,
} from '../applications/visits.js';
import {
  assertHousePhoto,
  HOUSE_VOUCHER_READERS,
  isHouseVoucher,
  worksOnHouse,
} from '../applications/construction-photos.js';
import { CONSTRUCTION_PHOTO } from '../applications/construction-state.js';
import { lockApplication } from './help-history.js';
import {
  ANIMAL_ENTITY,
  ANIMAL_PHOTO_PERMISSION,
  type AnimalPhotosService,
  assertAnimalPhotoOpen,
} from './qurbani/animal-photos.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { dropParts, joinParts, partCount, storePart } from '../files/parts.js';
import { bucketOf, coverKeyOf, detectType, MAGIC_LENGTH, objectKeyOf } from '../files/policy.js';
import { photoFlags, projectPhotoSource } from '../files/flags.js';
import {
  coverWritePermission,
  loadCoverRecord,
  loadLinkedRecords,
  loadUploadRecord,
  scopeReachesCover,
  scopeReachesRecord,
  type UploadRecord,
} from '../files/records.js';
import { enqueueFileProcess } from '../jobs/file-process.js';
import type { JobRunner } from '../jobs/job-runner.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { Bucket, StorageDriver } from '../storage/index.js';

/** An upload in progress, as the client resumes it. */
export interface UploadSessionView {
  id: string;
  chunkSize: number;
  partCount: number;
  partsReceived: number[];
  bytesReceived: number;
  expiresAt: string;
  fileId: string | null;
}

/** A stored file as the uploader sees it right after the upload (the position is not echoed). */
export interface UploadedFileView {
  id: string;
  kind: string;
  mime: string;
  sizeBytes: number;
  capturedAt: string | null;
  uploadedAt: string;
  virusScan: string;
  flags: string[];
  /** Named by the file routes once the processing job finds a near duplicate; empty here. */
  duplicateOf: string | null;
}

/** A result, and whether it repeats what an earlier request with the same client id made. */
export interface Replayable<T> {
  value: T;
  replay: boolean;
}

/** What a session keeps of its create request, with the file id chosen then. */
const declaredSchema = uploadSessionCreateSchema.extend({ fileId: z.uuid() });
type Declared = z.infer<typeof declaredSchema>;

interface SessionRow {
  id: string;
  partCount: number;
  partsReceived: number[];
  bytesReceived: bigint;
  expiresAt: Date;
  finalizedFileId: string | null;
}

/** What an upload needs of the record its file links to, whichever kind of record it is. */
interface UploadTarget {
  /** The project of the record; none for a cover, whose record is a program or a series. */
  projectId: string | null;
  /** The application the record belongs to, which takes a photo it still waits for. */
  applicationId: string | null;
  /** The device time the record was made, where the record keeps one. */
  clientCreatedAt: Date | null;
  /** The storage key of the file, from ids and codes of the record only. */
  keyOf(fileId: string, type: FileType): string;
}

/** What a create or a stored session says of the record its file is for. */
type Declaration = Pick<UploadSessionCreate, 'kind' | 'entityType' | 'entityId' | 'slot'>;

/** A finalize whose session another finalize took over once its lease ran out. */
class LeaseLost extends Error {}

/** Projects that still take files: running, or closing while the last documents arrive. */
const OPEN_PROJECT = new Set(['active', 'closing']);
/** A follow-up goes on after a project ended, and so do its photos. */
const FOLLOW_UP_PROJECT = new Set([...OPEN_PROJECT, 'closed', 'cancelled']);
/** A finalize waits this long for another finalize of the session, looking this often. */
const FINALIZE_WAIT_MS = 10_000;
const FINALIZE_POLL_MS = 200;
/** How long a finalize holds its session: longer than the slowest join of 20 MB of parts. */
const FINALIZE_LEASE_MS = 120_000;
/** The transaction of the file's rows, once the object is stored. */
const FINALIZE_ROWS_TIMEOUT_MS = 15_000;

/**
 * Uploads through the API in 256 KB parts (docs/architecture/FILES_AND_DOCUMENTS.md, "Upload
 * pipeline"): a session checked against the record the file links to, the parts with a status for
 * resuming, and a finalize that checks the record again, the size, the SHA-256 and the type of the
 * joined bytes, refuses the same bytes twice in a project, and writes the file, its link and the
 * audit entry in one transaction. The file stays quarantined until the scan clears it. A cover
 * photo goes the same way to its program or project series, for whoever may change that cover.
 */
export class UploadsService {
  /** How long a finalize waits for another finalize of its session; a test shortens it. */
  finalizeWaitMs = FINALIZE_WAIT_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageDriver,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly jobs: JobRunner,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly distribution?: DistributionCompletion,
    private readonly evidence?: EvidenceStages,
    private readonly visits?: ApplicationVisitsService,
    private readonly animalPhotos?: AnimalPhotosService,
  ) {}

  /** A new session, or the one an earlier create with the same client id made (`replay`). */
  async create(
    principal: Principal,
    scope: Scope,
    body: UploadSessionCreate,
  ): Promise<Replayable<UploadSessionView>> {
    const userId = principal.userId;
    // a resent create answers the session the first one made, while it is still usable
    const existing = await this.prisma.uploadSession.findUnique({
      where: { userId_clientUuid: { userId, clientUuid: body.clientUuid } },
    });
    if (existing) return { value: replayOf(existing, body, this.clock.now()), replay: true };
    if (!kindAllowedOn(body.entityType, body.kind))
      throw new ApiError('file.kind_not_allowed', 422);
    if (
      officialOnlyKind(body.kind) &&
      principal.kind !== 'staff' &&
      !(await this.ownTreeVisit(principal, body))
    )
      throw new ApiError('permission.denied', 403);
    const limit = maxSizeOf(body.kind, body.mime);
    if (limit === null) throw new ApiError('file.type_not_allowed', 415);
    if (body.sizeBytes > limit) throw new ApiError('file.too_large', 413);
    const target = await this.targetInReach(principal, scope, body);
    await this.assertActivityPhoto(principal, body);
    await this.assertFollowUpPhoto(principal, body);
    await this.assertIssuePhoto(principal, body);
    await assertHousePhoto(this.prisma, this.access, principal, body);
    await this.assertHouseVoucher(principal, scope, body);
    await this.assertEvidenceOpen(body);
    await assertAnimalPhotoOpen(this.prisma, principal, body);
    const fileId = uuidv7();
    const declared: Declared = { ...body, sha256: body.sha256.toLowerCase(), fileId };
    const objectKey = target.keyOf(fileId, body.mime as FileType);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        // one create of a user at a time, so the count of open sessions holds
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 1))`;
        const now = this.clock.now();
        const open = await tx.uploadSession.count({
          where: { userId, finalizedFileId: null, expiresAt: { gt: now } },
        });
        if (open >= UPLOAD_RULES.openSessions) throw new ApiError('file.sessions_limit', 429);
        return tx.uploadSession.create({
          data: {
            id: uuidv7(),
            userId,
            clientUuid: body.clientUuid,
            declared: declared as unknown as Prisma.InputJsonValue,
            bucket: bucketOf(body.kind),
            objectKey,
            partCount: partCount(body.sizeBytes),
            expiresAt: expiry(now),
            createdBy: userId,
          },
        });
      });
      return { value: sessionView(created), replay: false };
    } catch (error) {
      // two creates with one client id at once: the second answers the first one's session
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.prisma.uploadSession.findUnique({
        where: { userId_clientUuid: { userId, clientUuid: body.clientUuid } },
      });
      if (!raced) throw error;
      return { value: replayOf(raced, body, this.clock.now()), replay: true };
    }
  }

  async get(principal: Principal, sessionId: string): Promise<UploadSessionView> {
    return sessionView(await this.openSession(principal, sessionId));
  }

  /** Stores one part; a part the session already holds answers the same without a write. */
  async putPart(
    principal: Principal,
    sessionId: string,
    part: number,
    body: unknown,
  ): Promise<UploadSessionView> {
    const session = await this.openSession(principal, sessionId);
    if (session.finalizedFileId || session.partsReceived.includes(part))
      return sessionView(session);
    if (part > session.partCount) throw new ApiError('file.part_out_of_range', 422);
    if (!Buffer.isBuffer(body) || body.length === 0)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'body', code: 'validation.failed' },
      ]);
    const declared = declaredOf(session);
    const expected =
      part < session.partCount
        ? UPLOAD_RULES.partSize
        : declared.sizeBytes - (session.partCount - 1) * UPLOAD_RULES.partSize;
    if (body.length > expected) throw new ApiError('file.too_large', 413);
    if (body.length < expected)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'body', code: 'validation.failed' },
      ]);
    await storePart(this.storage, session.id, part, body);
    // counted once even when the same part arrives twice at the same moment
    await this.prisma.$executeRaw`
      UPDATE upload_sessions
         SET parts_received = array_append(parts_received, ${part}::int),
             bytes_received = bytes_received + ${body.length}::bigint,
             expires_at = ${expiry(this.clock.now())}
       WHERE id = ${session.id}::uuid AND finalized_file_id IS NULL
         AND NOT (${part}::int = ANY (parts_received))`;
    return sessionView(await this.openSession(principal, sessionId));
  }

  /**
   * The new file, or the file an earlier finalize of the session made (`replay`). One finalize of
   * a session runs at a time: a second one waits for the first and then answers its file.
   */
  async finalize(
    principal: Principal,
    scope: Scope,
    sessionId: string,
  ): Promise<Replayable<UploadedFileView>> {
    const session = await this.ownSession(principal, sessionId);
    if (session.finalizedFileId)
      return { value: await this.fileView(session.finalizedFileId), replay: true };
    if (session.expiresAt <= this.clock.now()) throw new ApiError('file.session_expired', 410);
    const declared = declaredOf(session);
    if (
      officialOnlyKind(declared.kind) &&
      principal.kind !== 'staff' &&
      !(await this.ownTreeVisit(principal, declared))
    )
      throw new ApiError('permission.denied', 403);
    const target = await this.targetInReach(principal, scope, declared);
    await assertHousePhoto(this.prisma, this.access, principal, declared);
    await this.assertHouseVoucher(principal, scope, declared);
    await this.assertEvidenceOpen(declared);
    if (session.partsReceived.length < session.partCount)
      throw new ApiError('file.parts_missing', 409);
    // the same bytes twice are refused inside a project; a cover belongs to none
    if (target.projectId) await this.refuseDuplicate(scope, target.projectId, declared);
    const bucket = session.bucket as Bucket;
    // the session is this finalize's until its lease runs out; another one waits for its answer
    const claimed = await this.claim(session.id);
    if ('fileId' in claimed) return { value: await this.fileView(claimed.fileId), replay: true };
    const { lease } = claimed;
    let wrote = false;
    try {
      // the parts are joined outside any transaction: the size, the SHA-256 and the type are
      // checked on the joined bytes as they are written
      const type = (await joinParts(this.storage, {
        sessionId: session.id,
        count: session.partCount,
        size: declared.sizeBytes,
        sha256: declared.sha256,
        bucket,
        key: session.objectKey,
        headLength: MAGIC_LENGTH,
        accept: (head) => acceptedType(head, declared),
      })) as FileType;
      wrote = true;
      const outcome = await this.prisma.$transaction(
        async (tx) => {
          // the row lock also keeps the nightly sweep away until the rows are written
          const [locked] = await tx.$queryRaw<
            { finalized_file_id: string | null; held: boolean }[]
          >`
            SELECT finalized_file_id, finalizing_until = ${lease} AS held
              FROM upload_sessions WHERE id = ${session.id}::uuid FOR UPDATE`;
          if (!locked) throw new ApiError('file.session_expired', 410);
          // a finalize that took over a lapsed lease finished first: its object is this one's key
          if (locked.finalized_file_id) return { fileId: locked.finalized_file_id, replay: true };
          // another finalize took the session over while this one joined: the object is its now
          if (!locked.held) throw new LeaseLost();
          await this.writeFile(tx, principal, session, declared, target, type);
          return { fileId: declared.fileId, replay: false };
        },
        { maxWait: FINALIZE_WAIT_MS, timeout: FINALIZE_ROWS_TIMEOUT_MS },
      );
      if (outcome.replay) wrote = false;
      else await this.dropPartsQuietly(session.id);
      return { value: await this.fileView(outcome.fileId), replay: outcome.replay };
    } catch (error) {
      // the object at the session's key is this finalize's only while it still holds the lease:
      // one that took the session over writes the same key
      if (await this.release(session.id, lease)) {
        if (wrote) await this.removeQuietly(bucket, session.objectKey);
      }
      if (error instanceof LeaseLost)
        throw new ApiError('server.busy', 503, undefined, undefined, 5);
      if (isUniqueViolation(error)) throw new ApiError('file.duplicate', 409);
      throw error;
    }
  }

  /**
   * Takes the session for this finalize until its lease runs out, stamped by the database's clock,
   * as the nightly sweep reads it, to the millisecond, so the moment read back is the token itself: the lease, which is this finalize's token, or the id of the file
   * another finalize made of the session meanwhile, waited for up to `finalizeWaitMs`. A finalize
   * that died leaves a lease that runs out, and the next one takes the session over; a session that
   * stays held past the wait answers 503, to be tried again.
   */
  private async claim(sessionId: string): Promise<{ lease: Date } | { fileId: string }> {
    // the wait is real time
    const until = Date.now() + this.finalizeWaitMs;
    for (;;) {
      const [taken] = await this.prisma.$queryRaw<{ lease: Date }[]>`
        UPDATE upload_sessions
           SET finalizing_until = date_trunc(
               'milliseconds',
               clock_timestamp() + make_interval(secs => ${FINALIZE_LEASE_MS / 1000})
             )
         WHERE id = ${sessionId}::uuid AND finalized_file_id IS NULL
           AND (finalizing_until IS NULL OR finalizing_until < now())
        RETURNING finalizing_until AS lease`;
      if (taken) return { lease: taken.lease };
      const row = await this.prisma.uploadSession.findUnique({
        where: { id: sessionId },
        select: { finalizedFileId: true },
      });
      if (!row) throw new ApiError('file.session_expired', 410);
      if (row.finalizedFileId) return { fileId: row.finalizedFileId };
      if (Date.now() > until) throw new ApiError('server.busy', 503, undefined, undefined, 5);
      await new Promise((resolve) => setTimeout(resolve, FINALIZE_POLL_MS));
    }
  }

  /**
   * Gives the session back after a finalize that failed, so the next one need not wait; only the
   * lease this finalize took, never one another finalize took over. Whether it was still held.
   */
  private async release(sessionId: string, lease: Date): Promise<boolean> {
    try {
      const released = await this.prisma.$executeRaw`
        UPDATE upload_sessions SET finalizing_until = NULL
         WHERE id = ${sessionId}::uuid AND finalized_file_id IS NULL
           AND finalizing_until = ${lease}`;
      return released > 0;
    } catch (error) {
      // the lease runs out by itself; the object is left, since another may hold the key now
      this.logger.warn({ err: error }, 'upload session lease not released');
      return false;
    }
  }

  /** The file row, its link, the finalized session and the audit entry, in the finalize's transaction. */
  private async writeFile(
    tx: Tx,
    principal: Principal,
    session: SessionRow & { objectKey: string; bucket: string },
    declared: Declared,
    target: UploadTarget,
    type: FileType,
  ): Promise<void> {
    // the record's own device time where it keeps one, else what the phone declared
    const recordCreatedAt =
      target.clientCreatedAt ??
      (declared.recordCreatedAt ? new Date(declared.recordCreatedAt) : null);
    const capturedAt = declared.capturedAt ? new Date(declared.capturedAt) : null;
    const flags = photoFlags({
      kind: declared.kind,
      mime: type,
      capturedAt,
      hasPosition: !!declared.gps,
      recordCreatedAt,
      receivedAt: this.clock.now(),
      source: declared.source,
      projectSource: target.projectId
        ? await projectPhotoSource(tx, target.projectId, declared.kind)
        : null,
    });
    await tx.file.create({
      data: {
        id: declared.fileId,
        bucket: session.bucket,
        storageDriver: this.storage.name,
        objectKey: session.objectKey,
        kind: declared.kind,
        mime: type,
        sizeBytes: BigInt(declared.sizeBytes),
        sha256: declared.sha256,
        projectId: target.projectId,
        uploadedBy: principal.userId,
        capturedAt,
        recordCreatedAt,
        latitude: declared.gps?.lat ?? null,
        longitude: declared.gps?.lng ?? null,
        gpsAccuracyM: declared.gps?.accuracyM ?? null,
        source: declared.source,
        flags,
        clientUuid: declared.clientUuid,
        createdBy: principal.userId,
      },
    });
    await tx.fileLink.create({
      data: {
        id: uuidv7(),
        fileId: declared.fileId,
        entityType: declared.entityType,
        entityId: declared.entityId,
        slot: declared.slot,
        clientUuid: declared.clientUuid,
        createdBy: principal.userId,
      },
    });
    await tx.uploadSession.update({
      where: { id: session.id },
      data: { finalizedFileId: declared.fileId, finalizingUntil: null },
    });
    // an application that synced with this photo still on the phone takes it into its answer now
    if (declared.entityType === 'application' && target.applicationId)
      await attachPendingPhoto(tx, this.audit, {
        applicationId: target.applicationId,
        slot: declared.slot,
        fileId: declared.fileId,
        uploader: principal,
        flags,
        now: this.clock.now(),
      });
    // a distribution photo may be the last one a distributed application waited for
    if (declared.kind === DISTRIBUTION_PHOTO && declared.entityType === 'activity')
      await this.distribution?.photoArrived(tx, principal, declared.entityId);
    // a house may have been completed, or the update taken back, while the bytes were joined
    if (declared.kind === CONSTRUCTION_PHOTO && target.applicationId) {
      await lockApplication(tx, target.applicationId);
      await assertHousePhoto(tx, this.access, principal, declared);
    }
    // a placard or voucher photo is checked again under the application's lock, and may be what
    // the purchase's evidence waited for to be sent
    await this.evidence?.photoArrived(tx, principal, declared);
    // a visit photo may be the last one a volunteer's direct decision waited for
    await this.visits?.photoArrived(tx, principal, declared);
    // an animal's photo takes its slot, unless the photo email was pressed while the bytes came
    await this.animalPhotos?.photoArrived(tx, principal, declared);
    // the position is personal data: the audit entry names the record and the file, never the place
    await this.audit.record(tx, {
      action: 'file.uploaded',
      entityType: 'file',
      entityId: declared.fileId,
      clientUuid: declared.clientUuid,
      new: {
        kind: declared.kind,
        entityType: declared.entityType,
        entityId: declared.entityId,
        slot: declared.slot,
        size: declared.sizeBytes,
        flags,
      },
    });
    await enqueueFileProcess(this.jobs, tx, declared.fileId);
  }

  /**
   * The same bytes are already in the project: refused, naming the other file only to a caller
   * whose scope reaches one of its records; anyone else learns only that such a file exists.
   */
  private async refuseDuplicate(
    scope: Scope,
    projectId: string,
    declared: Declared,
  ): Promise<void> {
    const other = await this.prisma.file.findFirst({
      where: {
        projectId,
        sha256: declared.sha256,
        kind: { not: 'export' },
        id: { not: declared.fileId },
      },
      select: { id: true, fileLinksFile: { select: { entityType: true, entityId: true } } },
    });
    if (!other) return;
    for (const { record } of await loadLinkedRecords(this.prisma, other.fileLinksFile))
      if (await scopeReachesRecord(this.prisma, scope, record))
        throw new ApiError('file.duplicate', 409, { fileId: other.id });
    throw new ApiError('file.duplicate', 409);
  }

  /**
   * A field visit's activity takes photos of the visit's own kind alone, from the person who
   * made the visit and no more than the visit named, and a purchase takes its placard photos alone; no other activity takes either
   * kind. Each is listed by its own slot, so no other slot is taken. Runs once the activity is in
   * reach.
   */
  private async assertActivityPhoto(principal: Principal, upload: Declaration): Promise<void> {
    if (upload.entityType !== 'activity') return;
    const activity = await this.prisma.activity.findUnique({
      where: { id: upload.entityId },
      select: { type: true, doneBy: true, photosExpected: true },
    });
    if (!activity) return;
    for (const [type, kind] of [
      ['visit', 'visit_photo'],
      [PURCHASE_ACTIVITY, PLACARD_PHOTO],
    ] as const) {
      const own = activity.type === type;
      if (own !== (upload.kind === kind)) throw new ApiError('file.kind_not_allowed', 422);
      if (own && upload.slot !== kind) throw new ApiError('file.kind_not_allowed', 422);
    }
    if (activity.type === 'visit' && activity.doneBy !== principal.userId)
      throw new ApiError('permission.denied', 403);
    // a visit that named its photos takes no more than that
    if (activity.type === 'visit' && activity.photosExpected !== null) {
      const stored = await this.prisma.fileLink.count({
        where: { entityType: 'activity', entityId: upload.entityId, slot: VISIT_PHOTO },
      });
      if (stored >= activity.photosExpected) throw new ApiError('file.photos_complete', 409);
    }
  }

  /**
   * The one visit photo a volunteer uploads: of a visit they made themselves on a tree planting
   * application given to them, which the visit service let them record. Another person's visit
   * there is not theirs to find (404).
   */
  private async ownTreeVisit(principal: Principal, upload: Declaration): Promise<boolean> {
    if (upload.kind !== VISIT_PHOTO || upload.entityType !== 'activity') return false;
    const activity = await this.prisma.activity.findUnique({
      where: { id: upload.entityId },
      select: {
        type: true,
        doneBy: true,
        application: {
          select: { project: { select: { workflowDefinition: { select: { key: true } } } } },
        },
      },
    });
    if (
      activity?.type !== VISIT_ACTIVITY ||
      activity.application?.project.workflowDefinition.key !== VISITED_WORKFLOW
    )
      return false;
    if (activity.doneBy !== principal.userId) throw new ApiError('permission.not_found', 404);
    return true;
  }

  /** A follow-up takes its photos from the official who checked on the person, and no one else. */
  private async assertFollowUpPhoto(principal: Principal, upload: Declaration): Promise<void> {
    if (upload.entityType !== 'followup_evaluation') return;
    const followUp = await this.prisma.followupEvaluation.findUnique({
      where: { id: upload.entityId },
      select: { evaluatedBy: true },
    });
    if (followUp && followUp.evaluatedBy !== principal.userId)
      throw new ApiError('permission.denied', 403);
    // its photos are listed by their own slot, so no other slot is taken
    if (upload.slot !== upload.kind) throw new ApiError('file.kind_not_allowed', 422);
  }

  /**
   * An issue takes its photos from the person who raised it and from whoever resolved it, and no
   * one else.
   */
  private async assertIssuePhoto(principal: Principal, upload: Declaration): Promise<void> {
    if (upload.entityType !== ISSUE_ENTITY) return;
    const issue = await this.prisma.issue.findUnique({
      where: { id: upload.entityId },
      select: { raisedBy: true, resolvedBy: true },
    });
    if (issue && ![issue.raisedBy, issue.resolvedBy].includes(principal.userId))
      throw new ApiError('permission.denied', 403);
    // its photos are listed by their own slot, so no other slot is taken
    if (upload.slot !== upload.kind) throw new ApiError('file.kind_not_allowed', 422);
  }

  /**
   * Evidence the office decided on is held as it is: no photo comes to a locked voucher, to a
   * placard verified or sent back, or to any of an application whose evidence is complete.
   */
  private async assertEvidenceOpen(upload: Declaration): Promise<void> {
    if (upload.entityType === 'voucher') {
      const voucher = await this.prisma.voucher.findUnique({
        where: { id: upload.entityId },
        select: {
          lockedAt: true,
          application: { select: { stage: true } },
          evidenceReview: { select: { id: true } },
        },
      });
      if (voucher?.lockedAt)
        throw new ApiError(
          voucher.evidenceReview && voucher.application?.stage !== 'verified'
            ? 'evidence.item_decided'
            : 'evidence.locked',
          409,
        );
    }
    if (upload.entityType === 'activity') {
      const activity = await this.prisma.activity.findUnique({
        where: { id: upload.entityId },
        select: { type: true, application: { select: { stage: true } } },
      });
      if (activity?.type !== PURCHASE_ACTIVITY) return;
      if (activity.application?.stage === 'verified') throw new ApiError('evidence.locked', 409);
      if (await itemDecided(this.prisma, upload)) throw new ApiError('evidence.item_decided', 409);
    }
  }

  /** The record an upload is for, within what the caller may upload to, and where its file goes. */
  private async targetInReach(
    principal: Principal,
    scope: Scope,
    upload: Declaration,
  ): Promise<UploadTarget> {
    const { kind, entityType, entityId } = upload;
    if (isCoverRecord(entityType))
      return this.coverInReach(principal, entityType, entityId, upload.slot);
    const record = await this.recordInReach(
      principal,
      scope,
      entityType as ProjectRecordType,
      entityId,
      kind,
    );
    return {
      projectId: record.projectId,
      applicationId: record.applicationId,
      clientCreatedAt: record.clientCreatedAt,
      keyOf: (fileId, type) =>
        objectKeyOf({
          fileId,
          kind,
          type,
          entityType,
          entityId,
          projectCode: record.projectCode,
          programCode: record.programCode,
          year: record.year,
          applicationId: record.applicationId,
          districtCode: record.districtCode,
        }),
    };
  }

  /**
   * The program or project series a cover photo is uploaded for
   * (docs/architecture/FILES_AND_DOCUMENTS.md, "Cover photos"). The upload permission alone
   * reaches no cover: only a caller who may change that cover uploads one. A caller without that
   * permission is refused (403); a record outside its scope, or none, is not found (404). The
   * photo arrives under the upload slot, never under the cover's own.
   */
  private async coverInReach(
    principal: Principal,
    type: CoverRecordType,
    id: string,
    slot: string,
  ): Promise<UploadTarget> {
    if (slot !== COVER_UPLOAD_SLOT)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'slot', code: 'validation.failed' },
      ]);
    const permission = coverWritePermission(type);
    const access = await this.access.load(principal.userId);
    if (!holdsPermission(permission, access.grants)) {
      this.access.denied(principal.userId, permission, type);
      throw new ApiError('permission.denied', 403);
    }
    const record = await loadCoverRecord(this.prisma, type, id);
    const scope = await this.access.scopeFor(principal, access, permission, 'program');
    if (!record || !(await scopeReachesCover(this.prisma, scope, record))) {
      this.access.denied(principal.userId, permission, type);
      throw new ApiError('permission.not_found', 404);
    }
    return {
      projectId: null,
      applicationId: null,
      clientCreatedAt: null,
      keyOf: (fileId, fileType) =>
        coverKeyOf({ fileId, type: fileType, entityType: type, entityId: id }),
    };
  }

  /** The record a file is to link to, inside the caller's scope and on a project that takes files. */
  private async recordInReach(
    principal: Principal,
    scope: Scope,
    entityType: ProjectRecordType,
    entityId: string,
    kind: string,
  ): Promise<UploadRecord> {
    const record = await loadUploadRecord(this.prisma, entityType, entityId);
    // an issue takes photos from people of every kind on the project: whoever reads it finds it
    // here, and only its raiser and its resolver add to it; an animal's photos come from its
    // volunteer and the region's officials who add them
    const reach =
      entityType === ISSUE_ENTITY
        ? await this.access.scopeOfUser(scope.actorId, ISSUE_VIEW_PERMISSION, 'project')
        : entityType === ANIMAL_ENTITY
          ? await this.access.scopeOfUser(scope.actorId, ANIMAL_PHOTO_PERMISSION, 'project')
          : scope;
    if (
      !record ||
      !(
        (await scopeReachesRecord(this.prisma, reach, record)) ||
        // a house's paid volunteer reaches the house itself, not the project's records
        (kind === CONSTRUCTION_PHOTO &&
          (await worksOnHouse(this.access, principal, record.applicationId)))
      )
    ) {
      this.access.denied(scope.actorId, scope.permission, entityType);
      throw new ApiError('permission.not_found', 404);
    }
    const open = entityType === 'followup_evaluation' ? FOLLOW_UP_PROJECT : OPEN_PROJECT;
    if (!open.has(record.projectStatus)) throw new ApiError('project.read_only', 409);
    return record;
  }

  /** A voucher goes on a house only from an official who may read it there. */
  private async assertHouseVoucher(
    principal: Principal,
    scope: Scope,
    upload: { kind: string; entityType: string; entityId: string },
  ): Promise<void> {
    if (!(await isHouseVoucher(this.prisma, upload.kind, upload))) return;
    const access = await this.access.load(principal.userId);
    for (const permission of HOUSE_VOUCHER_READERS)
      if (await reachesApplication(this.access, principal, access, permission, upload.entityId))
        return;
    this.access.denied(scope.actorId, scope.permission, upload.entityType);
    throw new ApiError('permission.denied', 403);
  }

  /** The caller's own session, or 404 for any other id (no existence leak). */
  private async ownSession(principal: Principal, sessionId: string) {
    const session = await this.prisma.uploadSession.findFirst({
      where: { id: sessionId, userId: principal.userId },
    });
    if (!session) throw new ApiError('permission.not_found', 404);
    return session;
  }

  /** The caller's session while parts may still arrive or after it was finalized; 410 once expired. */
  private async openSession(principal: Principal, sessionId: string) {
    const session = await this.ownSession(principal, sessionId);
    if (!session.finalizedFileId && session.expiresAt <= this.clock.now())
      throw new ApiError('file.session_expired', 410);
    return session;
  }

  private async fileView(fileId: string): Promise<UploadedFileView> {
    const file = await this.prisma.file.findUniqueOrThrow({ where: { id: fileId } });
    return {
      id: file.id,
      kind: file.kind,
      mime: file.mime,
      sizeBytes: Number(file.sizeBytes),
      capturedAt: file.capturedAt?.toISOString() ?? null,
      uploadedAt: file.uploadedAt.toISOString(),
      virusScan: file.virusScan,
      flags: file.flags,
      duplicateOf: null,
    };
  }

  private async dropPartsQuietly(sessionId: string): Promise<void> {
    try {
      await dropParts(this.storage, sessionId);
    } catch (error) {
      // the uploads bucket empties itself after two days; nothing points at the parts any more
      this.logger.warn({ err: error }, 'upload parts not removed');
    }
  }

  private async removeQuietly(bucket: Bucket, key: string): Promise<void> {
    try {
      await this.storage.remove(bucket, key);
    } catch (error) {
      this.logger.warn({ err: error, bucket }, 'upload object not removed');
    }
  }
}

const expiry = (now: Date) => new Date(now.getTime() + UPLOAD_RULES.sessionLifeMs);

function declaredOf(session: { declared: unknown }): Declared {
  return declaredSchema.parse(session.declared);
}

function sessionView(session: SessionRow): UploadSessionView {
  return {
    id: session.id,
    chunkSize: UPLOAD_RULES.partSize,
    partCount: session.partCount,
    partsReceived: [...session.partsReceived].sort((a, b) => a - b),
    bytesReceived: Number(session.bytesReceived),
    expiresAt: session.expiresAt.toISOString(),
    fileId: session.finalizedFileId,
  };
}

/** The fields that make two creates the same upload. */
const SAME_UPLOAD = ['kind', 'entityType', 'entityId', 'slot', 'mime', 'sizeBytes'] as const;

/**
 * The session an earlier create with the same client id made: refused once it expired unfinished
 * (the device starts over with a new id), and when the request describes another file.
 */
function replayOf(
  session: SessionRow & { declared: unknown },
  body: UploadSessionCreate,
  now: Date,
): UploadSessionView {
  if (!session.finalizedFileId && session.expiresAt <= now)
    throw new ApiError('file.session_expired', 410);
  const declared = declaredOf(session);
  if (
    SAME_UPLOAD.some((field) => declared[field] !== body[field]) ||
    declared.sha256 !== body.sha256.toLowerCase()
  )
    throw new ApiError('file.session_mismatch', 409);
  return sessionView(session);
}

/** The type of the joined bytes, when it is the declared one and the kind takes it; else 415. */
function acceptedType(head: Buffer, declared: Declared): FileType {
  const type = detectType(head);
  if (!type || !sameFileType(type, declared.mime) || maxSizeOf(declared.kind, type) === null)
    throw new ApiError('file.type_not_allowed', 415);
  return type;
}

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
