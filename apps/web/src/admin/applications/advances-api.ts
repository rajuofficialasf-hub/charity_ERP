import type { ClaimPayment } from '@css/shared/expenses';
import { api } from '../../api/client';
import type { Payment } from '../../api/schemas';

/** An advance of work paid ahead, or money of its advances that came back, under one key. */
export const recordAdvancePayment = (
  projectId: string,
  applicationId: string,
  type: 'advance' | 'advance_return',
  key: string,
  body: ClaimPayment,
) =>
  api<Payment>(`/projects/${projectId}/payments`, {
    method: 'POST',
    body: { ...body, type, applicationId },
    headers: { 'Idempotency-Key': key },
  });

/** Cancels a wrong record of returned money, which stays listed and no longer counts. */
export const cancelReturn = (paymentId: string, reason: string) =>
  api<Payment>(`/payments/${paymentId}/cancel`, { method: 'POST', body: { reason } });
