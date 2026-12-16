import { NO_RECEIVER_RELATIONS, SUCCESSION_OUTCOMES } from '@css/shared/construction';
import { REPORTED_STATUSES } from '@css/shared/distribution';
import { z } from 'zod';
import type { Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export const RELATIONSHIP_LIST = 'relationship';

const label = z.object({ bn: z.string(), en: z.string() });

/** Whoever receives a house in its owner's place (contract `HouseReceiver`). */
export const houseReceiverSchema = z.object({ name: z.string(), relationship: label.nullable() });
export type HouseReceiver = z.infer<typeof houseReceiverSchema>;

/** One decision on a house whose owner died or moved away (contract `HouseSuccession`). */
export const houseSuccessionSchema = z.object({
  id: z.uuid(),
  status: z.enum(REPORTED_STATUSES),
  outcome: z.enum(SUCCESSION_OUTCOMES),
  /** Who receives the house; null for one not built. */
  receiver: houseReceiverSchema.nullable(),
  at: z.iso.datetime({ offset: true }),
  /** Who decided and why, for the office only. */
  by: z.object({ userId: z.uuid(), name: z.string() }).nullable(),
  reason: z.string().nullable(),
});
export type HouseSuccession = z.infer<typeof houseSuccessionSchema>;

/** A member of the owner's family the decider may choose (contract `HouseFamilyMember`). */
export const houseFamilyMemberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  relationship: label.nullable(),
});

const RELATION = { select: { labelBn: true, labelEn: true } } as const;
const labelOf = (r: { labelBn: string; labelEn: string } | null) =>
  r && { bn: r.labelBn, en: r.labelEn };

/** The decisions of a house, the newest first: that one stands. */
export async function successionsOf(
  db: Tx,
  applicationId: string,
  office: boolean,
): Promise<HouseSuccession[]> {
  const rows = await db.constructionSuccession.findMany({
    where: { applicationId },
    orderBy: { id: 'desc' },
    select: {
      id: true,
      status: true,
      outcome: true,
      receiverName: true,
      relationship: RELATION,
      decidedAt: true,
      decidedByRef: { select: { id: true, displayName: true } },
      reason: true,
    },
  });
  return rows.map((r) => ({
    id: r.id,
    status: z.enum(REPORTED_STATUSES).parse(r.status),
    outcome: z.enum(SUCCESSION_OUTCOMES).parse(r.outcome),
    receiver: r.receiverName
      ? { name: r.receiverName, relationship: labelOf(r.relationship) }
      : null,
    at: r.decidedAt.toISOString(),
    by: office ? { userId: r.decidedByRef.id, name: r.decidedByRef.displayName } : null,
    reason: office ? r.reason : null,
  }));
}

/** Whoever receives the house now in its owner's place; null while that is the owner. */
export async function receiverOf(db: Tx, applicationId: string): Promise<HouseReceiver | null> {
  return (await successionsOf(db, applicationId, false))[0]?.receiver ?? null;
}

/** The members of the profile's family list who may receive the house: never its owner. */
export const familyWhere = (beneficiaryId: string): Prisma.BeneficiaryFamilyMemberWhereInput => ({
  beneficiaryId,
  active: true,
  OR: [{ relationshipCode: null }, { relationshipCode: { notIn: [...NO_RECEIVER_RELATIONS] } }],
});

/** Those members, by name. */
export async function familyOf(db: Tx, beneficiaryId: string | null) {
  if (!beneficiaryId) return [];
  const members = await db.beneficiaryFamilyMember.findMany({
    where: familyWhere(beneficiaryId),
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, relationship: RELATION },
  });
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    relationship: labelOf(m.relationship),
  }));
}
