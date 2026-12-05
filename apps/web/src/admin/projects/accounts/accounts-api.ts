import { api } from '../../../api/client';
import type {
  LedgerPage,
  LedgerRow,
  OfficeClaim,
  OfficeClaimPage,
  ProjectAccount,
} from '../../../api/schemas';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { LedgerRow, OfficeClaim, ProjectAccount };

export const accountKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'account'] as const;
export const claimsKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'claims'] as const;
export const ledgerKey = (projectId: string) =>
  [...PROJECTS_KEY, 'accounts', projectId, 'ledger'] as const;

/** The project's account from its budget ledger: the budget, the two kinds of cost, the buckets. */
export const projectAccount = (projectId: string) =>
  api<ProjectAccount>(`/projects/${projectId}/account`);

/** The claims sent by the volunteers of the caller's areas, newest first, page by page. */
export const projectClaims = (projectId: string, cursor: string | null) =>
  api<OfficeClaimPage>(
    `/projects/${projectId}/expense-claims${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );

/** The project's ledger rows, newest first, page by page. */
export const projectLedger = (projectId: string, cursor: string | null) =>
  api<LedgerPage>(
    `/projects/${projectId}/ledger${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );
