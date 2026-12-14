import { applicationWhere, projectWhere } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Env } from '../config/env.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import { EXAM_GATED } from './payments.js';
import type { ProjectViewer } from './projects.js';

/** Oldest first, by id, so the families who waited longest come first. */
const SORT = parseSort(undefined, ['id'], [{ field: 'id', direction: 'asc' }]);

/** A family waiting for its support, as the office's list shows it. */
export interface SupportDueRow {
  applicationId: string;
  appNo: string | null;
  beneficiaryName: string | null;
  /** The day of the final exam that the beneficiary passed. */
  passedOn: string;
  /** The project's cost per beneficiary, the amount to pay. */
  amount: string | null;
}

/**
 * The families of a self-reliance project whose support is still to be paid: approved, the
 * beneficiary's latest final exam in the project passed, and no support paid yet. Only the
 * applications inside the reader's reach of the payment permission are listed.
 */
export class SupportDueService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async list(viewer: ProjectViewer, projectId: string, query: PageQuery) {
    const project = await this.prisma.project.findFirst({
      where: { AND: [projectWhere(viewer.scope), { id: projectId }] },
      select: { costPerBeneficiary: true, workflowDefinition: { select: { key: true } } },
    });
    if (!project) throw new ApiError('permission.not_found', 404);
    // the beneficiary's latest final in the project: the one held last, of a day the last entered;
    // only a project whose support waits on the exam has any
    const passed =
      project.workflowDefinition.key !== EXAM_GATED
        ? []
        : await this.prisma.$queryRaw<{ id: string; held_on: Date }[]>`
      SELECT a.id, f.held_on
        FROM applications a
        JOIN LATERAL (
              SELECT r.passed, e.held_on
                FROM exam_results r JOIN exams e ON e.id = r.exam_id
               WHERE r.beneficiary_id = a.beneficiary_id
                 AND e.project_id = a.project_id
                 AND e.type = 'final'
               ORDER BY e.held_on DESC, r.created_at DESC, r.id DESC
               LIMIT 1) f ON f.passed
       WHERE a.project_id = ${projectId}::uuid
         AND a.status = 'implementation'
         AND a.stage = 'final_exam'
         AND a.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM payments p
                          WHERE p.application_id = a.id AND p.type = 'beneficiary_support')`;
    const passedOn = new Map(passed.map((r) => [r.id, r.held_on.toISOString().slice(0, 10)]));

    const reach = await this.access.scopeFor(
      viewer.principal,
      await this.access.load(viewer.principal.userId),
      viewer.scope.permission,
      'application',
    );
    const where = { AND: [applicationWhere(reach), { id: { in: [...passedOn.keys()] } }] };
    const binding = `projects.support_due|${viewer.principal.userId}|${projectId}`;
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const fetched = await this.prisma.application.findMany({
      where: cursor ? { AND: [where, keysetWhere(SORT, cursor)] } : where,
      orderBy: orderBy(SORT, direction),
      take: query.limit + 1,
      select: { id: true, appNo: true, beneficiary: { select: { name: true } } },
    });
    const result = buildPage(fetched, {
      limit: query.limit,
      sort: SORT,
      direction,
      hadCursor: Boolean(cursor),
      secret: this.env.CURSOR_SECRET,
      binding,
    });
    const amount = project.costPerBeneficiary?.toFixed(2) ?? null;
    return {
      rows: result.rows.map((a): SupportDueRow => ({
        applicationId: a.id,
        appNo: a.appNo,
        beneficiaryName: a.beneficiary?.name ?? null,
        passedOn: passedOn.get(a.id)!,
        amount,
      })),
      meta: result.meta,
    };
  }
}
