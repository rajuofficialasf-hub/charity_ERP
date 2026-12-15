import { uuidv7 } from '@css/shared';
import {
  followUpMethod,
  type FollowUpRecord,
  type FollowUpsQuery,
  followUpAnswersSchema,
} from '@css/shared/beneficiaries';
import { isoDateInDhaka } from '@css/shared/format';
import { z } from 'zod';
import type { AccessService } from '../access/service.js';
import { beneficiaryRowsProjectWhere, beneficiaryWhere, type Scope } from '../access/scope.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolation } from '../core/db-errors.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { HOLDING_STATES } from './budget-ledger.js';
import type { Replayable } from './uploads.js';

/** The kind and slot of a follow-up's photo on its evaluation. */
export const FOLLOW_UP_PHOTO = 'followup_photo';

/** One follow-up evaluation as the office reads it (contract `FollowUp`). */
export const followUpSchema = z.object({
  id: z.uuid(),
  beneficiaryId: z.uuid(),
  project: z.object({ id: z.uuid(), nameBn: z.string(), nameEn: z.string() }).nullable(),
  /** How the check was made; only an earlier follow-up says it. */
  method: followUpMethod.nullable(),
  evaluatedOn: z.iso.date(),
  evaluatedBy: z.object({ id: z.uuid(), name: z.string() }),
  recordedAt: z.iso.datetime({ offset: true }),
  /** The answers of an earlier follow-up, recorded while the form still asked questions. */
  answers: followUpAnswersSchema,
  remarks: z.string().nullable(),
  /** The follow-up's photos, oldest first; only a follow-up of a project takes one. */
  photos: z.array(z.uuid()),
});
export type FollowUp = z.infer<typeof followUpSchema>;

const SELECT = {
  id: true,
  beneficiaryId: true,
  method: true,
  evaluatedAt: true,
  createdAt: true,
  answers: true,
  remarks: true,
  project: { select: { id: true, nameBn: true, nameEn: true } },
  evaluatedByRef: { select: { id: true, displayName: true } },
} as const;
type Row = Prisma.FollowupEvaluationGetPayload<{ select: typeof SELECT }>;

/**
 * The follow-up evaluations of a beneficiary: an official checks on the person whenever they
 * choose, with no schedule and no reminder, also after the project closed, and writes what they
 * found. The server sets the day and the project; a photo follows as an upload to the evaluation.
 * The office reads them on the profile, newest first.
 */
export class FollowUpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
  ) {}

  async record(
    principal: Principal,
    scope: Scope,
    beneficiaryId: string,
    body: FollowUpRecord,
  ): Promise<Replayable<FollowUp>> {
    const actor = principal.userId;
    await this.reach(principal, scope, beneficiaryId);
    const earlier = await this.earlier(actor, beneficiaryId, body.clientUuid);
    if (earlier) return { value: earlier, replay: true };
    const now = this.clock.now();
    const evaluatedOn = isoDateInDhaka(now);
    const projectId = await this.projectOf(scope, beneficiaryId);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const id = uuidv7();
        await tx.followupEvaluation.create({
          data: {
            id,
            beneficiaryId,
            projectId,
            evaluatedBy: actor,
            evaluatedAt: new Date(`${evaluatedOn}T00:00:00Z`),
            remarks: body.remarks,
            clientUuid: body.clientUuid,
            createdAt: now,
            createdBy: actor,
            updatedAt: now,
            updatedBy: actor,
          },
        });
        await this.audit.record(tx, {
          action: 'beneficiary.follow_up_recorded',
          entityType: 'beneficiary',
          entityId: beneficiaryId,
          new: { followUpId: id, projectId, evaluatedOn },
          clientUuid: body.clientUuid,
        });
        return id;
      });
      return { value: (await this.byIds(this.prisma, [id]))[0]!, replay: false };
    } catch (error) {
      // the same follow-up sent twice at once: the second answers the first
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.earlier(actor, beneficiaryId, body.clientUuid);
      if (!raced) throw error;
      return { value: raced, replay: true };
    }
  }

  /**
   * The follow-ups of a profile the reader reaches, newest first by the day of the check: those of
   * no project and those of the projects the reader's rows of the profile hold, as the profile
   * counts them.
   */
  async list(principal: Principal, scope: Scope, beneficiaryId: string, query: FollowUpsQuery) {
    await this.reach(principal, scope, beneficiaryId);
    const rows = beneficiaryRowsProjectWhere(scope);
    const where: Prisma.FollowupEvaluationWhereInput = {
      AND: [{ beneficiaryId }, rows ? { OR: [{ projectId: null }, { project: rows }] } : {}],
    };
    const [total, found] = await Promise.all([
      this.prisma.followupEvaluation.count({ where }),
      this.prisma.followupEvaluation.findMany({
        where,
        select: SELECT,
        orderBy: [{ evaluatedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { rows: await this.views(this.prisma, found), total };
  }

  /** The live profile in the caller's scope, or 404 for a profile out of reach or retired. */
  private async reach(principal: Principal, scope: Scope, beneficiaryId: string) {
    const found = await this.prisma.beneficiary.count({
      where: { AND: [{ id: beneficiaryId, mergedIntoId: null }, beneficiaryWhere(scope)] },
    });
    if (!found) {
      this.access.denied(principal.userId, scope.permission, 'beneficiary');
      throw new ApiError('permission.not_found', 404);
    }
  }

  /**
   * The project a follow-up belongs to: among the person's applications on the projects the caller
   * reaches, the latest that holds its approval, or the latest of all; none when there is none.
   */
  private async projectOf(scope: Scope, beneficiaryId: string): Promise<string | null> {
    const rows = beneficiaryRowsProjectWhere(scope);
    const latest = (where: Prisma.ApplicationWhereInput) =>
      this.prisma.application.findFirst({
        where: { beneficiaryId, deletedAt: null, ...(rows ? { project: rows } : {}), ...where },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { projectId: true },
      });
    const found =
      (await latest({ status: { in: HOLDING_STATES } })) ??
      (await latest({ status: { not: 'draft' } }));
    return found?.projectId ?? null;
  }

  /**
   * The follow-up an earlier request with this client id recorded, when it is this caller's
   * follow-up of this profile; a client id used for anything else is refused.
   */
  private async earlier(
    actor: string,
    beneficiaryId: string,
    clientUuid: string,
  ): Promise<FollowUp | null> {
    const row = await this.prisma.followupEvaluation.findUnique({
      where: { clientUuid },
      select: { id: true, beneficiaryId: true, evaluatedBy: true },
    });
    if (!row) return null;
    if (row.beneficiaryId !== beneficiaryId || row.evaluatedBy !== actor)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'clientUuid', code: 'validation.failed' },
      ]);
    return (await this.byIds(this.prisma, [row.id]))[0] ?? null;
  }

  private async byIds(db: Tx | PrismaService, ids: string[]) {
    const rows = await db.followupEvaluation.findMany({
      where: { id: { in: ids } },
      select: SELECT,
    });
    return this.views(db, rows);
  }

  /** The rows as the office reads them, each with its photos. */
  private async views(db: Tx | PrismaService, rows: Row[]): Promise<FollowUp[]> {
    const links = rows.length
      ? await db.fileLink.findMany({
          where: {
            entityType: 'followup_evaluation',
            entityId: { in: rows.map((r) => r.id) },
            slot: FOLLOW_UP_PHOTO,
            file: { kind: FOLLOW_UP_PHOTO },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { entityId: true, fileId: true },
        })
      : [];
    return rows.map((r) => ({
      id: r.id,
      beneficiaryId: r.beneficiaryId,
      project: r.project,
      method: followUpMethod.nullable().parse(r.method),
      evaluatedOn: r.evaluatedAt.toISOString().slice(0, 10),
      evaluatedBy: { id: r.evaluatedByRef.id, name: r.evaluatedByRef.displayName },
      recordedAt: r.createdAt.toISOString(),
      // an answer of a question since taken away is not shown
      answers: followUpAnswersSchema
        .strip()
        .catch({})
        .parse(r.answers ?? {}),
      remarks: r.remarks,
      photos: links.filter((l) => l.entityId === r.id).map((l) => l.fileId),
    }));
  }
}
