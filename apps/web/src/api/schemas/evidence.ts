import { EVIDENCE_DIFFERENCES } from '@css/shared';
import { z } from 'zod';
import { dateTime } from './common';

const person = z.object({ id: z.uuid(), name: z.string() });

/** The purchase evidence of a self-reliance application (contract `ApplicationEvidence`). */
export const applicationEvidenceSchema = z.object({
  applicationId: z.uuid(),
  stage: z.string().nullable(),
  /** The support paid, once it is. */
  paid: z.object({ amount: z.string(), paidOn: z.string() }).nullable(),
  placard: z
    .object({
      activityId: z.uuid(),
      by: person,
      at: dateTime,
      comment: z.string().nullable(),
      /** The placard's photos, oldest first. */
      photos: z.array(z.uuid()),
    })
    .nullable(),
  vouchers: z.array(
    z.object({
      id: z.uuid(),
      kind: z.string(),
      amount: z.string(),
      status: z.string(),
      submittedBy: z.string(),
      createdAt: dateTime,
      photos: z.array(z.uuid()),
    }),
  ),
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
  verified: z.object({ by: person, at: dateTime }).nullable(),
  locked: z.boolean(),
  /** The caller may send a placard or a voucher now. */
  maySubmit: z.boolean(),
  /** The caller may verify the evidence now. */
  mayVerify: z.boolean(),
});
export type ApplicationEvidence = z.infer<typeof applicationEvidenceSchema>;
