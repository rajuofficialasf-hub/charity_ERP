import {
  PROBLEM_REPORT_LIST_LIMIT,
  type ProblemReportCreateBody,
  type ProblemReportStatus,
  type ProblemReportStatusBody,
} from '@css/shared/problem-reports';
import { api } from '../../api/client';
import type { ProblemReport, ProblemReportPage, StoredFile } from '../../api/schemas';
import { listQuery } from '../../admin/list-query';

export type { ProblemReport, ProblemReportPage };

/** Every read of the reports lives under this key, so a send or a move refreshes them all. */
export const PROBLEM_REPORTS_KEY = ['problem-reports'];

/** The reports a page shows. */
export const PROBLEM_REPORT_PAGE_SIZE = PROBLEM_REPORT_LIST_LIMIT;

const paged = (page: number, status?: ProblemReportStatus) => ({
  status,
  page: String(page),
  limit: String(PROBLEM_REPORT_PAGE_SIZE),
});

/** POST /problem-reports: sends a report of the caller's own. */
export const sendReport = (body: ProblemReportCreateBody) =>
  api<ProblemReport>('/problem-reports', { method: 'POST', body });

/** PUT /problem-reports/{reportId}/photo: the one photo of a report just sent, a JPEG or PNG. */
export const sendReportPhoto = async (reportId: string, photo: Blob) =>
  api<StoredFile>(`/problem-reports/${reportId}/photo`, {
    method: 'PUT',
    rawBody: await photo.arrayBuffer(),
    headers: { 'Content-Type': photo.type || 'image/jpeg' },
  });

/** GET /me/problem-reports: the caller's own reports, the newest first. */
export const myReports = (page: number) =>
  api<ProblemReportPage>(`/me/problem-reports${listQuery(paged(page))}`, { envelope: true });

/** GET /problem-reports: the reports inside the reader's reach in one status. */
export const reportList = (status: ProblemReportStatus, page: number) =>
  api<ProblemReportPage>(`/problem-reports${listQuery(paged(page, status))}`, {
    envelope: true,
  });

/** POST /problem-reports/{reportId}/status: takes a report up, or resolves it with a comment. */
export const moveReport = (reportId: string, version: string, body: ProblemReportStatusBody) =>
  api<ProblemReport>(`/problem-reports/${reportId}/status`, {
    method: 'POST',
    body,
    headers: { 'If-Match': version },
  });
