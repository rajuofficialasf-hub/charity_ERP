import {
  APPLICATION_ACTIONS,
  type ApplicationAction,
  leadInOf,
  type WorkflowDefinition,
  workflowDefinitionSchema,
} from '@css/shared';
import { budgetsPerUnit, projectStages, STAGES_COMPONENT } from '@css/shared/projects';
import type { AccessService } from '../access/service.js';
import { applicationWhere, holdsPermission } from '../access/scope.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch } from '../core/etag.js';
import type { Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { ApplicationEvents } from '../notifications/application-events.js';
import { syncApproved } from '../services/budget-ledger.js';
import { lockPeople, recountAfterMove } from '../services/help-history.js';
import {
  IDENTITY_RULES_SELECT,
  identityRulesOf,
  reviewChecklistOf,
} from '../services/project-identity-rules.js';
import { z } from 'zod';
import { readEffects, type SideEffect, type SideEffectRunner } from './effects.js';
import {
  type EngineApplication,
  GuardContext,
  type GuardInput,
  GUARDS,
  givesFinalApproval,
} from './guards.js';
import { isBuiltEffect, isBuiltGuard } from './registry.js';

type Transition = NonNullable<WorkflowDefinition['transitions']>[number];

const APPLICATION_SELECT = {
  id: true,
  projectId: true,
  formVersionId: true,
  beneficiaryId: true,
  ownerVolunteerId: true,
  createdByUserId: true,
  createdBy: true,
  submittedBy: true,
  status: true,
  // what the counting of the person's help reads before the move
  approvedAt: true,
  outcome: true,
  zakatDecision: true,
  approvedUnits: true,
  updatedAt: true,
  pendingPhotos: true,
  flags: true,
  clientCreatedAt: true,
  project: {
    select: {
      status: true,
      applyFrom: true,
      applyTo: true,
      perVolunteerLimit: true,
      workflowSnapshot: true,
      workflowDefinition: { select: { key: true, definition: true } },
      ...IDENTITY_RULES_SELECT,
    },
  },
} as const;

/**
 * What a caller adds to a move once every check has passed: `beforeApply` runs after the
 * permission, the scope, the version and the guards, and its columns are written with the new
 * state in the same statement (the submission binds the person this way, since a submitted
 * application always has one). It gets the move's time, the one the stamps of the move hold.
 */
export interface TransitionHooks {
  beforeApply?: (
    tx: Tx,
    application: EngineApplication,
    movedAt: Date,
  ) => Promise<Prisma.ApplicationUncheckedUpdateInput>;
  /** The volunteer an official made the move for; the audit entry names both. */
  onBehalfOfUserId?: string | null;
}

/**
 * What an approval writes beyond the application: a known person's new mobile reaches the profile
 * with the move that records the approval, whichever path made it (one decision, the bulk review,
 * a pull from the waitlist).
 */
export interface ApprovalWrites {
  approved(tx: Tx, principal: Principal, applicationId: string): Promise<void>;
}

export interface TransitionResult {
  id: string;
  from: string;
  to: string;
  /** The audit entry of the move (the auto moves that followed have their own). */
  auditId: string;
}

const froms = (t: Transition) => (Array.isArray(t.from) ? t.from : [t.from]);

/** A move between two states: the states it leaves, the one it reaches and the texts it takes. */
interface Step {
  from: readonly string[];
  to: string;
  texts: 'none' | 'reason' | 'reason_and_message';
}

/** A template's approval override: the moves of this permission need a grant with the condition. */
const approvalOverride = z.object({ permission: z.string(), require_condition: z.string() });

/** The permission of an application's final approval. */
export const APPROVE_PERMISSION = 'application.approve';
/** The internal guard every template with an approval override gets on that permission's moves. */
const APPROVER_GUARD = 'approver.has_permission';
/**
 * The internal guard of every move that ends a review: the project's checklist decides whether it
 * must be complete first (docs/BUSINESS_RULES.md, "Application workflow").
 */
const CHECKLIST_GUARD = 'review_checklist.complete';

/** The guards a template adds to every approval of its applications (`pre_approval`). */
const approvalGuardsAdd = z.object({ approval_guards_add: z.array(z.string()) });

function approvalGuardsOf(definition: WorkflowDefinition, permission: string): string[] {
  if (permission !== APPROVE_PERMISSION) return [];
  const parsed = approvalGuardsAdd.safeParse(definition.overrides?.pre_approval);
  return parsed.success ? parsed.data.approval_guards_add : [];
}

function approvalOf(definition: WorkflowDefinition, permission: string) {
  const parsed = approvalOverride.safeParse(definition.overrides?.approval);
  if (!parsed.success || parsed.data.permission !== permission) return null;
  return { permission, condition: parsed.data.require_condition };
}

type ApplicationRow = Prisma.ApplicationGetPayload<{ select: typeof APPLICATION_SELECT }>;

/**
 * An approval of work counted in units holds the number approved: the one the move writes, else
 * the one an earlier approval left. Elsewhere no number is taken.
 */
function assertApprovedUnits(
  application: EngineApplication,
  written: Prisma.ApplicationUncheckedUpdateInput,
): void {
  const given = written.approvedUnits;
  if (!application.project.perUnit) {
    if (given !== undefined)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'approvedUnits', code: 'validation.failed' },
      ]);
    return;
  }
  if ((given ?? application.approvedUnits ?? null) === null)
    throw new ApiError('validation.failed', 422, undefined, [
      { path: 'approvedUnits', code: 'validation.required' },
    ]);
}

/** The application as the guards read it, with its project's rules for this move's permission. */
function engineApplication(
  row: ApplicationRow,
  definition: WorkflowDefinition,
  permission: string,
): EngineApplication {
  return {
    ...row,
    project: {
      status: row.project.status,
      applyFrom: row.project.applyFrom,
      applyTo: row.project.applyTo,
      perVolunteerLimit: row.project.perVolunteerLimit,
      approval: approvalOf(definition, permission),
      approvalGuards: approvalGuardsOf(definition, permission),
      perUnit: budgetsPerUnit(definition.template),
      identityRules: identityRulesOf(row.project),
      reviewChecklist: reviewChecklistOf(row.project),
    },
  };
}

/**
 * The workflow engine (docs/architecture/WORKFLOW_ENGINE.md): moves an application through a
 * transition of its project's snapshot and nothing else. The caller must hold the transition's
 * permission with a scope that reaches the application, every guard must pass, then the state is
 * written, the effects are applied, one audit entry records the move with its texts, the
 * automatic moves the new state triggers follow, and the person's kept count of help is written
 * again where the move changed it, all in the same transaction.
 */
export class WorkflowEngine {
  constructor(
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
    private readonly events: ApplicationEvents,
    private readonly sideEffects: SideEffectRunner,
    private readonly approvals?: ApprovalWrites,
  ) {}

  async transition(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    action: ApplicationAction,
    input: GuardInput = {},
    ifMatch?: string,
    hooks: TransitionHooks = {},
  ): Promise<TransitionResult> {
    const spec = APPLICATION_ACTIONS[action];
    if ('later' in spec && spec.later) throw new ApiError('workflow.action_not_built', 409);
    // the person before the application, as every writer of a person's applications takes them
    // (`lockPeople` of services/help-history.ts): read without a lock, then the person, then the row
    const [person] = await tx.$queryRaw<{ beneficiary_id: string | null; status: string }[]>`
      SELECT beneficiary_id, status FROM applications WHERE id = ${applicationId}::uuid`;
    // one press that passes a step: the step's own move comes first, with its permission, scope,
    // version check, guards and audit, then this one on the version that move wrote
    const leadIn = person ? leadInOf(action, person.status) : null;
    if (leadIn) {
      await this.transition(tx, principal, applicationId, leadIn, {}, ifMatch);
      return this.transition(tx, principal, applicationId, action, input, undefined, hooks);
    }
    return this.run(tx, principal, applicationId, spec, action, input, ifMatch, hooks, person);
  }

  /**
   * A move a service makes as a step of its own work rather than an action of the table, such as
   * the distribution day's shortage sending an application back to the waitlist: the same
   * permission, scope, guards, effects and audit as an action, with `name` as the action the
   * audit entry and the messages carry.
   */
  async move(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    step: Step & { name: string },
    input: GuardInput = {},
    hooks: TransitionHooks = {},
  ): Promise<TransitionResult> {
    const [person] = await tx.$queryRaw<{ beneficiary_id: string | null; status: string }[]>`
      SELECT beneficiary_id, status FROM applications WHERE id = ${applicationId}::uuid`;
    return this.run(tx, principal, applicationId, step, step.name, input, undefined, hooks, person);
  }

  /**
   * The automatic move a trigger starts, such as `photos.synced` when a distribution photo is
   * stored: the transition the template names for the trigger from the application's state. Its
   * guards decide whether it happens now; one that does not pass leaves the application where it
   * is, since the trigger fires again with the next photo. The caller holds the application's lock.
   */
  async fire(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    trigger: string,
  ): Promise<TransitionResult | null> {
    const row = await tx.application.findUnique({
      where: { id: applicationId },
      select: APPLICATION_SELECT,
    });
    if (!row) return null;
    const definition = workflowDefinitionSchema.parse(
      row.project.workflowSnapshot ?? row.project.workflowDefinition.definition,
    );
    const transition = (definition.transitions ?? []).find(
      (t) => t.auto === true && t.trigger === trigger && froms(t).includes(row.status),
    );
    if (!transition) return null;
    const application = engineApplication(row, definition, transition.permission ?? '');
    const access = await this.access.load(principal.userId, tx);
    const ctx = new GuardContext(
      tx,
      application,
      { userId: principal.userId, kind: principal.kind, access },
      {},
      this.clock,
      transition.to,
    );
    for (const name of transition.guards ?? []) {
      if (!isBuiltGuard(name)) throw new ApiError('workflow.guard_not_built', 409);
      if ((await GUARDS[name](ctx)) !== true) return null;
    }
    const auditId = await this.apply(tx, principal, application, transition, trigger, {}, {});
    await this.followAutomatic(tx, principal, application, transition.to, definition);
    await recountAfterMove(tx, applicationId, row);
    // whether the application holds its approval may have changed, and Approved follows it
    await syncApproved(tx, { applicationId }, principal.userId);
    return { id: applicationId, from: application.status, to: transition.to, auditId };
  }

  /**
   * Whether the caller's grants give the final approval on the application's template, for a
   * decision its final approver takes outside a move. The caller has checked the scope.
   */
  async mayApprove(db: Tx, principal: Principal, applicationId: string): Promise<boolean> {
    const row = await db.application.findUnique({
      where: { id: applicationId },
      select: APPLICATION_SELECT,
    });
    if (!row) return false;
    const definition = workflowDefinitionSchema.parse(
      row.project.workflowSnapshot ?? row.project.workflowDefinition.definition,
    );
    const { grants } = await this.access.load(principal.userId, db);
    const approval = approvalOf(definition, APPROVE_PERMISSION);
    return (
      holdsPermission(APPROVE_PERMISSION, grants) &&
      (!approval || givesFinalApproval(grants, approval))
    );
  }

  /**
   * Checks the guards of the template's stage transition into `stage`, as a move checks its own; a
   * stage of the project's own list goes through the template's one transition for such stages.
   * The caller has already checked the stage's permission and scope; the stage is written by the
   * service whose work the stage is.
   */
  async checkStage(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    stage: string,
  ): Promise<void> {
    const row = await tx.application.findUnique({
      where: { id: applicationId },
      select: APPLICATION_SELECT,
    });
    if (!row) throw new ApiError('permission.not_found', 404);
    const definition = workflowDefinitionSchema.parse(
      row.project.workflowSnapshot ?? row.project.workflowDefinition.definition,
    );
    const steps = definition.stage_transitions ?? [];
    const step =
      steps.find((t) => t.to === stage && !t.project_stages) ??
      ((await this.isProjectStage(tx, row.projectId, stage))
        ? steps.find((t) => t.project_stages)
        : undefined);
    if (!step) throw new ApiError('workflow.transition_not_allowed', 409);
    const access = await this.access.load(principal.userId, tx);
    const ctx = new GuardContext(
      tx,
      engineApplication(row, definition, step.permission),
      { userId: principal.userId, kind: principal.kind, access },
      {},
      this.clock,
      row.status,
    );
    for (const name of step.guards ?? []) {
      if (!isBuiltGuard(name)) throw new ApiError('workflow.guard_not_built', 409);
      const result = await GUARDS[name](ctx);
      if (result !== true) throw new ApiError(`workflow.guard.${name.replace(/\./g, '_')}`, 409);
    }
  }

  private async isProjectStage(tx: Tx, projectId: string, stage: string): Promise<boolean> {
    const component = await tx.projectComponent.findUnique({
      where: { projectId_componentKey: { projectId, componentKey: STAGES_COMPONENT } },
      select: { settings: true },
    });
    return projectStages(component?.settings).some((s) => s.key === stage);
  }

  private async run(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    spec: Step,
    action: string,
    input: GuardInput,
    ifMatch: string | undefined,
    hooks: TransitionHooks,
    person: { beneficiary_id: string | null } | undefined,
  ): Promise<TransitionResult> {
    if (person?.beneficiary_id) await lockPeople(tx, [person.beneficiary_id]);
    await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
    const row = await tx.application.findUnique({
      where: { id: applicationId },
      select: APPLICATION_SELECT,
    });
    if (!row) throw new ApiError('permission.not_found', 404);
    // a draft project has no snapshot yet; its template still says what the move would be, and
    // the project.active guard refuses the move
    const definition = workflowDefinitionSchema.parse(
      row.project.workflowSnapshot ?? row.project.workflowDefinition.definition,
    );
    // the permission and the scope come first, so a caller the application is hidden from learns
    // neither that it exists nor its state: the action's target state names the permission, the
    // exact transition is matched to the state only after the scope check
    const candidates = (definition.transitions ?? []).filter(
      (t) => t.to === spec.to && t.permission,
    );
    const transition = candidates.find(
      (t) => froms(t).includes(row.status) && spec.from.includes(row.status),
    );
    const permission = (transition ?? candidates[0])?.permission;
    if (!permission) throw new ApiError('workflow.transition_not_allowed', 409);

    const access = await this.access.load(principal.userId, tx);
    if (!holdsPermission(permission, access.grants)) {
      this.access.denied(principal.userId, permission, 'application');
      throw new ApiError('permission.denied', 403);
    }
    const scope = await this.access.scopeFor(principal, access, permission, 'application', tx);
    const reached = await tx.application.count({
      where: { AND: [{ id: applicationId }, applicationWhere(scope)] },
    });
    if (reached === 0) throw new ApiError('permission.not_found', 404);
    if (!transition) throw new ApiError('workflow.transition_not_allowed', 409);
    const application = engineApplication(row, definition, permission);

    if (ifMatch !== undefined) assertIfMatch(ifMatch, row.updatedAt);
    if (transition.requires_reason && !input.reason?.trim())
      throw new ApiError('workflow.reason_required', 422);
    if (spec.texts === 'reason_and_message' && !input.message?.trim())
      throw new ApiError('workflow.message_required', 422);

    const ctx = new GuardContext(
      tx,
      application,
      { userId: principal.userId, kind: principal.kind, access },
      input,
      this.clock,
      transition.to,
    );
    await this.runGuards(transition, ctx);
    const auditId = await this.apply(tx, principal, application, transition, action, input, hooks);
    await this.followAutomatic(tx, principal, application, transition.to, definition);
    // the times the person was helped, kept on the profile, follow a move that changes whether the
    // application counts (docs/database/DATABASE_SCHEMA.md, "beneficiaries")
    await recountAfterMove(tx, applicationId, row);
    // whether the application holds its approval may have changed, and Approved follows it
    await syncApproved(tx, { applicationId }, principal.userId);
    return { id: applicationId, from: application.status, to: transition.to, auditId };
  }

  /** The effects that write their own rows, inside the move's transaction. */
  private async runSideEffects(
    tx: Tx,
    effects: readonly SideEffect[],
    applicationId: string,
    actor: string,
  ): Promise<void> {
    for (const effect of effects) await this.sideEffects.run(tx, effect, applicationId, actor);
  }

  private async runGuards(transition: Transition, ctx: GuardContext): Promise<void> {
    const guards = [...(transition.guards ?? [])];
    if (ctx.application.project.approval && !guards.includes(APPROVER_GUARD))
      guards.push(APPROVER_GUARD);
    if (transition.to === 'approved')
      for (const name of ctx.application.project.approvalGuards ?? [])
        if (!guards.includes(name)) guards.push(name);
    if (ctx.application.status === 'under_review' && transition.to === 'reviewed')
      guards.push(CHECKLIST_GUARD);
    const asked: string[] = [];
    for (const name of guards) {
      if (!isBuiltGuard(name)) throw new ApiError('workflow.guard_not_built', 409);
      const result = await GUARDS[name](ctx);
      if (result === false) throw new ApiError(`workflow.guard.${name.replace(/\./g, '_')}`, 409);
      if (result !== true) asked.push(...result.comment);
    }
    // a decision that asks for a comment goes on with one, and names why it asks without
    if (asked.length && !ctx.input.comment?.trim())
      throw new ApiError(
        'workflow.comment_required',
        422,
        undefined,
        asked.map((reason) => ({ path: reason, code: 'workflow.comment_required' })),
      );
  }

  /** Writes the new state with its stamps and texts, then the audit entry, then the messages. */
  private async apply(
    tx: Tx,
    principal: Principal,
    application: EngineApplication,
    transition: Transition,
    action: string,
    input: GuardInput,
    hooks: TransitionHooks,
  ): Promise<string> {
    for (const name of transition.effects ?? [])
      if (!isBuiltEffect(name)) throw new ApiError('workflow.effect_not_built', 409);
    const outcome = readEffects(transition.effects ?? [], this.events);
    const now = this.clock.now();
    const actor = principal.userId;
    const reason = input.reason?.trim() || null;
    const message = input.message?.trim() || null;
    const comment = input.comment?.trim() || null;
    const stamps: Record<string, unknown> = {};
    switch (transition.actor_recorded_as) {
      case 'submitted_by':
        Object.assign(stamps, { submittedBy: actor, submittedAt: now });
        break;
      case 'reviewed_by':
        Object.assign(stamps, { reviewedBy: actor, reviewedAt: now });
        break;
      case 'approved_by':
        Object.assign(stamps, { approvedBy: actor, approvedAt: now });
        break;
      case 'completed_by':
        Object.assign(stamps, { completedBy: actor, completedAt: now });
        break;
      default:
        break;
    }
    if (transition.to === 'rejected')
      Object.assign(stamps, { decisionComment: reason, rejectionMessage: message });
    else if (application.status === 'rejected')
      Object.assign(stamps, { decisionComment: reason, rejectionMessage: null });
    // the decision's own reason stays on the row; a comment asked by a guard goes beside it into
    // the audit entry, and becomes the row's note only when the decision has no reason
    else if (reason || comment) Object.assign(stamps, { decisionComment: reason ?? comment });
    if (transition.to === 'deleted') Object.assign(stamps, { deletedAt: now });
    const written = hooks.beforeApply ? await hooks.beforeApply(tx, application, now) : {};
    if (transition.to === 'approved') assertApprovedUnits(application, written);
    await tx.application.update({
      where: { id: application.id },
      data: {
        ...(outcome.outcome ? { outcome: outcome.outcome } : {}),
        ...written,
        status: transition.to,
        updatedBy: actor,
        updatedAt: now,
        ...stamps,
      },
    });
    await this.runSideEffects(tx, outcome.run, application.id, actor);
    if (transition.actor_recorded_as === 'approved_by')
      await this.approvals?.approved(tx, principal, application.id);
    const auditId = await this.audit.record(tx, {
      action: outcome.auditAction ?? `application.${action}`,
      entityType: 'application',
      entityId: application.id,
      old: { status: application.status },
      new: {
        status: transition.to,
        action,
        ...(comment ? { comment } : {}),
        ...(message ? { message } : {}),
        ...(outcome.locked ? { locked: true } : {}),
        ...(outcome.pending.length ? { effectsPending: outcome.pending } : {}),
      },
      reason,
      actorUserId: actor,
      onBehalfOfUserId: hooks.onBehalfOfUserId ?? null,
    });
    for (const key of outcome.notify)
      await this.events.publish(tx, key, { ...application, action, reason, message }, actor, now);
    return auditId;
  }

  /**
   * The automatic moves the new state triggers (`on_enter_<state>`), each audited on its own and
   * with its messages sent; `status` is the state the application has just entered.
   */
  private async followAutomatic(
    tx: Tx,
    principal: Principal,
    application: EngineApplication,
    status: string,
    definition: WorkflowDefinition,
  ): Promise<void> {
    for (let hops = 0; hops < 5; hops += 1) {
      const auto = (definition.transitions ?? []).find(
        (t) => t.auto === true && t.trigger === `on_enter_${status}` && froms(t).includes(status),
      );
      if (!auto) return;
      for (const name of auto.effects ?? [])
        if (!isBuiltEffect(name)) throw new ApiError('workflow.effect_not_built', 409);
      const outcome = readEffects(auto.effects ?? [], this.events);
      const now = this.clock.now();
      await tx.application.update({
        where: { id: application.id },
        data: { status: auto.to, updatedBy: principal.userId, updatedAt: now },
      });
      await this.runSideEffects(tx, outcome.run, application.id, principal.userId);
      await this.audit.record(tx, {
        action: outcome.auditAction ?? `application.${auto.to}`,
        entityType: 'application',
        entityId: application.id,
        old: { status },
        new: {
          status: auto.to,
          automatic: true,
          ...(outcome.locked ? { locked: true } : {}),
          ...(outcome.pending.length ? { effectsPending: outcome.pending } : {}),
        },
        actorUserId: principal.userId,
      });
      for (const key of outcome.notify)
        await this.events.publish(
          tx,
          key,
          { ...application, action: auto.to, reason: null, message: null },
          principal.userId,
          now,
        );
      status = auto.to;
    }
    throw new Error(`the automatic moves of application ${application.id} do not end`);
  }
}
