import { workflowDefinitionSchema } from '@css/shared';
import type { ProjectClose } from '@css/shared/projects';
import { ANIMAL_PHOTO_KINDS } from '@css/shared/qurbani';
import {
  accountOf,
  budgetExceededBy,
  type ExtendDeadline,
  fromPaisa,
  limitRequired,
  type ProjectAction,
  projectStatusOf,
  setupCheck,
  transitionFor,
  usedBucketOf,
} from '@css/shared/projects';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError, type ApiErrorDetail } from '../i18n/api-error.js';
import type { ProjectViewer, ProjectsService } from './projects.js';
import type { ProjectEvents } from '../notifications/project-events.js';
import type { AlertsService } from './alerts.js';
import { unsettledClaims } from './expense-claims.js';
import { advancesSettled, returnsAtClose } from './advance-returns.js';
import { balanceAtClose, settleDistributionsAtClose } from './stock-account.js';
import { donorsWithoutPhotos } from './qurbani/donors.js';
import { closeProjectApplications, reopenProjectApplications } from '../workflow/project-close.js';

/** What a close guard reads: the project, who closes it, and the reasons the close carries. */
interface CloseInput {
  projectId: string;
  actor: string;
  now: Date;
  /** The guards that already refused this close. */
  refusedBy: readonly string[];
  stockDifferenceReason?: string;
  returnOutstandingReason?: string;
}

/**
 * The close guards of modules not built yet pass until those modules exist; any key neither built
 * nor listed here fails the close, so a misspelled or forgotten guard never passes silently.
 */
const CLOSE_GUARDS_NOT_BUILT_YET: readonly string[] = [];

/**
 * What a close guard found: true where it passes, false where it refuses with nothing more to say,
 * or the lines of its refusal, the guard's own line first and then what it waits for.
 */
type GuardFinding = boolean | ApiErrorDetail[];

/** The refusal of a guard that names nothing, in its own words where the catalogue has them. */
const GUARD_CODES = new Map<string, string>([
  ['advances.settled', 'workflow.guard.advances_settled'],
]);
const TEMPLATE_GUARDS = 'workflow.guard.template_project_close_guards';

/** At most this many animals and this many donors are named in a refused close, beside the count. */
const NAMED = 50;

/**
 * The close guard of a Qurbani session: every animal that holds a donor's share has its three
 * photos; the refusal counts the animals still without them and names the first, each with its
 * type, number and whether a volunteer holds it, so the closer knows which wait for an allocation.
 */
async function animalPhotosComplete(tx: Tx, projectId: string): Promise<GuardFinding> {
  const where: Prisma.AnimalWhereInput = {
    projectId,
    animalSharesAnimal: { some: {} },
    NOT: { AND: ANIMAL_PHOTO_KINDS.map((kind) => ({ animalPhotosAnimal: { some: { kind } } })) },
  };
  const [count, short] = await Promise.all([
    tx.animal.count({ where }),
    tx.animal.findMany({
      where,
      select: { id: true, type: true, number: true, assignedVolunteerId: true },
      orderBy: [{ type: 'asc' }, { number: 'asc' }],
      take: NAMED,
    }),
  ]);
  if (!count) return true;
  return [
    {
      path: 'animal_photos.complete',
      code: 'workflow.guard.animal_photos_complete',
      params: { count: String(count) },
    },
    ...short.map((a) => ({
      path: a.id,
      code: 'workflow.guard.animal_photo_missing',
      params: {
        type: a.type,
        number: String(a.number),
        given: a.assignedVolunteerId ? 'yes' : 'no',
      },
    })),
  ];
}

/**
 * The close guard of a Qurbani session: every approved, placed donor not cancelled has the photo
 * email of each of their animals sent, or an official's comment on why it could not reach them;
 * the refusal counts the donors still without either and names the first of them.
 */
async function donorPhotosAccounted(tx: Tx, projectId: string): Promise<GuardFinding> {
  const short = await donorsWithoutPhotos(tx, projectId);
  if (!short.length) return true;
  return [
    {
      path: 'donor_photos.accounted',
      code: 'workflow.guard.donor_photos_accounted',
      params: { count: String(short.length) },
    },
    ...short.slice(0, NAMED).map((d) => ({
      path: d.id,
      code: 'workflow.guard.donor_photo_missing',
      params: { name: d.name },
    })),
  ];
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * The life of a project (docs/MASTER_SPEC.md, "Program and project setup (project configuration)"):
 * a complete draft is activated and its workflow snapshotted; the application window of an active
 * project is extended with a reason; closing is two steps, each with a reason, and the second runs
 * the workflow's close guards; a closing or closed project is reopened with a reason. Each action
 * locks the project, checks the move before the If-Match (so of two actions at once the second
 * finds the new state), writes and audits in one transaction.
 */
export class ProjectLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly projects: ProjectsService,
    private readonly clock: Clock,
    private readonly events: ProjectEvents,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * The close guards a workflow may list that have their module. A guard either answers whether
   * it passes or refuses the close with its own error, as the stock account does when it names
   * the difference.
   */
  private readonly closeGuards = new Map<
    string,
    (tx: Tx, close: CloseInput) => Promise<GuardFinding>
  >([
    [
      'stock.balanced',
      async (tx, close) => {
        await balanceAtClose(tx, this.audit, this.alerts, {
          projectId: close.projectId,
          actor: close.actor,
          reason: close.stockDifferenceReason,
        });
        return true;
      },
    ],
    ['advances.settled', (tx, close) => advancesSettled(tx, close.projectId)],
    ['animal_photos.complete', (tx, close) => animalPhotosComplete(tx, close.projectId)],
    ['donor_photos.accounted', (tx, close) => donorPhotosAccounted(tx, close.projectId)],
    [
      'returns.received',
      async (tx, close) => {
        // what is still out is known only once every advance is settled: no reason is asked for a
        // figure that will change, on a close that is refused anyway
        if (close.refusedBy.length) return true;
        await returnsAtClose(tx, this.audit, this.alerts, {
          projectId: close.projectId,
          actor: close.actor,
          now: close.now,
          reason: close.returnOutstandingReason,
        });
        return true;
      },
    ],
  ]);

  /** Locks the project and refuses a move its state does not allow, then a stale If-Match. */
  private async moving(
    tx: Tx,
    viewer: ProjectViewer,
    projectId: string,
    action: ProjectAction,
    ifMatch: string | undefined,
  ) {
    const project = await this.projects.locked(tx, viewer, projectId);
    const from = projectStatusOf(project.status);
    const to = transitionFor(action, from);
    if (!to) throw new ApiError('workflow.transition_not_allowed', 409);
    assertIfMatch(ifMatch, project.updatedAt);
    if (to === 'active') {
      // an inactive program has no open project: its row is locked, so a deactivation running at
      // the same moment waits for this move or sees the project open
      await tx.$queryRaw`SELECT id FROM programs WHERE id = ${project.programId}::uuid FOR UPDATE`;
      const program = await tx.program.findUniqueOrThrow({
        where: { id: project.programId },
        select: { active: true },
      });
      if (!program.active) throw new ApiError('program.inactive', 409);
    }
    return { project, from, to };
  }

  async activate(viewer: ProjectViewer, projectId: string, ifMatch: string | undefined) {
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const { project, from, to } = await this.moving(tx, viewer, projectId, 'activate', ifMatch);
      const [workflow, fundSources, areaCount, components, publishedForms, formFields] =
        await Promise.all([
          tx.project.findUniqueOrThrow({
            where: { id: projectId },
            select: {
              rules: true,
              dawahEnabled: true,
              workflowDefinition: { select: { definition: true } },
            },
          }),
          tx.fundSource.findMany({ where: { projectId }, select: { source: true, amount: true } }),
          tx.projectArea.count({ where: { projectId } }),
          tx.projectComponent.findMany({
            where: { projectId },
            select: { componentKey: true, enabled: true, settings: true },
          }),
          // a form of the kind other cannot take beneficiary applications, so it does not count
          tx.formVersion.count({
            where: { status: 'published', form: { projectId, kind: 'beneficiary_application' } },
          }),
          // the questions of those forms: a session counting saplings keeps two of their answers
          tx.formField.findMany({
            where: {
              formVersion: {
                status: 'published',
                form: { projectId, kind: 'beneficiary_application' },
              },
            },
            select: { fieldKey: true },
            distinct: ['fieldKey'],
          }),
        ]);
      const definition = workflowDefinitionSchema.parse(workflow.workflowDefinition.definition);
      const missing = setupCheck({
        name: { bn: project.nameBn, en: project.nameEn },
        year: project.year,
        workflowKey: project.workflowDefinition.key,
        applyFrom: day(project.applyFrom),
        applyTo: day(project.applyTo),
        perVolunteerLimit: project.perVolunteerLimit,
        limitRequired: limitRequired(definition),
        costPerBeneficiary: project.costPerBeneficiary?.toFixed(2) ?? null,
        targetBeneficiaries: project.targetBeneficiaries,
        fundSources: fundSources.map((f) => ({ source: f.source, amount: f.amount.toFixed(2) })),
        areaCount,
        components,
        rules: workflow.rules,
        dawahEnabled: workflow.dawahEnabled,
        publishedForm: publishedForms > 0,
        publishedFormKeys: formFields.map((f) => f.fieldKey),
      });
      if (missing.length)
        throw new ApiError(
          'workflow.guard.project_setup_complete',
          409,
          undefined,
          missing.map((m) => ({ path: m, code: 'validation.required' })),
        );
      const result = await this.projects.writeState(tx, projectId, {
        status: to,
        activatedAt: this.clock.now(),
        // the workflow as it was on activation: later versions never change a running project
        workflowSnapshot: definition as Prisma.InputJsonValue,
        updatedBy: actor,
      });
      await this.audit.record(tx, {
        action: 'project.activate',
        entityType: 'project',
        entityId: projectId,
        old: { status: from },
        new: { status: to, workflowVersion: project.workflowVersion },
      });
      await this.events.activated(tx, projectId, actor);
      return result;
    });
  }

  /** Moves the end of an active project's application window later, with a reason. */
  async extendDeadline(
    viewer: ProjectViewer,
    projectId: string,
    body: ExtendDeadline,
    ifMatch: string | undefined,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const project = await this.projects.locked(tx, viewer, projectId);
      if (project.status !== 'active') throw new ApiError('workflow.transition_not_allowed', 409);
      assertIfMatch(ifMatch, project.updatedAt);
      const current = day(project.applyTo);
      // ISO dates (yyyy-mm-dd) compare correctly as strings
      if (current !== null && body.newApplyTo <= current)
        throw new ApiError('project.deadline_not_later', 409);
      const result = await this.projects.writeState(tx, projectId, {
        applyTo: new Date(`${body.newApplyTo}T00:00:00Z`),
        updatedBy: viewer.principal.userId,
      });
      await this.audit.record(tx, {
        action: 'project.deadline_extend',
        entityType: 'project',
        entityId: projectId,
        old: { applyTo: current },
        new: { applyTo: body.newApplyTo },
        reason: body.reason,
      });
      await this.events.deadlineExtended(tx, projectId, body.newApplyTo, viewer.principal.userId);
      return result;
    });
  }

  /** Active to closing: new applications stop; the remaining work goes on. */
  async startClosing(
    viewer: ProjectViewer,
    projectId: string,
    reason: string,
    ifMatch: string | undefined,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { from, to } = await this.moving(tx, viewer, projectId, 'start_closing', ifMatch);
      const result = await this.projects.writeState(tx, projectId, {
        status: to,
        updatedBy: viewer.principal.userId,
      });
      await this.audit.record(tx, {
        action: 'project.closing',
        entityType: 'project',
        entityId: projectId,
        old: { status: from },
        new: { status: to },
        reason,
      });
      await this.events.lifecycle(tx, 'project_closing', projectId, viewer.principal.userId);
      return result;
    });
  }

  /**
   * Closing to closed, once every close guard of the workflow passes; then read-only. The
   * project's unfinished applications close with it, through the `project.closed` move of its
   * workflow, and their people's kept count of help is written again in this transaction.
   */
  async close(
    viewer: ProjectViewer,
    projectId: string,
    body: ProjectClose,
    ifMatch: string | undefined,
  ) {
    const { reason, stockDifferenceReason, returnOutstandingReason } = body;
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const { from, to } = await this.moving(tx, viewer, projectId, 'close', ifMatch);
      // every project waits for its expense claims, whatever its workflow: each sent claim is
      // decided, and each verified one paid, before the books close
      const open = await unsettledClaims(tx, projectId);
      if (open.length)
        throw new ApiError(
          'project.expenses_unsettled',
          409,
          { count: open.length },
          open.map((c) => ({
            path: c.id,
            code: 'expense_claim.unsettled',
            params: { volunteer: c.volunteerName, amount: c.amount, status: c.status },
          })),
        );
      const { workflowSnapshot, workflowDefinition } = await tx.project.findUniqueOrThrow({
        where: { id: projectId },
        select: { workflowSnapshot: true, workflowDefinition: { select: { key: true } } },
      });
      // a project only becomes active through activation, which stores the snapshot; without one
      // the close guards are unknown, so the close fails
      const snapshot = workflowDefinitionSchema.safeParse(workflowSnapshot);
      const failed: string[] = snapshot.success ? [] : ['workflow_snapshot'];
      const refusal: ApiErrorDetail[] = failed.map((g) => ({ path: g, code: TEMPLATE_GUARDS }));
      const guards = snapshot.data?.project_close_guards ?? [];
      const now = this.clock.now();
      const closing = { projectId, actor, now, stockDifferenceReason, returnOutstandingReason };
      // every guard runs, so one refusal names all that blocks the close at once
      for (const guard of guards) {
        if (CLOSE_GUARDS_NOT_BUILT_YET.includes(guard)) continue;
        const check = this.closeGuards.get(guard);
        const found = check ? await check(tx, { ...closing, refusedBy: failed }) : false;
        if (found === true) continue;
        failed.push(guard);
        refusal.push(
          ...(found === false
            ? [{ path: guard, code: GUARD_CODES.get(guard) ?? TEMPLATE_GUARDS }]
            : found),
        );
      }
      if (failed.length) throw new ApiError(TEMPLATE_GUARDS, 409, undefined, refusal);
      const result = await this.projects.writeState(tx, projectId, {
        status: to,
        closedAt: now,
        closedBy: actor,
        updatedBy: actor,
      });
      // a distribution project's packages given without a completed application post their cost
      // before the applications close
      if (guards.includes('stock.balanced'))
        await settleDistributionsAtClose(tx, this.alerts, { projectId, actor });
      await closeProjectApplications(tx, this.audit, snapshot.data!, { projectId, actor, now });
      // the close keeps how far the project passed its budget, after the last costs were posted
      const sums = await tx.budgetLedger.groupBy({
        by: ['bucket'],
        where: {
          projectId,
          bucket: { in: ['allocated', 'approved', usedBucketOf(workflowDefinition.key)] },
        },
        _sum: { amount: true },
      });
      const exceeded = budgetExceededBy(
        accountOf(
          sums.map((r) => ({ bucket: r.bucket, amount: r._sum.amount?.toFixed(2) ?? '0.00' })),
          workflowDefinition.key,
        ),
      );
      await this.audit.record(tx, {
        action: 'project.close',
        entityType: 'project',
        entityId: projectId,
        old: { status: from },
        new: { status: to, budgetExceededBy: fromPaisa(exceeded) },
        reason,
      });
      await this.events.lifecycle(tx, 'project_closed', projectId, actor);
      return result;
    });
  }

  /**
   * A closing or closed project returns to active, with a reason. The applications its close
   * closed return to the states and outcomes they had (from closing there are none).
   */
  async reopen(
    viewer: ProjectViewer,
    projectId: string,
    reason: string,
    ifMatch: string | undefined,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { project, from, to } = await this.moving(tx, viewer, projectId, 'reopen', ifMatch);
      const actor = viewer.principal.userId;
      const result = await this.projects.writeState(tx, projectId, {
        status: to,
        closedAt: null,
        closedBy: null,
        updatedBy: actor,
      });
      await reopenProjectApplications(tx, this.audit, { projectId, actor, now: this.clock.now() });
      await this.audit.record(tx, {
        action: 'project.reopen',
        entityType: 'project',
        entityId: projectId,
        old: { status: from, closedAt: project.closedAt?.toISOString() ?? null },
        new: { status: to },
        reason,
      });
      await this.events.lifecycle(tx, 'project_reopened', projectId, actor);
      return result;
    });
  }
}
