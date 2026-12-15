import { z } from 'zod';
import { fromPaisa, isAmount, toPaisa } from '../projects/budget.js';

/**
 * The placard of a purchase (contract `PlacardRecord`): the photo of the beneficiary with the
 * materials follows as an upload to the purchase it writes. An optional note of at most 500
 * characters, an empty one kept as none; the client id makes a resent placard the same one.
 */
export const placardRecordSchema = z
  .strictObject({
    clientUuid: z.uuid(),
    comment: z.string().trim().max(500).optional(),
  })
  .transform(({ clientUuid, comment }) => (comment ? { clientUuid, comment } : { clientUuid }));
export type PlacardRecord = z.input<typeof placardRecordSchema>;

/**
 * The payload of a placard sent from the phone's outbox (the record's client id is the placard's):
 * the note alone, its photo following through the photo queue.
 */
export const evidencePlacardPayloadSchema = z.strictObject({
  comment: z.string().trim().max(500).optional(),
});
export type EvidencePlacardPayload = z.infer<typeof evidencePlacardPayloadSchema>;

/**
 * The payload of a voucher of the purchase sent from the phone's outbox: its amount in taka with
 * at most two decimals, the voucher's photo following through the photo queue.
 */
export const evidenceVoucherPayloadSchema = z.strictObject({
  amount: z
    .string()
    .trim()
    .refine((a) => isAmount(a) && toPaisa(a) > 0n, 'validation.failed'),
});
export type EvidenceVoucherPayload = z.infer<typeof evidenceVoucherPayloadSchema>;

/**
 * A placard or a voucher sent back to who sent it (contract `EvidenceReturn`): why, in words the
 * person reads.
 */
export const evidenceReturnSchema = z.strictObject({
  reason: z.string().trim().min(1).max(2000),
});
export type EvidenceReturn = z.infer<typeof evidenceReturnSchema>;

/** The stages of a self-reliance application whose purchase evidence is read: paid, until complete. */
export const EVIDENCE_STAGES = ['payment', 'purchase', 'verified'] as const;
export type EvidenceStage = (typeof EVIDENCE_STAGES)[number];
export const isEvidenceStage = (stage: string | null | undefined): stage is EvidenceStage =>
  (EVIDENCE_STAGES as readonly string[]).includes(stage ?? '');

/** How the vouchers' total stands to the support paid. */
export const EVIDENCE_DIFFERENCES = ['less', 'equal', 'more'] as const;
export type EvidenceDifferenceKind = (typeof EVIDENCE_DIFFERENCES)[number];

export interface EvidenceDifference {
  kind: EvidenceDifferenceKind;
  /** How far apart the two are, never negative. */
  amount: string;
  /** What the account books as spent: the support paid, whatever the vouchers come to. */
  actualExpense: string;
}

/**
 * The difference between the vouchers of a purchase and the support paid for it. It is shown,
 * never booked: a family that spent less keeps the rest as their own spending, nothing is
 * returned, and a family that spent more added their own money; either way the account books the
 * support paid as spent.
 */
export function evidenceDifference(vouchersTotal: string, paid: string): EvidenceDifference {
  const spent = toPaisa(vouchersTotal);
  const support = toPaisa(paid);
  const kind = spent < support ? 'less' : spent > support ? 'more' : 'equal';
  return {
    kind,
    amount: fromPaisa(spent < support ? support - spent : spent - support),
    actualExpense: fromPaisa(support),
  };
}
