import { CLAIM_STATES, PAYMENT_TYPES, VOUCHER_KINDS } from '@css/shared/expenses';
import {
  FUND_SOURCES,
  LEDGER_BUCKETS,
  LEDGER_REFERENCES,
  money,
  PROJECT_STATUSES,
  USED_BUCKETS,
} from '@css/shared/projects';
import { z } from 'zod';
import { bilingual, dateTime, pageOf } from './common';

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
  /** The bucket the workflow's template counts as used, so the screen names the figure rightly. */
  usedBucket: z.enum(USED_BUCKETS),
  used: signedMoney,
  remaining: signedMoney,
  exceededBy: money,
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
  /** The money of a session whose work is paid ahead (a tube well); null on every other one. */
  paidAhead: z
    .object({
      advances: money,
      vouchersSubmitted: money,
      vouchersVerified: money,
      actualExpense: money,
      returned: money,
      received: money,
      outstanding: money,
      applicationsOutstanding: z.number().int(),
    })
    .nullable()
    .optional(),
});
export type ProjectAccount = z.infer<typeof projectAccountSchema>;

/** The money paid ahead for one application (`GET /projects/{id}/account/applications`). */
export const paidAheadRowSchema = z.object({
  applicationId: z.uuid(),
  appNo: z.string().nullable(),
  status: z.string(),
  outcome: z.string().nullable(),
  advances: money,
  vouchersSubmitted: money,
  vouchersVerified: money,
  actualExpense: money,
  returned: money,
  received: money,
  outstanding: money,
});
export type PaidAheadRow = z.infer<typeof paidAheadRowSchema>;
export const paidAheadPageSchema = pageOf(paidAheadRowSchema);
export type PaidAheadPage = z.infer<typeof paidAheadPageSchema>;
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

/** A self-reliance family whose support is still to be paid (`GET /projects/{id}/support-due`). */
export const supportDueSchema = z.object({
  applicationId: z.uuid(),
  appNo: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  passedOn: z.iso.date(),
  amount: money.nullable(),
});
export type SupportDue = z.infer<typeof supportDueSchema>;
export const supportDuePageSchema = pageOf(supportDueSchema);
export type SupportDuePage = z.infer<typeof supportDuePageSchema>;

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
/** The sent claims of a project as the office lists them, without the claimant's details. */
export const claimPageSchema = pageOf(claimSchema);
export type ClaimPage = z.infer<typeof claimPageSchema>;

/** One sent expense claim as the office reads it, with the claimant's mobile and bank details. */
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
  /** Set on a cancelled record of returned money, which no longer counts. */
  cancelled: z.object({ at: dateTime, byName: z.string(), reason: z.string() }).nullable(),
  createdAt: dateTime,
});
export type Payment = z.infer<typeof paymentSchema>;

/** One payment as an application's record lists it. */
const recordPaymentSchema = z.object({
  id: z.uuid(),
  paidOn: z.iso.date(),
  amount: money,
  methodCode: z.string(),
  transactionId: z.string().nullable(),
});
/** The advances of an application whose work is paid ahead, and the money that came back. */
export const applicationAdvancesSchema = z.object({
  items: z.array(recordPaymentSchema),
  total: money,
  /** The project's planned cost of one application, for a reader of the project's money only. */
  plannedCost: money.nullable(),
  mayRecord: z.boolean(),
  returns: z.object({
    /** Each record in the order it was written, the cancelled ones included. */
    items: z.array(
      recordPaymentSchema.extend({
        /** Null for the volunteer, who reads no official's name here. */
        recordedByName: z.string().nullable(),
        cancelled: z
          .object({ at: dateTime, byName: z.string().nullable(), reason: z.string().nullable() })
          .nullable(),
      }),
    ),
    returned: money,
    received: money,
    outstanding: money,
    mayRecord: z.boolean(),
    mayCancel: z.boolean(),
  }),
});
export type ApplicationAdvances = z.infer<typeof applicationAdvancesSchema>;

/** One sent claim as the office reads it, with its payment once recorded (`GET /expense-claims/{id}`). */
export const officeClaimDetailSchema = officeClaimSchema.extend({
  payment: paymentSchema.nullable(),
});
export type OfficeClaimDetail = z.infer<typeof officeClaimDetailSchema>;

/** The project a finance row belongs to. */
const projectRef = z.object({ code: z.string(), year: z.number().int(), name: bilingual });

/** One project's budget on the Finance Team's page (`GET /finance/projects`). */
export const financeProjectSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  year: z.number().int(),
  name: bilingual,
  programName: bilingual,
  status: z.enum(PROJECT_STATUSES),
  fund: z.object({ source: z.enum(FUND_SOURCES), label: z.string().nullable() }).nullable(),
  planned: money.nullable(),
  allocated: signedMoney,
  approved: signedMoney,
  spent: signedMoney,
  used: signedMoney,
  remaining: signedMoney,
  expenseClaimed: signedMoney,
  expensePaid: signedMoney,
});
export type FinanceProject = z.infer<typeof financeProjectSchema>;
export const financeProjectPageSchema = pageOf(financeProjectSchema);

/**
 * The money of the projects of one fund (`GET /finance/fund-sources`): a kind of fund, or a named
 * donor with their name; the advance and the volunteers' expenses apart from the money used.
 */
export const fundTotalSchema = z.object({
  source: z.enum(FUND_SOURCES),
  label: z.string().nullable(),
  projects: z.number().int(),
  planned: signedMoney,
  allocated: signedMoney,
  used: signedMoney,
  remaining: signedMoney,
  advance: signedMoney,
  expenseClaimed: signedMoney,
  expensePaid: signedMoney,
});
export type FundTotal = z.infer<typeof fundTotalSchema>;

/** A sent claim with its project (`GET /finance/expense-claims`). */
export const financeClaimSchema = officeClaimSchema.extend({ project: projectRef });
export type FinanceClaim = z.infer<typeof financeClaimSchema>;
export const financeClaimPageSchema = pageOf(financeClaimSchema);

/** A payment with its project (`GET /finance/payments`). */
export const financePaymentSchema = paymentSchema.extend({ project: projectRef });
export type FinancePayment = z.infer<typeof financePaymentSchema>;
export const financePaymentPageSchema = pageOf(financePaymentSchema);

/** A voucher with its project (`GET /finance/vouchers`). */
export const financeVoucherSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  applicationId: z.uuid().nullable(),
  kind: z.enum(VOUCHER_KINDS),
  amount: money,
  status: z.enum(['submitted', 'verified', 'rejected']),
  submittedByName: z.string(),
  verifiedAt: dateTime.nullable(),
  createdAt: dateTime,
  project: projectRef,
});
export type FinanceVoucher = z.infer<typeof financeVoucherSchema>;
export const financeVoucherPageSchema = pageOf(financeVoucherSchema);
