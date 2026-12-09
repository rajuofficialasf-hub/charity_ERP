import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Logger } from 'pino';
import { uuidv7 } from '@css/shared';
import {
  canMoveReport,
  PROBLEM_REPORT_ENTITY,
  PROBLEM_REPORT_LIMITS,
  PROBLEM_REPORT_PHOTO_SLOT,
  type ProblemReportCreateBody,
  type ProblemReportsQuery,
  type ProblemReportStatus,
  type ProblemReportStatusBody,
} from '@css/shared/problem-reports';
import { holdsPermission, problemReportWhere, type Scope } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Principal } from '../auth/principal.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import { boundedRead } from '../core/bounded-read.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch, etagOf } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { cleanImage } from '../files/images.js';
import { bucketOf, problemReportKeyOf } from '../files/policy.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { enqueueFileProcess } from '../jobs/file-process.js';
import type { JobRunner } from '../jobs/job-runner.js';
import type { ProblemReportEvents } from '../notifications/problem-report-events.js';
import type { Bucket, StorageDriver } from '../storage/index.js';

/** The permission that reads the reports of others. */
export const REPORT_VIEW_PERMISSION = 'problem_report.view';
/** The permission that moves a report. */
const MANAGE_PERMISSION = 'problem_report.manage';
const RESOLVED: ProblemReportStatus = 'resolved';
const PHOTO_KIND = 'problem_report_photo';

const REPORT = {
  id: true,
  description: true,
  pagePath: true,
  appVersion: true,
  userAgent: true,
  language: true,
  status: true,
  resolutionComment: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  reporter: {
    select: {
      id: true,
      displayName: true,
      kind: true,
      userRolesUser: {
        where: { revokedAt: null },
        select: { roleKey: true },
        orderBy: { roleKey: 'asc' },
      },
    },
  },
  resolvedByRef: { select: { id: true, displayName: true } },
} as const satisfies Prisma.ProblemReportSelect;
type ReportRow = Prisma.ProblemReportGetPayload<{ select: typeof REPORT }>;

/** A report as its reporter and its readers meet it. */
export interface ProblemReportView {
  id: string;
  status: ProblemReportStatus;
  description: string;
  pagePath: string | null;
  appVersion: string | null;
  userAgent: string | null;
  language: string;
  reporter: { id: string; name: string; kind: string; roles: string[] };
  /** The one photo of the report, opened through the file routes. */
  photo: { fileId: string } | null;
  resolution: { comment: string; by: { id: string; name: string }; at: string } | null;
  /** The reader may move this report now. */
  mayManage: boolean;
  /** The version a move carries back in `If-Match`. */
  version: string;
  createdAt: string;
  updatedAt: string;
}

/** A reader of the reports: the caller and their scope of the route's permission. */
export interface ReportViewer {
  principal: Principal;
  scope: Scope;
}

/** The phone or browser of the request, as the database keeps it. */
const agentOf = (header: string | undefined): string | null =>
  header?.trim().slice(0, PROBLEM_REPORT_LIMITS.userAgent) || null;

const notFound = () => new ApiError('permission.not_found', 404);

/**
 * The problem reports of the pilot (docs/BUSINESS_RULES.md, "problem reports"): anyone signed in
 * sends one, with one photo at most while it is new; its reporter reads their own; the central
 * team reads and moves every report, an RPM those of the volunteers inside their reach. A report
 * outside the caller's reach does not exist for them. A move is audited, and a new or resolved
 * report is told in the app, never with its text.
 */
export class ProblemReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly storage: StorageDriver,
    private readonly jobs: JobRunner,
    private readonly events: ProblemReportEvents,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  /** A new report of the caller, with the phone the request names. */
  async create(
    principal: Principal,
    body: ProblemReportCreateBody,
    userAgent: string | undefined,
  ): Promise<ProblemReportView> {
    return this.prisma.$transaction(async (tx) => {
      const id = uuidv7();
      const row = await tx.problemReport.create({
        select: REPORT,
        data: {
          id,
          reporterId: principal.userId,
          description: body.description,
          pagePath: body.pagePath ?? null,
          appVersion: body.appVersion ?? null,
          userAgent: agentOf(userAgent),
          language: body.language,
          createdBy: principal.userId,
        },
      });
      // the audit keeps that a report was sent, never its text
      await this.audit.record(tx, {
        action: 'problem_report.created',
        entityType: PROBLEM_REPORT_ENTITY,
        entityId: id,
        new: { status: 'new', language: body.language },
        actorUserId: principal.userId,
      });
      const volunteer =
        principal.kind === 'volunteer'
          ? await tx.volunteer.findUnique({
              where: { userId: principal.userId },
              select: { id: true },
            })
          : null;
      await this.events.reported(tx, {
        id,
        reporterId: principal.userId,
        volunteerId: volunteer?.id ?? null,
      });
      const [view] = await this.views(tx, principal, [row]);
      return view!;
    });
  }

  /** The caller's own reports, newest first. */
  async own(principal: Principal, query: ProblemReportsQuery) {
    const where: Prisma.ProblemReportWhereInput = {
      reporterId: principal.userId,
      ...(query.status ? { status: query.status } : {}),
    };
    return this.page(this.prisma, principal, where, query);
  }

  /** The reports inside the reader's reach, newest first. */
  async list(viewer: ReportViewer, query: ProblemReportsQuery) {
    // a list across the country: a read the database cannot answer in time answers busy
    return boundedRead(this.prisma, (tx) =>
      this.page(
        tx,
        viewer.principal,
        {
          AND: [
            problemReportWhere(viewer.scope),
            ...(query.status ? [{ status: query.status }] : []),
          ],
        },
        query,
      ),
    );
  }

  /** One report: the caller's own, or one inside the reach of their reading permission. */
  async read(principal: Principal, reportId: string): Promise<ProblemReportView> {
    const access = await this.access.load(principal.userId);
    const read = holdsPermission(REPORT_VIEW_PERMISSION, access.grants)
      ? problemReportWhere(
          await this.access.scopeFor(principal, access, REPORT_VIEW_PERMISSION, 'volunteer'),
        )
      : null;
    // a reader of every report: an empty filter would drop out of the OR and leave only the own
    const where: Prisma.ProblemReportWhereInput =
      read && !Object.keys(read).length
        ? { id: reportId }
        : {
            AND: [
              { id: reportId },
              { OR: [{ reporterId: principal.userId }, ...(read ? [read] : [])] },
            ],
          };
    const row = await this.prisma.problemReport.findFirst({ where, select: REPORT });
    if (!row) {
      this.access.denied(principal.userId, REPORT_VIEW_PERMISSION, PROBLEM_REPORT_ENTITY);
      throw notFound();
    }
    const [view] = await this.views(this.prisma, principal, [row]);
    return view!;
  }

  /**
   * Takes a report up or resolves it. A report outside the mover's reach does not exist; a move
   * the statuses do not allow is refused (409), and so is a version read before another move.
   */
  async move(
    viewer: ReportViewer,
    reportId: string,
    ifMatch: string | undefined,
    body: ProblemReportStatusBody,
  ): Promise<ProblemReportView> {
    const me = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.problemReport.findFirst({
        where: { AND: [{ id: reportId }, problemReportWhere(viewer.scope)] },
        select: { id: true, status: true, updatedAt: true, reporterId: true },
      });
      if (!found) {
        this.access.denied(me, viewer.scope.permission, PROBLEM_REPORT_ENTITY);
        throw notFound();
      }
      // the table's check keeps the status to the three of the shared rules
      const from = found.status as ProblemReportStatus;
      if (!canMoveReport(from, body.status)) throw new ApiError('problem_report.move_refused', 409);
      assertIfMatch(ifMatch, found.updatedAt);
      const resolving = body.status === 'resolved' ? body : null;
      // the condition decides between two movers who read the same version; the stored time is
      // finer than the one read, so the version is the millisecond it lies in
      const moved = await tx.problemReport.updateMany({
        where: {
          id: reportId,
          status: from,
          updatedAt: { gte: found.updatedAt, lt: new Date(found.updatedAt.getTime() + 1) },
        },
        data: {
          status: body.status,
          updatedBy: me,
          ...(resolving
            ? { resolutionComment: resolving.comment, resolvedBy: me, resolvedAt: this.clock.now() }
            : {}),
        },
      });
      if (!moved.count) throw new ApiError('conflict.stale_version', 412);
      await this.audit.record(tx, {
        action: 'problem_report.status_changed',
        entityType: PROBLEM_REPORT_ENTITY,
        entityId: reportId,
        old: { status: from },
        new: { status: body.status },
        reason: resolving?.comment ?? null,
        actorUserId: me,
      });
      if (resolving)
        await this.events.resolved(tx, { id: reportId, reporterId: found.reporterId }, me);
      const row = await tx.problemReport.findUniqueOrThrow({
        where: { id: reportId },
        select: REPORT,
      });
      const [view] = await this.views(tx, viewer.principal, [row]);
      return view!;
    });
  }

  /**
   * The one photo of a report, from its reporter while the report is new: a JPEG or PNG with its
   * metadata stripped, stored privately and queued for the scan and the thumbnails. The same
   * photo sent again answers the file it made (`replay`); another photo, or one after the report
   * moved, is refused. The object is written first and removed again when the rows fail.
   */
  async attachPhoto(
    principal: Principal,
    reportId: string,
    body: unknown,
  ): Promise<{ value: { fileId: string }; replay: boolean }> {
    // the report is found first, so a photo sent to another person's report is never decoded
    const report = await this.prisma.problemReport.findFirst({
      where: { id: reportId, reporterId: principal.userId },
      select: { status: true },
    });
    if (!report) {
      this.access.denied(principal.userId, 'problem_report.create', PROBLEM_REPORT_ENTITY);
      throw notFound();
    }
    const image = Buffer.isBuffer(body) ? cleanImage(body) : null;
    if (!image) throw new ApiError('file.type_not_allowed', 415);
    const sha256 = createHash('sha256').update(image.bytes).digest('hex');
    const existing = await this.photoOf(this.prisma, reportId);
    if (existing) {
      if (existing.sha256 === sha256) return { value: { fileId: existing.id }, replay: true };
      throw new ApiError('problem_report.photo_exists', 409);
    }
    if (report.status !== 'new') throw new ApiError('problem_report.not_new', 409);
    const fileId = uuidv7();
    const bucket = bucketOf(PHOTO_KIND);
    const key = problemReportKeyOf({ fileId, type: image.mime, reportId });
    await this.storage.put(bucket, key, Readable.from(image.bytes), {
      contentType: image.mime,
      size: image.bytes.length,
    });
    try {
      await this.prisma.$transaction(async (tx) => {
        // one photo at a time per report: the row lock decides between two at once
        const [locked] = await tx.$queryRaw<{ status: string }[]>`
          SELECT status FROM problem_reports WHERE id = ${reportId}::uuid FOR UPDATE`;
        if (await this.photoOf(tx, reportId))
          throw new ApiError('problem_report.photo_exists', 409);
        if (locked?.status !== 'new') throw new ApiError('problem_report.not_new', 409);
        await tx.file.create({
          data: {
            id: fileId,
            bucket,
            storageDriver: this.storage.name,
            objectKey: key,
            kind: PHOTO_KIND,
            mime: image.mime,
            sizeBytes: image.bytes.length,
            sha256,
            source: 'gallery',
            uploadedBy: principal.userId,
            createdBy: principal.userId,
          },
        });
        await tx.fileLink.create({
          data: {
            id: uuidv7(),
            fileId,
            entityType: PROBLEM_REPORT_ENTITY,
            entityId: reportId,
            slot: PROBLEM_REPORT_PHOTO_SLOT,
            createdBy: principal.userId,
          },
        });
        // the scan and the thumbnails, as for every upload; the photo opens once cleared
        await enqueueFileProcess(this.jobs, tx, fileId);
        await this.audit.record(tx, {
          action: 'file.uploaded',
          entityType: 'file',
          entityId: fileId,
          new: { kind: PHOTO_KIND, size: image.bytes.length, reportId },
          actorUserId: principal.userId,
        });
      });
    } catch (error) {
      await this.removeQuietly(bucket, key);
      throw error;
    }
    return { value: { fileId }, replay: false };
  }

  /** The photo a report holds, if any. */
  private async photoOf(db: Tx, reportId: string) {
    const link = await db.fileLink.findFirst({
      where: {
        entityType: PROBLEM_REPORT_ENTITY,
        entityId: reportId,
        slot: PROBLEM_REPORT_PHOTO_SLOT,
      },
      select: { file: { select: { id: true, sha256: true } } },
    });
    return link?.file ?? null;
  }

  private async removeQuietly(bucket: Bucket, key: string): Promise<void> {
    try {
      await this.storage.remove(bucket, key);
    } catch (error) {
      // the rows were never written, so the object is unreachable; logged for the IT team
      this.logger.warn({ err: error, bucket }, 'problem report photo not removed');
    }
  }

  private async page(
    db: Tx,
    principal: Principal,
    where: Prisma.ProblemReportWhereInput,
    query: ProblemReportsQuery,
  ) {
    const [total, rows] = await Promise.all([
      db.problemReport.count({ where }),
      db.problemReport.findMany({
        where,
        select: REPORT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { rows: await this.views(db, principal, rows), total };
  }

  /** The rows as the caller meets them: the photo, the resolution and what they may do. */
  private async views(
    db: Tx,
    principal: Principal,
    rows: ReportRow[],
  ): Promise<ProblemReportView[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [links, movable] = await Promise.all([
      db.fileLink.findMany({
        where: {
          entityType: PROBLEM_REPORT_ENTITY,
          entityId: { in: ids },
          slot: PROBLEM_REPORT_PHOTO_SLOT,
        },
        select: { entityId: true, fileId: true },
      }),
      this.movable(db, principal, rows),
    ]);
    const photos = new Map(links.map((l) => [l.entityId, l.fileId]));
    return rows.map((row) => ({
      id: row.id,
      status: row.status as ProblemReportStatus,
      description: row.description,
      pagePath: row.pagePath,
      appVersion: row.appVersion,
      userAgent: row.userAgent,
      language: row.language,
      reporter: {
        id: row.reporter.id,
        name: row.reporter.displayName,
        kind: row.reporter.kind,
        roles: row.reporter.userRolesUser.map((r) => r.roleKey),
      },
      photo: photos.has(row.id) ? { fileId: photos.get(row.id)! } : null,
      resolution:
        row.status === RESOLVED && row.resolutionComment && row.resolvedByRef && row.resolvedAt
          ? {
              comment: row.resolutionComment,
              by: { id: row.resolvedByRef.id, name: row.resolvedByRef.displayName },
              at: row.resolvedAt.toISOString(),
            }
          : null,
      mayManage: movable.has(row.id),
      version: etagOf(row.updatedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  /** The open reports of the rows that the caller's moving permission reaches. */
  private async movable(db: Tx, principal: Principal, rows: ReportRow[]): Promise<Set<string>> {
    const open = rows.filter((r) => r.status !== RESOLVED).map((r) => r.id);
    if (!open.length) return new Set();
    const access = await this.access.load(principal.userId, db);
    if (!holdsPermission(MANAGE_PERMISSION, access.grants)) return new Set();
    const scope = await this.access.scopeFor(principal, access, MANAGE_PERMISSION, 'volunteer', db);
    const reached = await db.problemReport.findMany({
      where: { AND: [{ id: { in: open } }, problemReportWhere(scope)] },
      select: { id: true },
    });
    return new Set(reached.map((r) => r.id));
  }
}
