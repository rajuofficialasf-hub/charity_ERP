import { formatCount } from '@css/shared/format';
import { type MessageKey, translate } from '@css/shared/i18n';
import { donorsQuerySchema } from '@css/shared/qurbani';
import { z } from 'zod';
import { projectWhere, type Scope } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  DONOR_SELECT,
  type DonorListFilters,
  donorFilterWhere,
} from '../services/qurbani/donors.js';
import { donorSession } from '../services/qurbani/session.js';

/** The read permission of the donor list, as its tab asks for it. */
export const DONOR_READ = 'donor.view';

/** The donor list's filters, read by the tab's own schema without its page (unknown keys dropped). */
export const donorFilterSchema: z.ZodType<DonorListFilters> = z.object(
  donorsQuerySchema.omit({ page: true, limit: true }).shape,
);

/** The code lists of the donor list's coded columns. */
export type DonorSource = 'donor.source' | 'donor.approval' | 'donor.purpose';

type Cells = Record<
  string,
  string | number | boolean | Date | null | string[] | { code: string; source: DonorSource }
>;

/** The donors of the sessions a scope reaches, whatever the filters. */
export function donorReach(scope: Scope): Prisma.DonorWhereInput {
  return { project: projectWhere(scope) };
}

/**
 * The donors of one Qurbani session the list's filters select, inside the sessions the caller's
 * scope reaches: a session outside it answers 404 (logged as a denial), one without the donors
 * and animals component 409, as the donor tab does.
 */
export async function donorExportWhere(
  prisma: PrismaService,
  access: AccessService,
  viewer: { principal: Principal; scope: Scope },
  projectId: string,
  filters: DonorListFilters,
): Promise<Prisma.DonorWhereInput> {
  // the donor tab's own check: a session outside the reach answers 404, one without donors 409
  await donorSession(prisma, access, viewer, projectId, 'read');
  // the reach rides along in the stored filter, so the job's replay never leaves it
  return { AND: [await donorFilterWhere(prisma, projectId, filters), donorReach(viewer.scope)] };
}

/** The donors a frozen query selects, counted in the caller's transaction. */
export function donorCount(tx: Tx, where: unknown): Promise<number> {
  return tx.donor.count({ where: where as Prisma.DonorWhereInput });
}

/** The ids among these that a filter of the donor list selects. */
export async function donorIdsWithin(
  prisma: PrismaService,
  ids: string[],
  where: unknown,
): Promise<string[]> {
  const rows = await prisma.donor.findMany({
    where: { AND: [{ id: { in: ids } }, where as Prisma.DonorWhereInput] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

const say = (locale: 'bn' | 'en', key: string, params?: Record<string, string | number>) =>
  translate(locale, key as MessageKey, params);

/**
 * The next donors after a row id (the first ones without), newest first by id, as cells by column
 * id: each donor's animals with the shares they hold in each, and every message with its animal,
 * kind, channel and state in the file's language. The caller masks the protected columns.
 */
export async function donorRows(
  prisma: PrismaService,
  frozenWhere: unknown,
  after: string | null,
  size: number,
  locale: 'bn' | 'en',
): Promise<{ rows: { id: string; cells: Cells }[]; last: string | null }> {
  const where = frozenWhere as Prisma.DonorWhereInput;
  const found = await prisma.donor.findMany({
    where: after ? { AND: [where, { id: { lt: after } }] } : where,
    orderBy: { id: 'desc' },
    take: size,
    select: {
      ...DONOR_SELECT,
      // each message with its animal's name, which the file writes beside it
      donorMessagesDonor: {
        select: {
          kind: true,
          channel: true,
          status: true,
          animal: { select: { type: true, number: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
  const animalName = (a: { type: string; number: number }) =>
    say(locale, `admin.projects.qurbani.animal.${a.type === 'goat' ? 'goat' : 'cow'}`, {
      number: a.number,
    });
  const rows = found.map((d) => ({
    id: d.id,
    cells: {
      name: d.name,
      source: { code: d.source, source: 'donor.source' as const },
      amount: Number(d.amount.toFixed(2)),
      cow_shares: d.cowShares,
      goats: d.goatCount,
      animals: d.animalSharesDonor.map((s) =>
        say(locale, 'exports.file.donor_animal', {
          animal: animalName(s.animal),
          shares: s.shares,
          count: formatCount(s.shares, locale),
        }),
      ),
      messages: d.donorMessagesDonor.map((m) =>
        say(locale, 'exports.file.donor_message', {
          animal: animalName(m.animal),
          kind: say(
            locale,
            `admin.projects.qurbani.message_kind.${m.kind === 'animal_photos' ? 'animal_photos' : 'pre_notification'}`,
          ),
          channel: say(
            locale,
            `admin.projects.qurbani.channel.${m.channel === 'sms' ? 'sms' : 'email'}`,
          ),
          status: say(locale, `admin.projects.qurbani.message.${m.status}`),
        }),
      ),
      approval: { code: d.approvalStatus, source: 'donor.approval' as const },
      transaction_id: d.transactionId,
      mobile: d.mobile,
      email: d.email,
      purpose: d.purpose === null ? null : { code: d.purpose, source: 'donor.purpose' as const },
      approved_by: d.approvedByName,
      comment: d.comment,
      placed: d.placedAt !== null,
      cancelled: d.cancelledAt,
      cancel_reason: d.cancelReason,
    } satisfies Cells,
  }));
  return { rows, last: found.at(-1)?.id ?? null };
}
