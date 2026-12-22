import { answerValueSchema } from '@css/shared';
import { identityNumberIn } from '../applications/answers.js';
import {
  pendingSlotsOf,
  photoFieldKeys,
  slotParts,
  slotPath,
} from '../applications/pending-photos.js';
import { type Answer, type FormDefinition, optionalIdentityOf, validate } from '@css/shared/forms';
import { isoDateInDhaka } from '@css/shared/format';
import type { IdentityRules, ReviewChecklist } from '@css/shared/projects';
import type { EffectiveAccess, EffectiveGrant } from '../access/effective.js';
import type { Clock } from '../core/clock.js';
import type { Tx } from '../core/prisma.service.js';
import { type PhotoState, photoStateOf } from '../services/distribution-photos.js';
import { photosComplete } from '@css/shared/distribution';
import { stagedWork } from '@css/shared/construction';
import { ADVANCE_VOUCHER_WORKFLOW } from '@css/shared/expenses';
import { readDefinition } from '../services/forms.js';
import type { BuiltGuard } from './registry.js';
import { ApiError } from '../i18n/api-error.js';
import { NOT_COUNTED_STATES } from '../applications/limit.js';
import {
  EVIDENCE_WORKFLOW,
  evidencePhotosComplete,
  placardPhotoPresent,
  vouchersVerified,
} from '../applications/evidence.js';
import { advancesCover, vouchersDecided } from '../applications/advance-settlement.js';
import { finalPassed } from '../applications/exams.js';
import { visitRecorded } from '../applications/visits.js';
import { type HouseState, houseState, openIssuesOf } from '../applications/construction-state.js';
import {
  againstScore,
  type CommentReason,
  quotaFull,
  repeatReasons,
} from '../applications/decision-rules.js';

/** The application a transition is about, with what the guards read of its project. */
export interface EngineApplication {
  id: string;
  projectId: string;
  formVersionId: string;
  beneficiaryId: string | null;
  ownerVolunteerId: string | null;
  createdByUserId: string | null;
  createdBy: string | null;
  submittedBy: string | null;
  status: string;
  zakatDecision: string | null;
  /** On work counted in units: the units an approval fixed. */
  approvedUnits?: number | null;
  updatedAt: Date;
  /** The photo slots an offline record still waits for; each counts as answered. */
  pendingPhotos?: unknown;
  /** The record's flags; a late sync is judged against the window at the time it was made. */
  flags?: readonly string[];
  /** The device time an offline record was made, moved onto the server's clock. */
  clientCreatedAt?: Date | null;
  project: {
    status: string;
    applyFrom: Date | null;
    applyTo: Date | null;
    perVolunteerLimit: number | null;
    /**
     * The template's approval override, when this transition's permission is the one it names:
     * only a grant carrying the condition, or one the panel or a project gave, may make the move.
     */
    approval: { permission: string; condition: string } | null;
    /** The guards the template adds to every approval of its applications. */
    approvalGuards?: readonly string[];
    /** Whether the project counts its work in units (a sapling), approved with a number. */
    perUnit?: boolean;
    /**
     * What the project's application asks about identity and contact, read from the project's
     * stored settings for this check; never from the request or the record.
     */
    identityRules: IdentityRules;
    /** The project's review checklist, read from its stored settings for this check. */
    reviewChecklist: ReviewChecklist;
  };
}

export interface GuardInput {
  reason?: string;
  comment?: string;
  message?: string;
}

/** What a guard may read; the answers, the definition and the photos load once, on first use. */
export class GuardContext {
  private definitionCache?: Promise<FormDefinition>;
  private answersCache?: Promise<Answer[]>;
  private photosCache?: Promise<PhotoState | null>;
  private workflowCache?: Promise<string>;
  private houseCache?: Promise<HouseState | null>;

  constructor(
    readonly tx: Tx,
    readonly application: EngineApplication,
    readonly actor: { userId: string; kind: string; access: EffectiveAccess },
    readonly input: GuardInput,
    readonly clock: Clock,
    /** The state the move reaches. */
    readonly to: string,
  ) {}

  definition(): Promise<FormDefinition> {
    this.definitionCache ??= readDefinition(this.tx, this.application.formVersionId, 'official');
    return this.definitionCache;
  }

  /** Where the application's photos stand against what its handover rows need. */
  photos(): Promise<PhotoState | null> {
    this.photosCache ??= photoStateOf(this.tx, this.application.id);
    return this.photosCache;
  }

  /** The key of the project's workflow. */
  workflow(): Promise<string> {
    this.workflowCache ??= this.tx.project
      .findUniqueOrThrow({
        where: { id: this.application.projectId },
        select: { workflowDefinition: { select: { key: true } } },
      })
      .then((p) => p.workflowDefinition.key);
    return this.workflowCache;
  }

  /**
   * Where a house or a tube well stands with its photos; null on a project whose applications are
   * not worked stage by stage.
   */
  house(): Promise<HouseState | null> {
    this.houseCache ??= this.workflow().then((key) =>
      stagedWork(key) ? houseState(this.tx, this.application) : null,
    );
    return this.houseCache;
  }

  answers(): Promise<Answer[]> {
    this.answersCache ??= this.tx.applicationAnswer
      .findMany({
        where: { applicationId: this.application.id },
        select: { repeatIndex: true, value: true, field: { select: { fieldKey: true } } },
      })
      .then((rows) =>
        // the stored value is parsed, not trusted: a row another writer shaped wrongly fails here
        rows.map((r) => ({
          fieldKey: r.field.fieldKey,
          repeatIndex: r.repeatIndex,
          value: answerValueSchema.parse(r.value),
        })),
      );
    return this.answersCache;
  }

  /**
   * The answers checked as the actor's audience sees the form: a volunteer's check reads the
   * volunteer-visible questions and their answers only, so an official's answers in the official
   * section neither fail nor count for them.
   */
  async validation() {
    const audience =
      this.actor.kind === 'volunteer' ? ('volunteer' as const) : ('official' as const);
    const definition =
      audience === 'official'
        ? await this.definition()
        : await readDefinition(this.tx, this.application.formVersionId, audience);
    const keys = new Set(definition.sections.flatMap((s) => s.fields.map((f) => f.fieldKey)));
    const answers = (await this.answers()).filter((a) => keys.has(a.fieldKey));
    const options = {
      audience,
      today: isoDateInDhaka(this.clock.now()),
      previous: answers,
      // the document and the mobile may stay empty only where the project says so
      optionalIdentity: optionalIdentityOf(this.application.project.identityRules, audience),
    };
    const result = validate(definition, answers, options);
    // a photo still on the phone is on its way: its slot is not a missing answer; only a photo
    // question of this form may be such a slot, in the path the validator reports it by
    const photos = photoFieldKeys(definition);
    const grouped = new Set(
      definition.sections.flatMap((s) =>
        s.fields.filter((f) => f.settings?.repeat?.group).map((f) => f.fieldKey),
      ),
    );
    const pending = new Set(
      pendingSlotsOf(this.application.pendingPhotos)
        .filter((slot) => photos.has(slotParts(slot).fieldKey))
        .map((slot) => slotPath(slot, grouped.has(slotParts(slot).fieldKey))),
    );
    if (result.ok || pending.size === 0) return result;
    const errors = result.errors.filter(
      (e) => !(e.code === 'validation.required' && pending.has(e.path)),
    );
    if (errors.length) return { ok: false, errors };
    // only the waiting photos were missing: the answers pass as a draft's do, with the computed values
    return validate(definition, answers, { ...options, draft: true });
  }
}

/**
 * What a guard answers: the move may go on (`true`), is refused (`false`), or may go on only with
 * a comment that says why, for each reason the guard found (a decision against the score order, an
 * approval in a full quota, of a person who appears again in the project under another profile or
 * of someone of the same family).
 */
export type GuardResult = boolean | { comment: readonly CommentReason[] };
export type Guard = (ctx: GuardContext) => Promise<GuardResult>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** The people an application needs before its work starts, by workflow. */
const WORKERS_OF: ReadonlyMap<string, readonly string[]> = new Map([
  ['implementation_evidence', ['local_daee']],
  ['construction', ['local_daee', 'paid_volunteer']],
]);
const IDENTITY_NUMBER = /^(\d{10}|\d{13}|\d{17})$/;

/**
 * One function per built guard of the catalogue (docs/architecture/WORKFLOW_ENGINE.md, "Guard
 * catalogue"); each answers whether the move may happen and never changes anything.
 */
/**
 * Whether one of the grants gives a template's final approval: one that carries the override's
 * condition, or one a global role, the panel or a project gave; a role's own grant without the
 * condition does not (docs/architecture/WORKFLOW_ENGINE.md, "Exceptions and overrides").
 */
export const givesFinalApproval = (
  grants: readonly EffectiveGrant[],
  approval: { permission: string; condition: string },
): boolean =>
  grants.some(
    (g) =>
      g.permission === approval.permission &&
      (g.condition === approval.condition ||
        g.source === 'global_role' ||
        g.source === 'panel_grant' ||
        g.source === 'project_grant'),
  );

export const GUARDS: Record<BuiltGuard, Guard> = {
  'project.active': async (ctx) => ctx.application.project.status === 'active',
  'project.not_closed': async (ctx) =>
    !['closed', 'cancelled'].includes(ctx.application.project.status),
  // an unset date leaves that side open, as the public link reads the window; a record held as
  // a late sync was made inside the window on the phone, and the office's verification keeps it
  'deadline.open': async (ctx) => {
    const { flags, clientCreatedAt } = ctx.application;
    const madeAt =
      flags?.includes('late_sync') && clientCreatedAt ? clientCreatedAt : ctx.clock.now();
    const today = isoDateInDhaka(madeAt);
    const from = day(ctx.application.project.applyFrom);
    const to = day(ctx.application.project.applyTo);
    return (from === null || from <= today) && (to === null || today <= to);
  },
  'limit.not_exceeded': async (ctx) => {
    const { ownerVolunteerId, projectId, id } = ctx.application;
    const limit = ctx.application.project.perVolunteerLimit;
    if (!ownerVolunteerId || limit === null) return true;
    // every live application of the owner but this one, drafts included
    const others = await ctx.tx.application.count({
      where: {
        projectId,
        ownerVolunteerId,
        id: { not: id },
        status: { notIn: NOT_COUNTED_STATES },
      },
    });
    return others < limit;
  },
  // a project that asks the document "if they have one" lets the answer stay empty; a number
  // that is given must be a valid one everywhere
  'identity.present': async (ctx) => {
    // read from the identity answer directly, so a missing answer elsewhere does not hide the
    // identity's own refusal
    const number = identityNumberIn(await ctx.definition(), await ctx.answers());
    if (!number) return ctx.application.project.identityRules.document === 'optional';
    return IDENTITY_NUMBER.test(number);
  },
  'mandatory_fields.present': async (ctx) => (await ctx.validation()).ok,
  'beneficiary.not_blocked': async (ctx) => {
    if (!ctx.application.beneficiaryId) return true;
    const person = await ctx.tx.beneficiary.findUnique({
      where: { id: ctx.application.beneficiaryId },
      select: { isBlocked: true },
    });
    return person !== null && !person.isBlocked;
  },
  'volunteer.not_blocked': async (ctx) => {
    if (!ctx.application.ownerVolunteerId) return true;
    const blocked = await ctx.tx.blocklist.count({
      where: {
        subjectType: 'volunteer',
        subjectId: ctx.application.ownerVolunteerId,
        active: true,
      },
    });
    return blocked === 0;
  },
  'consent.accepted': async (ctx) => {
    if (!ctx.application.ownerVolunteerId) return true;
    const assignment = await ctx.tx.projectVolunteer.findFirst({
      where: {
        projectId: ctx.application.projectId,
        volunteerId: ctx.application.ownerVolunteerId,
        endedAt: null,
      },
      select: { consentStatus: true },
    });
    return assignment?.consentStatus === 'accepted';
  },
  // nobody decides on an application they brought (docs/DECISION_LOG.md, the application cycle)
  'actor.not_creator': async (ctx) => {
    const { createdByUserId, createdBy, submittedBy } = ctx.application;
    const me = ctx.actor.userId;
    return createdByUserId !== me && createdBy !== me && submittedBy !== me;
  },
  // the template's approval override (house construction: the PM gives the final approval)
  'approver.has_permission': async (ctx) => {
    const approval = ctx.application.project.approval;
    return !approval || givesFinalApproval(ctx.actor.access.grants, approval);
  },
  // a decision against the score order inside the quota area asks for a comment; it is never refused
  'score.comment_if_against_order': async (ctx) =>
    (await againstScore(ctx.tx, ctx.application.id, ctx.to))
      ? { comment: ['against_score'] }
      : true,
  // an approval in a full quota area asks for a comment; a quota never refuses a decision
  'quota.comment_if_full': async (ctx) =>
    ctx.to === 'approved' && (await quotaFull(ctx.tx, ctx.application.id))
      ? { comment: ['quota_full'] }
      : true,
  // an approval of a person who appears again in the project, as probably the same person under
  // another profile or as someone of the same family, asks for a comment where the project holds
  // that repeat; it never refuses (docs/architecture/WORKFLOW_ENGINE.md, the guard catalogue)
  'family.comment_if_match': async (ctx) => {
    if (ctx.to !== 'approved') return true;
    const reasons = await repeatReasons(ctx.tx, ctx.application.id);
    return reasons.length ? { comment: reasons } : true;
  },
  'zakat.eligible_if_zakat_fund': async (ctx) => {
    const zakat = await ctx.tx.fundSource.count({
      where: { projectId: ctx.application.projectId, source: 'zakat' },
    });
    return zakat === 0 || ctx.application.zakatDecision === 'eligible';
  },
  // a project that requires its review checklist sends an application for approval only once
  // every item of the checklist has an answer, a problem with its comment included
  // the volunteer whose application it is has confirmed packages on the project, so a package
  // can leave their hands
  'receipt.confirmed': async (ctx) => {
    const volunteerId = ctx.application.ownerVolunteerId;
    if (!volunteerId) return false;
    const received = await ctx.tx.stockDispatch.count({
      where: { projectId: ctx.application.projectId, volunteerId, receivedAt: { not: null } },
    });
    return received > 0;
  },
  // the photos of a distributed application: what the project's rule asks is on the server, and
  // nothing its rows announced still waits on the phone
  'photos.required_per_rule': async (ctx) => {
    const state = await ctx.photos();
    return state !== null && photosComplete(state.needs, state.have);
  },
  // a distribution's photos announced by its rows, a house's announced by its updates, or a
  // purchase's evidence: the placard's photo and every voucher's on the server
  'photos.not_pending_sync': async (ctx) => {
    const state = await ctx.photos();
    if (state !== null) return state.waiting === 0;
    const house = await ctx.house();
    if (house !== null) return house.waiting === 0;
    return (
      (await ctx.workflow()) === EVIDENCE_WORKFLOW &&
      (await evidencePhotosComplete(ctx.tx, ctx.application.id))
    );
  },
  'review_checklist.complete': async (ctx) => {
    const { required, items } = ctx.application.project.reviewChecklist;
    // a code listed twice is one item to answer
    const codes = [...new Set(items.map((i) => i.code))];
    if (!required || !codes.length) return true;
    const answered = await ctx.tx.applicationReviewCheck.count({
      where: { applicationId: ctx.application.id, itemCode: { in: codes } },
    });
    return answered === codes.length;
  },
  // the application has its people: the family's Local দায়ী, and on a house the paid volunteer who
  // writes its progress too
  'workers.assigned': async (ctx) => {
    const kinds = WORKERS_OF.get(await ctx.workflow());
    if (!kinds) throw new ApiError('workflow.guard_not_built', 409);
    for (const kind of kinds) {
      const active = await ctx.tx.workAssignment.count({
        where: {
          targetType: 'application',
          targetId: ctx.application.id,
          kind,
          activeTo: null,
        },
      });
      if (active === 0) return false;
    }
    return true;
  },
  // every stage of the project's list is done on the house, the final photo's among them
  'stages.all_completed': async (ctx) => {
    const house = await ctx.house();
    if (house === null) throw new ApiError('workflow.guard_not_built', 409);
    return house.progress.stages.length > 0 && house.progress.current === null;
  },
  // a visit was recorded after the office last asked for another one, does not itself ask for
  // another, and at least one of its photos is on the server
  'site_verification.recorded': async (ctx) => visitRecorded(ctx.tx, ctx.application.id),
  // no issue of the house waits for its solution; another house's, or one of the project, does not count
  'issues.all_resolved': async (ctx) => (await openIssuesOf(ctx.tx, ctx.application.id)) === 0,
  // the placard of the purchase has its photo; each finished stage of a house has one, the final
  // photo with the house among them
  'evidence.photo_present': async (ctx) => {
    const house = await ctx.house();
    if (house === null) return placardPhotoPresent(ctx.tx, ctx.application.id);
    return house.progress.current === null && house.withoutPhoto.length === 0;
  },
  // the application has vouchers and every one is verified
  'vouchers.verified': async (ctx) => vouchersVerified(ctx.tx, ctx.application.id),
  // no voucher of the application waits for a decision; one without any has none waiting
  'vouchers.decided': async (ctx) => vouchersDecided(ctx.tx, ctx.application.id),
  // the advances sent for the application are at least its verified vouchers
  'advance.covers_expense': async (ctx) => advancesCover(ctx.tx, ctx.application.id),
  // the beneficiary passed the final exam: their latest final result in the project is a pass
  'exam.passed': async (ctx) =>
    finalPassed(ctx.tx, ctx.application.beneficiaryId, ctx.application.projectId),
  // the money the next stage waits for is on the application: an advance where the work is paid
  // ahead, the beneficiary's support elsewhere
  'payment.recorded': async (ctx) =>
    (await ctx.tx.payment.count({
      where: {
        applicationId: ctx.application.id,
        type:
          (await ctx.workflow()) === ADVANCE_VOUCHER_WORKFLOW ? 'advance' : 'beneficiary_support',
      },
    })) > 0,
};
