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

/** The beneficiary's result of an exam (contract `ApplicationExamResult`). */
export const applicationExamResultSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: examType,
  heldOn: z.iso.date(),
  score: z.number().nullable(),
  passed: z.boolean(),
  conductedBy: z.object({ id: z.uuid(), name: z.string() }),
  recordedAt: z.iso.datetime({ offset: true }),
});
export type ApplicationExamResult = z.infer<typeof applicationExamResultSchema>;

/** The beneficiary's exams as the application's record shows them (contract `ApplicationExams`). */
export const applicationExamsSchema = z.object({
  /** Every result of the beneficiary in this project, oldest first. */
  results: z.array(applicationExamResultSchema),
  /** The beneficiary's latest final result, which decides; null before one. */
  latestFinal: z.object({ heldOn: z.iso.date(), passed: z.boolean() }).nullable(),
  /** Whether the reader may enter a result now. */
  mayRecord: z.boolean(),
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
} as const;

/**
 * The exam results of a beneficiary in the given projects, oldest first (by the day held, then
 * the entry).
 */
export async function examResultsOf(
  db: Tx | PrismaService,
  beneficiaryId: string,
  projectIds: readonly string[],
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
    conductedBy: { id: r.exam.conductedByRef.id, name: r.exam.conductedByRef.displayName },
    recordedAt: r.createdAt.toISOString(),
  }));
}

/** Whether the beneficiary's latest final exam in the project is passed; the support waits on it. */
export async function finalPassed(
  db: Tx | PrismaService,
  beneficiaryId: string | null,
  projectId: string,
): Promise<boolean> {
  if (!beneficiaryId) return false;
  return (
    latestFinal(await examResultsOf(db, beneficiaryId, [projectId]), projectId)?.passed === true
  );
}

/** The exams part of an application's record, on a template whose stages hold the exams. */
export async function examsOf(
  db: PrismaService,
  application: { projectId: string; beneficiaryId: string | null },
  mayRecord: boolean,
): Promise<ApplicationExams> {
  const results = application.beneficiaryId
    ? await examResultsOf(db, application.beneficiaryId, [application.projectId])
    : [];
  const latest = latestFinal(results, application.projectId);
  return {
    results,
    latestFinal: latest ? { heldOn: latest.heldOn, passed: latest.passed } : null,
    mayRecord,
  };
}

/** The protected class of care data, exam results among them. */
export const BENEFICIARY_CARE = 'beneficiary.care';

/** An application as the exam reads of it ask for it. */
interface ExamApplication {
  id: string;
  projectId: string;
  beneficiaryId: string | null;
  status: string;
  stage: string | null;
}

/**
 * Whether this caller reads the exam results of the application: an official who sees care data,
 * or the দায়ী who may record a result for this family now; never the volunteer who brought it.
 */
async function readsExams(
  db: PrismaService,
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  fieldClasses: ReadonlySet<string>,
  application: ExamApplication,
): Promise<{ reads: boolean; mayRecord: boolean }> {
  const mayRecord = await mayRecordExam(db, access, principal, effective, application);
  return { reads: mayRecord || fieldClasses.has(BENEFICIARY_CARE), mayRecord };
}

/** The exams part of an application's record for this reader, or null to one who may not read it. */
export async function examsForReader(
  db: PrismaService,
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  fieldClasses: ReadonlySet<string>,
  application: ExamApplication,
): Promise<ApplicationExams | null> {
  const { reads, mayRecord } = await readsExams(
    db,
    access,
    principal,
    effective,
    fieldClasses,
    application,
  );
  return reads ? examsOf(db, application, mayRecord) : null;
}

/**
 * The initial and final exams of a self-reliance beneficiary; the family attends the classes and
 * sits no exam. The project's Official দায়ী records a result, or the family's own Local দায়ী once the RPM has given them the exam duty on the project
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

  async record(
    principal: Principal,
    applicationId: string,
    body: ExamResultRequest,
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
    const earlier = await this.earlier(principal, applicationId, body.clientUuid);
    if (earlier) return { value: earlier, replay: true };
    try {
      const id = await this.prisma.$transaction((tx) =>
        this.write(tx, principal, applicationId, body),
      );
      const [made] = (await this.list(applicationId)).filter((r) => r.id === id);
      return { value: made!, replay: false };
    } catch (error) {
      // the same result sent twice at once answers the first, whether the second waited on the
      // lock and met the result or met the unique index; another one of the sitting is refused
      const taken = error instanceof ApiError && error.code === 'exam.result_exists';
      if (!taken && !isUniqueViolation(error)) throw error;
      const raced = await this.earlier(principal, applicationId, body.clientUuid);
      if (raced) return { value: raced, replay: true };
      throw new ApiError('exam.result_exists', 409);
    }
  }

  /** Every exam result of the application's beneficiary in its project, for a reader of it. */
  async results(principal: Principal, applicationId: string): Promise<ApplicationExamResult[]> {
    const access = await this.access.load(principal.userId);
    await assertReachesApplication(
      this.access,
      principal,
      access,
      'application.view',
      applicationId,
    );
    const application = await this.prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { id: true, projectId: true, beneficiaryId: true, status: true, stage: true },
    });
    const { reads } = await readsExams(
      this.prisma,
      this.access,
      principal,
      access,
      access.fieldClasses,
      application,
    );
    if (!reads) {
      this.access.denied(principal.userId, 'application.view', 'application');
      throw new ApiError('permission.denied', 403);
    }
    return this.list(applicationId);
  }

  private async list(applicationId: string): Promise<ApplicationExamResult[]> {
    const application = await this.prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { projectId: true, beneficiaryId: true },
    });
    return application.beneficiaryId
      ? examResultsOf(this.prisma, application.beneficiaryId, [application.projectId])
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
        district_id: string;
      }[]
    >`
      SELECT status, stage, project_id, beneficiary_id, approved_at, owner_volunteer_id,
             region_location_id, district_id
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
      where: { examId: sitting.id, beneficiaryId: locked.beneficiary_id },
    });
    if (taken) throw new ApiError('exam.result_exists', 409);
    const resultId = uuidv7();
    await tx.examResult.create({
      data: {
        id: resultId,
        examId: sitting.id,
        beneficiaryId: locked.beneficiary_id,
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
          districtId: locked.district_id,
        },
        resultId,
        actorId: actor,
      });
    return resultId;
  }

  /**
   * The result an earlier request with this client id entered, when it is this caller's result for
   * this application's beneficiary; a client id used for anything else is refused.
   */
  private async earlier(
    principal: Principal,
    applicationId: string,
    clientUuid: string,
  ): Promise<ApplicationExamResult | null> {
    const row = await this.prisma.examResult.findUnique({
      where: { clientUuid },
      select: { id: true, createdBy: true },
    });
    if (!row) return null;
    const found = (await this.list(applicationId)).find((r) => r.id === row.id);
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
