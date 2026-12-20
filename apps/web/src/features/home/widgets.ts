import type { Me } from '@css/shared/auth';

/** A widget whose module exists by now, below "needs your attention". */
export type LiveWidget =
  | 'my_projects'
  | 'my_applications'
  | 'my_team'
  | 'official_projects'
  | 'project_states'
  | 'templates'
  | 'media_work'
  | 'notifications'
  | 'today_distribution'
  | 'today_construction'
  | 'procurement_issues';

/** A widget whose module comes in a later phase: a quiet "coming later" card. */
export type LaterWidget =
  | 'today_class'
  | 'daee_tracking'
  | 'exam_schedule'
  | 'program_dashboard'
  | 'work_progress'
  | 'alerts'
  | 'finance_overview';

export type Widget = LiveWidget | LaterWidget;

/** The order of the widgets on every home (docs/ui/SCREENS.md, "My Work home per role"). */
const ORDER: readonly Widget[] = [
  'my_projects',
  'my_team',
  'official_projects',
  'project_states',
  'templates',
  'today_distribution',
  'today_construction',
  'today_class',
  'my_applications',
  'daee_tracking',
  'exam_schedule',
  'program_dashboard',
  'work_progress',
  'alerts',
  'media_work',
  'finance_overview',
  'procurement_issues',
  'notifications',
];

const VOLUNTEER: readonly Widget[] = [
  'my_projects',
  'my_team',
  'my_applications',
  'today_distribution',
  // any volunteer may be marked paid on a construction project
  'today_construction',
  'notifications',
];

/** The widgets of each role; a person with several roles sees the union. */
export const ROLE_WIDGETS: Readonly<Record<string, readonly Widget[]>> = {
  volunteer_general: VOLUNTEER,
  volunteer_both: [...VOLUNTEER, 'today_class'],
  volunteer_team_member: ['my_projects', 'my_applications', 'notifications'],
  volunteer_local_daee: ['my_projects', 'today_construction', 'today_class', 'notifications'],
  volunteer_paid: ['my_projects', 'today_construction', 'notifications'],
  official_daee: ['daee_tracking', 'exam_schedule', 'notifications'],
  // the applications waiting for an official are counted among "এখন আপনার কাজ"
  project_executive: ['official_projects', 'notifications'],
  regional_program_manager: ['official_projects', 'notifications'],
  program_manager: [
    'official_projects',
    'project_states',
    'templates',
    'program_dashboard',
    'notifications',
  ],
  // their tools sit in the menu; the home shows the running projects
  admin: ['official_projects', 'work_progress', 'alerts', 'notifications'],
  department_head: ['official_projects', 'work_progress', 'alerts', 'notifications'],
  monitoring_team: ['official_projects', 'work_progress', 'alerts', 'notifications'],
  media_team: ['media_work', 'notifications'],
  media_director: ['media_work', 'notifications'],
  media_assistant_director: ['media_work', 'notifications'],
  finance_team: ['finance_overview', 'notifications'],
  procurement_team: ['procurement_issues', 'notifications'],
};

/** The data of these widgets is closed to a registration still waiting for approval. */
const ACTIVE_ONLY: readonly Widget[] = [
  'my_projects',
  'my_team',
  'my_applications',
  'notifications',
];

/** The widgets of a person's home in the fixed order, without repeats. */
export function widgetsFor(me: Pick<Me, 'roles' | 'state'>): Widget[] {
  // eslint-disable-next-line security/detect-object-injection -- a role key into a constant table
  const mine = new Set(me.roles.flatMap((role) => ROLE_WIDGETS[role] ?? []));
  return ORDER.filter((w) => mine.has(w) && (me.state === 'active' || !ACTIVE_ONLY.includes(w)));
}

const LIVE: readonly Widget[] = [
  'my_projects',
  'my_applications',
  'my_team',
  'official_projects',
  'project_states',
  'templates',
  'media_work',
  'notifications',
  'today_distribution',
  'today_construction',
  'procurement_issues',
];

export const isLater = (w: Widget): w is LaterWidget => !LIVE.includes(w);
