import type { AuditWriter } from '../audit/audit-writer.js';
import type { Tx } from '../core/prisma.service.js';

/** A new status of a person's profile, with whoever decided it and why. */
export interface ProfileStatusChange {
  beneficiaryId: string;
  status: string;
  reason: string;
  actorUserId: string;
  /** The application whose distribution report brought it, when one did. */
  reportedOn?: string;
}

/**
 * Writes the status of a person's profile with its audit entry, also when the profile holds that
 * status already: the entry says whose word the status stands on now, and a distribution report
 * is set back only while the latest word is its own.
 */
export async function changeProfileStatus(
  tx: Tx,
  audit: AuditWriter,
  { beneficiaryId, status, reason, actorUserId, reportedOn }: ProfileStatusChange,
): Promise<void> {
  const before = await tx.beneficiary.findUniqueOrThrow({
    where: { id: beneficiaryId },
    select: { status: true },
  });
  await tx.beneficiary.update({
    where: { id: beneficiaryId },
    data: { status, updatedBy: actorUserId },
  });
  await audit.record(tx, {
    action: 'beneficiary.status_changed',
    entityType: 'beneficiary',
    entityId: beneficiaryId,
    old: { status: before.status },
    new: { status, ...(reportedOn ? { applicationId: reportedOn } : {}) },
    reason,
    actorUserId,
  });
}
