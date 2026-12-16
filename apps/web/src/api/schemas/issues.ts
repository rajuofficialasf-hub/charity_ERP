import { ISSUE_ACTIONS, ISSUE_STATUSES } from '@css/shared/issues';
import { z } from 'zod';
import { bilingual, dateTime } from './common';

const person = z.object({ id: z.uuid(), name: z.string() });
const issueTypeSchema = z.object({ code: z.string(), label: bilingual });

/**
 * An issue of a project as its readers meet it (`GET /projects/{projectId}/issues`): what went
 * wrong, who told it and who takes care of it, the house it is about, its photos and its solution.
 * The house's id and the beneficiary's name come only to a reader of the application. The `may…`
 * flags say what this reader may do now; `version` goes back with that step.
 */
export const issueSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: issueTypeSchema,
  description: z.string(),
  status: z.enum(ISSUE_STATUSES),
  raisedBy: person,
  assignedTo: person.nullable(),
  resolution: z.object({ text: z.string(), by: person, at: dateTime }).nullable(),
  application: z
    .object({
      id: z.uuid().nullable(),
      appNo: z.string().nullable(),
      beneficiaryName: z.string().nullable(),
    })
    .nullable(),
  photos: z.array(z.object({ fileId: z.uuid(), by: person.nullable(), at: dateTime })),
  mayAssign: z.boolean(),
  mayResolve: z.boolean(),
  mayReopen: z.boolean(),
  version: z.string(),
  createdAt: dateTime,
  updatedAt: dateTime,
});
export type Issue = z.infer<typeof issueSchema>;

/** One issue with everything that happened to it, oldest first (`GET /issues/{issueId}`). */
export const issueDetailSchema = issueSchema.extend({
  history: z.array(
    z.object({
      action: z.enum(ISSUE_ACTIONS),
      by: person.nullable(),
      at: dateTime,
      assignee: person.nullable(),
      text: z.string().nullable(),
    }),
  ),
});
export type IssueDetail = z.infer<typeof issueDetailSchema>;

/** A page of issues, read with its envelope for the number of issues in all. */
export const issuePageSchema = z.object({
  data: z.array(issueSchema),
  meta: z.object({ total: z.number().int() }),
});
export type IssuePage = z.infer<typeof issuePageSchema>;

/** What the issue log offers its reader (`GET /projects/{projectId}/issues/summary`). */
export const issueSummarySchema = z.object({
  counts: z.object({
    new: z.number().int(),
    in_progress: z.number().int(),
    resolved: z.number().int(),
  }),
  types: z.array(issueTypeSchema),
  mayRaise: z.boolean(),
});
export type IssueSummary = z.infer<typeof issueSummarySchema>;

/** A person an issue may be given to (`GET /issues/{issueId}/assignees`). */
export const issueAssigneesSchema = z.array(
  z.object({ userId: z.uuid(), name: z.string(), role: z.string() }),
);
export type IssueAssignee = z.infer<typeof issueAssigneesSchema>[number];
