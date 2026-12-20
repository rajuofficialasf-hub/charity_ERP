import type { AttentionItem, DummyOtpNotice } from '@css/shared';
import { api } from '../../api/client';
import type { HomeProject, InboxEntry, ProjectCount } from '../../api/schemas';

export type { HomeProject };

export const ATTENTION_KEY = ['me', 'attention'] as const;
export const LATEST_NOTIFICATIONS_KEY = ['notifications', 'latest'] as const;
export const HOME_PROJECTS_KEY = ['home', 'projects'] as const;

/** The attention list with its meta: the fixed one-time code in use, for the central team only. */
export type AttentionPage = { data: AttentionItem[]; meta?: { dummyOtp?: DummyOtpNotice } };

/** GET /me/attention: what waits for the caller, counted per kind; read with `select`. */
export const attention = () => api<AttentionPage>('/me/attention', { envelope: true });

/** The counted items of the attention page, as a query's `select`. */
export const attentionItems = (page: AttentionPage) => page.data;

/**
 * The items in the order the home lists them: as they come, the unread notifications last, since
 * the band and the bell already count them and they are no task.
 */
export const byUrgency = <T extends { kind: AttentionItem['kind'] }>(items: readonly T[]): T[] => [
  ...items.filter((item) => item.kind !== 'unread_notifications'),
  ...items.filter((item) => item.kind === 'unread_notifications'),
];

/** The newest five entries of the own inbox. */
export const latestNotifications = () => api<InboxEntry[]>('/notifications?limit=5');

/** The running projects in the caller's scope, the newest five. */
export const runningProjects = () => api<HomeProject[]>('/projects?status=active&limit=5');

/** The project states a PM's home counts. */
export const HOME_PROJECT_STATES = ['draft', 'active', 'closing', 'closed'] as const;
export type HomeProjectState = (typeof HOME_PROJECT_STATES)[number];

/** How many projects in the caller's scope have this state. */
export const projectCount = (status: HomeProjectState) =>
  api<ProjectCount>(`/projects?status=${status}&limit=1&include=total`, { envelope: true }).then(
    (page) => page.meta.total ?? page.data.length,
  );
