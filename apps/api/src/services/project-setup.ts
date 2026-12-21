import { componentSettingsSchema, isComponentKey, uuidv7 } from '@css/shared';
import { stagedWork } from '@css/shared/construction';
import { packageItems } from '@css/shared/distribution';
import { ISSUE_LOG_COMPONENT } from '@css/shared/issues';
import {
  type AreaCreate,
  type CandidateQuery,
  type ComponentPatch,
  componentsCheck,
  editableIn,
  FUND_SOURCES,
  type FundSources,
  projectStages,
  projectStatusOf,
  type ReachedStages,
  type SetupField,
  isWholeProjectRole,
  staffAccessRolesOf,
  type StaffCreate,
  type StaffDistricts,
  STAGES_COMPONENT,
  stagesRefusal,
  type Syllabus,
  WORKERS_ASSIGNED_STAGE,
} from '@css/shared/projects';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { PermissionVersionService } from '../auth/permission-version.service.js';
import { assertIfMatch, etagOf } from '../core/etag.js';
import { literalContains } from '../core/search.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { syncBudget } from './budget-ledger.js';
import { auditIdentityRulesChange, IDENTITY_RULES_COMPONENT } from './project-identity-rules.js';
import { refuseIncompleteRules, storedRules, writeRulesVersion } from './project-rules.js';
import type { ProjectViewer, ProjectsService } from './projects.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
const isForeignKeyViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';

/** A project status read from the database, checked against the known states. */
const money = (d: Prisma.Decimal | null) => (d === null ? null : d.toFixed(2));

/** The public link's settings without the token (any other component's settings as they are). */
function withoutToken(settings: unknown): Prisma.InputJsonValue {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    return settings as Prisma.InputJsonValue;
  const { token: _token, ...rest } = settings as Record<string, unknown>;
  return rest as Prisma.InputJsonValue;
}

/** The stages the project's houses have reached, each by its key. */
async function reachedStages(tx: Tx, projectId: string): Promise<ReachedStages> {
  const [updates, open] = await Promise.all([
    tx.activity.findMany({
      where: { projectId, type: 'construction', stage: { not: null } },
      distinct: ['stage'],
      select: { stage: true },
    }),
    tx.constructionStage.findMany({
      where: {
        status: { not: 'pending' },
        application: { projectId, status: 'implementation' },
      },
      distinct: ['stageKey'],
      select: { stageKey: true },
    }),
  ]);
  return {
    used: updates.flatMap((u) => u.stage ?? []),
    open: open.map((s) => s.stageKey),
  };
}

/**
 * The parts of a project's setup that are saved on their own (docs/MASTER_SPEC.md, "Program and
 * project setup (project configuration)"): components and their settings, the budget with its fund
 * sources, areas with their RPMs, staff access and the dawah syllabus. Every write loads the
 * project inside the caller's scope, locks its row, applies the state rule and audits, in one
 * transaction. An active project keeps what its activation needed. A volunteer reads only the
 * enabled components, the photo rule and the syllabus.
 */
export class ProjectSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly projects: ProjectsService,
    private readonly versions: PermissionVersionService,
  ) {}

  /** Loads and locks the project and refuses a write its state does not allow. */
  private async writable(tx: Tx, viewer: ProjectViewer, projectId: string, part: SetupField) {
    const project = await this.projects.locked(tx, viewer, projectId);
    const status = projectStatusOf(project.status);
    if (!editableIn(status, part)) throw new ApiError('project.read_only', 409);
    return { ...project, status };
  }

  private refuse(viewer: ProjectViewer): never {
    this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
    throw new ApiError('permission.denied', 403);
  }

  /** Staff and areas are official reads: a volunteer is refused. */
  private officialsOnly(viewer: ProjectViewer): void {
    if (viewer.principal.kind === 'volunteer') this.refuse(viewer);
  }

  /** Whether the caller acts as the program's PM (or a global role) rather than as an area RPM. */
  private programLevel(viewer: ProjectViewer, programId: string): boolean {
    const i = viewer.scope.instances;
    return i.global || i.programIds.includes(programId);
  }

  /** The caller's own area locations on this project (an RPM, or staff with an area). */
  private ownAreas(viewer: ProjectViewer, projectId: string): Set<string> {
    return new Set(
      viewer.scope.instances.areas
        .filter((a) => a.projectId === projectId || a.projectId === null)
        .map((a) => a.locationId),
    );
  }

  // ---- components

  async components(viewer: ProjectViewer, projectId: string) {
    await this.projects.get(viewer, projectId);
    const rows = await this.prisma.projectComponent.findMany({
      where: { projectId },
      orderBy: { componentKey: 'asc' },
      select: { componentKey: true, enabled: true, settings: true, updatedAt: true },
    });
    if (viewer.principal.kind === 'volunteer')
      // a volunteer sees what is switched on, and the photo rule it works by (a project-wide
      // setting kept on the distribution row, whether that component is on or not)
      return rows.flatMap((c) =>
        c.componentKey === 'distribution'
          ? [{ componentKey: c.componentKey, enabled: c.enabled, settings: c.settings }]
          : c.enabled
            ? [{ componentKey: c.componentKey, enabled: true }]
            : [],
      );
    // the public link's token is the whole access to the link: only its managers read it back
    const managesLink = await this.access.holdsOnProject(
      viewer.principal.userId,
      'form.public_link.manage',
      projectId,
    );
    return rows.map((c) => ({
      componentKey: c.componentKey,
      enabled: c.enabled,
      settings:
        c.componentKey === 'public_link' && !managesLink ? withoutToken(c.settings) : c.settings,
      etag: etagOf(c.updatedAt),
    }));
  }

  async updateComponent(
    viewer: ProjectViewer,
    projectId: string,
    componentKey: string,
    body: ComponentPatch,
    ifMatch: string | undefined,
  ) {
    if (!isComponentKey(componentKey)) throw new ApiError('permission.not_found', 404);
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const project = await this.writable(tx, viewer, projectId, 'components');
      const before = await tx.projectComponent.findUnique({
        where: { projectId_componentKey: { projectId, componentKey } },
        select: { enabled: true, settings: true, updatedAt: true },
      });
      // the application form's row is the one a project may lack: its first save creates it, as
      // naming a form does, and with no stored version there is none to compare
      if (!before && componentKey !== IDENTITY_RULES_COMPONENT)
        throw new ApiError('permission.not_found', 404);
      if (before) assertIfMatch(ifMatch, before.updatedAt);
      let settings: Prisma.InputJsonValue | undefined;
      if (body.settings !== undefined) {
        const parsed = componentSettingsSchema(componentKey).safeParse(body.settings);
        if (!parsed.success)
          throw new ApiError(
            'validation.failed',
            422,
            undefined,
            parsed.error.issues.map((i) => ({
              path: ['settings', ...i.path].join('.'),
              code: 'validation.failed',
            })),
          );
        settings = parsed.data as Prisma.InputJsonValue;
      }
      if (
        componentKey === 'dispatch_receive' &&
        settings !== undefined &&
        JSON.stringify(packageItems(settings)) !== JSON.stringify(packageItems(before?.settings)) &&
        (await tx.stockDispatch.count({ where: { projectId } })) > 0
      )
        // packages already went out with this list: a volunteer ticks what a package holds
        throw new ApiError('project.package_locked', 409);
      /** How the project's workflow is worked stage by stage, if it is. */
      const staged = async () =>
        stagedWork(
          (
            await tx.project.findUnique({
              where: { id: projectId },
              select: { workflowDefinition: { select: { key: true } } },
            })
          )?.workflowDefinition.key,
        );
      if (componentKey === STAGES_COMPONENT && settings !== undefined) {
        const work = await staged();
        // the steps around the work (its people named, its money sent, its statement verified) are
        // the workflow's own, never a stage here
        const own: readonly string[] = work?.ownSteps ?? [WORKERS_ASSIGNED_STAGE];
        if ((settings as { list?: { key: string }[] }).list?.some((s) => own.includes(s.key)))
          throw new ApiError('validation.failed', 422, undefined, [
            { path: 'settings.list', code: 'validation.option_unknown' },
          ]);
        const refusal = stagesRefusal(
          projectStages(settings),
          projectStages(before?.settings),
          await reachedStages(tx, projectId),
          work?.lastStage,
        );
        if (refusal) throw new ApiError(`project.stages_${refusal}`, 409);
      }
      // a stuck stage tells its problem in the issue log, so a project worked stage by stage keeps it on
      if (componentKey === ISSUE_LOG_COMPONENT && body.enabled === false && (await staged()))
        throw new ApiError('project.issue_log_needed', 409);
      if (componentKey === 'public_link') {
        // the link's token and form are set only by its own route, which issues a fresh token on
        // every enable and checks the form; this route only switches the link off, dropping both
        if (body.enabled || settings !== undefined)
          throw new ApiError('public.configure_through_link', 422);
        settings = { enabled: false };
      }
      if (project.status !== 'draft') {
        // an active project keeps a photo rule and valid settings for what is switched on
        const all = await tx.projectComponent.findMany({
          where: { projectId },
          select: { componentKey: true, enabled: true, settings: true },
        });
        const changed = {
          componentKey,
          enabled: body.enabled ?? before?.enabled ?? false,
          settings: settings ?? before?.settings ?? {},
        };
        const next = before
          ? all.map((c) => (c.componentKey === componentKey ? changed : c))
          : [...all, changed];
        const missing = componentsCheck(next);
        if (missing.length)
          throw new ApiError(
            'workflow.guard.project_setup_complete',
            409,
            undefined,
            missing.map((m) => ({ path: m, code: 'validation.required' })),
          );
      }
      const select = { componentKey: true, enabled: true, settings: true, updatedAt: true };
      const row = before
        ? await tx.projectComponent.update({
            where: { projectId_componentKey: { projectId, componentKey } },
            data: { enabled: body.enabled, settings, updatedBy: actor },
            select,
          })
        : await tx.projectComponent.create({
            // a row that was missing was a component switched off with no settings
            data: {
              id: uuidv7(),
              projectId,
              componentKey,
              enabled: body.enabled ?? false,
              settings: settings ?? {},
              createdBy: actor,
              updatedBy: actor,
            },
            select,
          });
      // the project's dawah flag follows its dawah component
      let rulesChange: Awaited<ReturnType<typeof writeRulesVersion>> | undefined;
      if (componentKey === 'dawah' && body.enabled !== undefined) {
        // dawah switched on in a running project adds the Local দায়ী duties to what volunteers
        // accept: the text must exist, and everyone accepts the rules again
        if (body.enabled && !before?.enabled && project.status !== 'draft') {
          const current = await tx.project.findUniqueOrThrow({
            where: { id: projectId },
            select: { rules: true, rulesVersion: true },
          });
          const rules = storedRules(current.rules);
          refuseIncompleteRules(rules, true);
          rulesChange = await writeRulesVersion(tx, projectId, rules, current.rulesVersion, actor);
        }
        await tx.project.update({
          where: { id: projectId },
          data: { dawahEnabled: body.enabled, updatedBy: actor },
        });
      }
      await this.audit.record(tx, {
        action: 'project.component_change',
        entityType: 'project',
        entityId: projectId,
        old: {
          componentKey,
          enabled: before?.enabled ?? false,
          settings: withoutToken(before?.settings ?? {}),
        },
        new: {
          componentKey,
          enabled: row.enabled,
          settings: withoutToken(row.settings),
          ...(rulesChange && {
            rulesVersion: rulesChange.version,
            consentsReset: rulesChange.consentsReset,
          }),
        },
      });
      if (componentKey === IDENTITY_RULES_COMPONENT)
        await auditIdentityRulesChange(this.audit, tx, projectId, before?.settings, row.settings);
      const { updatedAt, ...rest } = row;
      return { ...rest, etag: etagOf(updatedAt) };
    });
  }

  // ---- budget and fund sources

  /** Fund sources are budget data: only the program's PM and the roles that reach every project read them. */
  async fundSources(viewer: ProjectViewer, projectId: string) {
    this.officialsOnly(viewer);
    const { project } = await this.projects.get(viewer, projectId);
    if (!('programId' in project) || !this.programLevel(viewer, project.programId))
      this.refuse(viewer);
    return this.readFundSources(this.prisma, projectId);
  }

  private async readFundSources(db: Tx, projectId: string) {
    const rows = await db.fundSource.findMany({
      where: { projectId },
      orderBy: { id: 'asc' },
      select: { id: true, source: true, label: true, amount: true },
    });
    // a fixed order: zakat, sadaqah, general donation, then the named donors
    const rank = (source: string) => (FUND_SOURCES as readonly string[]).indexOf(source);
    return rows
      .sort((a, b) => rank(a.source) - rank(b.source))
      .map((f) => ({ source: f.source, label: f.label, amount: f.amount.toFixed(2) }));
  }

  /**
   * Sets the project's one fund, with the cost per beneficiary and the target when sent. The fund
   * is changed in place, so its id stays; its kind may change only until the project's first
   * approval, its amount always. Once a project is active its fund always equals its planned
   * budget, so a budget change comes with its fund in this one request.
   */
  async replaceFundSources(viewer: ProjectViewer, projectId: string, body: FundSources) {
    const actor = viewer.principal.userId;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const project = await this.writable(tx, viewer, projectId, 'fundSources');
        const cost =
          body.costPerBeneficiary === undefined
            ? money(project.costPerBeneficiary)
            : body.costPerBeneficiary;
        const target =
          body.targetBeneficiaries === undefined
            ? project.targetBeneficiaries
            : body.targetBeneficiaries;
        await this.projects.checkBudget(
          tx,
          projectId,
          project.status,
          cost,
          target,
          body.fundSources.map((f) => f.amount),
        );
        if (body.costPerBeneficiary !== undefined || body.targetBeneficiaries !== undefined)
          await tx.project.update({
            where: { id: projectId },
            data: { costPerBeneficiary: cost, targetBeneficiaries: target, updatedBy: actor },
          });
        await syncBudget(tx, projectId, actor);
        const before = await this.readFundSources(tx, projectId);
        // a project has one fund; one from before that rule may hold more, and keeps the one of
        // the same kind, or its first
        const existing = await tx.fundSource.findMany({
          where: { projectId },
          select: { id: true, source: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        const [wanted] = body.fundSources;
        const kept = existing.find((f) => f.source === wanted?.source) ?? existing[0];
        if (
          kept &&
          kept.source !== wanted?.source &&
          (await tx.application.count({ where: { projectId, approvedAt: { not: null } } })) > 0
        )
          throw new ApiError('project.fund_source_locked', 409);
        if (wanted && kept)
          await tx.fundSource.update({
            where: { id: kept.id },
            data: {
              source: wanted.source,
              label: wanted.label ?? null,
              amount: wanted.amount,
              updatedBy: actor,
            },
          });
        else if (wanted)
          await tx.fundSource.create({
            data: {
              id: uuidv7(),
              projectId,
              source: wanted.source,
              label: wanted.label ?? null,
              amount: wanted.amount,
              createdBy: actor,
              updatedBy: actor,
            },
          });
        const gone = existing.filter((f) => !wanted || f.id !== kept?.id).map((f) => f.id);
        if (gone.length) await tx.fundSource.deleteMany({ where: { id: { in: gone } } });
        const after = await this.readFundSources(tx, projectId);
        await this.audit.record(tx, {
          action: 'project.fund_source_change',
          entityType: 'project',
          entityId: projectId,
          old: {
            costPerBeneficiary: money(project.costPerBeneficiary),
            targetBeneficiaries: project.targetBeneficiaries,
            fundSources: before,
          },
          new: { costPerBeneficiary: cost, targetBeneficiaries: target, fundSources: after },
        });
        return after;
      });
    } catch (error) {
      // a fund source a ledger entry already uses cannot be removed
      if (isForeignKeyViolation(error)) throw new ApiError('project.fund_source_in_use', 409);
      throw error;
    }
  }

  // ---- areas

  async areas(viewer: ProjectViewer, projectId: string) {
    this.officialsOnly(viewer);
    await this.projects.get(viewer, projectId);
    return this.readAreas(this.prisma, projectId);
  }

  private async readAreas(db: Tx, projectId: string) {
    const rows = await db.projectArea.findMany({
      where: { projectId },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        locationId: true,
        rpmUserId: true,
        location: { select: { level: true, nameBn: true, nameEn: true } },
        rpmUser: { select: { displayName: true } },
      },
    });
    return rows.map((a) => ({
      id: a.id,
      locationId: a.locationId,
      level: a.location.level,
      locationName: { bn: a.location.nameBn, en: a.location.nameEn },
      rpmUserId: a.rpmUserId,
      rpmName: a.rpmUser.displayName,
    }));
  }

  async addArea(viewer: ProjectViewer, projectId: string, body: AreaCreate) {
    const actor = viewer.principal.userId;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.writable(tx, viewer, projectId, 'areas');
        const location = await tx.location.findUnique({
          where: { id: body.locationId },
          select: { level: true },
        });
        // an area is a division, or a district (a district split among RPMs)
        if (!location || !['division', 'district'].includes(location.level))
          throw new ApiError('validation.option_unknown', 422);
        const rpm = await tx.user.count({
          where: {
            id: body.rpmUserId,
            kind: 'staff',
            state: 'active',
            userRolesUser: { some: { roleKey: 'regional_program_manager', revokedAt: null } },
          },
        });
        if (!rpm) throw new ApiError('project.rpm_role_required', 422);
        const id = uuidv7();
        await tx.projectArea.create({
          data: { id, projectId, ...body, createdBy: actor, updatedBy: actor },
        });
        await this.audit.record(tx, {
          action: 'project.area_assign',
          entityType: 'project',
          entityId: projectId,
          new: { areaId: id, ...body },
        });
        return this.readAreas(tx, projectId);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ApiError('project.area_exists', 409);
      throw error;
    }
  }

  /**
   * Removes an area. An active project keeps one; an area whose location still carries staff
   * access (and no other RPM covers it) stays until that access is ended.
   */
  async removeArea(viewer: ProjectViewer, areaId: string) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.projectArea.findUnique({
        where: { id: areaId },
        select: { projectId: true },
      });
      if (!found) throw new ApiError('permission.not_found', 404);
      const project = await this.writable(tx, viewer, found.projectId, 'areas');
      // read again under the project lock: a removal at the same moment may have won
      const area = await tx.projectArea.findUnique({
        where: { id: areaId },
        select: { projectId: true, locationId: true, rpmUserId: true },
      });
      if (!area) throw new ApiError('permission.not_found', 404);
      if (project.status !== 'draft') {
        const count = await tx.projectArea.count({ where: { projectId: area.projectId } });
        if (count <= 1) throw new ApiError('validation.required', 422);
      }
      const otherRpm = await tx.projectArea.count({
        where: { projectId: area.projectId, locationId: area.locationId, id: { not: areaId } },
      });
      const staffThere = await tx.projectStaff.count({
        where: { projectId: area.projectId, areaLocationId: area.locationId, endedAt: null },
      });
      if (!otherRpm && staffThere) throw new ApiError('project.area_in_use', 409);
      await tx.projectArea.delete({ where: { id: areaId } });
      await this.audit.record(tx, {
        action: 'project.area_assign',
        entityType: 'project',
        entityId: area.projectId,
        old: { areaId, ...area },
        new: { removed: true },
      });
    });
  }

  // ---- people to assign

  /**
   * Active officials who hold a role and whose name contains the search, for the RPM of an area
   * (the PM and the global roles) or for staff access (also an RPM of the project). Names and
   * designations only, at most 20; the user list itself stays limited to the caller's scope.
   */
  async candidates(viewer: ProjectViewer, projectId: string, query: CandidateQuery) {
    this.officialsOnly(viewer);
    const { project } = await this.projects.get(viewer, projectId);
    const programLevel = 'programId' in project && this.programLevel(viewer, project.programId);
    if (
      (query.role === 'regional_program_manager' || isWholeProjectRole(query.role)) &&
      !programLevel
    )
      this.refuse(viewer);
    return this.prisma.user.findMany({
      where: {
        kind: 'staff',
        state: 'active',
        // no name: the first ones; % and _ in a name are letters, never wildcards
        ...(query.q
          ? { displayName: { contains: literalContains(query.q), mode: 'insensitive' } }
          : {}),
        userRolesUser: { some: { roleKey: query.role, revokedAt: null } },
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      take: 50,
      select: { id: true, displayName: true, designation: true },
    });
  }

  // ---- staff access

  /** The PM and the global roles see every access; an RPM or area staff the access of its areas. */
  async staff(viewer: ProjectViewer, projectId: string) {
    this.officialsOnly(viewer);
    const { project } = await this.projects.get(viewer, projectId);
    return this.staffSeenBy(
      viewer,
      { id: projectId, programId: 'programId' in project ? project.programId : null },
      this.prisma,
    );
  }

  /**
   * The staff places of a project as the caller sees them, also in the answer of a change: every
   * place for the PM and the global roles, else the places of the caller's own areas. A caller
   * whose place holds districts sees the places of that place's area, since staff are placed by
   * the project's areas.
   */
  private async staffSeenBy(
    viewer: ProjectViewer,
    project: { id: string; programId: string | null },
    db: Tx,
  ) {
    const all = await this.readStaff(db, project.id);
    if (project.programId && this.programLevel(viewer, project.programId)) return all;
    const own = new Set(
      viewer.scope.instances.areas
        .filter((a) => a.projectId === project.id || a.projectId === null)
        .map((a) => a.within ?? a.locationId),
    );
    return all.filter((s) => s.areaLocationId !== null && own.has(s.areaLocationId));
  }

  /** Starts the given districts on a staff place. */
  private async startDistricts(tx: Tx, placeId: string, locationIds: string[], actor: string) {
    if (!locationIds.length) return;
    await tx.projectStaffDistrict.createMany({
      data: locationIds.map((locationId) => ({
        id: uuidv7(),
        projectStaffId: placeId,
        locationId,
        createdBy: actor,
        updatedBy: actor,
      })),
    });
  }

  private async readStaff(db: Tx, projectId: string) {
    const rows = await db.projectStaff.findMany({
      where: { projectId, endedAt: null },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        userId: true,
        roleKey: true,
        areaLocationId: true,
        canView: true,
        canEdit: true,
        canDelete: true,
        extraPermissions: true,
        user: { select: { displayName: true } },
        districts: {
          where: { endedAt: null },
          orderBy: { locationId: 'asc' },
          select: { locationId: true },
        },
      },
    });
    return rows.map(({ user, districts, ...s }) => ({
      ...s,
      districtIds: districts.map((d) => d.locationId),
      displayName: user.displayName,
      endedAt: null,
    }));
  }

  /**
   * The districts of a staff place must lie inside its area (docs/security/RBAC.md, "Data scopes
   * and their resolution"): each a district whose parent is the area, and none without an area.
   */
  private async assertDistricts(
    db: Tx,
    areaLocationId: string | null | undefined,
    districtIds: readonly string[],
  ): Promise<string[]> {
    const wanted = [...new Set(districtIds)];
    if (!wanted.length) return wanted;
    const inside = areaLocationId
      ? await db.location.count({
          where: { id: { in: wanted }, level: 'district', parentId: areaLocationId },
        })
      : 0;
    if (inside !== wanted.length)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'districtIds', code: 'validation.option_unknown' },
      ]);
    return wanted;
  }

  async addStaff(viewer: ProjectViewer, projectId: string, body: StaffCreate) {
    const actor = viewer.principal.userId;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const project = await this.writable(tx, viewer, projectId, 'staff');
        if (!this.programLevel(viewer, project.programId)) {
          // an RPM gives view and edit, only in its own areas of this project
          const own = this.ownAreas(viewer, projectId);
          if (body.canDelete || !body.areaLocationId || !own.has(body.areaLocationId))
            this.refuse(viewer);
        }
        if (body.areaLocationId) {
          const inProject = await tx.projectArea.count({
            where: { projectId, locationId: body.areaLocationId },
          });
          if (!inProject) throw new ApiError('validation.option_unknown', 422);
        }
        // only the field officials who work under an RPM get project access, and the Procurement
        // Team where houses are built
        const holds = await tx.user.count({
          where: {
            id: body.userId,
            kind: 'staff',
            state: 'active',
            userRolesUser: { some: { roleKey: body.roleKey, revokedAt: null } },
          },
        });
        if (!holds || !staffAccessRolesOf(project.workflowDefinition.key).includes(body.roleKey))
          throw new ApiError('project.staff_role_required', 422);
        const districtIds = await this.assertDistricts(tx, body.areaLocationId, body.districtIds);
        const id = uuidv7();
        await tx.projectStaff.create({
          data: {
            id,
            projectId,
            userId: body.userId,
            roleKey: body.roleKey,
            areaLocationId: body.areaLocationId ?? null,
            canView: body.canView,
            canEdit: body.canEdit,
            canDelete: body.canDelete,
            grantedBy: actor,
            createdBy: actor,
            updatedBy: actor,
          },
        });
        await this.startDistricts(tx, id, districtIds, actor);
        const change = { projectId, staffAccess: { id, ...body, districtIds } };
        await this.versions.bump(tx, body.userId, { action: 'permission_change', new: change });
        // the project's own audit trail shows who got access too
        await this.audit.record(tx, {
          action: 'permission_change',
          entityType: 'project',
          entityId: projectId,
          new: change,
        });
        return this.staffSeenBy(viewer, project, tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ApiError('project.staff_exists', 409);
      throw error;
    }
  }

  /**
   * Replaces the districts of a staff place: the ones left out are ended, the new ones start, and
   * an empty list gives the whole area back. It changes whom the person reaches, so it is a
   * permission change of that person, audited on the person and on the project; an RPM changes
   * only the places of its own areas.
   */
  async replaceStaffDistricts(viewer: ProjectViewer, assignmentId: string, body: StaffDistricts) {
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.projectStaff.findUnique({
        where: { id: assignmentId },
        select: { projectId: true },
      });
      if (!found) throw new ApiError('permission.not_found', 404);
      const project = await this.writable(tx, viewer, found.projectId, 'staff');
      const place = await tx.projectStaff.findFirst({
        where: { id: assignmentId, endedAt: null },
        select: {
          userId: true,
          areaLocationId: true,
          districts: {
            where: { endedAt: null },
            orderBy: { locationId: 'asc' },
            select: { id: true, locationId: true },
          },
        },
      });
      if (!place) throw new ApiError('permission.not_found', 404);
      if (!this.programLevel(viewer, project.programId)) {
        const own = this.ownAreas(viewer, found.projectId);
        if (!place.areaLocationId || !own.has(place.areaLocationId)) this.refuse(viewer);
      }
      const wanted = (
        await this.assertDistricts(tx, place.areaLocationId, body.districtIds)
      ).sort();
      const held = place.districts.map((d) => d.locationId);
      const gone = place.districts.filter((d) => !wanted.includes(d.locationId));
      const added = wanted.filter((locationId) => !held.includes(locationId));
      if (gone.length)
        await tx.projectStaffDistrict.updateMany({
          where: { id: { in: gone.map((d) => d.id) }, endedAt: null },
          data: { endedAt: new Date(), updatedBy: actor },
        });
      await this.startDistricts(tx, assignmentId, added, actor);
      const change = {
        old: { projectId: found.projectId, staffAccess: { id: assignmentId, districtIds: held } },
        new: { projectId: found.projectId, staffAccess: { id: assignmentId, districtIds: wanted } },
      };
      // the person's sessions refresh only when the districts did change; the request is written
      // to the project's trail either way
      if (gone.length || added.length)
        await this.versions.bump(tx, place.userId, { action: 'permission_change', ...change });
      await this.audit.record(tx, {
        action: 'permission_change',
        entityType: 'project',
        entityId: found.projectId,
        ...change,
      });
      return this.staffSeenBy(viewer, project, tx);
    });
  }

  /**
   * Ends a staff member's access, with a reason. Ending access protects the project's data, so it
   * is allowed in every state, a closed project included; an RPM ends only the access of its areas.
   */
  async endStaff(viewer: ProjectViewer, assignmentId: string, reason: string) {
    const actor = viewer.principal.userId;
    await this.prisma.$transaction(async (tx) => {
      const found = await tx.projectStaff.findUnique({
        where: { id: assignmentId },
        select: { projectId: true },
      });
      if (!found) throw new ApiError('permission.not_found', 404);
      const project = await this.projects.locked(tx, viewer, found.projectId);
      const assignment = await tx.projectStaff.findFirst({
        where: { id: assignmentId, endedAt: null },
        select: { projectId: true, userId: true, areaLocationId: true, roleKey: true },
      });
      if (!assignment) throw new ApiError('permission.not_found', 404);
      if (!this.programLevel(viewer, project.programId)) {
        const own = this.ownAreas(viewer, assignment.projectId);
        if (!assignment.areaLocationId || !own.has(assignment.areaLocationId)) this.refuse(viewer);
      }
      const ended = await tx.projectStaff.updateMany({
        where: { id: assignmentId, endedAt: null },
        data: { endedAt: new Date(), updatedBy: actor },
      });
      if (ended.count === 0) throw new ApiError('permission.not_found', 404);
      const change = {
        old: { projectId: assignment.projectId, staffAccess: { id: assignmentId, ...assignment } },
        new: { projectId: assignment.projectId, staffAccess: null },
      };
      await this.versions.bump(tx, assignment.userId, {
        action: 'permission_change',
        ...change,
        reason,
      });
      await this.audit.record(tx, {
        action: 'permission_change',
        entityType: 'project',
        entityId: assignment.projectId,
        ...change,
        reason,
      });
    });
  }

  // ---- syllabus

  async syllabus(viewer: ProjectViewer, projectId: string) {
    await this.projects.get(viewer, projectId);
    return this.readSyllabus(this.prisma, projectId);
  }

  private async readSyllabus(db: Tx, projectId: string) {
    const rows = await db.dawahSyllabusTopic.findMany({
      where: { projectId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, titleBn: true, titleEn: true },
    });
    return rows.map((t) => ({ id: t.id, title: { bn: t.titleBn, en: t.titleEn } }));
  }

  /** Replaces the topic list in its order; a topic sent with its id keeps that id. */
  async replaceSyllabus(viewer: ProjectViewer, projectId: string, body: Syllabus) {
    const actor = viewer.principal.userId;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.writable(tx, viewer, projectId, 'syllabus');
        const before = await this.readSyllabus(tx, projectId);
        const known = new Set(before.map((t) => t.id));
        const keep = new Set(body.topics.flatMap((t) => (t.id && known.has(t.id) ? [t.id] : [])));
        await tx.dawahSyllabusTopic.deleteMany({
          where: { projectId, id: { notIn: [...keep] } },
        });
        for (const [index, topic] of body.topics.entries()) {
          const data = {
            titleBn: topic.title.bn,
            titleEn: topic.title.en,
            sortOrder: index + 1,
            updatedBy: actor,
          };
          if (topic.id && keep.has(topic.id))
            await tx.dawahSyllabusTopic.update({ where: { id: topic.id }, data });
          else
            await tx.dawahSyllabusTopic.create({
              data: { id: uuidv7(), projectId, ...data, createdBy: actor },
            });
        }
        const after = await this.readSyllabus(tx, projectId);
        await this.audit.record(tx, {
          action: 'project.configure',
          entityType: 'project',
          entityId: projectId,
          old: { syllabus: before },
          new: { syllabus: after },
        });
        return after;
      });
    } catch (error) {
      // a topic that classes or progress already refer to cannot be removed
      if (isForeignKeyViolation(error)) throw new ApiError('project.topic_in_use', 409);
      throw error;
    }
  }
}
