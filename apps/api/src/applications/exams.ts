import { type ExamResultRequest, examType, latestFinal, uuidv7 } from '@css/shared';
import { isoDateInDhaka } from '@css/shared/format';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolation } from '../core/db-errors.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { ApplicationEvents } from '../notifications/application-events.js';
import type { Replayable } from '../services/uploads.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { assertReachesApplication, reachesApplication } from './callers.js';
import { servesAsOfficialDaee } from './officials.js';

export const EXAM_PERMISSION = 'exam.record';
/** The states in which a family sits its exams: once the application is approved. */
const EXAMS_WHILE = ['approved', 'implementation'];
/** The stages of the dawah classes, in their order; the exams are taken inside them. */
const CLASS_STAGES = ['training', 'initial_exam', 'final_exam'];

/** One person's result of an exam (contract `ApplicationExamResult`). */
export const applicationExamResultSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: examType,
  heldOn: z.iso.date(),
  score: z.number().nullable(),
  passed: z.boolean(),
  /** The family member who sat it; null for the beneficiary. */
  familyMember: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
  conductedBy: z.object({ id: z.uuid(), name: z.string() }),
  recordedAt: z.iso.datetime({ offset: true }),
});
export type ApplicationExamResult = z.infer<typeof applicationExamResultSchema>;

/** The exams of an application's family as its record shows them (contract `ApplicationExams`). */
export const applicationExamsSchema = z.object({
  /** Every result of the family in this project, oldest first. */
  results: z.array(applicationExamResultSchema),
  /** The beneficiary's own latest final result, which decides; null before one. */
  latestFinal: z.object({ heldOn: z.iso.date(), passed: z.boolean() }).nullable(),
  /** Whether the reader may enter a result now. */
  mayRecord: z.boolean(),
  /**
   * The beneficiary's family members a result may name, for a reader who may enter one; a name
   * only for a reader of the household.
   */
  members: z.array(z.object({ id: z.uuid(), name: z.string().nullable() })),
});
export type ApplicationExams = z.infer<typeof applicationExamsSchema>;

const RESULT_SELECT = {
  id: true,
  score: true,
  passed: true,
  createdAt: true,
  exam: {
    select: {
      projectId: true,
      type: true,
      heldOn: true,
      conductedByRef: { select: { id: true, displayName: true } },
    },
  },
  familyMember: { select: { id: true, name: true } },
} as const;

/**
 * The exam results of a beneficiary and their family, in the given projects, oldest first (by
 * the day held, then the entry).
 */
export async function examResultsOf(
  db: Tx | PrismaService,
  beneficiaryId: string,
  projectIds: readonly string[],
  /** Whether the reader may see the household's names; without it a member keeps the id alone. */
  namesMembers = true,
): Promise<ApplicationExamResult[]> {
  if (!projectIds.length) return [];
  const rows = await db.examResult.findMany({
    where: { beneficiaryId, exam: { projectId: { in: [...projectIds] } } },
    orderBy: [{ exam: { heldOn: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
    select: RESULT_SELECT,
  });
  return rows.map((r) => ({
    id: r.id,
    projectId: r.exam.projectId,
    type: examType.parse(r.exam.type),
    heldOn: r.exam.heldOn.toISOString().slice(0, 10),
    score: r.score === null ? null : r.score.toNumber(),
    passed: r.passed,
    familyMember: r.familyMember
      ? { id: r.familyMember.id, name: namesMembers ? r.familyMember.name : null }
      : null,
    conductedBy: { id: r.exam.conductedByRef.id, name: r.exam.conductedByRef.displayName },
    recordedAt: r.createdAt.toISOString(),
  }));
}

/**
 * The exams part of an application's record, on a template whose stages hold the exams; a family
 * member is named only for a reader of the household (`namesMembers`), as on the profile.
 */
export async function examsOf(
  db: PrismaService,
  application: { projectId: string; beneficiaryId: string | null },
  mayRecord: boolean,
  namesMembers: boolean,
): Promise<ApplicationExams> {
  const results = application.beneficiaryId
    ? await examResultsOf(db, application.beneficiaryId, [application.projectId], namesMembers)
    : [];
  const latest = latestFinal(
    results.map((r) => ({ ...r, familyMemberId: r.familyMember?.id ?? null })),
    application.projectId,
  );
  const members =
    mayRecord && application.beneficiaryId
      ? (
          await db.beneficiaryFamilyMember.findMany({
            where: { beneficiaryId: application.beneficiaryId, active: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, name: true },
          })
        ).map((m) => ({ id: m.id, name: namesMembers ? m.name : null }))
      : [];
  return {
    results,
    latestFinal: latest ? { heldOn: latest.heldOn, passed: latest.passed } : null,
    mayRecord,
    members,
  };
}

/**
 * The initial and final exams of a self-reliance family. The project's Official দায়ী records a
 * result, or the family's own Local দায়ী once the RPM has given them the exam duty on the project
 * (their reach is the families they teach); nobody else, whatever their role holds. The
 * application must be approved and its classes started; a final follows an initial. The day may
 * not be in the future nor before the approval. One sitting is one `exams` row per project,
 * type, day and দায়ী; a person has one result in a sitting, and a retake is a later sitting. A
 * mistaken result is put right only by a later one. The first initial and the first final move
 * the stage; a final result tells the দায়ী, the volunteer and the region's RPM.
 */
export class ApplicationExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly events: ApplicationEvents,
  ) {}

  /** `namesMembers`: whether the caller reads the household, so a family member is named. */
  async record(
    principal: Principal,
    applicationId: string,
    body: ExamResultRequest,
    namesMembers: boolean,
  ): Promise<Replayable<ApplicationExamResult>> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    await assertReachesApplication(this.access, principal, access, EXAM_PERMISSION, applicationId);
    const { projectId } = await this.prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { projectId: true },
    });
    // an official records only as the project's Official দায়ী, whatever else their role holds
    if (
      principal.kind === 'staff' &&
      !(await servesAsOfficialDaee(this.prisma, projectId, actor))
    ) {
      this.access.denied(actor, EXAM_PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    const earlier = await this.earlier(principal, applicationId, body.clientUuid, namesMembers);
    if (earlier) return { value: earlier, replay: true };
    try {
      const id = await this.prisma.$transaction((tx) =>
        this.write(tx, principal, applicationId, body),
      );
      const [made] = (await this.list(applicationId, namesMembers)).filter((r) => r.id === id);
      return { value: made!, replay: false };
    } catch (error) {
      // the same result sent twice at once answers the first, whether the second waited on the
      // lock and met the result or met the unique index; another one of the sitting is refused
      const taken = error instanceof ApiError && error.code === 'exam.result_exists';
      if (!taken && !isUniqueViolation(error)) throw error;
      const raced = await this.earlier(principal, applicationId, body.clientUuid, namesMembers);
      if (raced) return { value: raced, replay: true };
      throw new ApiError('exam.result_exists', 409);
    }
  }

  /** Every exam result of the application's family in its project, for a reader of it. */
  async results(
    principal: Principal,
    applicationId: string,
    namesMembers: boolean,
  ): Promise<ApplicationExamResult[]> {
    const access = await this.access.load(principal.userId);
    await assertReachesApplication(
      this.access,
      principal,
      access,
      'application.view',
      applicationId,
    );
    return this.list(applicationId, namesMembers);
  }

  private async list(
    applicationId: string,
    namesMembers: boolean,
  ): Promise<ApplicationExamResult[]> {
    const application = await this.prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { projectId: true, beneficiaryId: true },
    });
    return application.beneficiaryId
      ? examResultsOf(this.prisma, application.beneficiaryId, [application.projectId], namesMembers)
      : [];
  }

  private async write(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    body: ExamResultRequest,
  ): Promise<string> {
    const actor = principal.userId;
    const [locked] = await tx.$queryRaw<
      {
        status: string;
        stage: string | null;
        project_id: string;
        beneficiary_id: string | null;
        approved_at: Date | null;
        owner_volunteer_id: string | null;
        region_location_id: string;
      }[]
    >`
      SELECT status, stage, project_id, beneficiary_id, approved_at, owner_volunteer_id,
             region_location_id
        FROM applications WHERE id = ${applicationId}::uuid AND deleted_at IS NULL FOR UPDATE`;
    if (!locked) throw new ApiError('permission.not_found', 404);
    if (!EXAMS_WHILE.includes(locked.status) || !locked.beneficiary_id)
      throw new ApiError('exam.application_not_approved', 409);
    // the classes come first (a দায়ী given), and a final follows an initial
    if (!locked.stage || (body.type === 'final' && locked.stage === 'training'))
      throw new ApiError('exam.out_of_order', 409);
    if (!CLASS_STAGES.includes(locked.stage)) throw new ApiError('application.not_editable', 409);
    const now = this.clock.now();
    const approvedOn = locked.approved_at ? isoDateInDhaka(locked.approved_at) : null;
    if (body.heldOn > isoDateInDhaka(now) || (approvedOn !== null && body.heldOn < approvedOn))
      throw new ApiError('exam.date_out_of_range', 422);
    if (
      body.familyMemberId &&
      (await tx.beneficiaryFamilyMember.count({
        where: { id: body.familyMemberId, beneficiaryId: locked.beneficiary_id, active: true },
      })) === 0
    )
      throw new ApiError('exam.not_family_member', 422);

    // the sitting is found or made; two results entered at once meet the same row
    await tx.$executeRaw`
      INSERT INTO exams (id, project_id, type, held_on, conducted_by, created_by, updated_by)
      VALUES (${uuidv7()}::uuid, ${locked.project_id}::uuid, ${body.type}, ${body.heldOn}::date,
              ${actor}::uuid, ${actor}::uuid, ${actor}::uuid)
      ON CONFLICT (project_id, type, held_on, conducted_by) DO NOTHING`;
    const sitting = await tx.exam.findUniqueOrThrow({
      where: {
        projectId_type_heldOn_conductedBy: {
          projectId: locked.project_id,
          type: body.type,
          heldOn: new Date(`${body.heldOn}T00:00:00Z`),
          conductedBy: actor,
        },
      },
      select: { id: true },
    });
    const taken = await tx.examResult.count({
      where: {
        examId: sitting.id,
        beneficiaryId: locked.beneficiary_id,
        familyMemberId: body.familyMemberId ?? null,
      },
    });
    if (taken) throw new ApiError('exam.result_exists', 409);
    const resultId = uuidv7();
    await tx.examResult.create({
      data: {
        id: resultId,
        examId: sitting.id,
        beneficiaryId: locked.beneficiary_id,
        familyMemberId: body.familyMemberId ?? null,
        score: body.score ?? null,
        passed: body.passed,
        clientUuid: body.clientUuid,
        createdAt: now,
        createdBy: actor,
        updatedAt: now,
        updatedBy: actor,
      },
    });
    // the first initial and the first final move the stage, through the template's guards
    const next =
      body.type === 'initial' && locked.stage === 'training'
        ? 'initial_exam'
        : body.type === 'final' && locked.stage === 'initial_exam'
          ? 'final_exam'
          : null;
    if (next) {
      await this.engine.checkStage(tx, principal, applicationId, next);
      await tx.application.update({
        where: { id: applicationId },
        data: { stage: next, updatedAt: now, updatedBy: actor },
      });
    }
    await this.audit.record(tx, {
      action: 'application.exam_recorded',
      entityType: 'application',
      entityId: applicationId,
      old: { status: locked.status, stage: locked.stage },
      new: {
        status: locked.status,
        stage: next ?? locked.stage,
        examId: sitting.id,
        resultId,
        type: body.type,
        heldOn: body.heldOn,
        score: body.score ?? null,
        passed: body.passed,
        familyMemberId: body.familyMemberId ?? null,
      },
      clientUuid: body.clientUuid,
    });
    if (body.type === 'final')
      await this.events.publishExam(tx, {
        application: {
          id: applicationId,
          projectId: locked.project_id,
          ownerVolunteerId: locked.owner_volunteer_id,
          regionLocationId: locked.region_location_id,
        },
        resultId,
        actorId: actor,
      });
    return resultId;
  }

  /**
   * The result an earlier request with this client id entered, when it is this caller's result for
   * this application's family; a client id used for anything else is refused.
   */
  private async earlier(
    principal: Principal,
    applicationId: string,
    clientUuid: string,
    namesMembers: boolean,
  ): Promise<ApplicationExamResult | null> {
    const row = await this.prisma.examResult.findUnique({
      where: { clientUuid },
      select: { id: true, createdBy: true },
    });
    if (!row) return null;
    const found = (await this.list(applicationId, namesMembers)).find((r) => r.id === row.id);
    if (!found || row.createdBy !== principal.userId)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'clientUuid', code: 'validation.failed' },
      ]);
    return found;
  }
}

/**
 * Whether the reader may enter an exam result now: the project's Official দায়ী or the family's
 * Local দায়ী holding the duty, reaching the application, while its classes run.
 */
export async function mayRecordExam(
  prisma: PrismaService,
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  application: { id: string; projectId: string; status: string; stage: string | null },
): Promise<boolean> {
  if (!EXAMS_WHILE.includes(application.status)) return false;
  if (!application.stage || !CLASS_STAGES.includes(application.stage)) return false;
  if (
    principal.kind === 'staff' &&
    !(await servesAsOfficialDaee(prisma, application.projectId, principal.userId))
  )
    return false;
  return reachesApplication(access, principal, effective, EXAM_PERMISSION, application.id);
}
