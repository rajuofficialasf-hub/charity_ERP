import { inAppParams, uuidv7 } from '@css/shared';
import { type NotificationParam, recipientLocale } from '@css/shared/i18n';
import { z } from 'zod';
import type { Clock } from '../core/clock.js';
import type { Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { JobRunner } from '../jobs/job-runner.js';
import { EMAIL_PRIORITY, NOTIFICATION_CATALOGUE } from './catalogue.js';
import type { RecipientResolver, RecipientRule } from './recipients.js';

/** One event to tell people about. */
export interface NotificationInput {
  /** The template key of the matrix. */
  key: string;
  recipients: readonly RecipientRule[];
  /** Template values and the record ids the in-app link needs (`userId`, `projectId`). */
  params: Record<string, NotificationParam>;
  /**
   * What the event is about (a record id, a day); identical events on it within 15 minutes collapse
   * into one entry and one email. Required when the params name a record.
   */
  about?: string;
  /** The business event's id when it has one, so a replay never queues a second email. */
  eventId?: string;
  /** The person who acted; they never get a copy. */
  actorId?: string | null;
  /**
   * Turns a channel of the catalogue off for this call, when one event reaches people whose text
   * differs by channel (the person concerned in-app, the Monitoring Team by email).
   */
  only?: 'in_app' | 'email';
}

/** Identical events within this window collapse into one entry and one email. */
export const COALESCE_MS = 15 * 60_000;

/** The files an email carries: the stored file, and the name the reader sees. */
export const messageAttachments = z.array(
  z.strictObject({ fileId: z.uuid(), name: z.string().min(1) }),
);
export type MessageAttachment = z.infer<typeof messageAttachments>[number];

/** The job of one outbound message: the worker reads the row by its id. */
export interface DeliveryJob {
  messageId: string;
}

const locale = (language: string) => (language === 'en' ? 'en' : 'bn');

/**
 * Publishes an event inside the business transaction (docs/architecture/NOTIFICATIONS.md, delivery
 * and outbox): one in-app row per recipient (counted up when the same event repeats within 15
 * minutes; never another person's name), and for an event with email one outbox row per official
 * with an address, its delivery enqueued in the same transaction. Nothing is sent here: a rolled-back
 * event leaves no message, and SMTP runs only in the worker.
 */
export class NotificationService {
  constructor(
    private readonly recipients: RecipientResolver,
    private readonly jobs: JobRunner,
    private readonly clock: Clock,
  ) {}

  async publish(tx: Tx, input: NotificationInput): Promise<{ inApp: number; emails: number }> {
    const entry = Object.hasOwn(NOTIFICATION_CATALOGUE, input.key)
      ? NOTIFICATION_CATALOGUE[input.key]
      : undefined;
    if (!entry) throw new Error(`no notification catalogue entry for ${input.key}`);
    // events about different records must never collapse into one
    if (
      !input.about &&
      (Object.hasOwn(input.params, 'userId') || Object.hasOwn(input.params, 'projectId'))
    )
      throw new Error(`notification ${input.key}: the record it is about is missing`);
    const people = await this.recipients.resolve(tx, input.recipients, input.actorId);
    if (!people.length) return { inApp: 0, emails: 0 };
    const now = this.clock.now();
    const since = new Date(now.getTime() - COALESCE_MS);
    const coalesceKey = `${input.key}:${input.about ?? ''}`;
    const versions = await this.activeVersions(tx, input.key);
    const eventId = input.eventId ?? uuidv7();
    let inApp = 0;
    let emails = 0;

    const inAppOn = entry.inApp && input.only !== 'email';
    const emailOn = entry.email && input.only !== 'in_app';
    for (const person of people) {
      // one publish at a time per person and event, so two at once never both insert
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${person.id}:${coalesceKey}`}, 0))`;
      if (inAppOn) {
        const params = inAppParams(input.params) as Prisma.InputJsonValue;
        const recent = await tx.notification.findFirst({
          where: { userId: person.id, coalesceKey, readAt: null, createdAt: { gte: since } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (recent)
          await tx.notification.update({
            where: { id: recent.id },
            data: { count: { increment: 1 }, params },
          });
        else
          await tx.notification.create({
            data: {
              id: uuidv7(),
              userId: person.id,
              templateKey: input.key,
              templateVersion: versions.get(`in_app:${locale(person.language)}`) ?? 1,
              params,
              coalesceKey,
              createdBy: input.actorId ?? null,
            },
          });
        inApp += 1;
      }
      if (emailOn && person.kind === 'staff' && person.email) {
        // the same email to the same person within 15 minutes is sent once
        const queued = await tx.outboundMessage.count({
          where: {
            recipientUserId: person.id,
            coalesceKey,
            channel: 'email',
            createdAt: { gte: since },
          },
        });
        if (queued) continue;
        const idempotencyKey = `${eventId}:${person.id}:email`;
        // a replayed event never queues its email again
        if (
          await tx.outboundMessage.findUnique({ where: { idempotencyKey }, select: { id: true } })
        )
          continue;
        await this.queueEmail(tx, {
          eventId,
          recipientUserId: person.id,
          address: person.email,
          key: input.key,
          coalesceKey,
          templateVersion: versions.get(`email:${locale(person.language)}`) ?? 1,
          params: input.params,
          idempotencyKey,
          createdBy: input.actorId ?? null,
          priority: EMAIL_PRIORITY[entry.category],
        });
        emails += 1;
      }
    }
    return { inApp, emails };
  }

  /**
   * One email to an address that belongs to no account (the IT team's), in the default language,
   * queued in the caller's transaction; the caller decides whether it is due. Returns its id.
   */
  async emailAddress(
    tx: Tx,
    input: {
      key: string;
      address: string;
      params: Record<string, NotificationParam>;
      coalesceKey: string;
    },
  ): Promise<string> {
    const entry = Object.hasOwn(NOTIFICATION_CATALOGUE, input.key)
      ? NOTIFICATION_CATALOGUE[input.key]
      : undefined;
    if (!entry) throw new Error(`no notification catalogue entry for ${input.key}`);
    const versions = await this.activeVersions(tx, input.key);
    const eventId = uuidv7();
    // a message without an account is read in the default language
    return this.queueEmail(tx, {
      eventId,
      recipientUserId: null,
      address: input.address,
      key: input.key,
      coalesceKey: input.coalesceKey,
      templateVersion: versions.get(`email:${recipientLocale(null)}`) ?? 1,
      params: input.params,
      idempotencyKey: `${eventId}:address:email`,
      createdBy: null,
      priority: EMAIL_PRIORITY[entry.category],
    });
  }

  /**
   * One message to a Qurbani donor, who has no account, by email or SMS through the adapter, in the
   * default language and queued in the caller's transaction with its delivery job. The caller links
   * it from the donor's message row and decides whether it is due. Returns its id.
   */
  async queueDonorMessage(
    tx: Tx,
    input: {
      key: string;
      donorId: string;
      channel: 'email' | 'sms';
      address: string;
      params: Record<string, NotificationParam>;
      /** The files the email carries, pinned for every attempt. */
      attachments?: MessageAttachment[];
      idempotencyKey: string;
      createdBy: string;
    },
  ): Promise<string> {
    const versions = await this.activeVersions(tx, input.key);
    return this.queueEmail(tx, {
      eventId: uuidv7(),
      recipientUserId: null,
      recipientDonorId: input.donorId,
      channel: input.channel,
      address: input.address,
      key: input.key,
      coalesceKey: `${input.key}:${input.donorId}`,
      templateVersion: versions.get(`${input.channel}:${recipientLocale(null)}`) ?? 1,
      params: input.params,
      attachments: input.attachments,
      idempotencyKey: input.idempotencyKey,
      createdBy: input.createdBy,
      priority: EMAIL_PRIORITY.work,
    });
  }

  /** The outbox row of one email (or a donor's SMS) and its delivery job, in the same transaction. */
  private async queueEmail(
    tx: Tx,
    m: {
      recipientDonorId?: string;
      channel?: 'email' | 'sms';
      attachments?: MessageAttachment[];
      eventId: string;
      recipientUserId: string | null;
      address: string;
      key: string;
      coalesceKey: string;
      templateVersion: number;
      params: Record<string, NotificationParam>;
      idempotencyKey: string;
      createdBy: string | null;
      priority: number;
    },
  ): Promise<string> {
    const id = uuidv7();
    await tx.outboundMessage.create({
      data: {
        id,
        eventId: m.eventId,
        recipientUserId: m.recipientUserId,
        recipientDonorId: m.recipientDonorId ?? null,
        address: m.address,
        channel: m.channel ?? 'email',
        templateKey: m.key,
        coalesceKey: m.coalesceKey,
        templateVersion: m.templateVersion,
        params: m.params as Prisma.InputJsonValue,
        attachments: (m.attachments ?? []) as unknown as Prisma.InputJsonValue,
        idempotencyKey: m.idempotencyKey,
        createdBy: m.createdBy,
      },
    });
    await this.jobs.enqueue<DeliveryJob>(
      'notify',
      { messageId: id },
      { tx, singletonKey: id, priority: m.priority },
    );
    return id;
  }

  /** The active version of a key per channel and language, e.g. `email:bn` → 2. */
  private async activeVersions(tx: Tx, key: string): Promise<Map<string, number>> {
    const rows = await tx.notificationTemplate.findMany({
      where: { key, active: true },
      select: { channel: true, locale: true, version: true },
    });
    return new Map(rows.map((r) => [`${r.channel}:${r.locale}`, r.version]));
  }
}
