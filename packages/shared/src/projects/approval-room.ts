import { z } from 'zod';

/** What an approval about to be made would pass: the project's target, its allocated budget. */
export const APPROVAL_WARNINGS = ['over_target', 'over_budget'] as const;
export type ApprovalWarning = (typeof APPROVAL_WARNINGS)[number];

/** The most approvals one question may ask about: a bulk approval of a whole list. */
export const APPROVAL_ROOM_MAX = 100_000;

/** The query of the room read: how many approvals are about to be made (1 when none is said). */
export const approvalRoomQuerySchema = z.object({
  count: z.coerce.number().int().min(1).max(APPROVAL_ROOM_MAX).default(1),
});
export type ApprovalRoomQuery = z.infer<typeof approvalRoomQuerySchema>;

/** A project's figures the room is read from; the money in paisa. */
export interface ApprovalRoomInput {
  /** The target beneficiaries, or null when the project sets none. */
  target: number | null;
  /** The applications approved so far. */
  approved: number;
  /** The allocated bucket of the ledger: 0 while nothing is allocated. */
  allocatedPaisa: bigint;
  /** The approved bucket of the ledger: every approval at its cost or its spent amount. */
  approvedPaisa: bigint;
  /** The cost per beneficiary, or null when the project sets none. */
  costPaisa: bigint | null;
}

export interface ApprovalRoom {
  target: number | null;
  approved: number;
  /** How many more approvals fit the target, never below 0; null without a target. */
  targetRoom: number | null;
  /** What the approvals about to be made would pass. A warning only: nothing is refused. */
  warnings: ApprovalWarning[];
}

/**
 * The room an approval has under the project's target and its allocated budget. The answer names
 * no money: an approver who may not read the budget learns only that it would be passed.
 */
export function approvalRoom(input: ApprovalRoomInput, count: number): ApprovalRoom {
  const { target, approved, allocatedPaisa, approvedPaisa, costPaisa } = input;
  const targetRoom = target === null ? null : Math.max(0, target - approved);
  const warnings: ApprovalWarning[] = [];
  if (targetRoom !== null && count > targetRoom) warnings.push('over_target');
  if (
    costPaisa !== null &&
    costPaisa > 0n &&
    allocatedPaisa > 0n &&
    approvedPaisa + BigInt(count) * costPaisa > allocatedPaisa
  )
    warnings.push('over_budget');
  return { target, approved, targetRoom, warnings };
}
