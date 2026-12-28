/**
 * The Phase 1 events of the notification matrix (docs/architecture/NOTIFICATIONS.md, the matrix of
 * registration, accounts, security, projects, assignment and consent): which channels a template
 * key uses and how urgent its email is. In-app reaches staff and volunteers; email reaches only
 * officials with an address; SMS is used for OTP alone and never through this catalogue.
 */
export type NotificationCategory = 'security' | 'work' | 'info' | 'alert';

export interface CatalogueEntry {
  inApp: boolean;
  /** An email to each official recipient with an address. */
  email: boolean;
  category: NotificationCategory;
  /** The entry's {{count}} is the number of events collapsed into it, not a value of one event. */
  countsEvents?: boolean;
}

const entry = (
  category: NotificationCategory,
  channels: { email?: boolean; inApp?: boolean } = {},
): CatalogueEntry => ({ inApp: channels.inApp ?? true, email: channels.email ?? false, category });

export const NOTIFICATION_CATALOGUE: Readonly<Record<string, CatalogueEntry>> = {
  registration_pending: entry('work'),
  registration_correction_requested: entry('work'),
  registration_approved: entry('info'),
  registration_rejected: entry('info'),
  staff_registration_pending: entry('work', { email: true }),
  edit_request_submitted: entry('work'),
  edit_request_approved: entry('info'),
  edit_request_closed: entry('info'),
  designation_changed: entry('info'),
  permission_changed: entry('security'),
  role_changed: entry('security'),
  system_owner_transferred: entry('security', { email: true }),
  account_blocked: entry('security'),
  account_unblocked: entry('security'),
  session_revoked: entry('security'),
  account_locked: entry('security'),
  security_lockout_alert: entry('alert', { email: true, inApp: false }),
  security_refresh_reuse: entry('security', { email: true }),
  handover_items_assigned: entry('work', { email: true }),
  handover_completed: entry('info'),
  project_activated: entry('info'),
  project_assignment: entry('work'),
  project_consent_result: entry('info'),
  team_member_added: entry('info'),
  deadline_extended: entry('info'),
  project_closing: entry('info'),
  project_closed: entry('info'),
  project_reopened: entry('info'),
  project_grant_changed: entry('security'),
  application_submitted: entry('work'),
  application_reviewed: entry('work', { email: true }),
  application_approved: entry('info'),
  application_rejected: entry('info'),
  application_waitlisted: entry('info'),
  field_unlocked: entry('work'),
  field_updated: entry('work'),
  field_refused: entry('work'),
  application_transferred: entry('work'),
  application_transferred_away: entry('info'),
  application_reopened: entry('info'),
  classes_started: entry('work'),
  exam_results: entry('work'),
  support_paid: entry('work'),
  support_paid_office: entry('info'),
  advance_sent: entry('work'),
  vouchers_submitted: entry('work'),
  statement_submitted: entry('work'),
  placard_returned: entry('work'),
  voucher_returned: entry('work'),
  application_completed: entry('info'),
  media_referral_new: entry('work'),
  media_referral_decided: entry('info'),
  media_member_added: entry('work'),
  media_review_waiting: entry('work'),
  media_published: entry('info'),
  workers_assigned: entry('work'),
  visit_requested: entry('work'),
  animal_allocated: entry('work'),
  donor_message_failed: entry('work'),
  issue_raised: entry('work'),
  issue_assigned: entry('work', { email: true }),
  issue_resolved: entry('info'),
  issue_reopened: entry('work'),
  package_sent: entry('work'),
  package_received: entry('info'),
  distribution_report: entry('work'),
  damaged_goods: entry('alert'),
  stock_shortage: entry('alert'),
  stock_unbalanced: entry('alert'),
  distribution_without_photo: entry('alert'),
  return_outstanding: entry('alert'),
  review_waiting: entry('alert'),
  approval_waiting: entry('alert'),
  inactive_volunteers: entry('alert'),
  photos_missing: entry('alert'),
  stock_difference: entry('alert'),
  identity_attempts: entry('alert'),
  budget_use: entry('alert'),
  expense_claim_submitted: entry('work'),
  expense_claim_verified: entry('info'),
  expense_claim_returned: entry('work'),
  expense_claim_rejected: entry('info'),
  expense_claim_paid: entry('info'),
  expense_claim_paid_office: entry('info'),
  export_ready: entry('info'),
  export_failed: entry('info'),
  ops_alert: { ...entry('alert'), countsEvents: true },
  // in-app to the Monitoring Team; the IT team's email goes to OPS_ALERT_EMAIL (jobs/ops-check.ts)
  ops_check: { ...entry('alert'), countsEvents: true },
  problem_report_new: { ...entry('work'), countsEvents: true },
  problem_report_resolved: entry('info'),
};

/** Security and alerts go first, then work assigned, then the rest (pg-boss priority). */
export const EMAIL_PRIORITY: Readonly<Record<NotificationCategory, number>> = {
  security: 30,
  alert: 30,
  work: 20,
  info: 10,
};
