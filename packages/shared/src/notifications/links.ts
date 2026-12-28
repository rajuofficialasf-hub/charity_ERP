/* eslint-disable security/detect-object-injection -- keys are checked with Object.hasOwn before use */
/**
 * Where an in-app notification leads (docs/architecture/NOTIFICATIONS.md, security and privacy): a
 * fixed relative route of the PWA for the template key, filled only with record ids, never a stored
 * or sent URL. Officials and volunteers open a project in different areas. Null when the entry has
 * nothing to open.
 */
export type NotificationAudience = 'staff' | 'volunteer';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id of a param when it is a uuid, else null (a forged value never becomes a path). */
const idOf = (params: Record<string, unknown>, name: string): string | null => {
  const value = Object.hasOwn(params, name) ? params[name] : undefined;
  return typeof value === 'string' && UUID.test(value) ? value : null;
};

/** `base/<id>` for the record the param names, else the base list. */
const withId = (params: Record<string, unknown>, name: string, base: string) => {
  const id = idOf(params, name);
  return id ? `${base}/${id}` : base;
};

/** A volunteer's own expense claims on the project the notice names. */
const ownExpenses = (p: Record<string, unknown>) => {
  const id = idOf(p, 'projectId');
  return id ? `/my-projects/${id}/expenses` : '/my-projects';
};

/** A monitoring alert opens its session's page at the alerts. */
const sessionAlerts = (p: Record<string, unknown>) => {
  const id = idOf(p, 'projectId');
  return id ? `/admin/projects/${id}#alerts` : '/admin/projects';
};

const ROUTES: Record<string, (p: Record<string, unknown>) => string | null> = {
  registration_pending: (p) => withId(p, 'userId', '/admin/registrations'),
  staff_registration_pending: () => '/admin/registrations',
  registration_correction_requested: () => '/account/profile',
  registration_approved: () => '/',
  registration_rejected: () => null,
  edit_request_submitted: () => '/admin/registrations',
  edit_request_approved: () => '/account/profile',
  edit_request_closed: () => '/account/profile',
  designation_changed: () => '/account/profile',
  permission_changed: () => '/',
  role_changed: () => '/',
  account_blocked: () => null,
  account_unblocked: () => '/',
  session_revoked: () => '/account/sessions',
  account_locked: () => '/account/password',
  security_refresh_reuse: () => '/account/password',
  handover_items_assigned: () => '/admin/handover',
  handover_completed: () => '/admin/handover',
  system_owner_transferred: () => '/admin/permissions',
  project_assignment: (p) => withId(p, 'projectId', '/my-projects'),
  team_member_added: (p) => withId(p, 'projectId', '/my-projects'),
  project_consent_result: (p) => withId(p, 'projectId', '/admin/projects'),
  ops_alert: () => '/admin/deliveries',
  // the IT team acts on the server; the Monitoring Team's notice opens no page
  ops_check: () => null,
  application_approved: (p) => withId(p, 'applicationId', '/my-applications'),
  application_rejected: (p) => withId(p, 'applicationId', '/my-applications'),
  application_waitlisted: (p) => withId(p, 'applicationId', '/my-applications'),
  application_reopened: (p) => withId(p, 'applicationId', '/my-applications'),
  classes_started: (p) => withId(p, 'applicationId', '/my-applications'),
  support_paid: (p) => withId(p, 'applicationId', '/my-applications'),
  advance_sent: (p) => withId(p, 'applicationId', '/my-applications'),
  application_completed: (p) => withId(p, 'applicationId', '/my-applications'),
  vouchers_submitted: (p) => withId(p, 'applicationId', '/admin/applications'),
  statement_submitted: (p) => withId(p, 'applicationId', '/admin/applications'),
  support_paid_office: (p) => {
    const id = idOf(p, 'projectId');
    return id ? `/admin/projects/${id}/accounts` : '/admin/finance';
  },
  field_unlocked: (p) => withId(p, 'applicationId', '/my-applications'),
  field_updated: (p) => withId(p, 'applicationId', '/admin/applications'),
  application_transferred: () => '/my-applications',
  application_transferred_away: () => null,
  workers_assigned: (p) => withId(p, 'projectId', '/my-projects'),
  visit_requested: (p) => withId(p, 'projectId', '/my-projects'),
  animal_allocated: (p) => withId(p, 'projectId', '/my-projects'),
  donor_message_failed: (p) => withId(p, 'projectId', '/admin/projects'),
  package_sent: (p) => {
    const id = idOf(p, 'projectId');
    return id ? `/my-projects/${id}/receive` : '/my-projects';
  },
  package_received: (p) => withId(p, 'projectId', '/admin/projects'),
  expense_claim_submitted: (p) => withId(p, 'claimId', '/admin/expense-claims'),
  expense_claim_verified: (p) => ownExpenses(p),
  expense_claim_returned: (p) => ownExpenses(p),
  expense_claim_rejected: (p) => ownExpenses(p),
  expense_claim_paid: (p) => ownExpenses(p),
  expense_claim_paid_office: (p) => withId(p, 'claimId', '/admin/expense-claims'),
  distribution_report: (p) => withId(p, 'applicationId', '/admin/applications'),
  damaged_goods: (p) => sessionAlerts(p),
  stock_shortage: (p) => sessionAlerts(p),
  stock_unbalanced: (p) => sessionAlerts(p),
  distribution_without_photo: (p) => sessionAlerts(p),
  return_outstanding: (p) => sessionAlerts(p),
  review_waiting: (p) => sessionAlerts(p),
  approval_waiting: (p) => sessionAlerts(p),
  inactive_volunteers: (p) => sessionAlerts(p),
  photos_missing: (p) => sessionAlerts(p),
  stock_difference: (p) => sessionAlerts(p),
  identity_attempts: (p) => sessionAlerts(p),
  budget_use: (p) => sessionAlerts(p),
  media_referral_new: (p) => withId(p, 'referralId', '/media/referrals'),
  media_referral_decided: (p) => withId(p, 'referralId', '/media/referrals'),
  media_member_added: (p) => withId(p, 'referralId', '/media/referrals'),
  media_review_waiting: (p) => withId(p, 'referralId', '/media/referrals'),
  media_published: (p) => withId(p, 'referralId', '/media/referrals'),
  export_ready: () => '/account/exports',
  export_failed: () => '/account/exports',
  problem_report_new: () => '/admin/problem-reports',
  problem_report_resolved: () => '/account/problem-reports',
};

/** Project events lead officials to the project page and volunteers to their own project page. */
const PROJECT_KEYS = [
  'project_activated',
  'deadline_extended',
  'project_closing',
  'project_closed',
  'project_reopened',
  'project_grant_changed',
];

const ISSUE_KEYS = {
  issue_raised: true,
  issue_assigned: true,
  issue_resolved: true,
  issue_reopened: true,
};

export function notificationLink(
  key: string,
  params: Record<string, unknown>,
  audience: NotificationAudience,
): string | null {
  if (PROJECT_KEYS.includes(key))
    return withId(
      params,
      'projectId',
      audience === 'volunteer' ? '/my-projects' : '/admin/projects',
    );
  // a returned value goes to whoever entered it: a volunteer, or an official for an answer of
  // the official section or an application without a volunteer; an exam's result reaches the
  // family's দায়ী and volunteer and the region's RPM
  if (key === 'field_refused' || key === 'exam_results')
    return withId(
      params,
      'applicationId',
      audience === 'volunteer' ? '/my-applications' : '/admin/applications',
    );
  // the issue opens in the project's issue log, the office's or the volunteer's
  if (Object.hasOwn(ISSUE_KEYS, key)) {
    const volunteer = audience === 'volunteer';
    const project = idOf(params, 'projectId');
    if (!project) return volunteer ? '/my-projects' : '/admin/projects';
    const issue = idOf(params, 'issueId');
    const log = `${volunteer ? '/my-projects' : '/admin/projects'}/${project}/issues`;
    return issue ? `${log}?issue=${issue}` : log;
  }
  // a returned placard or voucher is sent again from the volunteer's evidence page; an official
  // who sent it looks at it on the application
  if (key === 'placard_returned' || key === 'voucher_returned') {
    const project = idOf(params, 'projectId');
    return audience === 'volunteer' && project
      ? withId(params, 'applicationId', `/my-projects/${project}/evidence`)
      : withId(params, 'applicationId', '/admin/applications');
  }
  const route = Object.hasOwn(ROUTES, key) ? ROUTES[key] : undefined;
  return route ? route(params) : null;
}
