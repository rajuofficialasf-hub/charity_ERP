import { type DistributionDaysQuery, HANDOVER_OUTCOMES } from '@css/shared/distribution';
import { applicationWhere } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import { boundedRead } from '../core/bounded-read.js';
import type { PrismaService } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { ProjectViewer, ProjectsService } from './projects.js';

/** The right of the office's reading of what was given out, the same as the stock account's. */
const PERMISSION = 'stock.view';

const DAY_ROW = {
  id: true,
  doneOn: true,
  outcome: true,
  distributionsActivity: { select: { units: true } },
  application: {
    select: {
      id: true,
      appNo: true,
      kindCode: true,
      applicantName: true,
      beneficiary: { select: { name: true, village: true } },
      ownerVolunteer: { select: { id: true, user: { select: { displayName: true } } } },
    },
  },
} satisfies Prisma.ActivitySelect;
type DayRow = Prisma.ActivityGetPayload<{ select: typeof DAY_ROW }>;

function view(row: DayRow) {
  const application = row.application!;
  return {
    id: row.id,
    on: row.doneOn!.toISOString().slice(0, 10),
    outcome: row.outcome!,
    units: row.distributionsActivity?.units ?? null,
    application: {
      id: application.id,
      appNo: application.appNo,
      kindCode: application.kindCode,
      name: application.beneficiary?.name ?? application.applicantName ?? null,
      village: application.beneficiary?.village ?? null,
    },
    volunteer: application.ownerVolunteer
      ? { id: application.ownerVolunteer.id, name: application.ownerVolunteer.user.displayName }
      : null,
  };
}
export type DistributionDayRow = ReturnType<typeof view>;

/**
 * Which applications of a session were given what they got on which day, from whom and how
 * many: the rows that handed something over, newest day first, inside the reader's areas. The
 * office reads it beside the stock account; a volunteer reads their own day on the phone.
 */
export class DistributionDaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly projects: ProjectsService,
  ) {}

  async list(
    viewer: ProjectViewer,
    projectId: string,
    query: DistributionDaysQuery,
  ): Promise<{ rows: DistributionDayRow[]; total: number }> {
    const { principal } = viewer;
    if (principal.kind === 'volunteer') {
      this.access.denied(principal.userId, PERMISSION, 'project');
      throw new ApiError('permission.denied', 403);
    }
    // a session out of the reader's reach is not found
    await this.projects.get(viewer, projectId);
    const access = await this.access.load(principal.userId);
    const scope = await this.access.scopeFor(principal, access, PERMISSION, 'application');
    const where: Prisma.ActivityWhereInput = {
      projectId,
      type: 'distribution',
      outcome: { in: [...HANDOVER_OUTCOMES] },
      application: applicationWhere(scope),
      ...(query.from || query.to
        ? {
            doneOn: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    return boundedRead(this.prisma, async (tx) => {
      const [total, rows] = await Promise.all([
        tx.activity.count({ where }),
        tx.activity.findMany({
          where,
          orderBy: [{ doneOn: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          select: DAY_ROW,
        }),
      ]);
      return { rows: rows.map(view), total };
    });
  }
}
