import { EVIDENCE_DIFFERENCES } from '@css/shared';
import { z } from 'zod';
import { dateTime } from './common';

const person = z.object({ id: z.uuid(), name: z.string() });

/** Who decided on a placard or a voucher, and when. */
const decision = z.object({ by: person, at: dateTime });
const returned = decision.extend({ reason: z.string() });
const placard = z.object({
  activityId: z.uuid(),
  by: person,
  at: dateTime,
  comment: z.string().nullable(),
  /** The placard's photos, oldest first. */
  photos: z.array(z.uuid()),
});

/**
 * The evidence of an application (contract `ApplicationEvidence`): the purchase evidence of a
 * self-reliance family, or the vouchers and the settlement of a tube well.
 */
export const applicationEvidenceSchema = z.object({
  applicationId: z.uuid(),
  stage: z.string().nullable(),
  /** The support paid, once it is. */
  paid: z.object({ amount: z.string(), paidOn: z.string() }).nullable(),
  /** The placard that stands: the last one sent that was not sent back. */
  placard: placard
    .extend({ verified: decision.nullable(), mayVerify: z.boolean(), mayReturn: z.boolean() })
    .nullable(),
  /** The placards sent back, with the reason. */
  returnedPlacards: z.array(placard.extend({ returned })),
  vouchers: z.array(
    z.object({
      id: z.uuid(),
      kind: z.string(),
      amount: z.string(),
      status: z.enum(['submitted', 'verified', 'rejected']),
      submittedBy: z.string(),
      createdAt: dateTime,
      photos: z.array(z.uuid()),
      verified: decision.nullable(),
      returned: returned.nullable(),
      mayVerify: z.boolean(),
      mayReturn: z.boolean(),
    }),
  ),
  /** Without the vouchers sent back. */
  vouchersTotal: z.string(),
  /** How the vouchers stand to the support paid, shown and never booked; none before the payment. */
  difference: z
    .object({
      kind: z.enum(EVIDENCE_DIFFERENCES),
      amount: z.string(),
      actualExpense: z.string(),
    })
    .nullable(),
  /** Every photo the evidence announced is on the server. */
  photosComplete: z.boolean(),
  /** What was sent back and not sent again yet. */
  toResend: z.object({ placard: z.boolean(), vouchers: z.number().int() }),
  completed: decision.nullable(),
  locked: z.boolean(),
  /** The caller may send a placard or a voucher now. */
  maySubmit: z.boolean(),
  /** Everything that counts is verified and the caller may complete the evidence. */
  mayComplete: z.boolean(),
  /**
   * Where the work is paid ahead (a tube well): how its advances stand to its verified vouchers,
   * `settled` once the work ended and the figures are booked; null elsewhere.
   */
  settlement: z
    .object({
      advances: z.string(),
      verified: z.string(),
      actualExpense: z.string(),
      returned: z.string(),
      short: z.string(),
      settled: z.boolean(),
    })
    .nullable()
    .optional(),
  /** The caller may close the stopped work, paid ahead, as not installed now. */
  mayCloseNotInstalled: z.boolean().optional(),
});
export type ApplicationEvidence = z.infer<typeof applicationEvidenceSchema>;
