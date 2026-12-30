import { uuidv7 } from '@css/shared';
import { normalizeText } from '@css/shared/i18n';
import {
  type DonorCreate,
  type DonorMessageKind,
  type DonorMessageStatus,
  type DonorPhotoNote,
  type DonorPurpose,
  type DonorShares,
  type DonorSource,
  type DonorsQuery,
  donorCounts,
  readEmail,
  readMobile,
  type SessionPrices,
  TOLD_STATES,
} from '@css/shared/qurbani';
import type { AccessService } from '../../access/service.js';
import type { AuditWriter } from '../../audit/audit-writer.js';
import { boundedRead } from '../../core/bounded-read.js';
import type { Clock } from '../../core/clock.js';
import { isUniqueViolationOf } from '../../core/db-errors.js';
import { assertIfMatch, etagOf } from '../../core/etag.js';
import { searchWhere } from '../../core/pagination.js';
import type { PrismaService, Tx } from '../../core/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { IdempotencyService } from '../../idempotency/idempotency.service.js';
import { ApiError } from '../../i18n/api-error.js';
import type { ProjectViewer } from '../projects.js';
import { donorSession, sessionPrices } from './session.js';

const DONOR_ENTITY = 'donor';

/** The message that carries an animal's three photos to its donors. */
const PHOTO_EMAIL_KIND: DonorMessageKind = 'animal_photos';

/**
 * Where a donor stands with the photos of their animals, as the close of the session counts them:
 * each photo email sent, a comment on why they could not reach the donor, or neither yet. A donor
 * the close does not count (not approved, not placed, cancelled, holding no share) has none.
 */
export const DONOR_PHOTO_STATES = ['sent', 'noted', 'pending'] as const;
export type DonorPhotoState = (typeof DONOR_PHOTO_STATES)[number];

interface PhotoFacts {
  approvalStatus: string;
  placedAt: Date | null;
  cancelledAt: Date | null;
  photoNote: string | null;
  animalSharesDonor: { animal: { id: string } }[];
  donorMessagesDonor: { animalId: string; kind: string; channel: string; status: string }[];
}

function photoStateOf(d: PhotoFacts): DonorPhotoState | null {
  if (d.approvalStatus !== 'approved' || !d.placedAt || d.cancelledAt) return null;
  if (!d.animalSharesDonor.length) return null;
  const sent = new Set(
    d.donorMessagesDonor
      .filter((m) => m.kind === PHOTO_EMAIL_KIND && m.channel === 'email' && m.status === 'sent')
      .map((m) => m.animalId),
  );
  if (d.animalSharesDonor.every((s) => sent.has(s.animal.id))) return 'sent';
  return d.photoNote ? 'noted' : 'pending';
}

/**
 * The donors of a session the close still waits for, oldest first: approved, placed, not
 * cancelled, with neither the photo email of each of their animals sent nor a comment.
 */
export async function donorsWithoutPhotos(
  tx: Tx,
  projectId: string,
): Promise<{ id: string; name: string }[]> {
  const donors = await tx.donor.findMany({
    where: {
      projectId,
      approvalStatus: 'approved',
      placedAt: { not: null },
      cancelledAt: null,
      photoNote: null,
      animalSharesDonor: { some: {} },
    },
    select: {
      id: true,
      name: true,
      approvalStatus: true,
      placedAt: true,
      cancelledAt: true,
      photoNote: true,
      animalSharesDonor: { select: { animal: { select: { id: true } } } },
      donorMessagesDonor: {
        where: { kind: PHOTO_EMAIL_KIND, channel: 'email', status: 'sent' },
        select: { animalId: true, kind: true, channel: true, status: true },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return donors
    .filter((d) => photoStateOf(d) === 'pending')
    .map((d) => ({ id: d.id, name: d.name }));
}

/** One donor as the office reads them: the counts, the animals holding the shares, the messages. */
export interface DonorView {
  id: string;
  projectId: string;
  source: DonorSource;
  transactionId: string | null;
  name: string;
  mobile: string | null;
  mobileUnreadable: boolean;
  email: string | null;
  emailUnreadable: boolean;
  amount: string;
  purpose: DonorPurpose | null;
  cowShares: number;
  goats: number;
  sharesProposed: boolean;
  /** The amount does not match the counts at the session's prices: a warning, never a refusal. */
  mismatch: boolean;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  approvedByName: string | null;
  comment: string | null;
  placed: boolean;
  cancelled: { at: string; reason: string } | null;
  animals: { id: string; type: 'cow' | 'goat'; number: number; shares: number }[];
  messages: {
    animalId: string;
    kind: string;
    channel: string;
    status: DonorMessageStatus;
    sentAt: string | null;
  }[];
  /** Why the photos of the donor's animals could not reach them, as an official wrote it. */
  photoNote: { text: string; by: { id: string; name: string }; at: string } | null;
  /** Where the donor stands with the photos as the close counts them; none when not counted. */
  photoState: DonorPhotoState | null;
  /** The version a count change carries back in `If-Match`. */
  version: string;
}

/** A donor as the list reads them, also the start of the export's read. */
export const DONOR_SELECT = {
  id: true,
  projectId: true,
  source: true,
  transactionId: true,
  name: true,
  mobile: true,
  mobileUnreadable: true,
  email: true,
  emailUnreadable: true,
  amount: true,
  purpose: true,
  cowShares: true,
  goatCount: true,
  sharesProposed: true,
  approvalStatus: true,
  approvedByName: true,
  comment: true,
  placedAt: true,
  cancelledAt: true,
  cancelReason: true,
  photoNote: true,
  photoNoteAt: true,
  photoNoteByRef: { select: { id: true, displayName: true } },
  updatedAt: true,
  animalSharesDonor: {
    select: { shares: true, animal: { select: { id: true, type: true, number: true } } },
    orderBy: [{ animal: { type: 'asc' } }, { animal: { number: 'asc' } }],
  },
  donorMessagesDonor: {
    select: { id: true, animalId: true, kind: true, channel: true, status: true, sentAt: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.DonorSelect;
type DonorRow = Prisma.DonorGetPayload<{ select: typeof DONOR_SELECT }>;

// The text columns read here are held to their values by the database's checks, so they are read
// as those values.
function viewOf(row: DonorRow, prices: SessionPrices): DonorView {
  const amount = row.amount.toFixed(2);
  const purpose = row.purpose as DonorPurpose | null;
  const counts = { cowShares: row.cowShares, goats: row.goatCount };
  return {
    id: row.id,
    projectId: row.projectId,
    source: row.source as DonorSource,
    transactionId: row.transactionId,
    name: row.name,
    mobile: row.mobile,
    mobileUnreadable: row.mobileUnreadable,
    email: row.email,
    emailUnreadable: row.emailUnreadable,
    amount,
    purpose,
    ...counts,
    sharesProposed: row.sharesProposed,
    mismatch: donorCounts({ amount, purpose, ...counts }, prices).mismatch,
    approvalStatus: row.approvalStatus as DonorView['approvalStatus'],
    approvedByName: row.approvedByName,
    comment: row.comment,
    placed: row.placedAt !== null,
    cancelled:
      row.cancelledAt && row.cancelReason
        ? { at: row.cancelledAt.toISOString(), reason: row.cancelReason }
        : null,
    animals: row.animalSharesDonor.map((s) => ({
      id: s.animal.id,
      type: s.animal.type as 'cow' | 'goat',
      number: s.animal.number,
      shares: s.shares,
    })),
    messages: row.donorMessagesDonor.map((m) => ({
      id: m.id,
      animalId: m.animalId,
      kind: m.kind,
      channel: m.channel,
      status: m.status as DonorMessageStatus,
      sentAt: m.sentAt?.toISOString() ?? null,
    })),
    photoNote:
      row.photoNote && row.photoNoteAt && row.photoNoteByRef
        ? {
            text: row.photoNote,
            by: { id: row.photoNoteByRef.id, name: row.photoNoteByRef.displayName },
            at: row.photoNoteAt.toISOString(),
          }
        : null,
    photoState: photoStateOf(row),
    version: etagOf(row.updatedAt),
  };
}

/** The donor list's filters, as the list and its export read them. */
export type DonorListFilters = Omit<DonorsQuery, 'page' | 'limit'>;

/** The donors of a session the list's search and filters select. */
export function donorListWhere(projectId: string, query: DonorListFilters): Prisma.DonorWhereInput {
  const filter: Prisma.DonorWhereInput[] = [];
  const search = searchWhere(query.q, ['name', 'mobile', 'email', 'transactionId']) as
    { OR: Prisma.DonorWhereInput[] } | undefined;
  // a mobile typed in another form (+880…, with dashes, in Bengali digits) finds its stored form
  const mobile = readMobile(query.q);
  if (search && mobile.value && !mobile.unreadable) search.OR.push({ mobile: mobile.value });
  if (search) filter.push(search);
  if (query.source) filter.push({ source: query.source });
  if (query.approval) filter.push({ approvalStatus: query.approval });
  if (query.placed) filter.push({ placedAt: query.placed === 'yes' ? { not: null } : null });
  if (query.cancelled)
    filter.push({ cancelledAt: query.cancelled === 'yes' ? { not: null } : null });
  if (query.message) filter.push({ donorMessagesDonor: { some: { status: query.message } } });
  return { AND: [{ projectId }, ...filter] };
}

/**
 * The donor list's filters with the one that needs a read first: the donors the close still waits
 * for, or the others.
 */
export async function donorFilterWhere(
  tx: Tx,
  projectId: string,
  query: DonorListFilters,
): Promise<Prisma.DonorWhereInput> {
  const where = donorListWhere(projectId, query);
  if (!query.photoPending) return where;
  const ids = (await donorsWithoutPhotos(tx, projectId)).map((d) => d.id);
  return { AND: [where, { id: query.photoPending === 'yes' ? { in: ids } : { notIn: ids } }] };
}

/**
 * The donors of a Qurbani session apart from the import: the list with both sources, a donor the
 * office enters by hand, a donor's counts changed before their shares are placed, and a donor
 * cancelled with a reason until any of their animals' donors are told. A donor is never deleted.
 */
export class DonorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly idempotency: IdempotencyService,
    private readonly clock: Clock,
  ) {}

  /** The donors of a session, newest first, by the search and the filters. */
  async list(viewer: ProjectViewer, projectId: string, query: DonorsQuery) {
    return boundedRead(this.prisma, async (tx) => {
      const { prices } = await donorSession(tx, this.access, viewer, projectId, 'read');
      const where = await donorFilterWhere(tx, projectId, query);
      const total = await tx.donor.count({ where });
      const rows = await tx.donor.findMany({
        where,
        select: DONOR_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
      return { rows: rows.map((r) => viewOf(r, prices)), total };
    });
  }

  /**
   * A donor entered on the system's own form; the official who writes it approves it at once. It
   * runs once per Idempotency-Key, so a double press never writes the donor twice.
   */
  async create(
    viewer: ProjectViewer,
    projectId: string,
    key: string | undefined,
    body: DonorCreate,
  ): Promise<{ replay: boolean; result: DonorView }> {
    const me = viewer.principal.userId;
    try {
      const outcome = await this.idempotency.runWithKey<DonorView & Prisma.JsonObject>(
        key,
        { userId: me, deviceSessionId: viewer.principal.sessionId },
        1,
        async (tx) => [
          (await this.write(tx, viewer, projectId, body)) as DonorView & Prisma.JsonObject,
        ],
        { requestHash: JSON.stringify([projectId, body]) },
      );
      return { replay: outcome.replay, result: outcome.results[0]! };
    } catch (error) {
      if (isUniqueViolationOf(error, 'donors_project_id_transaction_id_key'))
        throw new ApiError('qurbani.transaction_taken', 409);
      throw error;
    }
  }

  /** The hand entry itself, inside the key's transaction. */
  private async write(
    tx: Tx,
    viewer: ProjectViewer,
    projectId: string,
    body: DonorCreate,
  ): Promise<DonorView> {
    const me = viewer.principal.userId;
    await donorSession(tx, this.access, viewer, projectId, 'write');
    const writer = await tx.user.findUniqueOrThrow({
      where: { id: me },
      select: { displayName: true },
    });
    const mobile = readMobile(body.mobile);
    const email = readEmail(body.email);
    const id = uuidv7();
    await tx.donor.create({
      data: {
        id,
        projectId,
        source: 'manual',
        transactionId: body.transactionId ?? null,
        name: normalizeText(body.name),
        mobile: mobile.value,
        mobileUnreadable: mobile.unreadable,
        email: email.value,
        emailUnreadable: email.unreadable,
        amount: body.amount,
        purpose: body.purpose ?? null,
        cowShares: body.cowShares,
        goatCount: body.goats,
        approvalStatus: 'approved',
        approvedBy: me,
        approvedByName: writer.displayName,
        comment: body.comment ?? null,
        createdBy: me,
        updatedBy: me,
      },
    });
    await this.audit.record(tx, {
      action: 'donor.created',
      entityType: DONOR_ENTITY,
      entityId: id,
      new: { projectId, source: 'manual', cowShares: body.cowShares, goats: body.goats },
    });
    return this.read(tx, id);
  }

  /** A donor's counts changed by the office while their shares are not yet in any animal. */
  async changeShares(
    viewer: ProjectViewer,
    donorId: string,
    ifMatch: string | undefined,
    body: DonorShares,
  ): Promise<DonorView> {
    return this.prisma.$transaction(async (tx) => {
      const donor = await this.held(tx, viewer, donorId);
      if (donor.cancelledAt) throw new ApiError('qurbani.donor_cancelled', 409);
      if (donor.placedAt) throw new ApiError('qurbani.donor_placed', 409);
      assertIfMatch(ifMatch, donor.updatedAt);
      await tx.donor.update({
        where: { id: donorId },
        data: {
          cowShares: body.cowShares,
          goatCount: body.goats,
          sharesProposed: false,
          updatedBy: viewer.principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'donor.shares_changed',
        entityType: DONOR_ENTITY,
        entityId: donorId,
        old: { cowShares: donor.cowShares, goats: donor.goatCount },
        new: { cowShares: body.cowShares, goats: body.goats },
      });
      return this.read(tx, donorId);
    });
  }

  /**
   * An official's comment on why the photos of a donor's animals could not reach them, written or
   * changed under the donor's version; the close of the session counts the donor once it is there.
   * Taken while the session is open or closing, never once it is closed.
   */
  async writePhotoNote(
    viewer: ProjectViewer,
    donorId: string,
    ifMatch: string | undefined,
    body: DonorPhotoNote,
  ): Promise<DonorView> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM donors WHERE id = ${donorId}::uuid FOR UPDATE`;
      const donor = await tx.donor.findUnique({
        where: { id: donorId },
        select: { projectId: true, cancelledAt: true, photoNote: true, updatedAt: true },
      });
      if (!donor) {
        this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('permission.not_found', 404);
      }
      const session = await donorSession(tx, this.access, viewer, donor.projectId, 'read');
      if (session.status === 'closed') throw new ApiError('project.read_only', 409);
      if (donor.cancelledAt) throw new ApiError('qurbani.donor_cancelled', 409);
      assertIfMatch(ifMatch, donor.updatedAt);
      const me = viewer.principal.userId;
      await tx.donor.update({
        where: { id: donorId },
        data: {
          photoNote: body.text,
          photoNoteBy: me,
          photoNoteAt: this.clock.now(),
          updatedBy: me,
        },
      });
      await this.audit.record(tx, {
        action: 'donor.photo_note_written',
        entityType: DONOR_ENTITY,
        entityId: donorId,
        old: { photoNote: donor.photoNote },
        new: { photoNote: body.text },
      });
      return this.read(tx, donorId);
    });
  }

  /**
   * A donor cancelled with a reason: their shares leave every animal (each animal's share sum and
   * state are counted again by the database), and the donor stays, marked cancelled. Refused once
   * the donors of any of their animals have been told.
   */
  async cancel(viewer: ProjectViewer, donorId: string, reason: string): Promise<DonorView> {
    return this.prisma.$transaction(async (tx) => {
      const donor = await this.held(tx, viewer, donorId);
      if (donor.cancelledAt) throw new ApiError('qurbani.donor_cancelled', 409);
      const told = await tx.animalShare.count({
        where: { donorId, animal: { flowState: { in: [...TOLD_STATES] } } },
      });
      const messages = await tx.donorMessage.count({
        where: { donorId, kind: 'pre_notification' },
      });
      if (told > 0 || messages > 0) throw new ApiError('qurbani.donor_notified', 409);
      const freed = await tx.animalShare.findMany({
        where: { donorId },
        select: { animalId: true, shares: true },
      });
      await tx.animalShare.deleteMany({ where: { donorId } });
      await tx.donor.update({
        where: { id: donorId },
        data: {
          placedAt: null,
          cancelledAt: this.clock.now(),
          cancelledBy: viewer.principal.userId,
          cancelReason: reason,
          updatedBy: viewer.principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'donor.cancelled',
        entityType: DONOR_ENTITY,
        entityId: donorId,
        old: { placed: donor.placedAt !== null, shares: freed },
        new: { cancelled: true },
        reason,
      });
      return this.read(tx, donorId);
    });
  }

  /** A donor of a session the caller reaches that takes donors, locked for the change. */
  private async held(tx: Tx, viewer: ProjectViewer, donorId: string) {
    await tx.$queryRaw`SELECT id FROM donors WHERE id = ${donorId}::uuid FOR UPDATE`;
    const donor = await tx.donor.findUnique({
      where: { id: donorId },
      select: {
        projectId: true,
        cowShares: true,
        goatCount: true,
        placedAt: true,
        cancelledAt: true,
        updatedAt: true,
      },
    });
    if (!donor) {
      this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
      throw new ApiError('permission.not_found', 404);
    }
    await donorSession(tx, this.access, viewer, donor.projectId, 'write');
    return donor;
  }

  private async read(tx: Tx, donorId: string): Promise<DonorView> {
    const row = await tx.donor.findUniqueOrThrow({ where: { id: donorId }, select: DONOR_SELECT });
    return viewOf(row, await sessionPrices(tx, row.projectId));
  }
}
