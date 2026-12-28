import { uuidv7 } from '@css/shared';
import { type Locale, type NotificationParam, translate } from '@css/shared/i18n';
import {
  type AnimalFlowState,
  COW_SHARES,
  type DonorMessageSend,
  TOLD_STATES,
} from '@css/shared/qurbani';
import { volunteerWhere } from '../../access/scope.js';
import type { AccessService } from '../../access/service.js';
import type { AuditWriter } from '../../audit/audit-writer.js';
import type { Tx } from '../../core/prisma.service.js';
import type { PrismaService } from '../../core/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApiError } from '../../i18n/api-error.js';
import type { IdempotencyService } from '../../idempotency/idempotency.service.js';
import type { NotificationService } from '../../notifications/service.js';
import type { SettingsService } from '../settings.js';
import type { ProjectViewer } from '../projects.js';
import { donorSession } from './session.js';

const PRE_NOTIFICATION = 'donor_pre_notification';

/** What one press of the pre-notification left. */
export interface DonorMessagesResult {
  animals: number;
  /** Messages queued by email or SMS. */
  queued: number;
  /** Donors of these animals with neither an email nor a readable mobile. */
  noAddress: number;
}

type Bilingual = { bn: string; en: string };
/** One catalogue text in both languages, for a value the template shows in the reader's language. */
const both = (
  key: Parameters<typeof translate>[1],
  params?: Parameters<typeof translate>[2],
): Bilingual => {
  const say = (locale: Locale) => translate(locale, key, params);
  return { bn: say('bn'), en: say('en') };
};
const place = (p: { nameBn: string; nameEn: string } | null): Bilingual =>
  p ? { bn: p.nameBn, en: p.nameEn } : { bn: '', en: '' };

/**
 * The donors told about their animals. One press tells the donors of the chosen animals, each
 * given to a volunteer and not yet told: an email to each donor with an address and an SMS through
 * the adapter to each with a readable mobile, one row per donor, animal and channel, which a change
 * of volunteer later sends again on the same row. A donor with neither is marked as without an
 * address. The message names the volunteer and the department's contact, never the volunteer's
 * mobile. A message that failed for good is sent again by hand.
 */
export class DonorMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly idempotency: IdempotencyService,
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
  ) {}

  async send(
    viewer: ProjectViewer,
    projectId: string,
    key: string | undefined,
    body: DonorMessageSend,
  ): Promise<{ replay: boolean; result: DonorMessagesResult }> {
    const outcome = await this.idempotency.runWithKey<DonorMessagesResult & Prisma.JsonObject>(
      key,
      { userId: viewer.principal.userId, deviceSessionId: viewer.principal.sessionId },
      1,
      async (tx) => [
        (await this.run(tx, viewer, projectId, body)) as DonorMessagesResult & Prisma.JsonObject,
      ],
      { requestHash: JSON.stringify([projectId, body]), timeout: 60_000 },
    );
    return { replay: outcome.replay, result: outcome.results[0]! };
  }

  /** A failed message queued again with the same text and address; audited. */
  async resend(viewer: ProjectViewer, messageId: string): Promise<{ id: string; status: string }> {
    const me = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.donorMessage.findUnique({
        where: { id: messageId },
        select: { animalId: true },
      });
      // the animal first, in the order a cancel locks them
      if (target)
        await tx.$queryRaw`SELECT id FROM animals WHERE id = ${target.animalId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM donor_messages WHERE id = ${messageId}::uuid FOR UPDATE`;
      const message = await tx.donorMessage.findUnique({
        where: { id: messageId },
        select: {
          id: true,
          donorId: true,
          channel: true,
          status: true,
          animal: {
            select: {
              projectId: true,
              flowState: true,
              assignedVolunteer: { select: { userId: true } },
            },
          },
          outboundMessage: { select: { address: true, templateKey: true, params: true } },
        },
      });
      if (!message) {
        this.access.denied(me, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('permission.not_found', 404);
      }
      await donorSession(tx, this.access, viewer, message.animal.projectId, 'write');
      const holder = message.animal.assignedVolunteer?.userId;
      if (!holder) throw new ApiError('qurbani.not_allocated', 409);
      await this.reached(tx, viewer, [holder]);
      // a message is sent again only while its animal stays told with the same volunteer
      const told = TOLD_STATES.includes(message.animal.flowState as AnimalFlowState);
      if (message.status !== 'failed' || !message.outboundMessage || !told)
        throw new ApiError('qurbani.message_not_failed', 409);

      const old = message.outboundMessage;
      const outboundId = await this.notifications.queueDonorMessage(tx, {
        key: old.templateKey,
        donorId: message.donorId,
        channel: message.channel === 'sms' ? 'sms' : 'email',
        address: old.address,
        params: old.params as Record<string, NotificationParam>,
        idempotencyKey: `donor-message:${message.id}:${uuidv7()}`,
        createdBy: me,
      });
      await tx.donorMessage.update({
        where: { id: message.id },
        data: { outboundMessageId: outboundId, status: 'queued', sentAt: null, updatedBy: me },
      });
      await this.audit.record(tx, {
        action: 'donor.message.resend',
        entityType: 'donor_message',
        entityId: message.id,
        old: { status: 'failed' },
        new: { status: 'queued', channel: message.channel },
      });
      return { id: message.id, status: 'queued' };
    });
  }

  private async run(
    tx: Tx,
    viewer: ProjectViewer,
    projectId: string,
    body: DonorMessageSend,
  ): Promise<DonorMessagesResult> {
    const me = viewer.principal.userId;
    // the photo email is a press of its own, built with the photos
    if (body.kind !== 'pre_notification') throw new ApiError('validation.option_unknown', 422);
    const project = await donorSession(tx, this.access, viewer, projectId, 'write');
    const ids = [...body.animalIds].sort();
    await tx.$queryRaw`SELECT id FROM animals
       WHERE id = ANY(${ids}::uuid[]) AND project_id = ${projectId}::uuid
       ORDER BY id FOR UPDATE`;
    const animals = await tx.animal.findMany({
      where: { id: { in: ids }, projectId },
      select: {
        id: true,
        type: true,
        number: true,
        flowState: true,
        spotDistrict: { select: { nameBn: true, nameEn: true } },
        spotUpazila: { select: { nameBn: true, nameEn: true } },
        spotUnion: { select: { nameBn: true, nameEn: true } },
        assignedVolunteer: { select: { userId: true, user: { select: { displayName: true } } } },
        animalSharesAnimal: {
          select: {
            shares: true,
            donor: {
              select: {
                id: true,
                name: true,
                email: true,
                mobile: true,
                emailUnreadable: true,
                mobileUnreadable: true,
              },
            },
          },
        },
      },
    });
    if (animals.length !== ids.length) throw new ApiError('qurbani.animal_outside', 422);
    if (animals.some((a) => !a.assignedVolunteer)) throw new ApiError('qurbani.not_allocated', 409);
    if (animals.some((a) => a.flowState !== 'animal_allocated'))
      throw new ApiError('qurbani.already_notified', 409);
    await this.reached(
      tx,
      viewer,
      animals.map((a) => a.assignedVolunteer!.userId),
    );

    const names = await tx.project.findUniqueOrThrow({
      where: { id: project.id },
      select: { nameBn: true, nameEn: true },
    });
    const { phone } = await this.settings.get('organisation', tx);
    const result: DonorMessagesResult = { animals: animals.length, queued: 0, noAddress: 0 };
    for (const animal of animals) {
      const union = place(animal.spotUnion);
      const upazila = place(animal.spotUpazila);
      const district = place(animal.spotDistrict);
      const cow = animal.type === 'cow';
      for (const share of animal.animalSharesAnimal) {
        const donor = share.donor;
        const params: Record<string, NotificationParam> = {
          project_name: { bn: names.nameBn, en: names.nameEn },
          donor_name: donor.name,
          animal: both(cow ? 'notifications.donor.cow' : 'notifications.donor.goat', {
            number: animal.number,
          }),
          share_text: cow
            ? both('notifications.donor.cow_part', { shares: share.shares, total: COW_SHARES })
            : both('notifications.donor.goat_part'),
          spot: {
            bn: [union.bn, upazila.bn, district.bn].join(', '),
            en: [union.en, upazila.en, district.en].join(', '),
          },
          volunteer_name: animal.assignedVolunteer!.user.displayName,
          contact_phone: phone,
        };
        const channels: { channel: 'email' | 'sms'; address: string }[] = [];
        if (donor.email && !donor.emailUnreadable)
          channels.push({ channel: 'email', address: donor.email });
        if (donor.mobile && !donor.mobileUnreadable)
          channels.push({ channel: 'sms', address: donor.mobile });
        if (!channels.length) {
          await this.row(tx, me, donor.id, animal.id, 'email', 'no_address');
          result.noAddress += 1;
          continue;
        }
        for (const { channel, address } of channels) {
          const rowId = await this.row(tx, me, donor.id, animal.id, channel, 'queued');
          const outboundId = await this.notifications.queueDonorMessage(tx, {
            key: PRE_NOTIFICATION,
            donorId: donor.id,
            channel,
            address,
            params,
            idempotencyKey: `donor-message:${rowId}:${uuidv7()}`,
            createdBy: me,
          });
          await tx.donorMessage.update({
            where: { id: rowId },
            data: { outboundMessageId: outboundId },
          });
          result.queued += 1;
        }
      }
    }
    await tx.animal.updateMany({
      where: { id: { in: ids } },
      data: { flowState: 'notified', updatedBy: me },
    });
    // the press without a single address: the counts only
    await this.audit.record(tx, {
      action: 'donor.message.send',
      entityType: 'project',
      entityId: projectId,
      new: { kind: body.kind, animalIds: ids, queued: result.queued, noAddress: result.noAddress },
    });
    return result;
  }

  /** The row of one donor, animal and channel, written or, after a change of volunteer, reset. */
  private async row(
    tx: Tx,
    me: string,
    donorId: string,
    animalId: string,
    channel: 'email' | 'sms',
    status: 'queued' | 'no_address',
  ): Promise<string> {
    const row = await tx.donorMessage.upsert({
      where: {
        donorId_animalId_kind_channel: { donorId, animalId, kind: 'pre_notification', channel },
      },
      create: {
        id: uuidv7(),
        donorId,
        animalId,
        kind: 'pre_notification',
        channel,
        outboundMessageId: null,
        status,
        createdBy: me,
        updatedBy: me,
      },
      update: { outboundMessageId: null, status, sentAt: null, updatedBy: me },
      select: { id: true },
    });
    return row.id;
  }

  /** Every holding volunteer inside the caller's reach; 404 (logged) otherwise. */
  private async reached(tx: Tx, viewer: ProjectViewer, userIds: string[]) {
    const wanted = [...new Set(userIds)];
    const found = await tx.volunteer.count({
      where: { AND: [{ userId: { in: wanted } }, volunteerWhere(viewer.scope)] },
    });
    if (found !== wanted.length) {
      this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
      throw new ApiError('permission.not_found', 404);
    }
  }
}
