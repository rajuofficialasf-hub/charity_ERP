import { z } from 'zod';
import { isAmount, toPaisa } from '../projects/budget.js';
import { money } from '../projects/requests.js';
/** A calendar date written YYYY-MM-DD that exists. */
const isoDateSchema = z.iso.date({ message: 'validation.date_format' });

// The payments a project's officials record (the accounts team pays; the ERP only keeps the
// record), the reconciliation of an advance, and the vouchers of a project. Messages are keys of
// the errors catalogue.

/**
 * What a payment records: a volunteer's claim paid, a beneficiary's support, an advance, or money
 * of an advance that came back.
 */
export const PAYMENT_TYPES = [
  'volunteer_reimbursement',
  'beneficiary_support',
  'advance',
  'advance_return',
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];
/** The record of money of an advance that came back; it moves no bucket of the ledger. */
export const ADVANCE_RETURN = 'advance_return' satisfies PaymentType;

/**
 * The workflow whose work is paid ahead: the money goes to the application's volunteer as
 * advances, and the vouchers settle it when the work ends.
 */
export const ADVANCE_VOUCHER_WORKFLOW = 'advance_voucher';
/** The states in which such an application takes an advance: approved, and until it is settled. */
export const ADVANCED_WHILE: readonly string[] = ['approved', 'implementation'];

/** The payment method that has no transaction id. */
export const CASH = 'cash';

/** The kinds of a voucher. */
export const VOUCHER_KINDS = [
  'purchase',
  'advance_settlement',
  'qurbani',
  'construction',
  'other',
] as const;
export type VoucherKind = (typeof VOUCHER_KINDS)[number];

/**
 * A transaction id in the one form it is stored and compared in: without spaces, in capitals, so
 * "tx 123" and "TX123" are the same id.
 */
export function normaliseTransactionId(id: string): string {
  return id.replace(/\s/g, '').toUpperCase();
}

/** An amount above zero; one refused by its form is not compared, so nothing throws on it. */
const positive = money.refine((a) => !isAmount(a) || toPaisa(a) > 0n, 'validation.amount_positive');
const methodCode = z.string().regex(/^[a-z0-9_]{1,64}$/);
const transactionId = z.string().trim().min(1).max(64);

const paymentFields = {
  paidOn: isoDateSchema,
  amount: positive,
  methodCode,
  /** Not asked for a cash payment; any other method needs it. */
  transactionId: transactionId.optional(),
};
const needsTransactionId = (p: { methodCode: string; transactionId?: string }) =>
  p.methodCode === CASH || p.transactionId !== undefined;
const transactionIdIssue = {
  message: 'validation.transaction_id_required',
  path: ['transactionId'],
};

/**
 * The payment of a verified claim: its amount is the claim's verified total. A copy of the
 * confirmation is uploaded onto the payment once it is recorded.
 */
export const claimPaymentSchema = z
  .strictObject(paymentFields)
  .refine(needsTransactionId, transactionIdIssue);
export type ClaimPayment = z.infer<typeof claimPaymentSchema>;

/**
 * A beneficiary's support or an advance, paid on one application of the project, or money of its
 * advances that came back.
 */
export const projectPaymentSchema = z
  .strictObject({
    ...paymentFields,
    type: z.enum(['beneficiary_support', 'advance', ADVANCE_RETURN]),
    applicationId: z.uuid(),
  })
  .refine(needsTransactionId, transactionIdIssue);
export type ProjectPayment = z.infer<typeof projectPaymentSchema>;

/** Why a record of returned money is cancelled. */
export const returnCancelSchema = z.strictObject({ reason: z.string().trim().min(1).max(2000) });
export type ReturnCancel = z.infer<typeof returnCancelSchema>;

/** The actual expense of an advance, at most the advance; the rest comes back as Returned. */
export const reconcileSchema = z.strictObject({ actualExpense: money });
export type Reconcile = z.infer<typeof reconcileSchema>;

/** What an advance leaves to return: the advance less its actual expense, in paisa. */
export function advanceReturned(advance: string, actualExpense: string): bigint {
  return toPaisa(advance) - toPaisa(actualExpense);
}

/** A voucher of one application of the project. */
export const voucherSubmitSchema = z.strictObject({
  applicationId: z.uuid(),
  kind: z.enum(VOUCHER_KINDS),
  amount: money,
  /** Makes a voucher sent again from the phone the same voucher. */
  clientUuid: z.uuid().optional(),
});
export type VoucherSubmit = z.infer<typeof voucherSubmitSchema>;
