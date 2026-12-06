import type { AlertKind, AlertSeverity } from '@css/shared/projects';
import type { ColorTone, ExtendedIconName } from '@/ui';
import { listQuery } from '../list-query';
import type { Alert } from './alerts-api';

/** The icon of each kind of alert, shown with its name: a colour never stands alone. */
export const ALERT_ICON: Record<AlertKind, ExtendedIconName> = {
  damaged_goods: 'package',
  stock_shortage: 'package',
  stock_unbalanced: 'scale',
  distribution_without_photo: 'camera',
  review_waiting: 'hourglass',
  approval_waiting: 'hourglass',
  inactive_volunteers: 'user-minus',
  photos_missing: 'camera',
  stock_difference: 'scale',
  identity_attempts: 'id-card',
  budget_use: 'money',
};

/** The status colour of each severity. */
export const SEVERITY_TONE: Record<AlertSeverity, ColorTone> = {
  info: 'info',
  warning: 'warning',
  critical: 'error',
};

/** The state the applications of a waiting alert are in, which its sentence opens the list by. */
const WAITING_STATE: Partial<Record<AlertKind, string>> = {
  review_waiting: 'submitted',
  approval_waiting: 'reviewed',
};

/** The applications list's filter of each level of area. */
const AREA_FILTER: Record<string, string> = {
  division: 'divisionId',
  district: 'districtId',
  upazila: 'upazilaId',
  union: 'unionId',
};

/**
 * The applications list an alert about waiting applications opens: that state in the alert's
 * area, in the order they arrived (the list's own order, oldest first). None for every other
 * kind.
 */
export function waitingListOf(alert: Alert): string | null {
  // eslint-disable-next-line security/detect-object-injection -- a kind of the constant table
  const status = WAITING_STATE[alert.kind];
  if (!status) return null;
  const key = alert.area ? AREA_FILTER[alert.area.level] : undefined;
  return `/admin/projects/${alert.project.id}/applications${listQuery({
    status,
    ...(key && alert.area ? { [key]: alert.area.id } : {}),
  })}`;
}

const DAY_MS = 86_400_000;

/** The whole days an alert has stood open. */
export const daysOpen = (alert: Alert, now: number = Date.now()): number =>
  Math.max(0, Math.floor((now - Date.parse(alert.raisedAt)) / DAY_MS));

/** The session's page at its alerts, where a notice and the list lead. */
export const sessionAlertsHref = (projectId: string) => `/admin/projects/${projectId}#alerts`;
