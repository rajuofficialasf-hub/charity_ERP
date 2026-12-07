import { ALERT_LIST_LIMIT, type AlertKind, type AlertStatus } from '@css/shared/projects';
import { api } from '../../api/client';
import type { Alert, AlertPage } from '../../api/schemas';
import { listQuery } from '../list-query';

export type { Alert, AlertPage };

/** Every read of the alerts lives under this key, so a close refreshes them all. */
export const ALERTS_KEY = ['alerts'];

/** The alerts a page shows. */
export const ALERT_PAGE_SIZE = ALERT_LIST_LIMIT;

/** How long a read of the alerts stays fresh: the scan moves them once a day. */
export const ALERTS_STALE_MS = 60_000;

/** What narrows the list across the sessions. */
export interface AlertFilters {
  status: AlertStatus;
  kind?: AlertKind;
  projectId?: string;
}

const paged = (
  status: AlertStatus,
  page: number,
  more: Record<string, string | undefined> = {},
) => ({ ...more, status, page: String(page), limit: String(ALERT_PAGE_SIZE) });

/** GET /projects/{projectId}/alerts: a session's alerts inside the caller's reach. */
export const sessionAlerts = (projectId: string, status: AlertStatus, page = 1) =>
  api<AlertPage>(`/projects/${projectId}/alerts${listQuery(paged(status, page))}`, {
    envelope: true,
  });

/** GET /alerts: the alerts of every session the caller reaches. */
export const alertList = (filters: AlertFilters, page: number) =>
  api<AlertPage>(
    `/alerts${listQuery(paged(filters.status, page, { kind: filters.kind, projectId: filters.projectId }))}`,
    { envelope: true },
  );

/** POST /alerts/{alertId}/close: closes an alert by hand, as it was read, with a comment. */
export const closeAlert = (alertId: string, version: string, comment: string) =>
  api<Alert>(`/alerts/${alertId}/close`, {
    method: 'POST',
    body: { comment },
    headers: { 'If-Match': version },
  });
