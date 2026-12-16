import { z } from 'zod';
import { pageQueryFields } from '../paging.js';

/**
 * An issue is new until somebody is given it, then in progress, then resolved with a written
 * solution; a resolved one is opened again on the same record.
 */
export const ISSUE_STATUSES = ['new', 'in_progress', 'resolved'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** The steps of an issue, in the order its history tells them. */
export const ISSUE_ACTIONS = ['raised', 'assigned', 'resolved', 'reopened'] as const;

/** The record type an issue's photos and history entries name. */
export const ISSUE_ENTITY = 'issue';
/** The kind of an issue's photos, which is their slot too. */
export const ISSUE_PHOTO = 'issue_photo';
/** The component of a project that keeps the issue log and its types. */
export const ISSUE_LOG_COMPONENT = 'issue_log';

/** The status of an issue opened again: in progress when somebody still holds it. */
export const reopenedStatus = (assigned: boolean): IssueStatus =>
  assigned ? 'in_progress' : 'new';

export const ISSUE_LIMITS = {
  description: 2000,
  resolution: 2000,
  reason: 1000,
  /** The people a search for an assignee answers at once. */
  assignees: 50,
  /** The photos one person adds at once. */
  photos: 10,
} as const;

const text = (max: number) => z.string().trim().min(1).max(max);

/** A new issue: its type and description, and the house it is about when there is one. */
export const issueCreateSchema = z.strictObject({
  clientUuid: z.uuid(),
  typeCode: z.string().min(1).max(64),
  description: text(ISSUE_LIMITS.description),
  applicationId: z.uuid().optional(),
});
export type IssueCreateBody = z.infer<typeof issueCreateSchema>;

/** An issue told on a phone, whose client id and house the sync record itself carries. */
export const issueRaisePayloadSchema = issueCreateSchema.omit({
  clientUuid: true,
  applicationId: true,
});

/** Giving an issue to a person who works on the project. */
export const issueAssignSchema = z.strictObject({ assigneeUserId: z.uuid() });
export type IssueAssignBody = z.infer<typeof issueAssignSchema>;

/** The written solution of an issue. */
export const issueResolveSchema = z.strictObject({ resolution: text(ISSUE_LIMITS.resolution) });
export type IssueResolveBody = z.infer<typeof issueResolveSchema>;

/** Why a resolved issue is opened again. */
export const issueReopenSchema = z.strictObject({ reason: text(ISSUE_LIMITS.reason) });
export type IssueReopenBody = z.infer<typeof issueReopenSchema>;

export const ISSUE_LIST_LIMIT = 25;
/** `open` is every issue without a solution. */
export const ISSUE_STATUS_FILTERS = [...ISSUE_STATUSES, 'open'] as const;
export const ISSUE_PERSON_FILTERS = ['raised_by_me', 'assigned_to_me'] as const;

/** The issue log of a project: by state, type, the reader's own part and the house. */
export const issuesQuerySchema = z.strictObject({
  status: z.enum(ISSUE_STATUS_FILTERS).optional(),
  typeCode: z.string().min(1).max(64).optional(),
  person: z.enum(ISSUE_PERSON_FILTERS).optional(),
  applicationId: z.uuid().optional(),
  ...pageQueryFields({ limit: ISSUE_LIST_LIMIT, maxLimit: 100, maxPage: 1000 }),
});
export type IssuesQuery = z.infer<typeof issuesQuerySchema>;

/** The search of the people an issue may be given to, by name. */
export const issueAssigneesQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
});
export type IssueAssigneesQuery = z.infer<typeof issueAssigneesQuerySchema>;
