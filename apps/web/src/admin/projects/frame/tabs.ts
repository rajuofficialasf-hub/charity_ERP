import type { Me } from '@css/shared/auth';
import { isStagedWorkflow } from '@css/shared/construction';
import type { WorkflowKey } from '@css/shared/projects';
import type { ExtendedIconName } from '@/ui';
import {
  canAllocateAnimals,
  canListProjects,
  canSeeAccounts,
  canSeeDonors,
  canSeeProjects,
} from '../../roles';

/** The tabs of a session's page, by the last part of their address. */
export type FrameTab =
  | 'summary'
  | 'setup'
  | 'volunteers'
  | 'applications'
  | 'distribution'
  | 'construction'
  | 'issues'
  | 'donors'
  | 'animals'
  | 'accounts'
  | 'reports'
  | 'activity';

/** The tabs whose pages are not built yet: each opens a page that says it is coming. */
export type SoonTab = 'reports' | 'activity';

/** What of a session decides which tabs it has. */
export interface TabbedProject {
  workflowKey: WorkflowKey;
  /** Whether the session keeps an issue log. */
  issueLog?: boolean | undefined;
}

interface TabSpec {
  key: FrameTab;
  /** The part of the address after the session's, empty for the summary. */
  path: string;
  icon: ExtendedIconName;
  /** Who may open the tab's page; the server refuses everyone else anyway. */
  shows: (me: Pick<Me, 'roles'>) => boolean;
  /** The kinds of project the tab belongs to; every kind when it says none. */
  of?: (project: TabbedProject) => boolean;
  /** Other pages of the session that belong to this tab, by the first part of their address. */
  also?: readonly string[];
}

/**
 * The tabs in their order (docs/plans/2026-11-18-1718-feat-project-page-redesign-plan.md,
 * "Tabs"): the setup and the volunteers for whoever manages projects, the rest for everyone who
 * opens the session, the Procurement Team included. A tab not built yet decides who may open it
 * when its page is built.
 */
const worksInStages = (project: TabbedProject) => isStagedWorkflow(project.workflowKey);

const TABS: readonly TabSpec[] = [
  { key: 'summary', path: '', icon: 'home', shows: canListProjects },
  // the forms of the session are part of its setup
  { key: 'setup', path: 'setup', icon: 'settings', shows: canSeeProjects, also: ['forms'] },
  { key: 'volunteers', path: 'volunteers', icon: 'users', shows: canSeeProjects },
  { key: 'applications', path: 'applications', icon: 'clipboard', shows: canListProjects },
  {
    key: 'distribution',
    path: 'distribution',
    icon: 'package',
    shows: canListProjects,
    // a self-reliance family is helped by a payment and its purchase evidence, nothing is given out
    of: (project) => !worksInStages(project) && project.workflowKey !== 'implementation_evidence',
  },
  // the approved houses, or tube wells, with their people and their stages
  {
    key: 'construction',
    path: 'construction',
    icon: 'home',
    shows: canListProjects,
    of: worksInStages,
  },
  // what went wrong in the work and how it was solved, where the project keeps an issue log
  {
    key: 'issues',
    path: 'issues',
    icon: 'warning',
    shows: canListProjects,
    of: (project) => project.issueLog === true,
  },
  // the donors of a Qurbani session: imported, entered, corrected and placed in animals
  {
    key: 'donors',
    path: 'donors',
    icon: 'hand-heart',
    shows: canSeeDonors,
    of: (project) => project.workflowKey === 'qurbani',
  },
  // the animals of a Qurbani session: their volunteers, the donors told and the photos sent
  {
    key: 'animals',
    path: 'animals',
    icon: 'package',
    shows: canAllocateAnimals,
    of: (project) => project.workflowKey === 'qurbani',
  },
  // the account of the session for whoever reads its budget and ledger
  { key: 'accounts', path: 'accounts', icon: 'money', shows: canSeeAccounts },
  { key: 'reports', path: 'reports', icon: 'chart', shows: canListProjects },
  { key: 'activity', path: 'activity', icon: 'activity', shows: canListProjects },
];

/** The tabs the caller sees on a session of this kind. */
export const tabsFor = (me: Pick<Me, 'roles'>, project: TabbedProject) =>
  TABS.filter((tab) => tab.shows(me) && (tab.of?.(project) ?? true));

/** The name of a tab on a session of this kind: the work tab of a safe water session is its own. */
export const tabLabel = (tab: FrameTab, project: TabbedProject): FrameTab | 'tube_well' =>
  tab === 'construction' && project.workflowKey === 'advance_voucher' ? 'tube_well' : tab;

/** The tab an address of the session opens: its first part after the session's id. */
export function tabOf(pathname: string, projectId: string): FrameTab {
  const rest = pathname.split(`/admin/projects/${projectId}`)[1] ?? '';
  const part = rest.split('/').find(Boolean) ?? '';
  return TABS.find((tab) => tab.path === part || tab.also?.includes(part))?.key ?? 'summary';
}
