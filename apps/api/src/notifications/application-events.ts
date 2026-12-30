import { applicationPlace, projectAreaOf } from '../applications/work-assignments.js';
import type { Clock } from '../core/clock.js';
import type { Tx } from '../core/prisma.service.js';
import { NOTIFICATION_CATALOGUE } from './catalogue.js';
import type { RecipientRule } from './recipients.js';
import type { NotificationService } from './service.js';

/** The application an event is about, as the engine holds it after the move. */
export interface ApplicationEventTarget {
  id: string;
  projectId: string;
  ownerVolunteerId: string | null;
  createdByUserId: string | null;
  action: string;
  reason: string | null;
  message: string | null;
}

/** The keys whose readers are the people who brought the application, not the office. */
const OWNER_KEYS = [
  'application_approved',
  'application_rejected',
  'application_reopened',
  'application_waitlisted',
  'application_completed',
];

/** How much of a written reason an inbox line carries. */
const NOTICE_REASON_MAX = 200;

/**
 * The application events of the notification matrix (docs/architecture/NOTIFICATIONS.md,
 * applications), published inside the transition's transaction. The office hears of a submission
 * and a review (the holders of the permission that acts next, reaching the owner volunteer's
 * area); the owner volunteer and the team member who created the application hear of a decision,
 * with the message written for them and never the office's reason. A key the catalogue does not
 * hold yet is not published; the engine records it as pending in the audit entry, so a template
 * never names a message that silently goes nowhere. An office message reaches the holders of the
 * permission that acts next whose scope reaches the application itself (its region), whoever
 * brought it.
 */
export class ApplicationEvents {
  constructor(
    private readonly notifications: NotificationService,
    private readonly clock: Clock,
  ) {}

  /** Whether the catalogue knows the key, so the engine can tell a sent message from a pending one. */
  knows(key: string): boolean {
    return Object.hasOwn(NOTIFICATION_CATALOGUE, key);
  }

  /**
   * A step of a field unlock, to one person: the owner volunteer hears that a question opened for
   * a new answer (never the office's reason), the official who opened it hears that the new value
   * came, and the person who gave a value the office sent back hears so, with the message written
   * for them. The entry names the application's number and the question and leads to the
   * application.
   */
  async publishUnlock(
    tx: Tx,
    key: 'field_unlocked' | 'field_updated' | 'field_refused',
    input: {
      application: { id: string; projectId: string };
      question: { bn: string; en?: string };
      to: string;
      actorId: string;
      /** The message for the person a value was sent back to. */
      message?: string | null;
    },
  ): Promise<void> {
    const [project, application] = await Promise.all([
      tx.project.findUniqueOrThrow({
        where: { id: input.application.projectId },
        select: { nameBn: true, nameEn: true },
      }),
      tx.application.findUniqueOrThrow({
        where: { id: input.application.id },
        select: { appNo: true },
      }),
    ]);
    await this.notifications.publish(tx, {
      key,
      recipients: [{ user: input.to }],
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: application.appNo ?? '',
        field_name: { bn: input.question.bn, en: input.question.en ?? input.question.bn },
        projectId: input.application.projectId,
        applicationId: input.application.id,
        // the returned value's notice names the message, an empty one when none was written
        ...(key === 'field_refused' ? { message: input.message ?? '' } : {}),
      },
      about: input.application.id,
      actorId: input.actorId,
    });
  }

  /**
   * The family's দায়ী was set: the দায়ী and the volunteer who brought the application hear of it,
   * by the application's number, never the person's name.
   */
  async publishDaee(
    tx: Tx,
    input: {
      application: { id: string; projectId: string; ownerVolunteerId: string | null };
      daeeUserId: string;
      actorId: string;
    },
  ): Promise<void> {
    const [project, application, owner] = await Promise.all([
      tx.project.findUniqueOrThrow({
        where: { id: input.application.projectId },
        select: { nameBn: true, nameEn: true },
      }),
      tx.application.findUniqueOrThrow({
        where: { id: input.application.id },
        select: { appNo: true },
      }),
      input.application.ownerVolunteerId
        ? tx.volunteer.findUnique({
            where: { id: input.application.ownerVolunteerId },
            select: { userId: true },
          })
        : null,
    ]);
    const readers = [...new Set([input.daeeUserId, ...(owner ? [owner.userId] : [])])];
    await this.notifications.publish(tx, {
      key: 'classes_started',
      recipients: readers.map((user) => ({ user })),
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: application.appNo ?? '',
        projectId: input.application.projectId,
        applicationId: input.application.id,
      },
      about: `${input.application.id}:${input.daeeUserId}`,
      actorId: input.actorId,
    });
  }

  /**
   * A final exam result of the beneficiary: the family's দায়ী, the volunteer who brought the
   * application and the RPM of its region hear of it, by the application's number, never the
   * person's name or the result itself.
   */
  async publishExam(
    tx: Tx,
    input: {
      application: {
        id: string;
        projectId: string;
        ownerVolunteerId: string | null;
        regionLocationId: string;
        districtId: string;
      };
      resultId: string;
      actorId: string;
    },
  ): Promise<void> {
    const [project, application, owner, daee, areaOf] = await Promise.all([
      tx.project.findUniqueOrThrow({
        where: { id: input.application.projectId },
        select: { nameBn: true, nameEn: true },
      }),
      tx.application.findUniqueOrThrow({
        where: { id: input.application.id },
        select: { appNo: true },
      }),
      input.application.ownerVolunteerId
        ? tx.volunteer.findUnique({
            where: { id: input.application.ownerVolunteerId },
            select: { userId: true },
          })
        : null,
      tx.workAssignment.findFirst({
        where: {
          targetType: 'application',
          targetId: input.application.id,
          kind: 'local_daee',
          activeTo: null,
        },
        select: { assigneeUserId: true },
      }),
      projectAreaOf(tx, input.application.projectId),
    ]);
    const people = [daee?.assigneeUserId, owner?.userId].filter((u): u is string => !!u);
    await this.notifications.publish(tx, {
      key: 'exam_results',
      recipients: [
        ...[...new Set(people)].map((user) => ({ user })),
        {
          project: {
            projectId: input.application.projectId,
            rpms: true,
            // the RPM of the session's area that serves the application: its district or division
            regionLocationId: areaOf(applicationPlace(input.application)),
          },
        },
      ],
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: application.appNo ?? '',
        projectId: input.application.projectId,
        applicationId: input.application.id,
      },
      about: input.resultId,
      actorId: input.actorId,
    });
  }

  /**
   * The beneficiary's support is paid: the volunteer who brought the application hears of it, by
   * the application's number, so they can help with the purchase and send its evidence; the
   * Finance Team hears of it for the accounts, in a notice of its own.
   */
  async publishSupportPaid(
    tx: Tx,
    input: {
      application: { id: string; projectId: string; ownerVolunteerId: string | null };
      paymentId: string;
      actorId: string;
    },
  ): Promise<void> {
    const [project, application, owner] = await Promise.all([
      tx.project.findUniqueOrThrow({
        where: { id: input.application.projectId },
        select: { nameBn: true, nameEn: true },
      }),
      tx.application.findUniqueOrThrow({
        where: { id: input.application.id },
        select: { appNo: true },
      }),
      input.application.ownerVolunteerId
        ? tx.volunteer.findUnique({
            where: { id: input.application.ownerVolunteerId },
            select: { userId: true },
          })
        : null,
    ]);
    const params = {
      project_name: { bn: project.nameBn, en: project.nameEn },
      app_no: application.appNo ?? '',
      projectId: input.application.projectId,
      applicationId: input.application.id,
    };
    if (owner)
      await this.notifications.publish(tx, {
        key: 'support_paid',
        recipients: [{ user: owner.userId }],
        params,
        about: input.paymentId,
        actorId: input.actorId,
      });
    await this.notifications.publish(tx, {
      key: 'support_paid_office',
      recipients: [{ roles: ['finance_team'] }],
      params,
      about: input.paymentId,
      actorId: input.actorId,
    });
  }

  /**
   * An advance is sent for work paid ahead: the volunteer who brought the application hears of it,
   * by the application's number, so they can start or go on with the work; the amount is on the
   * application.
   */
  async publishAdvanceSent(
    tx: Tx,
    input: {
      application: { id: string; projectId: string; ownerVolunteerId: string | null };
      paymentId: string;
      actorId: string;
    },
  ): Promise<void> {
    if (!input.application.ownerVolunteerId) return;
    const [project, application, owner] = await Promise.all([
      tx.project.findUniqueOrThrow({
        where: { id: input.application.projectId },
        select: { nameBn: true, nameEn: true },
      }),
      tx.application.findUniqueOrThrow({
        where: { id: input.application.id },
        select: { appNo: true },
      }),
      tx.volunteer.findUnique({
        where: { id: input.application.ownerVolunteerId },
        select: { userId: true },
      }),
    ]);
    if (!owner) return;
    await this.notifications.publish(tx, {
      key: 'advance_sent',
      recipients: [{ user: owner.userId }],
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: application.appNo ?? '',
        projectId: input.application.projectId,
        applicationId: input.application.id,
      },
      about: input.paymentId,
      actorId: input.actorId,
    });
  }

  /**
   * The purchase evidence, or the statement of a tube well, is sent, or a part of it again after a
   * return: the officials who verify vouchers and whose scope reaches the application hear of it
   * by the application's number.
   */
  async publishVouchersSubmitted(
    tx: Tx,
    input: {
      application: { id: string; projectId: string; appNo: string | null };
      /** The application for the first sending, then the placard or voucher sent again. */
      about: string;
      actorId: string;
      /** The notice of the workflow: a purchase's evidence, or a tube well's statement. */
      notice: 'vouchers_submitted' | 'statement_submitted';
    },
  ): Promise<void> {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: input.application.projectId },
      select: { nameBn: true, nameEn: true },
    });
    await this.notifications.publish(tx, {
      key: input.notice,
      recipients: [
        {
          holders: {
            permission: 'voucher.verify',
            entity: 'application',
            target: { applicationId: input.application.id },
            withoutGlobalRoles: true,
          },
        },
      ],
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: input.application.appNo ?? '',
        projectId: input.application.projectId,
        applicationId: input.application.id,
      },
      about: input.about,
      actorId: input.actorId,
    });
  }

  /**
   * A placard or a voucher came back: the person who sent it hears why, shortened to what an
   * inbox line holds; the evidence page shows the whole reason.
   */
  async publishEvidenceReturned(
    tx: Tx,
    input: {
      application: { id: string; projectId: string; appNo: string | null };
      item: { kind: 'placard' | 'voucher'; id: string };
      to: string;
      reason: string;
      actorId: string;
    },
  ): Promise<void> {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: input.application.projectId },
      select: { nameBn: true, nameEn: true },
    });
    await this.notifications.publish(tx, {
      key: input.item.kind === 'placard' ? 'placard_returned' : 'voucher_returned',
      recipients: [{ user: input.to }],
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: input.application.appNo ?? '',
        message:
          input.reason.length > NOTICE_REASON_MAX
            ? `${input.reason.slice(0, NOTICE_REASON_MAX)}…`
            : input.reason,
        projectId: input.application.projectId,
        applicationId: input.application.id,
      },
      about: input.item.id,
      actorId: input.actorId,
    });
  }

  /**
   * A transfer, to its two volunteers: the new one hears how many applications came to them, the
   * old one only how many went (never which).
   */
  async publishTransfer(
    tx: Tx,
    input: {
      projectId: string;
      count: number;
      toUserId: string;
      fromUserId: string;
      batchId: string;
      actorId: string;
    },
  ): Promise<void> {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: input.projectId },
      select: { nameBn: true, nameEn: true },
    });
    const params = {
      project_name: { bn: project.nameBn, en: project.nameEn },
      count: input.count,
      projectId: input.projectId,
    };
    await this.notifications.publish(tx, {
      key: 'application_transferred',
      recipients: [{ user: input.toUserId }],
      params,
      about: input.batchId,
      actorId: input.actorId,
    });
    await this.notifications.publish(tx, {
      key: 'application_transferred_away',
      recipients: [{ user: input.fromUserId }],
      params,
      about: input.batchId,
      actorId: input.actorId,
    });
  }

  async publish(
    tx: Tx,
    key: string,
    target: ApplicationEventTarget,
    actorId: string,
    now: Date = this.clock.now(),
  ): Promise<void> {
    if (!this.knows(key)) return;
    const [project, owner, application] = await Promise.all([
      tx.project.findUniqueOrThrow({
        where: { id: target.projectId },
        select: { nameBn: true, nameEn: true },
      }),
      target.ownerVolunteerId
        ? tx.volunteer.findUnique({
            where: { id: target.ownerVolunteerId },
            select: { userId: true },
          })
        : null,
      OWNER_KEYS.includes(key)
        ? tx.application.findUnique({ where: { id: target.id }, select: { appNo: true } })
        : null,
    ]);
    // the team member who created it hears too, while the owner is still their lead there
    const creatorOnTeam =
      target.createdByUserId &&
      target.createdByUserId !== owner?.userId &&
      (!target.ownerVolunteerId ||
        (await tx.volunteerTeam.count({
          where: {
            projectId: target.projectId,
            leadVolunteerId: target.ownerVolunteerId,
            removedAt: null,
            memberVolunteer: { userId: target.createdByUserId },
          },
        })) > 0);
    const recipients: RecipientRule[] = OWNER_KEYS.includes(key)
      ? [
          ...(owner ? [{ user: owner.userId }] : []),
          ...(creatorOnTeam && target.createdByUserId ? [{ user: target.createdByUserId }] : []),
        ]
      : [
          {
            holders: {
              permission:
                key === 'application_reviewed' ? 'application.approve' : 'application.review',
              entity: 'application',
              target: { applicationId: target.id },
              withoutGlobalRoles: true,
            },
          },
        ];
    if (!recipients.length) return;
    await this.notifications.publish(tx, {
      key,
      recipients,
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        projectId: target.projectId,
        // the office's entry collapses several submissions, so it links to the project's list;
        // the owner's entry is about one application
        ...(OWNER_KEYS.includes(key)
          ? { applicationId: target.id, app_no: application?.appNo ?? '' }
          : {}),
        ...(target.message ? { message: target.message } : {}),
      },
      // one entry per volunteer per hour for the office keys; one per application for the rest
      about: OWNER_KEYS.includes(key)
        ? target.id
        : `${target.ownerVolunteerId ?? target.id}:${now.toISOString().slice(0, 13)}`,
      actorId,
    });
  }
}
