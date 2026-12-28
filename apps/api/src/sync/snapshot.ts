import { createHash } from 'node:crypto';
import { packageItemsSchema, photoRule, photoSource } from '@css/shared';
import { packageItems } from '@css/shared/distribution';
import { budgetsPerUnit, identityRulesSchema } from '@css/shared/projects';
import { type EffectiveAccess, WORKING_ASSIGNMENT } from '../access/effective.js';
import { applicationWhere, holdsPermission } from '../access/scope.js';
import { z } from 'zod';
import type { AccessService } from '../access/service.js';
import type { ApplicationsService, ApplicationViewer } from '../applications/service.js';
import { type ApplicationSummary, applicationSummary } from '../applications/view.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import { dispatchView } from '../routes/distribution.js';
import { versionView } from '../routes/forms.js';
import { type DispatchView, dispatchesOf } from '../services/dispatches.js';
import { projectPhotoRule } from '../services/distribution-photos.js';
import { unitsGiven } from '../services/distribution-rows.js';
import { projectPhotoSource } from '../files/flags.js';
import type { FormVersionView } from '../services/forms.js';
import type { IssuesService } from '../services/issues.js';
import type { LocationsService } from '../services/locations.js';
import { type MyProjectsService, RUNNING } from '../services/my-projects.js';
import {
  constructionSets,
  constructionView,
  type SnapshotConstruction,
} from './construction-set.js';
import { issueSets, issueSetView, type SnapshotIssues } from './issue-set.js';
import { animalSets, animalSetView, type SnapshotAnimals } from './animal-set.js';
import { type SnapshotVisits, visitSets, visitSetView } from './visit-set.js';

const uuid = z.uuid();
const bilingual = z.object({ bn: z.string(), en: z.string() });

/** A project as the volunteer's own list shows it (the `/me/projects` answer). */
const myProjectView = z.object({
  projectId: uuid,
  code: z.string(),
  year: z.number().int(),
  name: bilingual,
  status: z.string(),
  applyFrom: z.string().nullable(),
  applyTo: z.string().nullable(),
  perVolunteerLimit: z.number().int().nullable(),
  dawahEnabled: z.boolean(),
  via: z.enum(['assignment', 'team']),
  permissionSet: z.string().nullable(),
  isPaid: z.boolean(),
  consentStatus: z.enum(['pending', 'accepted']),
  rulesVersion: z.number().int(),
  applicationsCounted: z.number().int(),
  applicationsLeft: z.number().int().nullable(),
  leadsTeam: z.boolean(),
  identityRules: identityRulesSchema,
});

/** An approved application of the volunteer still waiting for its package, as the day's list names it. */
const waitingView = z.object({
  applicationId: uuid,
  appNo: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  village: z.string().nullable(),
  /** A partly given package waits for the rest. */
  outcome: z.string().nullable(),
  /** On tree planting, the kind of the place, which names the row's photo. */
  kindCode: z.string().nullable(),
  /** On work counted in units, the number approved and the number earlier rows gave. */
  approvedUnits: z.number().int().nullable(),
  givenUnits: z.number().int().nullable(),
});

/** What the distribution screen of one project needs on the phone. */
const distributionView = z.object({
  projectId: uuid,
  /** The work is counted in units (saplings on tree planting), not in packages. */
  countsUnits: z.boolean(),
  photoRule,
  photoSource,
  packageItems: packageItemsSchema,
  waiting: z.array(waitingView),
  dispatches: z.array(dispatchView),
});

/** The data set a phone keeps, in one answer; the field mask runs on it like on every read. */
export const snapshotView = z.object({
  serverTime: z.string(),
  nextSince: z.string(),
  nextAfterId: uuid.nullable(),
  hasMore: z.boolean(),
  projects: z.array(myProjectView),
  formVersions: z.array(versionView.extend({ projectId: uuid })),
  applications: z.array(applicationSummary),
  /** Every own application the server still lists: the phone drops what is missing here. */
  applicationIds: z.array(uuid),
  /** Each distribution project the volunteer works on, for today's distribution offline. */
  distribution: z.array(distributionView),
  /** Each construction project with the houses the volunteer looks after, for the day's progress. */
  construction: z.array(constructionView),
  /** Each project whose issue log the volunteer may write to, for a problem told on the site. */
  issues: z.array(issueSetView),
  /** Each tree planting project with the applications given to the volunteer that wait for a visit. */
  visits: z.array(visitSetView),
  /** Each Qurbani session with the animals the volunteer holds, for their photos taken offline. */
  animals: z.array(animalSetView),
  /** The running projects whose rules wait for the volunteer's consent: the phone keeps their unsent work. */
  waitingConsentProjectIds: z.array(uuid),
  locationsVersion: z.string(),
});

type MyProjectItem = Awaited<ReturnType<MyProjectsService['list']>>[number];
type SnapshotForm = FormVersionView & { projectId: string };
export type SnapshotDistribution = Omit<z.infer<typeof distributionView>, 'dispatches'> & {
  dispatches: DispatchView[];
};

export interface SnapshotView {
  /** The database's clock when the answer was built. */
  serverTime: string;
  /** What the phone asks `since` next: the same window while more wait, else a little before now. */
  nextSince: string;
  /** While more wait, the last row of this page: the next ask carries it as `afterId`. */
  nextAfterId: string | null;
  /** More changed applications wait beyond this page: the phone asks again with `nextSince` and `nextAfterId`. */
  hasMore: boolean;
  projects: MyProjectItem[];
  /** The published application form of each project, each with the project it belongs to. */
  formVersions: SnapshotForm[];
  applications: ApplicationSummary[];
  applicationIds: string[];
  distribution: SnapshotDistribution[];
  construction: SnapshotConstruction[];
  issues: SnapshotIssues[];
  visits: SnapshotVisits[];
  animals: SnapshotAnimals[];
  waitingConsentProjectIds: string[];
  locationsVersion: string;
}

/** The changed applications one pull carries; the phone pages for the rest with `nextSince`. */
export const SNAPSHOT_MAX_APPLICATIONS = 500;

/**
 * A write that started before the pull may commit after it with an earlier stamp; the next pull
 * starts this far back, and the summaries' tags make a repeated row harmless.
 */
export const SNAPSHOT_OVERLAP_MS = 60_000;

/** The window of a first pull, which has no `since`: everything. */
const WINDOW_START = '1970-01-01T00:00:00.000Z';

/**
 * The offline data set of a volunteer (docs/architecture/OFFLINE_SYNC.md "What is cached on the
 * device"): the projects they consented to, the published application form of each as their
 * audience sees it, their own applications changed since the last pull and the full id list,
 * and for each distribution project they work on what today's distribution needs: the photo
 * rule and source, the package, their applications waiting for a package and their dispatches;
 * the houses a paid volunteer looks after, with the stage each stands at; what telling a
 * problem needs where they may tell one; the tree planting applications given to them that wait
 * for their visit; and the Qurbani animals given to them, whose photos they take.
 * Everything comes from the services that answer the online screens, with the same scope and
 * field classes, so nothing reaches the phone that the screens would not show. An official or a
 * blocked volunteer gets empty sets: no official data is cached in this task, and a blocked
 * volunteer loses the sight of their applications.
 */
export class SnapshotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly myProjects: MyProjectsService,
    private readonly applications: ApplicationsService,
    private readonly locations: LocationsService,
    private readonly issues: IssuesService,
  ) {}

  async read(
    principal: Principal,
    fieldClasses: ReadonlySet<string>,
    window: { since?: Date; afterId?: string } = {},
    limit = SNAPSHOT_MAX_APPLICATIONS,
  ): Promise<SnapshotView> {
    // the rows are stamped by the database clock, so the phone's next `since` comes from it too
    const [clock] = await this.prisma.$queryRaw<{ now: Date }[]>`SELECT now() AS now`;
    const now = clock?.now ?? new Date();
    const serverTime = now.toISOString();
    const locationsVersion = await this.locations.version();
    const restSince = new Date(now.getTime() - SNAPSHOT_OVERLAP_MS).toISOString();
    const empty: SnapshotView = {
      serverTime,
      nextSince: restSince,
      nextAfterId: null,
      hasMore: false,
      projects: [],
      formVersions: [],
      applications: [],
      applicationIds: [],
      distribution: [],
      construction: [],
      issues: [],
      visits: [],
      animals: [],
      waitingConsentProjectIds: [],
      locationsVersion,
    };
    if (principal.kind !== 'volunteer' || (await this.applications.isBlocked(principal)))
      return empty;
    const [running, access] = await Promise.all([
      this.myProjects
        .list(principal)
        // a closed project is read online only: nothing of it goes to the phone
        .then((all) => all.filter((p) => RUNNING.includes(p.status))),
      this.access.load(principal.userId),
    ]);
    const projects = running.filter((p) => p.consentStatus === 'accepted');
    const [formScope, listScope] = await Promise.all([
      this.access.scopeFor(principal, access, 'application.create', 'project'),
      this.access.scopeFor(principal, access, 'application.view', 'application'),
    ]);
    const formViewer: ApplicationViewer = { principal, scope: formScope, fieldClasses };
    const forms = await Promise.all(
      projects.map((p) =>
        this.applications
          .applicationForm(formViewer, p.projectId)
          .then((form): SnapshotForm => ({ ...form, projectId: p.projectId }))
          .catch((error: unknown) => {
            // a project without a published form, or one the volunteer may not apply on, has no form to keep
            if (
              error instanceof ApiError &&
              ['application.form_not_published', 'permission.not_found'].includes(error.code)
            )
              return null;
            throw error;
          }),
      ),
    );
    const listViewer: ApplicationViewer = { principal, scope: listScope, fieldClasses };
    const own = await this.applications.listMineSince(listViewer, window, limit);
    const last = own.changed.at(-1);
    const assigned = projects.filter((p) => p.via === 'assignment').map((p) => p.projectId);
    const sources = { prisma: this.prisma, access: this.access, issues: this.issues };
    // while more wait the window stays and the cursor moves; afterwards the next window begins
    const more = own.hasMore && last !== undefined;
    return {
      serverTime,
      nextSince: more ? (window.since?.toISOString() ?? WINDOW_START) : restSince,
      nextAfterId: more ? last.id : null,
      hasMore: more,
      projects,
      formVersions: forms.filter((f): f is SnapshotForm => f !== null),
      applications: own.changed,
      applicationIds: own.ids,
      distribution: await this.distribution(principal, access, projects),
      construction: await constructionSets(sources, principal, access, assigned),
      issues: await issueSets(sources, principal, access, assigned),
      visits: await visitSets(sources, principal, access, assigned),
      animals: await animalSets(sources, principal, access, assigned),
      waitingConsentProjectIds: running
        .filter((p) => p.consentStatus === 'pending')
        .map((p) => p.projectId),
      locationsVersion,
    };
  }

  /**
   * The distribution projects among the volunteer's own (those whose packages are dispatched), each
   * with its rule, its package, the volunteer's applications waiting for a package and the
   * volunteer's dispatches. A team member distributes nothing, so only the own assignment counts,
   * and only a volunteer who may record a row gets the set, inside the scope the row would need.
   */
  private async distribution(
    principal: Principal,
    access: EffectiveAccess,
    projects: readonly MyProjectItem[],
  ): Promise<SnapshotDistribution[]> {
    if (!holdsPermission('distribution.update', access.grants)) return [];
    const scope = await this.access.scopeFor(
      principal,
      access,
      'distribution.update',
      'application',
    );
    const candidates = projects.filter((p) => p.via === 'assignment').map((p) => p.projectId);
    if (!candidates.length) return [];
    const components = await this.prisma.projectComponent.findMany({
      where: { projectId: { in: candidates }, componentKey: 'dispatch_receive', enabled: true },
      select: { projectId: true, settings: true },
    });
    if (!components.length) return [];
    const workflows = await this.prisma.project.findMany({
      where: { id: { in: components.map((c) => c.projectId) } },
      select: { id: true, workflowDefinition: { select: { key: true } } },
    });
    const perUnit = new Set(
      workflows.filter((p) => budgetsPerUnit(p.workflowDefinition.key)).map((p) => p.id),
    );
    const assignments = await this.prisma.projectVolunteer.findMany({
      where: {
        ...WORKING_ASSIGNMENT,
        projectId: { in: components.map((c) => c.projectId) },
        volunteer: { userId: principal.userId },
      },
      select: { projectId: true, volunteerId: true },
    });
    const waiting = await this.prisma.application.findMany({
      where: {
        AND: [
          applicationWhere(scope),
          {
            projectId: { in: assignments.map((a) => a.projectId) },
            ownerVolunteerId: { in: assignments.map((a) => a.volunteerId) },
            status: 'implementation',
            OR: [{ outcome: null }, { outcome: { not: 'distributed' } }],
          },
        ],
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        projectId: true,
        appNo: true,
        outcome: true,
        kindCode: true,
        approvedUnits: true,
        project: { select: { workflowDefinition: { select: { key: true } } } },
        beneficiary: { select: { name: true, village: true } },
      },
    });
    // the units the earlier rows gave, on work counted in units only
    const given = await unitsGiven(
      this.prisma,
      waiting.filter((a) => budgetsPerUnit(a.project.workflowDefinition.key)).map((a) => a.id),
    );
    return Promise.all(
      assignments.map(async ({ projectId, volunteerId }) => {
        const [rule, source, dispatches] = await Promise.all([
          projectPhotoRule(this.prisma, projectId),
          projectPhotoSource(this.prisma, projectId, 'distribution_proof'),
          dispatchesOf(this.prisma, projectId, volunteerId),
        ]);
        return {
          projectId,
          countsUnits: perUnit.has(projectId),
          photoRule: rule,
          photoSource: source ?? 'camera_only',
          packageItems: packageItems(components.find((c) => c.projectId === projectId)?.settings),
          waiting: waiting
            .filter((a) => a.projectId === projectId)
            .map((a) => ({
              applicationId: a.id,
              appNo: a.appNo,
              beneficiaryName: a.beneficiary?.name ?? null,
              village: a.beneficiary?.village ?? null,
              outcome: a.outcome,
              kindCode: a.kindCode,
              approvedUnits: a.approvedUnits,
              givenUnits: budgetsPerUnit(a.project.workflowDefinition.key)
                ? (given.get(a.id) ?? 0)
                : null,
            })),
          dispatches,
        };
      }),
    );
  }
}

/**
 * The version of a snapshot as the caller receives it: the same visible data set answers the
 * same tag, whatever the server time or the cursor.
 */
export function snapshotEtag(masked: unknown): string {
  const {
    serverTime: _now,
    nextSince: _next,
    nextAfterId: _after,
    ...rest
  } = masked as Record<string, unknown>;
  const hash = createHash('sha256').update(JSON.stringify(rest)).digest('base64url');
  return `"${hash.slice(0, 22)}"`;
}
