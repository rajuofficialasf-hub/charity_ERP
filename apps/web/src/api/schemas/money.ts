import { CLAIM_STATES, PAYMENT_TYPES } from '@css/shared/expenses';
import { FUND_SOURCES, LEDGER_BUCKETS, LEDGER_REFERENCES, money } from '@css/shared/projects';
import { z } from 'zod';
import { dateTime, pageOf } from './common';

/** An amount that may be negative: a reversal, or more spent than allocated. */
// eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions without nesting: linear
const signedMoney = z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/);

const buckets = z.object(
  Object.fromEntries(LEDGER_BUCKETS.map((bucket) => [bucket, signedMoney])) as Record<
    (typeof LEDGER_BUCKETS)[number],
    typeof signedMoney
  >,
);

/** A project's account from its budget ledger (`GET /projects/{id}/account`). */
export const projectAccountSchema = z.object({
  projectId: z.uuid(),
  planned: money.nullable(),
  used: signedMoney,
  remaining: signedMoney,
  beneficiaryCost: z.object({
    costPerBeneficiary: money.nullable(),
    targetBeneficiaries: z.number().int().nullable(),
    approved: signedMoney,
    spent: signedMoney,
  }),
  operationalExpenses: z.object({
    claimed: signedMoney,
    verified: money,
    paid: signedMoney,
  }),
  buckets,
  fund: z
    .object({
      id: z.uuid(),
      source: z.enum(FUND_SOURCES),
      label: z.string().nullable(),
      amount: money,
    })
    .nullable(),
});
export type ProjectAccount = z.infer<typeof projectAccountSchema>;
export type LedgerBucket = (typeof LEDGER_BUCKETS)[number];

/** One row of a project's budget ledger (`GET /projects/{id}/ledger`). */
export const ledgerRowSchema = z.object({
  id: z.uuid(),
  applicationId: z.uuid().nullable(),
  bucket: z.enum(LEDGER_BUCKETS),
  amount: signedMoney,
  referenceType: z.enum(LEDGER_REFERENCES),
  referenceId: z.uuid(),
  reversesId: z.uuid().nullable(),
  note: z.string().nullable(),
  createdAt: dateTime,
  createdByName: z.string().nullable(),
});
export type LedgerRow = z.infer<typeof ledgerRowSchema>;
export const ledgerPageSchema = pageOf(ledgerRowSchema);
export type LedgerPage = z.infer<typeof ledgerPageSchema>;

/** An expense claim with its items and the office's decision (`GET /me/expense-claims/{id}`). */
export const claimSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  volunteerId: z.uuid(),
  volunteerName: z.string(),
  status: z.enum(CLAIM_STATES),
  total: money,
  verifiedTotal: money.nullable(),
  items: z.array(
    z.object({
      id: z.uuid(),
      categoryCode: z.string(),
      amount: money,
      description: z.string().nullable(),
      voucherFileId: z.uuid().nullable(),
      verifiedAmount: money.nullable(),
      verifiedReason: z.string().nullable(),
    }),
  ),
  submittedAt: dateTime.nullable(),
  returnedReason: z.string().nullable(),
  rejectedReason: z.string().nullable(),
  decidedAt: dateTime.nullable(),
  decidedByName: z.string().nullable(),
  createdAt: dateTime,
  version: z.string(),
});
export type Claim = z.infer<typeof claimSchema>;

/** A sent expense claim as the office reads it (`GET /projects/{id}/expense-claims`). */
export const officeClaimSchema = claimSchema.extend({
  claimant: z.object({
    mobile: z.string().nullable(),
    bank: z
      .object({
        bankName: z.string().nullable(),
        accountName: z.string().nullable(),
        accountNumber: z.string().nullable(),
        branchName: z.string().nullable(),
        routingNumber: z.string().nullable(),
      })
      .nullable()
      .optional(),
  }),
});
export type OfficeClaim = z.infer<typeof officeClaimSchema>;
export const officeClaimPageSchema = pageOf(officeClaimSchema);
export type OfficeClaimPage = z.infer<typeof officeClaimPageSchema>;

/** A recorded payment (`POST /expense-claims/{id}/payment`). */
export const paymentSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  applicationId: z.uuid().nullable(),
  expenseClaimId: z.uuid().nullable(),
  type: z.enum(PAYMENT_TYPES),
  paidOn: z.iso.date(),
  amount: money,
  methodCode: z.string(),
  transactionId: z.string().nullable(),
  recordedByName: z.string(),
  reconciledAt: dateTime.nullable(),
  createdAt: dateTime,
});
export type Payment = z.infer<typeof paymentSchema>;

/** One sent claim as the office reads it, with its payment once recorded (`GET /expense-claims/{id}`). */
export const officeClaimDetailSchema = officeClaimSchema.extend({
  payment: paymentSchema.nullable(),
});
export type OfficeClaimDetail = z.infer<typeof officeClaimDetailSchema>;
