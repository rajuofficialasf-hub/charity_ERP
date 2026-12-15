import {
  EVIDENCE_DIFFERENCES,
  evidenceDifference,
  type PlacardRecord,
  placardRecordSchema,
  uuidv7,
} from '@css/shared';
import { fromPaisa, sumPaisa } from '@css/shared/projects';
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
import { post } from '../services/budget-ledger.js';
import { lockApplication } from '../services/help-history.js';
import type { Replayable } from '../services/uploads.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { assertReachesApplication, reachesApplication } from './callers.js';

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
/** The stages in which the evidence is sent: after the payment, until it is verified. */
const OPEN_STAGES = ['payment', 'purchase'];
const PURCHASE = 'purchase';
const VERIFIED = 'verified';
/** The outcome of a family whose purchase is verified. */
const SUPPORTED = 'supported';

const person = z.object({ id: z.uuid(), name: z.string() });
const amount = z.string();

/** The purchase evidence of an application as its record shows it (contract `ApplicationEvidence`). */
export const applicationEvidenceSchema = z.object({
  applicationId: z.uuid(),
  stage: z.string().nullable(),
  /** The support paid, once it is. */
  paid: z.object({ amount, paidOn: z.iso.date() }).nullable(),
  placard: z
    .object({
      activityId: z.uuid(),
      by: person,
      at: z.iso.datetime({ offset: true }),
      comment: z.string().nullable(),
      /** The placard's photos, oldest first. */
      photos: z.array(z.uuid()),
    })
    .nullable(),
  vouchers: z.array(
    z.object({
      id: z.uuid(),
      kind: z.string(),
      amount,
      status: z.string(),
      submittedBy: z.string(),
      createdAt: z.iso.datetime({ offset: true }),
      photos: z.array(z.uuid()),
    }),
  ),
  vouchersTotal: amount,
  /** How the vouchers stand to the support paid, shown and never booked; none before the payment. */
  difference: z
    .object({ kind: z.enum(EVIDENCE_DIFFERENCES), amount, actualExpense: amount })
    .nullable(),
  /** Every photo the evidence announced is on the server. */
  photosComplete: z.boolean(),
  verified: z.object({ by: person, at: z.iso.datetime({ offset: true }) }).nullable(),
  locked: z.boolean(),
  /** The caller may send a placard or a voucher now. */
  maySubmit: z.boolean(),
  /** The caller may verify the evidence now. */
  mayVerify: z.boolean(),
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

/** The purchase of an application: its one placard, if it is written. */
function purchaseOf(db: Tx | PrismaService, applicationId: string) {
  return db.activity.findFirst({
    where: { applicationId, type: PURCHASE_ACTIVITY },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      doneAt: true,
      comment: true,
      doneBy: true,
      doneByRef: { select: { id: true, displayName: true } },
    },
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

/** Whether this person uploaded any photo of this placard or these vouchers. */
async function uploadedAny(
  db: Tx | PrismaService,
  purchaseId: string | null,
  voucherIds: readonly string[],
  userId: string,
): Promise<boolean> {
  const targets = [
    ...(purchaseId ? [{ entityType: 'activity', entityId: purchaseId }] : []),
    ...(voucherIds.length ? [{ entityType: 'voucher', entityId: { in: [...voucherIds] } }] : []),
  ];
  if (!targets.length) return false;
  const count = await db.fileLink.count({
    where: { OR: targets, file: { uploadedBy: userId } },
  });
  return count > 0;
}

/** Whether the placard and every voucher of the application have their photos on the server. */
export async function evidencePhotosComplete(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<boolean> {
  const [purchase, vouchers] = await Promise.all([
    purchaseOf(db, applicationId),
    db.voucher.findMany({ where: { applicationId }, select: { id: true } }),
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

/** Whether the application has vouchers and every one of them is verified. */
export async function vouchersVerified(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<boolean> {
  const vouchers = await db.voucher.findMany({
    where: { applicationId },
    select: { status: true },
  });
  return vouchers.length > 0 && vouchers.every((v) => v.status === 'verified');
}

/**
 * The stages of the evidence a write moves: a placard or a voucher of a self-reliance application
 * is taken only after the payment and before the verification, and the evidence is sent once the
 * placard's photo and a voucher are in. Each writer holds the application's row.
 */
export class EvidenceStages {
  constructor(
    private readonly engine: WorkflowEngine,
    private readonly events: ApplicationEvents,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
  ) {}

  /**
   * Locks the application and, on a self-reliance project, refuses a write of its evidence before
   * the payment or after the verification. Whether the application's project is one.
   */
  async assertOpen(tx: Tx, applicationId: string): Promise<boolean> {
    const [row] = await tx.$queryRaw<{ stage: string | null; key: string }[]>`
      SELECT a.stage, d.key FROM applications a
        JOIN projects p ON p.id = a.project_id
        JOIN workflow_definitions d ON d.id = p.workflow_definition_id
       WHERE a.id = ${applicationId}::uuid FOR UPDATE OF a`;
    if (!row || row.key !== EVIDENCE_WORKFLOW) return false;
    if (row.stage === VERIFIED) throw new ApiError('evidence.locked', 409);
    if (!row.stage || !OPEN_STAGES.includes(row.stage))
      throw new ApiError('evidence.not_paid', 409);
    return true;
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
    if (upload.entityType === 'voucher') {
      const voucher = await tx.voucher.findUniqueOrThrow({
        where: { id: upload.entityId },
        select: { lockedAt: true },
      });
      if (voucher.lockedAt) throw new ApiError('evidence.locked', 409);
    }
    await this.advance(tx, principal, applicationId);
  }

  /**
   * After a change of the evidence: once the placard's photo and a voucher are in, the stage
   * moves from the payment to the purchase, through the template's guards, and the officials who
   * verify hear of it. A change of evidence already sent gives the application a new version, so
   * a verifier who read it before must read it again. The caller holds the application's row.
   */
  async advance(tx: Tx, principal: Principal, applicationId: string): Promise<void> {
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { stage: true, projectId: true, appNo: true, updatedAt: true },
    });
    if (application.stage === PURCHASE) {
      // always a later version, even within the same millisecond
      const version = Math.max(this.clock.now().getTime(), application.updatedAt.getTime() + 1);
      await tx.application.update({
        where: { id: applicationId },
        data: { updatedAt: new Date(version), updatedBy: principal.userId },
      });
      return;
    }
    if (application.stage !== 'payment') return;
    if ((await tx.voucher.count({ where: { applicationId } })) === 0) return;
    if (!(await placardPhotoPresent(tx, applicationId))) return;
    await this.engine.checkStage(tx, principal, applicationId, PURCHASE);
    await tx.application.update({
      where: { id: applicationId },
      data: { stage: PURCHASE, updatedAt: this.clock.now(), updatedBy: principal.userId },
    });
    await this.audit.record(tx, {
      action: 'evidence.submitted',
      entityType: 'application',
      entityId: applicationId,
      old: { stage: 'payment' },
      new: { stage: PURCHASE },
    });
    await this.events.publishVouchersSubmitted(tx, {
      application: {
        id: applicationId,
        projectId: application.projectId,
        appNo: application.appNo,
      },
      actorId: principal.userId,
    });
  }
}

/**
 * The purchase evidence of a self-reliance application (docs/BUSINESS_RULES.md, the evidence):
 * the volunteer, or an official who submits vouchers, writes the placard after the payment, its
 * photo and the vouchers following as uploads; an official who verifies vouchers and sent none of
 * the evidence verifies it as a whole, which books the support paid as spent, locks every voucher
 * and photo, and completes the application. The difference between the vouchers and the payment
 * is shown and never booked: nothing comes back from a family that spent less.
 */
export class EvidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
    private readonly engine: WorkflowEngine,
    private readonly stages: EvidenceStages,
  ) {}

  async read(principal: Principal, applicationId: string): Promise<ApplicationEvidence> {
    const access = await this.access.load(principal.userId);
    await assertReachesApplication(this.access, principal, access, VIEW, applicationId);
    return this.view(this.prisma, principal, access, applicationId);
  }

  async placard(
    principal: Principal,
    applicationId: string,
    body: PlacardRecord,
  ): Promise<Replayable<ApplicationEvidence>> {
    const access = await this.access.load(principal.userId);
    await assertReachesApplication(this.access, principal, access, SUBMIT, applicationId);
    const { clientUuid, comment } = placardRecordSchema.parse(body);
    if (await this.earlier(principal, applicationId, clientUuid))
      return {
        value: await this.view(this.prisma, principal, access, applicationId),
        replay: true,
      };
    try {
      await this.prisma.$transaction(async (tx) => {
        if (!(await this.stages.assertOpen(tx, applicationId)))
          throw new ApiError('evidence.not_self_reliance', 409);
        if (await purchaseOf(tx, applicationId)) throw new ApiError('evidence.placard_exists', 409);
        const application = await tx.application.findUniqueOrThrow({
          where: { id: applicationId },
          select: { projectId: true },
        });
        const actor = principal.userId;
        const activityId = uuidv7();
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
      if (!(await this.earlier(principal, applicationId, clientUuid))) throw error;
      return {
        value: await this.view(this.prisma, principal, access, applicationId),
        replay: true,
      };
    }
    return { value: await this.view(this.prisma, principal, access, applicationId), replay: false };
  }

  async verify(
    principal: Principal,
    applicationId: string,
    ifMatch: string | undefined,
  ): Promise<ApplicationEvidence> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    await assertReachesApplication(this.access, principal, access, VERIFY, applicationId);
    await this.prisma.$transaction(async (tx) => {
      // the person first, then the application, as every writer of a person's applications locks
      await lockApplication(tx, applicationId);
      const application = await tx.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: {
          stage: true,
          updatedAt: true,
          projectId: true,
          project: { select: { status: true } },
        },
      });
      if (application.project.status !== 'active')
        throw new ApiError('workflow.guard.project_active', 409);
      if (application.stage === VERIFIED) throw new ApiError('evidence.locked', 409);
      if (application.stage !== PURCHASE) throw new ApiError('evidence.not_sent', 409);
      assertIfMatch(ifMatch, application.updatedAt);
      const purchase = await purchaseOf(tx, applicationId);
      const vouchers = await tx.voucher.findMany({
        where: { applicationId },
        select: { id: true, amount: true, status: true, submittedBy: true },
      });
      const voucherIds = vouchers.map((v) => v.id);
      // nobody verifies evidence they sent themselves: a placard, a voucher or one of its photos
      if (
        purchase?.doneBy === actor ||
        vouchers.some((v) => v.submittedBy === actor) ||
        (await uploadedAny(tx, purchase?.id ?? null, voucherIds, actor))
      ) {
        this.access.denied(actor, VERIFY, 'application');
        throw new ApiError('evidence.own_evidence', 403);
      }
      if (!(await photosCompleteFor(tx, purchase?.id ?? null, voucherIds)))
        throw new ApiError('evidence.photos_pending', 409);
      const payment = await tx.payment.findFirst({
        where: { applicationId, type: 'beneficiary_support' },
        select: { amount: true },
      });
      if (!payment) throw new ApiError('evidence.not_paid', 409);
      const now = this.clock.now();
      for (const voucher of vouchers.filter((v) => v.status === 'submitted')) {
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
        if (!voucher.amount.isZero())
          await post(
            tx,
            [
              {
                projectId: application.projectId,
                applicationId,
                bucket: 'voucher_verified',
                amount: voucher.amount.toFixed(2),
                referenceType: 'voucher',
                referenceId: voucher.id,
              },
            ],
            actor,
          );
      }
      // a voucher verified on its own before stays as it was verified; it is locked all the same
      await tx.voucher.updateMany({
        where: { applicationId, lockedAt: null },
        data: { lockedAt: now, updatedBy: actor },
      });
      await this.lockPhotos(
        tx,
        purchase?.id ?? null,
        vouchers.map((v) => v.id),
        now,
        actor,
      );
      const total = fromPaisa(sumPaisa(vouchers.map((v) => v.amount.toFixed(2))));
      const difference = evidenceDifference(total, payment.amount.toFixed(2));
      if (difference.actualExpense !== '0.00')
        await post(
          tx,
          [
            {
              projectId: application.projectId,
              applicationId,
              bucket: 'actual_expense',
              amount: difference.actualExpense,
              referenceType: 'activity',
              referenceId: purchase!.id,
            },
          ],
          actor,
        );
      await this.engine.checkStage(tx, principal, applicationId, VERIFIED);
      await tx.application.update({
        where: { id: applicationId },
        data: { stage: VERIFIED, outcome: SUPPORTED, updatedAt: now, updatedBy: actor },
      });
      await this.audit.record(tx, {
        action: 'evidence.verified',
        entityType: 'application',
        entityId: applicationId,
        old: { stage: PURCHASE },
        new: {
          stage: VERIFIED,
          vouchersTotal: total,
          paid: payment.amount.toFixed(2),
          difference: difference.kind,
          actualExpense: difference.actualExpense,
        },
      });
      // the verified evidence completes the application through the template's own move
      const completed = await this.engine.fire(tx, principal, applicationId, 'on_stage_verified');
      if (!completed) throw new ApiError('evidence.not_complete', 409);
    });
    return this.view(this.prisma, principal, access, applicationId);
  }

  /** Locks the placard's photos and the vouchers' photos with the evidence. */
  private async lockPhotos(
    tx: Tx,
    purchaseId: string | null,
    voucherIds: readonly string[],
    now: Date,
    actor: string,
  ): Promise<void> {
    const links = await tx.fileLink.findMany({
      where: {
        OR: [
          ...(purchaseId
            ? [{ entityType: 'activity', entityId: purchaseId, file: { kind: PLACARD_PHOTO } }]
            : []),
          ...(voucherIds.length
            ? [{ entityType: 'voucher', entityId: { in: [...voucherIds] } }]
            : []),
        ],
      },
      select: { fileId: true },
    });
    if (!links.length) return;
    await tx.file.updateMany({
      where: { id: { in: links.map((l) => l.fileId) }, lockedAt: null },
      data: { lockedAt: now, updatedBy: actor },
    });
  }

  /**
   * Whether an earlier request with this client id wrote the placard: the same caller's placard
   * of this application; a client id used for anything else is refused.
   */
  private async earlier(
    principal: Principal,
    applicationId: string,
    clientUuid: string,
  ): Promise<boolean> {
    const activity = await this.prisma.activity.findUnique({
      where: { clientUuid },
      select: { type: true, applicationId: true, doneBy: true },
    });
    if (!activity) return false;
    if (
      activity.type !== PURCHASE_ACTIVITY ||
      activity.applicationId !== applicationId ||
      activity.doneBy !== principal.userId
    )
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'clientUuid', code: 'validation.failed' },
      ]);
    return true;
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
        project: { select: { workflowDefinition: { select: { key: true } } } },
      },
    });
    const [purchase, vouchers, payment] = await Promise.all([
      purchaseOf(db, applicationId),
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
          lockedAt: true,
          submittedByRef: { select: { displayName: true } },
          verifiedByRef: { select: { id: true, displayName: true } },
        },
      }),
      db.payment.findFirst({
        where: { applicationId, type: 'beneficiary_support' },
        select: { amount: true, paidOn: true },
      }),
    ]);
    const [placardPhotos, voucherPhotos] = await Promise.all([
      photosOn(db, 'activity', purchase ? [purchase.id] : [], PLACARD_PHOTO),
      photosOn(
        db,
        'voucher',
        vouchers.map((v) => v.id),
        VOUCHER_PHOTO,
      ),
    ]);
    const total = fromPaisa(sumPaisa(vouchers.map((v) => v.amount.toFixed(2))));
    const locked = application.stage === VERIFIED;
    const evidenceWorkflow = application.project.workflowDefinition.key === EVIDENCE_WORKFLOW;
    const open = evidenceWorkflow && OPEN_STAGES.includes(application.stage ?? '');
    const photosComplete =
      !!purchase &&
      (placardPhotos.get(purchase.id) ?? []).length > 0 &&
      vouchers.length > 0 &&
      vouchers.every((v) => (voucherPhotos.get(v.id) ?? []).length > 0);
    const sentByCaller =
      purchase?.doneBy === principal.userId ||
      vouchers.some((v) => v.submittedBy === principal.userId) ||
      (await uploadedAny(
        db,
        purchase?.id ?? null,
        vouchers.map((v) => v.id),
        principal.userId,
      ));
    const verifiedBy = vouchers.find((v) => v.verifiedByRef)?.verifiedByRef ?? null;
    const verifiedAt = vouchers.reduce<Date | null>(
      (latest, v) => (v.verifiedAt && (!latest || v.verifiedAt > latest) ? v.verifiedAt : latest),
      null,
    );
    return {
      applicationId,
      stage: application.stage,
      paid: payment
        ? { amount: payment.amount.toFixed(2), paidOn: payment.paidOn.toISOString().slice(0, 10) }
        : null,
      placard: purchase
        ? {
            activityId: purchase.id,
            by: { id: purchase.doneByRef.id, name: purchase.doneByRef.displayName },
            at: purchase.doneAt.toISOString(),
            comment: purchase.comment,
            photos: placardPhotos.get(purchase.id) ?? [],
          }
        : null,
      vouchers: vouchers.map((v) => ({
        id: v.id,
        kind: v.kind,
        amount: v.amount.toFixed(2),
        status: v.status,
        submittedBy: v.submittedByRef.displayName,
        createdAt: v.createdAt.toISOString(),
        photos: voucherPhotos.get(v.id) ?? [],
      })),
      vouchersTotal: total,
      difference: payment ? evidenceDifference(total, payment.amount.toFixed(2)) : null,
      photosComplete,
      verified:
        locked && verifiedBy && verifiedAt
          ? {
              by: { id: verifiedBy.id, name: verifiedBy.displayName },
              at: verifiedAt.toISOString(),
            }
          : null,
      locked,
      maySubmit:
        open && (await reachesApplication(this.access, principal, access, SUBMIT, applicationId)),
      mayVerify:
        evidenceWorkflow &&
        application.stage === PURCHASE &&
        photosComplete &&
        !sentByCaller &&
        (await reachesApplication(this.access, principal, access, VERIFY, applicationId)),
    };
  }
}
