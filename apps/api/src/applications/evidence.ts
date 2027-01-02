import {
  EVIDENCE_DIFFERENCES,
  evidenceDifference,
  type EvidenceReturn,
  type PlacardRecord,
  placardRecordSchema,
  uuidv7,
} from '@css/shared';
import { ADVANCE_VOUCHER_WORKFLOW } from '@css/shared/expenses';
import {
  fromPaisa,
  sumPaisa,
  toPaisa,
  VOUCHER_SUBMITTED_STAGE,
  WORK_COMPLETED_STAGE,
} from '@css/shared/projects';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolation } from '../core/db-errors.js';
import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { ApplicationEvents } from '../notifications/application-events.js';
import { post, reverse } from '../services/budget-ledger.js';
import { lockFilesOf } from '../files/locks.js';
import { lockApplication } from '../services/help-history.js';
import type { Replayable } from '../services/uploads.js';
import { APPROVE_PERMISSION, type WorkflowEngine } from '../workflow/engine.js';
import { namingShort, readSettlement, settle } from './advance-settlement.js';
import { seesAdvances } from './advances.js';
import { assertReachesApplication, reachesApplication } from './callers.js';
import { houseState } from './construction-state.js';

/** The workflow whose support is paid after the exam and evidenced by the purchase. */
export const EVIDENCE_WORKFLOW = 'implementation_evidence';
/** The activity a placard is written as, and the kind and slot of its photo. */
export const PURCHASE_ACTIVITY = 'purchase';
export const PLACARD_PHOTO = 'placard_photo';
/** The kind of a voucher's photo, on the voucher. */
const VOUCHER_PHOTO = 'voucher';
const SUBMIT = 'voucher.submit';
const VERIFY = 'voucher.verify';
const VIEW = 'application.view';
/** The stages in which the evidence is sent: after the payment, until it is completed. */
const OPEN_STAGES = ['payment', 'purchase'];
export const PURCHASE = 'purchase';
const VERIFIED = 'verified';
/** The outcome of a family whose purchase is verified. */
const SUPPORTED = 'supported';
/** The states of an application whose work is over. */
const ENDED: readonly string[] = ['completed', 'closed'];

/** How a workflow takes the evidence of what was spent on an application. */
export interface EvidenceShape {
  /** Whether a placard with its photo is part of the evidence. */
  placard: boolean;
  /** Whether a voucher is taken at this stage. */
  open: (stage: string | null) => boolean;
  /** Whether an item is verified or sent back at this stage. */
  decidedIn: (stage: string | null) => boolean;
  /** The stage that says the evidence is sent, from which it is completed. */
  sent: string;
  /** The stage the evidence is sent from. */
  sentFrom: string;
  /** Whether the evidence is taken only while the application is in work. */
  inWorkOnly: boolean;
  /** The notice the officials who verify get when it is sent. */
  notice: 'vouchers_submitted' | 'statement_submitted';
  /** The refusals of a voucher that comes too early and of a step that waits for the sending. */
  tooEarly: string;
  notSent: string;
}
const SHAPES: Record<string, EvidenceShape> = {
  // a self-reliance purchase: the placard and the vouchers, between the payment and the completion
  [EVIDENCE_WORKFLOW]: {
    placard: true,
    open: (stage) => stage !== null && OPEN_STAGES.includes(stage),
    decidedIn: (stage) => stage === PURCHASE,
    sent: PURCHASE,
    sentFrom: 'payment',
    inWorkOnly: false,
    notice: 'vouchers_submitted',
    tooEarly: 'evidence.not_paid',
    notSent: 'evidence.not_sent',
  },
  // a tube well: vouchers alone, from the first advance on, each decided where the work stands
  // (work that stops is closed only with its vouchers decided), sent as the statement with the
  // last stage
  [ADVANCE_VOUCHER_WORKFLOW]: {
    placard: false,
    open: (stage) => stage !== null,
    decidedIn: (stage) => stage !== null,
    sent: VOUCHER_SUBMITTED_STAGE,
    sentFrom: WORK_COMPLETED_STAGE,
    inWorkOnly: true,
    notice: 'statement_submitted',
    tooEarly: 'evidence.no_advance',
    notSent: 'evidence.statement_not_sent',
  },
};
/** Whether an application at this point may hold evidence that was sent back and waits. */
export const mayHoldReturns = (row: { stage: string | null; status: string }): boolean =>
  row.stage !== null && row.status === 'implementation';
/** How the workflow takes evidence; null for one that takes none on the application. */
export const evidenceShape = (workflow: string | null | undefined): EvidenceShape | null =>
  // eslint-disable-next-line security/detect-object-injection -- an own key of the table above
  workflow && Object.hasOwn(SHAPES, workflow) ? SHAPES[workflow]! : null;

const person = z.object({ id: z.uuid(), name: z.string() });
const amount = z.string();

const decided = z.object({ by: person, at: z.iso.datetime({ offset: true }) });
const returned = decided.extend({ reason: z.string() });
const placardItem = z.object({
  activityId: z.uuid(),
  by: person,
  at: z.iso.datetime({ offset: true }),
  comment: z.string().nullable(),
  /** The placard's photos, oldest first. */
  photos: z.array(z.uuid()),
});
/** What the caller may decide about a placard or a voucher now. */
const mayDecide = { mayVerify: z.boolean(), mayReturn: z.boolean() };

/** The purchase evidence of an application as its record shows it (contract `ApplicationEvidence`). */
export const applicationEvidenceSchema = z.object({
  applicationId: z.uuid(),
  stage: z.string().nullable(),
  /** The support paid, once it is. */
  paid: z.object({ amount, paidOn: z.iso.date() }).nullable(),
  /** The placard that counts: the one not sent back. */
  placard: placardItem.extend({ verified: decided.nullable(), ...mayDecide }).nullable(),
  /** The placards the office sent back, each with its reason, oldest first. */
  returnedPlacards: z.array(placardItem.extend({ returned })),
  /** Every voucher, the ones sent back with their reason; those count in no total. */
  vouchers: z.array(
    z.object({
      id: z.uuid(),
      kind: z.string(),
      amount,
      status: z.string(),
      submittedBy: z.string(),
      createdAt: z.iso.datetime({ offset: true }),
      photos: z.array(z.uuid()),
      verified: decided.nullable(),
      returned: returned.nullable(),
      ...mayDecide,
    }),
  ),
  vouchersTotal: amount,
  /** How the vouchers stand to the support paid, shown and never booked; none before the payment. */
  difference: z
    .object({ kind: z.enum(EVIDENCE_DIFFERENCES), amount, actualExpense: amount })
    .nullable(),
  /** Every photo of the evidence that counts is on the server. */
  photosComplete: z.boolean(),
  /** What was sent back and not sent again yet: the placard, and how many vouchers. */
  toResend: z.object({ placard: z.boolean(), vouchers: z.int().min(0) }),
  /** Who completed the evidence, once it is. */
  completed: decided.nullable(),
  locked: z.boolean(),
  /** The caller may send a placard or a voucher now. */
  maySubmit: z.boolean(),
  /** The caller may complete the evidence now. */
  mayComplete: z.boolean(),
  /**
   * Where the work is paid ahead: how its advances stand to its verified vouchers, for the
   * volunteer who holds the application and a reader of the project's money; `settled` once the
   * work ended and the figures are booked. Null for anyone else and on another workflow.
   */
  settlement: z
    .object({
      advances: amount,
      verified: amount,
      actualExpense: amount,
      returned: amount,
      short: amount,
      settled: z.boolean(),
    })
    .nullable(),
  /** The caller may close the work, paid ahead and stopped, as not installed now. */
  mayCloseNotInstalled: z.boolean(),
});
export type ApplicationEvidence = z.infer<typeof applicationEvidenceSchema>;

/** The photos linked to these records under their kind, oldest first, by record. */
async function photosOn(
  db: Tx | PrismaService,
  entityType: 'activity' | 'voucher',
  ids: readonly string[],
  kind: string,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const links = await db.fileLink.findMany({
    where: {
      entityType,
      entityId: { in: [...ids] },
      file: { kind, deletedAt: null },
      ...(entityType === 'activity' ? { slot: PLACARD_PHOTO } : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { entityId: true, fileId: true },
  });
  for (const link of links)
    out.set(link.entityId, [...(out.get(link.entityId) ?? []), link.fileId]);
  return out;
}

/** A placard the office sent back: kept as it was, and counted nowhere. */
const RETURNED = { evidenceReview: { is: { decision: 'returned' } } };
/** The purchases a person is helped by: every one the office did not send back. */
export const KEPT_PURCHASE = { type: PURCHASE_ACTIVITY, NOT: RETURNED };
/** The vouchers that count: every one the office did not send back. */
const COUNTED_VOUCHER = { status: { not: 'rejected' } };
const REVIEW = {
  select: {
    decision: true,
    reason: true,
    decidedAt: true,
    decidedByRef: { select: { id: true, displayName: true } },
  },
} as const;
const PLACARD = {
  id: true,
  doneAt: true,
  comment: true,
  doneBy: true,
  doneByRef: { select: { id: true, displayName: true } },
  evidenceReview: REVIEW,
} as const;

/** The purchase of an application: its placard that was not sent back, if one is written. */
function purchaseOf(db: Tx | PrismaService, applicationId: string) {
  return db.activity.findFirst({
    where: { applicationId, type: PURCHASE_ACTIVITY, NOT: RETURNED },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: PLACARD,
  });
}

/** Whether the placard of the application's purchase has its photo on the server. */
export async function placardPhotoPresent(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<boolean> {
  const purchase = await purchaseOf(db, applicationId);
  if (!purchase) return false;
  return (
    ((await photosOn(db, 'activity', [purchase.id], PLACARD_PHOTO)).get(purchase.id) ?? []).length >
    0
  );
}

/** Who uploaded a photo of these placards and vouchers, by record. */
async function uploadersOf(
  db: Tx | PrismaService,
  ids: readonly string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!ids.length) return out;
  const links = await db.fileLink.findMany({
    where: { entityType: { in: ['activity', 'voucher'] }, entityId: { in: [...ids] } },
    select: { entityId: true, file: { select: { uploadedBy: true } } },
  });
  for (const link of links) {
    const people = out.get(link.entityId) ?? new Set<string>();
    if (link.file.uploadedBy) people.add(link.file.uploadedBy);
    out.set(link.entityId, people);
  }
  return out;
}

interface SentVoucher {
  createdAt: Date;
  evidenceReview: { decision: string; decidedAt: Date } | null;
}
/**
 * How many vouchers were sent back and not sent again, as the reader is reminded of it: each later
 * voucher answers one return, whatever it is for. Nothing is decided by it.
 */
function vouchersToResend(vouchers: readonly SentVoucher[]): number {
  const sent = vouchers.map((v) => v.createdAt.getTime()).sort((a, b) => a - b);
  const returns = vouchers
    .flatMap((v) =>
      v.evidenceReview?.decision === 'returned' ? [v.evidenceReview.decidedAt.getTime()] : [],
    )
    .sort((a, b) => a - b);
  let waiting = 0;
  for (const at of returns) {
    const answer = sent.findIndex((time) => time > at);
    if (answer < 0) waiting += 1;
    else sent.splice(answer, 1);
  }
  return waiting;
}

/** Of these applications, the ones with a placard or a voucher sent back and not sent again yet. */
export async function evidenceToResend(
  db: Tx | PrismaService,
  applicationIds: readonly string[],
): Promise<Set<string>> {
  if (!applicationIds.length) return new Set();
  const returns = await db.evidenceReview.findMany({
    where: { applicationId: { in: [...applicationIds] }, decision: 'returned' },
    select: { applicationId: true },
  });
  const ids = [...new Set(returns.map((r) => r.applicationId))];
  if (!ids.length) return new Set();
  const [withPlacard, placards, vouchers] = await Promise.all([
    db.application.findMany({
      where: { id: { in: ids }, project: { workflowDefinition: { key: EVIDENCE_WORKFLOW } } },
      select: { id: true },
    }),
    db.activity.findMany({
      where: { applicationId: { in: ids }, type: PURCHASE_ACTIVITY, NOT: RETURNED },
      select: { applicationId: true },
    }),
    db.voucher.findMany({
      where: { applicationId: { in: ids } },
      select: {
        applicationId: true,
        createdAt: true,
        evidenceReview: { select: { decision: true, decidedAt: true } },
      },
    }),
  ]);
  const standing = new Set(placards.map((p) => p.applicationId));
  const needsPlacard = new Set(withPlacard.map((a) => a.id));
  return new Set(
    ids.filter(
      (id) =>
        (needsPlacard.has(id) && !standing.has(id)) ||
        vouchersToResend(vouchers.filter((v) => v.applicationId === id)) > 0,
    ),
  );
}

/** Whether the placard and every voucher of the application have their photos on the server. */
export async function evidencePhotosComplete(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<boolean> {
  const [purchase, vouchers] = await Promise.all([
    purchaseOf(db, applicationId),
    db.voucher.findMany({ where: { applicationId, ...COUNTED_VOUCHER }, select: { id: true } }),
  ]);
  return photosCompleteFor(
    db,
    purchase?.id ?? null,
    vouchers.map((v) => v.id),
  );
}

/** Whether this placard and these vouchers, already read, have their photos on the server. */
async function photosCompleteFor(
  db: Tx | PrismaService,
  purchaseId: string | null,
  voucherIds: readonly string[],
): Promise<boolean> {
  if (!purchaseId || !voucherIds.length) return false;
  const [placard, vouchers] = await Promise.all([
    photosOn(db, 'activity', [purchaseId], PLACARD_PHOTO),
    photosOn(db, 'voucher', voucherIds, VOUCHER_PHOTO),
  ]);
  return (
    (placard.get(purchaseId) ?? []).length > 0 &&
    voucherIds.every((id) => (vouchers.get(id) ?? []).length > 0)
  );
}

/** Whether the application has vouchers and every one not sent back is verified. */
export async function vouchersVerified(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<boolean> {
  const vouchers = await db.voucher.findMany({
    where: { applicationId, ...COUNTED_VOUCHER },
    select: { status: true },
  });
  return vouchers.length > 0 && vouchers.every((v) => v.status === 'verified');
}

/** Whether a voucher that counts has its photo on the server. */
async function voucherWithPhoto(db: Tx, applicationId: string): Promise<boolean> {
  const vouchers = await db.voucher.findMany({
    where: { applicationId, ...COUNTED_VOUCHER },
    select: { id: true },
  });
  const photos = await photosOn(
    db,
    'voucher',
    vouchers.map((v) => v.id),
    VOUCHER_PHOTO,
  );
  return photos.size > 0;
}

/**
 * The stages of the evidence a write moves: a placard or a voucher of a self-reliance application
 * is taken only after the payment and before the verification, and the evidence is sent once the
 * placard's photo and a voucher are in. A tube well takes vouchers from its first advance on, and
 * its statement is sent once every stage of its work is done and a voucher with its photo is in.
 * Each writer holds the application's row.
 */
export class EvidenceStages {
  constructor(
    private readonly engine: WorkflowEngine,
    private readonly events: ApplicationEvents,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
  ) {}

  /**
   * Locks the application and, where its workflow takes evidence on it, refuses a write of that
   * evidence before it opens or after the verification. How the workflow takes it; null when it
   * takes none.
   */
  async assertOpen(tx: Tx, applicationId: string): Promise<EvidenceShape | null> {
    const [row] = await tx.$queryRaw<{ stage: string | null; status: string; key: string }[]>`
      SELECT a.stage, a.status, d.key FROM applications a
        JOIN projects p ON p.id = a.project_id
        JOIN workflow_definitions d ON d.id = p.workflow_definition_id
       WHERE a.id = ${applicationId}::uuid FOR UPDATE OF a`;
    const shape = evidenceShape(row?.key);
    if (!row || !shape) return null;
    if (row.stage === VERIFIED) throw new ApiError('evidence.locked', 409);
    if (!shape.open(row.stage)) throw new ApiError(shape.tooEarly, 409);
    // work that ended without a verification takes nothing more either
    if (shape.inWorkOnly && row.status !== 'implementation')
      throw new ApiError('evidence.locked', 409);
    return shape;
  }

  /**
   * A placard photo or a voucher photo has just been linked, in the upload's transaction. The
   * application is locked and checked again here, so an upload that waited on a verification is
   * refused and rolled back rather than left unlocked on locked evidence; an open evidence then
   * moves on as any change of it does.
   */
  async photoArrived(
    tx: Tx,
    principal: Principal,
    upload: { kind: string; entityType: string; entityId: string },
  ): Promise<void> {
    let applicationId: string | null = null;
    if (upload.kind === PLACARD_PHOTO && upload.entityType === 'activity') {
      const activity = await tx.activity.findUnique({
        where: { id: upload.entityId },
        select: { type: true, applicationId: true },
      });
      if (activity?.type === PURCHASE_ACTIVITY) applicationId = activity.applicationId;
    } else if (upload.kind === VOUCHER_PHOTO && upload.entityType === 'voucher') {
      const voucher = await tx.voucher.findUnique({
        where: { id: upload.entityId },
        select: { applicationId: true },
      });
      applicationId = voucher?.applicationId ?? null;
    }
    if (!applicationId || !(await this.assertOpen(tx, applicationId))) return;
    if (await itemDecided(tx, upload)) throw new ApiError('evidence.item_decided', 409);
    const sent = await this.advance(tx, principal, applicationId);
    // what was sent again after a return waits for a decision once its photo is in
    if (sent && (await this.answersReturn(tx, applicationId, upload)))
      await this.publishSubmitted(tx, principal, applicationId, upload.entityId, sent.notice);
  }

  /** Whether this is the first photo of an item on evidence of which something was sent back. */
  private async answersReturn(
    tx: Tx,
    applicationId: string,
    upload: { kind: string; entityType: string; entityId: string },
  ): Promise<boolean> {
    const photos = await tx.fileLink.count({
      where: {
        entityType: upload.entityType,
        entityId: upload.entityId,
        file: { kind: upload.kind, deletedAt: null },
      },
    });
    if (photos !== 1) return false;
    return (await tx.evidenceReview.count({ where: { applicationId, decision: 'returned' } })) > 0;
  }

  private async publishSubmitted(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    about: string,
    notice: EvidenceShape['notice'],
  ): Promise<void> {
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { id: true, projectId: true, appNo: true },
    });
    await this.events.publishVouchersSubmitted(tx, {
      application,
      about,
      actorId: principal.userId,
      notice,
    });
  }

  /** Whether everything the sending waits for is in. */
  private async ready(
    tx: Tx,
    shape: EvidenceShape,
    application: { id: string; projectId: string },
  ): Promise<boolean> {
    if (shape.placard)
      return (
        (await tx.voucher.count({ where: { applicationId: application.id } })) > 0 &&
        (await placardPhotoPresent(tx, application.id))
      );
    const { progress } = await houseState(tx, application);
    return (
      progress.stages.length > 0 &&
      progress.stages.every((s) => s.status === 'completed') &&
      (await voucherWithPhoto(tx, application.id))
    );
  }

  /**
   * After a change of the evidence, or of a tube well's work: once everything the sending waits
   * for is in (the placard's photo and a voucher of a purchase; every stage done and a voucher
   * with its photo on a tube well), the stage moves on through the template's guards, and the
   * officials who verify hear of it. A change of evidence already sent gives the application a
   * new version, so a verifier who read it before must read it again. The caller holds the
   * application's row. Answers how the evidence is taken when it was sent before this change,
   * and null otherwise.
   */
  async advance(
    tx: Tx,
    principal: Principal,
    applicationId: string,
  ): Promise<EvidenceShape | null> {
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        id: true,
        stage: true,
        updatedAt: true,
        projectId: true,
        project: { select: { workflowDefinition: { select: { key: true } } } },
      },
    });
    const shape = evidenceShape(application.project.workflowDefinition.key);
    if (!shape) return null;
    if (application.stage === shape.sent) {
      await this.touch(tx, principal.userId, applicationId, application.updatedAt);
      return shape;
    }
    if (application.stage !== shape.sentFrom) return null;
    if (!(await this.ready(tx, shape, application))) return null;
    await this.engine.checkStage(tx, principal, applicationId, shape.sent);
    await tx.application.update({
      where: { id: applicationId },
      data: {
        stage: shape.sent,
        updatedAt: this.later(application.updatedAt),
        updatedBy: principal.userId,
      },
    });
    await this.audit.record(tx, {
      action: 'evidence.submitted',
      entityType: 'application',
      entityId: applicationId,
      old: { stage: shape.sentFrom },
      new: { stage: shape.sent },
    });
    await this.publishSubmitted(tx, principal, applicationId, applicationId, shape.notice);
    return null;
  }

  /** A version after this one, even within the same millisecond. */
  later(from: Date): Date {
    return new Date(Math.max(this.clock.now().getTime(), from.getTime() + 1));
  }

  /** Gives the application a later version. */
  async touch(tx: Tx, actor: string, applicationId: string, from: Date): Promise<void> {
    await tx.application.update({
      where: { id: applicationId },
      data: { updatedAt: this.later(from), updatedBy: actor },
    });
  }
}

/** Whether the office already verified this placard or voucher, or sent it back. */
export async function itemDecided(
  db: Tx | PrismaService,
  item: { entityType: string; entityId: string },
): Promise<boolean> {
  const where =
    item.entityType === 'activity' ? { activityId: item.entityId } : { voucherId: item.entityId };
  return (await db.evidenceReview.count({ where })) > 0;
}

/** A placard or a voucher of an application, as a decision about it reads it. */
interface EvidenceItem {
  entityType: 'activity' | 'voucher';
  photoKind: string;
  /** The voucher's amount; a placard has none. */
  amount: string | null;
  sentBy: string;
  decided: boolean;
}
type Decision = { verdict: 'verified' } | { verdict: 'returned'; reason: string };

/**
 * The purchase evidence of a self-reliance application (docs/BUSINESS_RULES.md, the evidence):
 * the volunteer, or an official who submits vouchers, writes the placard after the payment, its
 * photo and the vouchers following as uploads. An official who verifies vouchers decides the
 * placard and each voucher on its own, never one they sent or photographed: a verified one locks
 * with its photos, and one sent back keeps its reason, counts no more, and is sent again as a new
 * one. Once the placard and every voucher left are verified, an official who sent none of the
 * evidence completes it, which books the support paid as spent and completes the application. The
 * difference between the vouchers and the payment is shown and never booked: nothing comes back
 * from a family that spent less.
 */
export class EvidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
    private readonly engine: WorkflowEngine,
    private readonly stages: EvidenceStages,
    private readonly events: ApplicationEvents,
  ) {}

  async read(principal: Principal, applicationId: string): Promise<ApplicationEvidence> {
    const access = await this.access.load(principal.userId);
    await assertReachesApplication(this.access, principal, access, VIEW, applicationId);
    return this.view(this.prisma, principal, access, applicationId);
  }

  /** Writes the placard, and names its activity: the one its photo goes to, also on a replay. */
  async placard(
    principal: Principal,
    applicationId: string,
    body: PlacardRecord,
  ): Promise<Replayable<ApplicationEvidence> & { activityId: string }> {
    const access = await this.access.load(principal.userId);
    await assertReachesApplication(this.access, principal, access, SUBMIT, applicationId);
    const { clientUuid, comment } = placardRecordSchema.parse(body);
    const answered = async (activityId: string, replay: boolean) => ({
      value: await this.view(this.prisma, principal, access, applicationId),
      replay,
      activityId,
    });
    const earlier = await this.earlier(principal, applicationId, clientUuid);
    if (earlier) return answered(earlier, true);
    const activityId = uuidv7();
    try {
      await this.prisma.$transaction(async (tx) => {
        if (!(await this.stages.assertOpen(tx, applicationId))?.placard)
          throw new ApiError('evidence.not_self_reliance', 409);
        if (await purchaseOf(tx, applicationId)) throw new ApiError('evidence.placard_exists', 409);
        const application = await tx.application.findUniqueOrThrow({
          where: { id: applicationId },
          select: { projectId: true },
        });
        const actor = principal.userId;
        await tx.activity.create({
          data: {
            id: activityId,
            projectId: application.projectId,
            applicationId,
            type: PURCHASE_ACTIVITY,
            stage: PURCHASE,
            status: 'done',
            doneBy: actor,
            doneAt: this.clock.now(),
            comment: comment ?? null,
            clientUuid,
            createdBy: actor,
            updatedBy: actor,
          },
        });
        await this.audit.record(tx, {
          action: 'evidence.placard_recorded',
          entityType: 'application',
          entityId: applicationId,
          new: { activityId },
          clientUuid,
        });
      });
    } catch (error) {
      // the same placard sent twice at once: the second answers the first
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.earlier(principal, applicationId, clientUuid);
      if (!raced) throw error;
      return answered(raced, true);
    }
    return answered(activityId, false);
  }

  /** Verifies the placard or one voucher, and locks it with its photos. */
  verifyItem(
    principal: Principal,
    applicationId: string,
    itemId: string,
    ifMatch: string | undefined,
  ): Promise<ApplicationEvidence> {
    return this.decide(principal, applicationId, itemId, ifMatch, { verdict: 'verified' });
  }

  /** Sends the placard or one voucher back to who sent it, with the reason. */
  returnItem(
    principal: Principal,
    applicationId: string,
    itemId: string,
    body: EvidenceReturn,
    ifMatch: string | undefined,
  ): Promise<ApplicationEvidence> {
    return this.decide(principal, applicationId, itemId, ifMatch, {
      verdict: 'returned',
      reason: body.reason,
    });
  }

  /**
   * The application of a decision, locked: on a running project, its evidence not yet completed,
   * and at a stage that takes the decision; the completion waits for the evidence to be sent.
   */
  private async openForDecision(tx: Tx, applicationId: string, completing = false) {
    // the person first, then the application, as every writer of a person's applications locks
    await lockApplication(tx, applicationId);
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        id: true,
        appNo: true,
        stage: true,
        status: true,
        updatedAt: true,
        projectId: true,
        project: { select: { status: true, workflowDefinition: { select: { key: true } } } },
      },
    });
    if (application.project.status !== 'active')
      throw new ApiError('workflow.guard.project_active', 409);
    if (application.stage === VERIFIED) throw new ApiError('evidence.locked', 409);
    const shape = evidenceShape(application.project.workflowDefinition.key);
    // work that ended without a verification is decided no further
    if (shape?.inWorkOnly && application.status !== 'implementation')
      throw new ApiError('evidence.locked', 409);
    if (!shape) throw new ApiError('evidence.not_sent', 409);
    if (completing ? application.stage !== shape.sent : !shape.decidedIn(application.stage))
      throw new ApiError(shape.notSent, 409);
    return { ...application, shape };
  }

  /** The placard or voucher of this application with this id; one of another is not found. */
  private async itemOf(tx: Tx, applicationId: string, itemId: string): Promise<EvidenceItem> {
    const placard = await tx.activity.findFirst({
      where: { id: itemId, applicationId, type: PURCHASE_ACTIVITY },
      select: { doneBy: true, evidenceReview: { select: { id: true } } },
    });
    if (placard)
      return {
        entityType: 'activity',
        photoKind: PLACARD_PHOTO,
        amount: null,
        sentBy: placard.doneBy,
        decided: placard.evidenceReview !== null,
      };
    const voucher = await tx.voucher.findFirst({
      where: { id: itemId, applicationId },
      select: { amount: true, status: true, submittedBy: true },
    });
    if (!voucher) throw new ApiError('permission.not_found', 404);
    return {
      entityType: 'voucher',
      photoKind: VOUCHER_PHOTO,
      amount: voucher.amount.toFixed(2),
      sentBy: voucher.submittedBy,
      decided: voucher.status !== 'submitted',
    };
  }

  private async decide(
    principal: Principal,
    applicationId: string,
    itemId: string,
    ifMatch: string | undefined,
    decision: Decision,
  ): Promise<ApplicationEvidence> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    await assertReachesApplication(this.access, principal, access, VERIFY, applicationId);
    await this.prisma.$transaction(async (tx) => {
      const application = await this.openForDecision(tx, applicationId);
      const item = await this.itemOf(tx, applicationId, itemId);
      assertIfMatch(ifMatch, application.updatedAt);
      // nobody decides what they sent themselves, nor what they photographed
      if (item.sentBy === actor || (await uploadersOf(tx, [itemId])).get(itemId)?.has(actor))
        this.refuseOwn(actor);
      if (item.decided) throw new ApiError('evidence.item_decided', 409);
      if (decision.verdict === 'verified') {
        const photos = await photosOn(tx, item.entityType, [itemId], item.photoKind);
        if (!photos.get(itemId)?.length) throw new ApiError('evidence.photos_pending', 409);
      }
      const now = this.clock.now();
      const reason = decision.verdict === 'returned' ? decision.reason : null;
      const about = item.entityType === 'activity' ? { activityId: itemId } : { voucherId: itemId };
      await tx.evidenceReview.create({
        data: {
          id: uuidv7(),
          applicationId,
          ...about,
          decision: decision.verdict,
          reason,
          decidedBy: actor,
          decidedAt: now,
        },
      });
      if (item.amount !== null)
        await this.settleVoucher(
          tx,
          { id: itemId, projectId: application.projectId, applicationId, amount: item.amount },
          decision.verdict,
          now,
          actor,
        );
      await lockFilesOf(tx, ['activity', 'voucher'], [itemId], now, actor);
      await this.stages.touch(tx, actor, applicationId, application.updatedAt);
      await this.audit.record(tx, {
        action:
          decision.verdict === 'verified' ? 'evidence.item_verified' : 'evidence.item_returned',
        entityType: 'application',
        entityId: applicationId,
        new: { ...about, ...(item.amount === null ? {} : { amount: item.amount }) },
        reason,
      });
      if (reason !== null)
        await this.events.publishEvidenceReturned(tx, {
          application,
          item: { kind: item.entityType === 'activity' ? 'placard' : 'voucher', id: itemId },
          to: item.sentBy,
          reason,
          actorId: actor,
        });
    });
    return this.view(this.prisma, principal, access, applicationId);
  }

  /**
   * A verified voucher is booked as verified; one sent back no longer stands as submitted, so its
   * row in the ledger is cancelled. Either way the voucher is locked as it is.
   */
  private async settleVoucher(
    tx: Tx,
    voucher: { id: string; projectId: string; applicationId: string; amount: string },
    verdict: Decision['verdict'],
    now: Date,
    actor: string,
  ): Promise<void> {
    const reference = { referenceType: 'voucher' as const, referenceId: voucher.id };
    if (verdict === 'returned') {
      const submitted = await tx.budgetLedger.findMany({
        where: { ...reference, bucket: 'voucher_submitted', reversesId: null, reversedBy: null },
        select: { id: true },
      });
      await reverse(
        tx,
        submitted.map((row) => row.id),
        actor,
      );
      await tx.voucher.update({
        where: { id: voucher.id },
        data: { status: 'rejected', lockedAt: now, updatedBy: actor },
      });
      return;
    }
    if (toPaisa(voucher.amount) !== 0n)
      await post(
        tx,
        [
          {
            projectId: voucher.projectId,
            applicationId: voucher.applicationId,
            bucket: 'voucher_verified',
            amount: voucher.amount,
            ...reference,
          },
        ],
        actor,
      );
    await tx.voucher.update({
      where: { id: voucher.id },
      data: {
        status: 'verified',
        verifiedBy: actor,
        verifiedAt: now,
        lockedAt: now,
        updatedBy: actor,
      },
    });
  }

  private refuseOwn(actor: string): never {
    this.access.denied(actor, VERIFY, 'application');
    throw new ApiError('evidence.own_evidence', 403);
  }

  /**
   * Completes the evidence: the placard and every voucher not sent back are verified, read again
   * here under the application's lock, so one sent meanwhile is never left out unseen. Where the
   * work is paid ahead there is no placard, and the completion settles the advances.
   */
  async complete(
    principal: Principal,
    applicationId: string,
    ifMatch: string | undefined,
  ): Promise<ApplicationEvidence> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    await assertReachesApplication(this.access, principal, access, VERIFY, applicationId);
    await this.prisma.$transaction(async (tx) => {
      const application = await this.openForDecision(tx, applicationId, true);
      assertIfMatch(ifMatch, application.updatedAt);
      const placards = await tx.activity.findMany({
        where: { applicationId, type: PURCHASE_ACTIVITY },
        select: { id: true, doneBy: true, evidenceReview: { select: { decision: true } } },
      });
      const vouchers = await tx.voucher.findMany({
        where: { applicationId },
        select: { id: true, amount: true, status: true, submittedBy: true },
      });
      const uploaders = await uploadersOf(
        tx,
        [...placards, ...vouchers].map((item) => item.id),
      );
      if (
        placards.some((p) => p.doneBy === actor) ||
        vouchers.some((v) => v.submittedBy === actor) ||
        [...uploaders.values()].some((people) => people.has(actor))
      )
        this.refuseOwn(actor);
      const placard = placards.find((p) => p.evidenceReview?.decision === 'verified');
      const counted = vouchers.filter((v) => v.status !== 'rejected');
      if (
        (application.shape.placard && !placard) ||
        !counted.length ||
        counted.some((v) => v.status !== 'verified')
      )
        throw new ApiError('evidence.not_all_verified', 409);
      const total = fromPaisa(sumPaisa(counted.map((v) => v.amount.toFixed(2))));
      const booked = placard
        ? await this.bookPurchase(tx, principal, application, placard.id, total)
        : await this.bookAdvances(tx, principal, application);
      await tx.application.update({
        where: { id: applicationId },
        data: {
          stage: VERIFIED,
          ...(application.shape.placard ? { outcome: SUPPORTED } : {}),
          updatedAt: this.stages.later(application.updatedAt),
          updatedBy: actor,
        },
      });
      await this.audit.record(tx, {
        action: 'evidence.completed',
        entityType: 'application',
        entityId: applicationId,
        old: { stage: application.shape.sent },
        new: { stage: VERIFIED, vouchersTotal: total, ...booked },
      });
      // the completed evidence completes the application through the template's own move
      const completed = await this.engine.fire(tx, principal, applicationId, 'on_stage_verified');
      if (!completed) throw new ApiError('evidence.not_complete', 409);
    });
    return this.view(this.prisma, principal, access, applicationId);
  }

  /**
   * A purchase: the support paid is booked as spent, whatever the vouchers come to, and the
   * template's guards of the verification are checked. Answers what the audit entry keeps.
   */
  private async bookPurchase(
    tx: Tx,
    principal: Principal,
    application: { id: string; projectId: string },
    placardId: string,
    total: string,
  ) {
    const payment = await tx.payment.findFirst({
      where: { applicationId: application.id, type: 'beneficiary_support' },
      select: { amount: true },
    });
    if (!payment) throw new ApiError('evidence.not_paid', 409);
    const difference = evidenceDifference(total, payment.amount.toFixed(2));
    if (difference.actualExpense !== '0.00')
      await post(
        tx,
        [
          {
            projectId: application.projectId,
            applicationId: application.id,
            bucket: 'actual_expense',
            amount: difference.actualExpense,
            referenceType: 'activity',
            referenceId: placardId,
          },
        ],
        principal.userId,
      );
    await this.engine.checkStage(tx, principal, application.id, VERIFIED);
    return {
      paid: payment.amount.toFixed(2),
      difference: difference.kind,
      actualExpense: difference.actualExpense,
    };
  }

  /**
   * Work paid ahead: once the template's guards of the verification pass (every stage with its
   * photo, no issue open, the advances covering the vouchers), its advances are settled. Answers
   * what the audit entry keeps.
   */
  private async bookAdvances(
    tx: Tx,
    principal: Principal,
    application: { id: string; projectId: string },
  ) {
    await namingShort(tx, application.id, () =>
      this.engine.checkStage(tx, principal, application.id, VERIFIED),
    );
    const settled = await settle(tx, this.audit, application, principal.userId, this.clock.now());
    return {
      advances: settled.advances,
      actualExpense: settled.actualExpense,
      returned: settled.returned,
    };
  }

  /**
   * The placard an earlier request with this client id wrote: the same caller's placard of this
   * application, also one sent back since; a client id used for anything else is refused.
   */
  private async earlier(
    principal: Principal,
    applicationId: string,
    clientUuid: string,
  ): Promise<string | null> {
    const activity = await this.prisma.activity.findUnique({
      where: { clientUuid },
      select: { id: true, type: true, applicationId: true, doneBy: true },
    });
    if (!activity) return null;
    if (
      activity.type !== PURCHASE_ACTIVITY ||
      activity.applicationId !== applicationId ||
      activity.doneBy !== principal.userId
    )
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'clientUuid', code: 'validation.failed' },
      ]);
    return activity.id;
  }

  private async view(
    db: Tx | PrismaService,
    principal: Principal,
    access: EffectiveAccess,
    applicationId: string,
  ): Promise<ApplicationEvidence> {
    const application = await db.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        stage: true,
        status: true,
        projectId: true,
        ownerVolunteerId: true,
        completedAt: true,
        completedByRef: { select: { id: true, displayName: true } },
        project: { select: { status: true, workflowDefinition: { select: { key: true } } } },
      },
    });
    const [placards, vouchers, payment] = await Promise.all([
      db.activity.findMany({
        where: { applicationId, type: PURCHASE_ACTIVITY },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: PLACARD,
      }),
      db.voucher.findMany({
        where: { applicationId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          kind: true,
          amount: true,
          status: true,
          submittedBy: true,
          createdAt: true,
          verifiedAt: true,
          submittedByRef: { select: { displayName: true } },
          verifiedByRef: { select: { id: true, displayName: true } },
          evidenceReview: REVIEW,
        },
      }),
      db.payment.findFirst({
        where: { applicationId, type: 'beneficiary_support' },
        select: { amount: true, paidOn: true },
      }),
    ]);
    const placardIds = placards.map((p) => p.id);
    const voucherIds = vouchers.map((v) => v.id);
    const [placardPhotos, voucherPhotos, uploaders] = await Promise.all([
      photosOn(db, 'activity', placardIds, PLACARD_PHOTO),
      photosOn(db, 'voucher', voucherIds, VOUCHER_PHOTO),
      uploadersOf(db, [...placardIds, ...voucherIds]),
    ]);
    const me = principal.userId;
    const own = (id: string, sentBy: string) => sentBy === me || !!uploaders.get(id)?.has(me);
    const shape = evidenceShape(application.project.workflowDefinition.key);
    const inWork = application.status === 'implementation';
    // work paid ahead that ended, completed or closed as not installed, changes no more
    const settled = !!shape?.inWorkOnly && ENDED.includes(application.status);
    const locked = application.stage === VERIFIED || settled;
    const open =
      !!shape && !locked && shape.open(application.stage) && (!shape.inWorkOnly || inWork);
    // the right over the application first; each item then asks who sent it
    const reachesToVerify =
      open && (await reachesApplication(this.access, principal, access, VERIFY, applicationId));
    const verifier = reachesToVerify && shape.decidedIn(application.stage);
    const money =
      !!shape?.inWorkOnly &&
      Object.values(
        await seesAdvances(db, this.access, principal, { ...application, id: applicationId }),
      ).some(Boolean);
    // the vouchers of work paid ahead are its money: a volunteer reads them only on the work they hold
    const hidesMoney = !!shape?.inWorkOnly && principal.kind !== 'staff' && !money;
    // how the advances of work paid ahead stand to its verified vouchers, read once: it decides
    // the completion for everyone and is shown only to a reader of the money
    const settlement = shape?.inWorkOnly ? await readSettlement(db, applicationId) : null;
    const may = (id: string, sentBy: string, isDecided: boolean, photos: readonly string[]) => {
      const mayReturn = verifier && !isDecided && !own(id, sentBy);
      return { mayVerify: mayReturn && photos.length > 0, mayReturn };
    };
    const placardView = (p: (typeof placards)[number]) => ({
      activityId: p.id,
      by: { id: p.doneByRef.id, name: p.doneByRef.displayName },
      at: p.doneAt.toISOString(),
      comment: p.comment,
      photos: placardPhotos.get(p.id) ?? [],
    });
    const current = placards.find((p) => p.evidenceReview?.decision !== 'returned') ?? null;
    const counted = vouchers.filter((v) => v.status !== 'rejected');
    const total = fromPaisa(sumPaisa(counted.map((v) => v.amount.toFixed(2))));
    return {
      applicationId,
      stage: application.stage,
      paid: payment
        ? { amount: payment.amount.toFixed(2), paidOn: payment.paidOn.toISOString().slice(0, 10) }
        : null,
      placard: current
        ? {
            ...placardView(current),
            verified: current.evidenceReview ? decisionOf(current.evidenceReview) : null,
            ...may(
              current.id,
              current.doneBy,
              current.evidenceReview !== null,
              placardPhotos.get(current.id) ?? [],
            ),
          }
        : null,
      returnedPlacards: placards.flatMap((p) =>
        p.evidenceReview?.decision === 'returned'
          ? [{ ...placardView(p), returned: returnOf(p.evidenceReview) }]
          : [],
      ),
      vouchers: (hidesMoney ? [] : vouchers).map((v) => {
        const photos = voucherPhotos.get(v.id) ?? [];
        return {
          id: v.id,
          kind: v.kind,
          amount: v.amount.toFixed(2),
          status: v.status,
          submittedBy: v.submittedByRef.displayName,
          createdAt: v.createdAt.toISOString(),
          photos,
          verified:
            v.status === 'verified' && v.verifiedByRef && v.verifiedAt
              ? {
                  by: { id: v.verifiedByRef.id, name: v.verifiedByRef.displayName },
                  at: v.verifiedAt.toISOString(),
                }
              : null,
          returned: v.evidenceReview?.decision === 'returned' ? returnOf(v.evidenceReview) : null,
          ...may(v.id, v.submittedBy, v.status !== 'submitted', photos),
        };
      }),
      vouchersTotal: hidesMoney ? '0.00' : total,
      difference: payment ? evidenceDifference(total, payment.amount.toFixed(2)) : null,
      photosComplete:
        (!shape?.placard || (!!current && (placardPhotos.get(current.id) ?? []).length > 0)) &&
        counted.length > 0 &&
        counted.every((v) => (voucherPhotos.get(v.id) ?? []).length > 0),
      toResend: {
        placard: !current && placards.length > 0,
        vouchers: hidesMoney ? 0 : vouchersToResend(vouchers),
      },
      completed:
        locked && application.completedByRef && application.completedAt
          ? {
              by: {
                id: application.completedByRef.id,
                name: application.completedByRef.displayName,
              },
              at: application.completedAt.toISOString(),
            }
          : null,
      locked,
      maySubmit:
        open && (await reachesApplication(this.access, principal, access, SUBMIT, applicationId)),
      mayComplete:
        reachesToVerify &&
        // the work paid ahead completes only once its advances cover the verified vouchers
        (!settlement || toPaisa(settlement.short) === 0n) &&
        application.stage === shape.sent &&
        (!shape.placard || current?.evidenceReview?.decision === 'verified') &&
        counted.length > 0 &&
        counted.every((v) => v.status === 'verified') &&
        !placards.some((p) => own(p.id, p.doneBy)) &&
        !vouchers.some((v) => own(v.id, v.submittedBy)),
      settlement: money && settlement ? { ...settlement, settled } : null,
      mayCloseNotInstalled:
        !!shape?.inWorkOnly &&
        inWork &&
        application.project.status === 'active' &&
        (await reachesApplication(
          this.access,
          principal,
          access,
          APPROVE_PERMISSION,
          applicationId,
        )) &&
        (await this.engine.mayApprove(db, principal, applicationId)),
    };
  }
}

interface ReviewRow {
  reason: string | null;
  decidedAt: Date;
  decidedByRef: { id: string; displayName: string };
}
const decisionOf = (review: ReviewRow) => ({
  by: { id: review.decidedByRef.id, name: review.decidedByRef.displayName },
  at: review.decidedAt.toISOString(),
});
const returnOf = (review: ReviewRow) => ({ ...decisionOf(review), reason: review.reason ?? '' });
