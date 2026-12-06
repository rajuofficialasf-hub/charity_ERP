import type { ClaimDecisionBody, ClaimPayment } from '@css/shared/expenses';
import { api } from '../../api/client';
import type { OfficeClaim, OfficeClaimDetail, Payment } from '../../api/schemas';

export type { OfficeClaimDetail, Payment };

export const officeClaimKey = (claimId: string) => ['admin', 'expense-claims', claimId] as const;

/** One sent claim the caller reaches, with the claimant's details and its payment once recorded. */
export const officeClaim = (claimId: string) =>
  api<OfficeClaimDetail>(`/expense-claims/${claimId}`);

/** A decision on the claim as it was read: its version goes back as If-Match. */
export const decideClaim = (claim: Pick<OfficeClaim, 'id' | 'version'>, body: ClaimDecisionBody) =>
  api<OfficeClaim>(`/expense-claims/${claim.id}/decision`, {
    method: 'POST',
    body,
    headers: { 'If-Match': claim.version },
  });

/** The payment of a verified claim, under the one key its dialog keeps while open. */
export const payClaim = (claimId: string, key: string, body: ClaimPayment) =>
  api<Payment>(`/expense-claims/${claimId}/payment`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });

/** The admin's list of payment methods (bKash, Nagad, Rocket, bank, cash). */
export const PAYMENT_METHOD_LIST = 'payment_method';
