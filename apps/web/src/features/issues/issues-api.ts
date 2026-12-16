import {
  ISSUE_LIST_LIMIT,
  type ISSUE_PERSON_FILTERS,
  type ISSUE_STATUS_FILTERS,
  type IssueCreateBody,
} from '@css/shared/issues';
import { listQuery } from '../../admin/list-query';
import { api } from '../../api/client';
import type { Issue, IssueAssignee, IssueDetail, IssuePage, IssueSummary } from '../../api/schemas';

export type { Issue, IssueAssignee, IssueDetail };

/** Every read of the issues lives under this key, so each step refreshes them all. */
export const ISSUES_KEY = ['issues'] as const;

export type IssueStatusFilter = (typeof ISSUE_STATUS_FILTERS)[number];
export type IssuePersonFilter = (typeof ISSUE_PERSON_FILTERS)[number];

/** What the list of issues shows. */
export interface IssueView {
  status: IssueStatusFilter;
  typeCode?: string | undefined;
  person?: IssuePersonFilter | undefined;
  page: number;
}

/** GET /projects/{projectId}/issues: a page of the issues the reader reaches. */
export const issueList = (projectId: string, { page, ...filters }: IssueView) =>
  api<IssuePage>(
    `/projects/${projectId}/issues${listQuery({
      ...filters,
      page: String(page),
      limit: String(ISSUE_LIST_LIMIT),
    })}`,
    { envelope: true },
  );

/** GET /projects/{projectId}/issues/summary: the counts, the types and whether one may be raised. */
export const issueSummary = (projectId: string) =>
  api<IssueSummary>(`/projects/${projectId}/issues/summary`);

/** GET /issues/{issueId}: one issue with its history. */
export const issueDetail = (issueId: string) => api<IssueDetail>(`/issues/${issueId}`);

/** POST /projects/{projectId}/issues: a new issue; the client id makes a second press the first. */
export const raiseIssue = (projectId: string, body: IssueCreateBody) =>
  api<IssueDetail>(`/projects/${projectId}/issues`, { method: 'POST', body });

/** GET /issues/{issueId}/assignees: the people of the project who may take the issue. */
export const issueAssignees = (issueId: string, q: string) =>
  api<IssueAssignee[]>(`/issues/${issueId}/assignees${listQuery({ q: q || undefined })}`);

/** A step of an issue with what it carries. */
export type IssueStep =
  | { step: 'assign'; body: { assigneeUserId: string } }
  | { step: 'resolve'; body: { resolution: string } }
  | { step: 'reopen'; body: { reason: string } };

/** POST /issues/{issueId}/{step}: one step on the issue as it was read. */
export const stepIssue = (issue: Pick<Issue, 'id' | 'version'>, { step, body }: IssueStep) =>
  api<IssueDetail>(`/issues/${issue.id}/${step}`, {
    method: 'POST',
    body,
    headers: { 'If-Match': issue.version },
  });
