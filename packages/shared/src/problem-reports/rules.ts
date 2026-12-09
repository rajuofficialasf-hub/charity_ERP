import { z } from 'zod';
import { pageQueryFields } from '../paging.js';

/**
 * A problem report moves new -> in progress -> resolved, or straight from new to resolved; a
 * resolved report is final.
 */
export const PROBLEM_REPORT_STATUSES = ['new', 'in_progress', 'resolved'] as const;
export type ProblemReportStatus = (typeof PROBLEM_REPORT_STATUSES)[number];

const MOVES = new Map<ProblemReportStatus, readonly ProblemReportStatus[]>([
  ['new', ['in_progress', 'resolved']],
  ['in_progress', ['resolved']],
  ['resolved', []],
]);

/** Whether a report in one status may move to another. */
export const canMoveReport = (from: ProblemReportStatus, to: ProblemReportStatus): boolean =>
  MOVES.get(from)?.includes(to) ?? false;

/** The record type a report's photo links to. */
export const PROBLEM_REPORT_ENTITY = 'problem_report';
/** The slot of a report's one photo among the links of its file. */
export const PROBLEM_REPORT_PHOTO_SLOT = 'photo';

/** The limits of what a report holds; the database checks the same. */
export const PROBLEM_REPORT_LIMITS = {
  description: 2000,
  comment: 1000,
  pagePath: 200,
  appVersion: 40,
  userAgent: 300,
  /** Reports one person may send in an hour. */
  perHour: 10,
} as const;

/**
 * The page a report came from: a path of the app, never its query or fragment, and never a
 * second leading slash, a backslash or a control character, so it can never point elsewhere.
 */
export const PAGE_PATH_PATTERN =
  /^\/([A-Za-z0-9._~%!$&'()*+,;=:@-][A-Za-z0-9._~%!$&'()*+,;=:@/-]*)?$/;
const pagePath = z.string().max(PROBLEM_REPORT_LIMITS.pagePath).regex(PAGE_PATH_PATTERN);
const appVersion = z.string().regex(/^[0-9A-Za-z.+-]{1,40}$/);

/** A new report: the person's own description, and what the app records by itself. */
export const problemReportCreateSchema = z.strictObject({
  description: z.string().trim().min(1).max(PROBLEM_REPORT_LIMITS.description),
  pagePath: pagePath.optional(),
  appVersion: appVersion.optional(),
  language: z.enum(['bn', 'en']),
});
export type ProblemReportCreateBody = z.infer<typeof problemReportCreateSchema>;

/** A move of a report: taking it up, or resolving it with a comment. */
export const problemReportStatusSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('in_progress') }),
  z.strictObject({
    status: z.literal('resolved'),
    comment: z.string().trim().min(1).max(PROBLEM_REPORT_LIMITS.comment),
  }),
]);
export type ProblemReportStatusBody = z.infer<typeof problemReportStatusSchema>;

export const PROBLEM_REPORT_LIST_LIMIT = 25;
export const PROBLEM_REPORT_LIST_MAX_LIMIT = 100;
export const PROBLEM_REPORT_LIST_MAX_PAGE = 1000;

/** The readers' list and the reporter's own list: a status, and the page. */
export const problemReportsQuerySchema = z.strictObject({
  status: z.enum(PROBLEM_REPORT_STATUSES).optional(),
  ...pageQueryFields({
    limit: PROBLEM_REPORT_LIST_LIMIT,
    maxLimit: PROBLEM_REPORT_LIST_MAX_LIMIT,
    maxPage: PROBLEM_REPORT_LIST_MAX_PAGE,
  }),
});
export type ProblemReportsQuery = z.infer<typeof problemReportsQuerySchema>;
