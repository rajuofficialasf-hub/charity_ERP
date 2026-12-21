import { z } from 'zod';
import { pageQueryFields } from '../paging.js';

/**
 * The monitoring alerts (docs/BUSINESS_RULES.md, "monitoring alerts"): their kinds, which of them
 * a person closes, and what the API's requests take.
 */
const uuid = z.uuid();

/**
 * The kinds of alert: the four of the distribution workflow, raised by the event that causes
 * them, the seven the daily scan opens and counts, and the returned money still out when a
 * session of work paid ahead closes.
 */
export const ALERT_KINDS = [
  'damaged_goods',
  'stock_shortage',
  'stock_unbalanced',
  'distribution_without_photo',
  'review_waiting',
  'approval_waiting',
  'inactive_volunteers',
  'photos_missing',
  'stock_difference',
  'identity_attempts',
  'budget_use',
  'return_outstanding',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const ALERT_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

/**
 * The kinds the daily scan opens and closes once their cause has ended: nothing waits that long
 * any more, the volunteer worked again, the photos arrived, the account balances, the budget use
 * fell.
 */
export const SCAN_CLOSED_KINDS = [
  'review_waiting',
  'approval_waiting',
  'inactive_volunteers',
  'photos_missing',
  'stock_difference',
  'budget_use',
] as const satisfies readonly AlertKind[];

/** The alert of returned money still out at a close; the record of the last of it ends it. */
export const RETURN_ALERT_KIND = 'return_outstanding' satisfies AlertKind;

/**
 * The kinds whose cause can end, which the system closes once it has: those of the daily scan,
 * and the returned money once all of it came back. Every other kind is about something that
 * happened and stays open until a person closes it.
 */
export const SYSTEM_CLOSED_KINDS = [
  ...SCAN_CLOSED_KINDS,
  RETURN_ALERT_KIND,
] as const satisfies readonly AlertKind[];

/** Whether a person closes alerts of the kind, with a comment; the system closes the others. */
export const closesByHand = (kind: AlertKind): boolean =>
  !(SYSTEM_CLOSED_KINDS as readonly AlertKind[]).includes(kind);

/** The alert only the readers of a session's budget are shown. */
export const BUDGET_ALERT_KIND = 'budget_use' satisfies AlertKind;

/** An alert stands open until the system or a person closes it. */
export const ALERT_STATUSES = ['open', 'resolved'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

/** The numbers an alert can carry: how many, since how many days, by how much, what share. */
export const ALERT_FIGURES = ['count', 'days', 'difference', 'percent'] as const;
export type AlertFigure = (typeof ALERT_FIGURES)[number];

export const ALERT_LIST_LIMIT = 25;
export const ALERT_LIST_MAX_LIMIT = 100;
/** The last page a list of alerts answers. */
export const ALERT_LIST_MAX_PAGE = 1000;

/** The alerts of one session: open ones unless the closed are asked for, by page number. */
export const sessionAlertsQuerySchema = z.strictObject({
  kind: z.enum(ALERT_KINDS).optional(),
  status: z.enum(ALERT_STATUSES).default('open'),
  ...pageQueryFields({
    limit: ALERT_LIST_LIMIT,
    maxLimit: ALERT_LIST_MAX_LIMIT,
    maxPage: ALERT_LIST_MAX_PAGE,
  }),
});
export type SessionAlertsQuery = z.infer<typeof sessionAlertsQuerySchema>;

/** The alerts across the sessions a reader reaches, which a session's id narrows. */
export const alertsQuerySchema = sessionAlertsQuerySchema.extend({ projectId: uuid.optional() });
export type AlertsQuery = z.infer<typeof alertsQuerySchema>;

export const ALERT_COMMENT_MAX = 500;

/** The close of an alert by a person: why it is closed. */
export const alertCloseSchema = z.strictObject({
  comment: z.string().trim().min(1).max(ALERT_COMMENT_MAX),
});
export type AlertCloseBody = z.infer<typeof alertCloseSchema>;
