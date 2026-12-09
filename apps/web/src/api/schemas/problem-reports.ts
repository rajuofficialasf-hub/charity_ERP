import { PROBLEM_REPORT_STATUSES } from '@css/shared/problem-reports';
import { z } from 'zod';
import { dateTime } from './common';

/**
 * A problem report as its reporter and its readers meet it (`GET /me/problem-reports`,
 * `GET /problem-reports`, `GET /problem-reports/{id}`): what went wrong, where and on what, who
 * sent it, its one photo and how it was resolved. `mayManage` says this reader may move it now;
 * `version` goes back with that move.
 */
export const problemReportSchema = z.object({
  id: z.uuid(),
  status: z.enum(PROBLEM_REPORT_STATUSES),
  description: z.string(),
  pagePath: z.string().nullable(),
  appVersion: z.string().nullable(),
  userAgent: z.string().nullable(),
  language: z.string(),
  reporter: z.object({
    id: z.uuid(),
    name: z.string(),
    kind: z.string(),
    roles: z.array(z.string()),
  }),
  photo: z.object({ fileId: z.uuid() }).nullable(),
  resolution: z
    .object({
      comment: z.string(),
      by: z.object({ id: z.uuid(), name: z.string() }),
      at: dateTime,
    })
    .nullable(),
  mayManage: z.boolean(),
  version: z.string(),
  createdAt: dateTime,
  updatedAt: dateTime,
});
export type ProblemReport = z.infer<typeof problemReportSchema>;

/** A page of reports, read with its envelope for the number of reports in all. */
export const problemReportPageSchema = z.object({
  data: z.array(problemReportSchema),
  meta: z.object({ total: z.number().int() }),
});
export type ProblemReportPage = z.infer<typeof problemReportPageSchema>;
