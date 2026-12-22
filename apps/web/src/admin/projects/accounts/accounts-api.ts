import { api } from '../../../api/client';
import type { ClaimPayment } from '@css/shared/expenses';
import type {
  Claim,
  ClaimPage,
  LedgerPage,
  LedgerRow,
  Payment,
  ProjectAccount,
  PaidAheadPage,
  PaidAheadRow,
  SupportDue,
  SupportDuePage,
} from '../../../api/schemas';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { Claim, LedgerRow, PaidAheadRow, ProjectAccount, SupportDue };

export const accountKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'account'] as const;
export const claimsKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'claims'] as const;
export const ledgerKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'ledger'] as const;
export const supportDueKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'support-due'] as const;
export const paidAheadKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'paid-ahead'] as const;

/** The money paid ahead per application inside the caller's reach, newest first, page by page. */
export const paidAheadRows = (projectId: string, cursor: string | null) =>
  api<PaidAheadPage>(
    `/projects/${projectId}/account/applications${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );

/** The project's account from its budget ledger: the budget, the two kinds of cost, the buckets. */
export const projectAccount = (projectId: string) =>
  api<ProjectAccount>(`/projects/${projectId}/account`);

/** The claims sent by the volunteers of the caller's areas, newest first, page by page. */
export const projectClaims = (projectId: string, cursor: string | null) =>
  api<ClaimPage>(
    `/projects/${projectId}/expense-claims${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );

/** The project's ledger rows, newest first, page by page. */
export const projectLedger = (projectId: string, cursor: string | null) =>
  api<LedgerPage>(
    `/projects/${projectId}/ledger${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );

/** The families whose beneficiary passed the final exam and whose support waits, oldest first. */
export const supportDue = (projectId: string, cursor: string | null) =>
  api<SupportDuePage>(
    `/projects/${projectId}/support-due${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );

/** The support of one family, under the one key its dialog keeps while open. */
export const paySupport = (
  projectId: string,
  applicationId: string,
  key: string,
  body: ClaimPayment,
) =>
  api<Payment>(`/projects/${projectId}/payments`, {
    method: 'POST',
    body: { ...body, type: 'beneficiary_support', applicationId },
    headers: { 'Idempotency-Key': key },
  });
