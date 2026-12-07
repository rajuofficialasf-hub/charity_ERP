import { describe, expect, it } from 'vitest';
import type { EffectiveGrant, PanelOverride } from './effective.js';
import {
  applicationWhere,
  applyInstanceRevokes,
  beneficiaryRowsProjectWhere,
  beneficiaryNearWhere,
  beneficiaryWhere,
  holdsPermission,
  makeScope,
  mediaReferralWhere,
  NO_INSTANCES,
  programWhere,
  projectWhere,
  type ScopeInstances,
  userWhere,
  volunteerWhere,
} from './scope.js';

const grant = (over: Partial<EffectiveGrant>): EffectiveGrant => ({
  permission: 'application.view',
  scopeType: 'REGION',
  scopeRef: null,
  condition: null,
  source: 'role_default',
  projectId: null,
  ...over,
});

const revoke = (over: Partial<PanelOverride>): PanelOverride => ({
  id: 'r1',
  permission: 'application.view',
  effect: 'revoke',
  scopeType: 'REGION',
  scopeRef: null,
  condition: null,
  expiresAt: null,
  ...over,
});

/** Only an application that stands reaches its person: a deleted one reaches nobody. */
const SENT = { status: { not: 'deleted' } };
const P1 = '00000000-0000-7000-8000-0000000000a1';
const P2 = '00000000-0000-7000-8000-0000000000b2';
const DHAKA = '00000000-0000-7000-8000-0000000000d1';
const RANGPUR = '00000000-0000-7000-8000-0000000000d2';

// Scope resolution (docs/security/RBAC.md, "Data scopes and their resolution" and "Server-side
// enforcement").
describe('scope instances', () => {
  const instances = (): ScopeInstances => ({
    global: false,
    self: false,
    programIds: [P1, P2],
    projectIds: [P1, P2],
    areas: [
      { projectId: P1, locationId: DHAKA },
      { projectId: P1, locationId: RANGPUR },
      { projectId: P2, locationId: DHAKA },
    ],
    volunteerAreas: [{ projectId: P1, locationId: DHAKA }],
    revokedProjectIds: [],
    revokedProgramIds: [],
    revokedLocationIds: [],
  });

  it('subtracts a revoked region, project and program from the resolved instances', () => {
    const region = applyInstanceRevokes(instances(), [revoke({ scopeRef: DHAKA })]);
    expect(region.areas).toEqual([{ projectId: P1, locationId: RANGPUR }]);
    const project = applyInstanceRevokes(instances(), [
      revoke({ scopeType: 'PROJECT', scopeRef: P1 }),
    ]);
    expect(project.projectIds).toEqual([P2]);
    expect(project.areas).toEqual([{ projectId: P2, locationId: DHAKA }]);
    const program = applyInstanceRevokes(instances(), [
      revoke({ scopeType: 'PROGRAM', scopeRef: P2 }),
    ]);
    expect(program.programIds).toEqual([P1]);
  });

  it('removes the projects and areas of a revoked program', () => {
    const program = applyInstanceRevokes(
      instances(),
      [revoke({ scopeType: 'PROGRAM', scopeRef: P2 })],
      [P1],
    );
    expect(program.projectIds).toEqual([P2]);
    expect(program.areas).toEqual([{ projectId: P2, locationId: DHAKA }]);
    expect(program.volunteerAreas).toEqual([]);
  });

  it('keeps the revoked projects and programs for the filters', () => {
    const revoked = applyInstanceRevokes(
      instances(),
      [
        revoke({ scopeType: 'PROJECT', scopeRef: P2 }),
        revoke({ scopeType: 'PROGRAM', scopeRef: P2 }),
        revoke({ scopeType: 'PROJECT', scopeRef: null }),
      ],
      [P1],
    );
    expect(revoked.revokedProjectIds).toEqual([P2, P1]);
    expect(revoked.revokedProgramIds).toEqual([P2]);
    // a PROJECT revoke does not touch the program of the project: the filters leave it out instead
    const project = applyInstanceRevokes(instances(), [
      revoke({ scopeType: 'PROJECT', scopeRef: P1 }),
    ]);
    expect(project.programIds).toEqual([P1, P2]);
    expect(project.revokedProjectIds).toEqual([P1]);
    expect(project.revokedProgramIds).toEqual([]);
  });
});

// A project revoke beats every grant source (docs/security/RBAC.md, "Permission panel").
describe('the revoked projects in every filter', () => {
  const R = '00000000-0000-7000-8000-0000000000c3';
  const outside = { id: { notIn: [R] } };
  const scope = (entity: string, i: Partial<ScopeInstances>) =>
    makeScope('actor', 'application.view_official_section', entity, {
      ...NO_INSTANCES,
      revokedProjectIds: [R],
      ...i,
    });

  it("leaves the revoked project out of the PM's program, an area and GLOBAL", () => {
    expect(projectWhere(scope('project', { programIds: [P1] }))).toEqual({
      AND: [{ OR: [{ programId: { in: [P1] } }] }, outside],
    });
    expect(
      projectWhere(scope('project', { areas: [{ projectId: null, locationId: DHAKA }] })),
    ).toEqual({
      AND: [{ OR: [{ projectAreasProject: { some: { locationId: DHAKA } } }] }, outside],
    });
    expect(projectWhere(scope('project', { global: true }))).toEqual(outside);
    // still nothing without an instance
    expect(projectWhere(scope('project', {}))).toEqual({ id: { in: [] } });
  });

  it('builds the program filter on the project filter and hides a revoked program at GLOBAL', () => {
    const w = programWhere(scope('program', { projectIds: [P2] })) as {
      OR: { projectsProgram: { some: unknown } }[];
    };
    expect(w.OR[0]!.projectsProgram.some).toEqual({
      AND: [{ OR: [{ id: { in: [P2] } }] }, outside],
    });
    expect(programWhere(scope('program', { global: true, revokedProgramIds: [P1] }))).toEqual({
      id: { notIn: [P1] },
    });
    expect(programWhere(scope('program', { global: true }))).toEqual({});
  });

  it('closes only the path through the revoked project for users', () => {
    const w = userWhere(
      scope('user', { programIds: [P1], areas: [{ projectId: null, locationId: DHAKA }] }),
    ) as { OR: unknown[] };
    // the home program is not reached through a project
    expect(w.OR).toContainEqual({ homeProgramId: { in: [P1] } });
    expect(w.OR).toContainEqual({
      projectStaffUser: {
        some: { endedAt: null, project: { programId: { in: [P1] }, ...outside } },
      },
    });
    expect(w.OR).toContainEqual({
      projectAreasRpmUser: { some: { locationId: DHAKA, projectId: { notIn: [R] } } },
    });
    // GLOBAL reaches every person directly, never through a project
    expect(userWhere(scope('user', { global: true }))).toEqual({});
  });

  it('leaves the revoked project out of the volunteer and beneficiary filters', () => {
    // a volunteer is reached through the areas alone: the revoke drops the revoked project's
    const kept = applyInstanceRevokes(
      {
        ...NO_INSTANCES,
        programIds: [P1],
        areas: [
          { projectId: P2, locationId: DHAKA },
          { projectId: R, locationId: RANGPUR },
        ],
      },
      [],
      [R],
    );
    expect(volunteerWhere(makeScope('actor', 'volunteer.view_all', 'volunteer', kept))).toEqual({
      OR: ['divisionId', 'districtId', 'upazilaId', 'unionId'].map((column) => ({
        [column]: { in: [DHAKA] },
      })),
    });
    expect(beneficiaryWhere(scope('beneficiary', { programIds: [P1] }))).toEqual({
      OR: [
        {
          applicationsBeneficiary: {
            some: { project: { programId: { in: [P1] } }, projectId: { notIn: [R] }, ...SENT },
          },
        },
      ],
    });
    // the rows inside a profile: no limit at GLOBAL or for an area, except the revoked project
    expect(beneficiaryRowsProjectWhere(scope('beneficiary', { global: true }))).toEqual(outside);
    expect(
      beneficiaryRowsProjectWhere(
        scope('beneficiary', { areas: [{ projectId: null, locationId: RANGPUR }] }),
      ),
    ).toEqual(outside);
  });
});

// A revoke of an area under a broader grant: a district inside a region, an area under GLOBAL, a
// program or a project (docs/security/RBAC.md, "Permission panel").
describe('the revoked locations in every filter', () => {
  const DISTRICT = '00000000-0000-7000-8000-0000000000e1';
  const UNION = '00000000-0000-7000-8000-0000000000e2';
  const inRevoked = (ids: string[]) => ({
    NOT: {
      OR: [
        { divisionId: { in: ids } },
        { districtId: { in: ids } },
        { upazilaId: { in: ids } },
        { unionId: { in: ids } },
      ],
    },
  });
  const scope = (entity: string, i: Partial<ScopeInstances>) =>
    makeScope('actor', 'application.view', entity, {
      ...NO_INSTANCES,
      revokedLocationIds: [DISTRICT],
      ...i,
    });

  it('keeps a district revoked under a region, and an area revoked under GLOBAL', () => {
    const region: ScopeInstances = {
      ...NO_INSTANCES,
      areas: [{ projectId: P1, locationId: DHAKA }],
    };
    const narrowed = applyInstanceRevokes(region, [
      revoke({ scopeType: 'DISTRICT', scopeRef: DISTRICT }),
      revoke({ scopeType: 'UNION', scopeRef: UNION }),
      // a scope type without an instance removes every grant of that type, not one place
      revoke({ scopeType: 'UPAZILA', scopeRef: null }),
    ]);
    // the region stays: the district is taken out of it by the filters
    expect(narrowed.areas).toEqual(region.areas);
    expect(narrowed.revokedLocationIds).toEqual([DISTRICT, UNION]);
    const everywhere = applyInstanceRevokes({ ...NO_INSTANCES, global: true }, [
      revoke({ scopeRef: DHAKA }),
    ]);
    expect(everywhere.global).toBe(true);
    expect(everywhere.revokedLocationIds).toEqual([DHAKA]);
  });

  it('leaves the applications placed there out of a region, a program, a project and GLOBAL', () => {
    const placed = {
      NOT: {
        OR: [
          { regionLocationId: { in: [DISTRICT] } },
          { districtId: { in: [DISTRICT] } },
          { unionId: { in: [DISTRICT] } },
          { union: { parentId: { in: [DISTRICT] } } },
        ],
      },
    };
    expect(applicationWhere(scope('application', { global: true }))).toEqual({
      AND: [{}, placed],
    });
    for (const i of [
      { areas: [{ projectId: P1, locationId: DHAKA }] },
      { programIds: [P1] },
      { projectIds: [P1] },
    ]) {
      const w = applicationWhere(scope('application', i)) as { AND: unknown[] };
      expect(w.AND).toHaveLength(3);
      expect(w.AND[2]).toEqual(placed);
    }
    // a revoked project and a revoked location together
    const both = applicationWhere(
      scope('application', { global: true, revokedProjectIds: [P2] }),
    ) as { AND: unknown[] };
    expect(both.AND).toEqual([{ projectId: { notIn: [P2] } }, placed]);
    // nothing is reached without an instance, with or without a revoke
    expect(applicationWhere(scope('application', {}))).toEqual({ id: { in: [] } });
  });

  it('leaves the beneficiaries and the volunteers whose address is there out of every grant', () => {
    const outside = inRevoked([DISTRICT]);
    expect(beneficiaryWhere(scope('beneficiary', { global: true }))).toEqual(outside);
    expect(volunteerWhere(scope('volunteer', { global: true }))).toEqual(outside);
    const region = { areas: [{ projectId: null, locationId: DHAKA }] };
    for (const w of [
      beneficiaryWhere(scope('beneficiary', region)),
      volunteerWhere(scope('volunteer', region)),
      beneficiaryWhere(scope('beneficiary', { programIds: [P1] })),
      beneficiaryWhere(scope('beneficiary', { projectIds: [P1] })),
    ]) {
      const and = (w as { AND: unknown[] }).AND;
      expect(and).toHaveLength(2);
      expect(and[1]).toEqual(outside);
    }
    expect(beneficiaryWhere(scope('beneficiary', {}))).toEqual({ id: { in: [] } });
    expect(volunteerWhere(scope('volunteer', {}))).toEqual({ id: { in: [] } });
  });

  it('leaves out the volunteers living there, and no official, whose account names no area', () => {
    const outside = { NOT: { volunteersUser: { is: { OR: inRevoked([DISTRICT]).NOT.OR } } } };
    expect(userWhere(scope('user', { global: true }))).toEqual(outside);
    const w = userWhere(scope('user', { programIds: [P1] })) as { AND: unknown[] };
    expect(w.AND).toHaveLength(2);
    expect(w.AND[1]).toEqual(outside);
    expect(userWhere(scope('user', {}))).toEqual({ id: { in: [] } });
  });

  it('changes no filter while no location is revoked', () => {
    const none = (entity: string, i: Partial<ScopeInstances>) =>
      makeScope('actor', 'application.view', entity, { ...NO_INSTANCES, ...i });
    expect(applicationWhere(none('application', { global: true }))).toEqual({});
    expect(beneficiaryWhere(none('beneficiary', { global: true }))).toEqual({});
    expect(volunteerWhere(none('volunteer', { global: true }))).toEqual({});
    expect(userWhere(none('user', { global: true }))).toEqual({});
    expect(beneficiaryWhere(none('beneficiary', { projectIds: [P1] }))).toEqual({
      OR: [{ applicationsBeneficiary: { some: { projectId: { in: [P1] }, ...SENT } } }],
    });
  });
});

describe('holding a permission', () => {
  it('passes authenticated callers and the entity and workflow markers, denies unheld names', () => {
    const grants = [grant({}), grant({ permission: 'session.revoke_own', scopeType: 'SELF' })];
    expect(holdsPermission('authenticated', grants)).toBe(true);
    expect(holdsPermission('application.view', grants)).toBe(true);
    expect(holdsPermission('session.revoke_own', grants)).toBe(true);
    expect(holdsPermission('permission.view', grants)).toBe(false);
    // the file service decides an `entity` route per file; the workflow
    // engine decides a `workflow` route per transition, with the permission the template names
    expect(holdsPermission('entity', grants)).toBe(true);
    expect(holdsPermission('workflow', grants)).toBe(true);
    expect(holdsPermission('public', grants)).toBe(false);
  });
});

describe('the application filter', () => {
  const where = (i: Partial<ScopeInstances>) =>
    applicationWhere(
      makeScope('actor', 'application.review', 'application', { ...NO_INSTANCES, ...i }),
    );
  const placedIn = (...locationIds: string[]) => ({
    OR: [
      { regionLocationId: { in: locationIds } },
      { districtId: { in: locationIds } },
      { unionId: { in: locationIds } },
      { union: { parentId: { in: locationIds } } },
    ],
  });

  it('reaches every application at GLOBAL but the revoked projects, and none without an instance', () => {
    expect(where({ global: true })).toEqual({});
    expect(where({ global: true, revokedProjectIds: [P2] })).toEqual({
      projectId: { notIn: [P2] },
    });
    expect(where({})).toEqual({ id: { in: [] } });
  });

  it('keeps an area inside its project, so a region held in one project reaches no other project', () => {
    const w = where({
      areas: [
        { projectId: P1, locationId: DHAKA },
        { projectId: null, locationId: RANGPUR },
      ],
    }) as { AND: [{ OR: unknown[] }, unknown] };
    expect(w.AND[0].OR).toEqual([placedIn(RANGPUR), { AND: [{ projectId: P1 }, placedIn(DHAKA)] }]);
  });

  it('compares the places of many areas in one filter per set of places, not one per area', () => {
    const DISTRICT = '00000000-0000-7000-8000-0000000000e1';
    const UNION = '00000000-0000-7000-8000-0000000000e2';
    const w = where({
      areas: [
        { projectId: P1, locationId: DHAKA },
        { projectId: null, locationId: RANGPUR },
        { projectId: P1, locationId: DISTRICT },
        { projectId: null, locationId: UNION },
        { projectId: P2, locationId: DHAKA },
      ],
      revokedLocationIds: [DISTRICT, UNION],
    }) as { AND: [{ OR: unknown[] }, unknown, unknown] };
    expect(w.AND[0].OR).toEqual([
      placedIn(RANGPUR, UNION),
      { AND: [{ projectId: P1 }, placedIn(DHAKA, DISTRICT)] },
      { AND: [{ projectId: P2 }, placedIn(DHAKA)] },
    ]);
    expect(w.AND[2]).toEqual({ NOT: placedIn(DISTRICT, UNION) });
  });

  it('compares the projects that hold the same places in one filter', () => {
    const P3 = '00000000-0000-7000-8000-0000000000e3';
    const w = where({
      areas: [
        { projectId: P1, locationId: DHAKA },
        { projectId: P2, locationId: RANGPUR },
        { projectId: P2, locationId: DHAKA },
        { projectId: P3, locationId: DHAKA },
        { projectId: P1, locationId: RANGPUR },
      ],
    }) as { AND: [{ OR: unknown[] }, unknown] };
    expect(w.AND[0].OR).toEqual([
      { AND: [{ projectId: { in: [P1, P2] } }, placedIn(DHAKA, RANGPUR)] },
      { AND: [{ projectId: P3 }, placedIn(DHAKA)] },
    ]);
  });

  it('adds up SELF, programs and projects into one OR', () => {
    const w = where({
      self: true,
      own: { volunteerIds: ['vol-a'], teamLeads: [] },
      programIds: [P1],
      projectIds: [P2],
    }) as { AND: [{ OR: unknown[] }, unknown] };
    expect(w.AND[0].OR).toEqual([
      { ownerVolunteerId: { in: ['vol-a'] } },
      { createdByUserId: 'actor', ownerVolunteerId: null },
      { project: { programId: { in: [P1] } } },
      { projectId: { in: [P2] } },
    ]);
  });

  it('keeps a creator on an application only while its owner is their team lead on that project', () => {
    const w = where({
      self: true,
      own: { volunteerIds: ['vol-a'], teamLeads: [{ projectId: P1, leadVolunteerId: 'lead-a' }] },
    }) as { AND: [{ OR: unknown[] }, unknown] };
    expect(w.AND[0].OR).toEqual([
      { ownerVolunteerId: { in: ['vol-a'] } },
      { createdByUserId: 'actor', ownerVolunteerId: null },
      { createdByUserId: 'actor', projectId: P1, ownerVolunteerId: 'lead-a' },
    ]);
    // with no team place left, only what the caller's own volunteer owns stays
    const alone = where({ self: true }) as { AND: [{ OR: unknown[] }, unknown] };
    expect(alone.AND[0].OR).not.toContainEqual({ createdByUserId: 'actor' });
  });

  it("compares the owner by the caller's volunteer ids, so an index finds the rows", () => {
    // a person with no volunteer owns none: the list is empty, never a filter left out
    const none = where({ self: true }) as { AND: [{ OR: unknown[] }, unknown] };
    expect(none.AND[0].OR[0]).toEqual({ ownerVolunteerId: { in: [] } });
    expect(JSON.stringify(none)).not.toContain('ownerVolunteer"');
  });
});

describe('the user filter', () => {
  const none = NO_INSTANCES;
  const where = (i: Partial<ScopeInstances>) =>
    userWhere(makeScope('actor', 'permission.view', 'user', { ...none, ...i }));

  it('reaches everyone at GLOBAL and nobody without an instance', () => {
    expect(where({ global: true })).toEqual({});
    expect(where({})).toEqual({ id: { in: [] } });
  });

  it('adds up several scopes into one OR', () => {
    const self = where({ self: true }) as { OR: unknown[] };
    const both = where({
      self: true,
      programIds: [P1],
      areas: [{ projectId: null, locationId: DHAKA }],
    }) as {
      OR: unknown[];
    };
    expect(self.OR).toEqual([{ id: 'actor' }]);
    expect(both.OR).toContainEqual({ id: 'actor' });
    expect(both.OR).toContainEqual({ homeProgramId: { in: [P1] } });
  });

  it('reaches no official through an area alone: an account names no area', () => {
    for (const projectId of [null, P1]) {
      const w = where({ areas: [{ projectId, locationId: DHAKA }] });
      expect(JSON.stringify(w)).not.toContain('homeDivision');
      // the three ways an area reaches a person, each through a project
      expect((w as { OR: unknown[] }).OR).toHaveLength(3);
    }
  });

  it('keeps an area inside its project when the area names one', () => {
    const bound = where({ areas: [{ projectId: P1, locationId: DHAKA }] }) as { OR: unknown[] };
    expect(bound.OR).toContainEqual({
      projectAreasRpmUser: { some: { locationId: DHAKA, projectId: P1 } },
    });
  });

  it('reads a district of a staff place on the place area for colleagues, and in the district for volunteers', () => {
    const DISTRICT = '00000000-0000-7000-8000-0000000000e1';
    const w = where({ areas: [{ projectId: P1, locationId: DISTRICT, within: DHAKA }] }) as {
      OR: unknown[];
    };
    expect(w.OR).toEqual([
      { projectStaffUser: { some: { endedAt: null, areaLocationId: DHAKA, projectId: P1 } } },
      {
        volunteersUser: {
          is: {
            projectVolunteersVolunteer: {
              some: {
                AND: [
                  { endedAt: null, projectId: P1 },
                  {
                    OR: [
                      { regionLocationId: DISTRICT },
                      { regionLocationId: DHAKA, volunteer: { districtId: DISTRICT } },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
      { projectAreasRpmUser: { some: { locationId: DHAKA, projectId: P1 } } },
    ]);
  });

  it('reaches through an extra area the volunteers living there, and every volunteer for the whole country', () => {
    const area = where({ volunteerLocations: [DHAKA] }) as { OR: unknown[] };
    expect(area.OR).toEqual([
      {
        volunteersUser: {
          is: {
            OR: ['divisionId', 'districtId', 'upazilaId', 'unionId'].map((column) => ({
              [column]: { in: [DHAKA] },
            })),
          },
        },
      },
    ]);
    expect(where({ everyVolunteer: true, volunteerLocations: [DHAKA] })).toEqual({
      OR: [{ kind: 'volunteer' }],
    });
    expect(where({ volunteerLocations: [] })).toEqual({ id: { in: [] } });
  });

  it('drops an extra area of a revoked location', () => {
    const kept = applyInstanceRevokes({ ...NO_INSTANCES, volunteerLocations: [DHAKA, RANGPUR] }, [
      revoke({ scopeRef: DHAKA }),
    ]);
    expect(kept.volunteerLocations).toEqual([RANGPUR]);
  });

  it('reaches only volunteers through a volunteer area', () => {
    const v = where({ volunteerAreas: [{ projectId: P1, locationId: DHAKA }] }) as {
      OR: unknown[];
    };
    expect(v.OR).toHaveLength(1);
    expect(JSON.stringify(v.OR[0])).toContain('volunteersUser');
  });
});

describe('the program filter', () => {
  const where = (i: Partial<ScopeInstances>) =>
    programWhere(makeScope('actor', 'program.view', 'program', { ...NO_INSTANCES, ...i }));

  it('reaches every program at GLOBAL and none without an instance', () => {
    expect(where({ global: true })).toEqual({});
    expect(where({})).toEqual({ id: { in: [] } });
  });

  it('reaches the own programs and the programs of the projects reached', () => {
    expect(where({ programIds: [P1] })).toEqual({ OR: [{ id: { in: [P1] } }] });
    const w = where({ projectIds: [P2], areas: [{ projectId: P1, locationId: DHAKA }] }) as {
      OR: { projectsProgram: { some: unknown } }[];
    };
    expect(w.OR).toHaveLength(1);
    expect(w.OR[0]!.projectsProgram.some).toEqual({
      OR: [{ id: { in: [P2] } }, { id: P1 }],
    });
  });
});

describe('the project filter', () => {
  const where = (i: Partial<ScopeInstances>) =>
    projectWhere(
      makeScope('actor', 'project.volunteer_grant.manage', 'project', { ...NO_INSTANCES, ...i }),
    );

  it('reaches every project at GLOBAL and none without an instance', () => {
    expect(where({ global: true })).toEqual({});
    expect(where({ self: true })).toEqual({ id: { in: [] } });
  });

  it('adds up programs, projects and areas', () => {
    const w = where({
      programIds: [P1],
      projectIds: [P2],
      areas: [
        { projectId: P1, locationId: DHAKA },
        { projectId: null, locationId: RANGPUR },
      ],
    }) as { OR: unknown[] };
    expect(w.OR).toEqual([
      { programId: { in: [P1] } },
      { id: { in: [P2] } },
      { id: P1 },
      { projectAreasProject: { some: { locationId: RANGPUR } } },
    ]);
  });
});

describe('the volunteer filter by address', () => {
  const none = NO_INSTANCES;
  const where = (i: Partial<ScopeInstances>) =>
    volunteerWhere(makeScope('actor', 'registration.approve', 'volunteer', { ...none, ...i }));
  const DISTRICT = '01890000-0000-7000-8000-0000000000d1';

  it('reaches every volunteer at GLOBAL and none without an instance', () => {
    expect(where({ global: true })).toEqual({});
    expect(where({})).toEqual({ id: { in: [] } });
  });

  it('REGION reaches volunteers whose division, district, upazila or union is a region of the caller', () => {
    const region = where({ areas: [{ projectId: P1, locationId: DHAKA }] }) as { OR: unknown[] };
    for (const column of ['divisionId', 'districtId', 'upazilaId', 'unionId'])
      expect(region.OR).toContainEqual({ [column]: { in: [DHAKA] } });
  });

  it('a split district reaches the volunteers of that district only', () => {
    const split = where({ areas: [{ projectId: P1, locationId: DISTRICT }] }) as { OR: unknown[] };
    expect(split.OR).toContainEqual({ districtId: { in: [DISTRICT] } });
    expect(JSON.stringify(split)).not.toContain(DHAKA);
  });

  it('reaches nobody through a program or a project that brought no area of a project at work', () => {
    // the scope's resolution turns a program or a project into those areas; the filter reads them
    expect(where({ programIds: [P1] })).toEqual({ id: { in: [] } });
    expect(where({ projectIds: [P2] })).toEqual({ id: { in: [] } });
    const withArea = where({ programIds: [P1], areas: [{ projectId: P2, locationId: DHAKA }] });
    expect((withArea as { OR: unknown[] }).OR).toContainEqual({ divisionId: { in: [DHAKA] } });
  });

  it('SELF reaches the own volunteer row', () => {
    expect(where({ self: true })).toEqual({ OR: [{ userId: 'actor' }] });
  });
});

describe('beneficiaryWhere and the rows inside a profile', () => {
  const none: ScopeInstances = { ...NO_INSTANCES, programIds: [], projectIds: [], areas: [] };
  const scope = (i: Partial<ScopeInstances>) =>
    makeScope('actor', 'beneficiary.view_all', 'beneficiary', { ...none, ...i });

  it('reaches every beneficiary at GLOBAL and none without an instance or for SELF', () => {
    expect(beneficiaryWhere(scope({ global: true }))).toEqual({});
    expect(beneficiaryWhere(scope({}))).toEqual({ id: { in: [] } });
    expect(beneficiaryWhere(scope({ self: true }))).toEqual({ id: { in: [] } });
  });

  it('reaches an area of a project through an application of that project placed there', () => {
    const placed = (locationId: string) => [
      { regionLocationId: locationId },
      { districtId: locationId },
      { unionId: locationId },
      { union: { parentId: locationId } },
    ];
    expect(
      beneficiaryWhere(
        scope({
          areas: [
            { projectId: P1, locationId: DHAKA },
            { projectId: P2, locationId: RANGPUR },
          ],
        }),
      ),
    ).toEqual({
      OR: [
        {
          applicationsBeneficiary: {
            some: { projectId: { in: [P1] }, ...SENT, OR: placed(DHAKA) },
          },
        },
        {
          applicationsBeneficiary: {
            some: { projectId: { in: [P2] }, ...SENT, OR: placed(RANGPUR) },
          },
        },
      ],
    });
  });

  it('compares the one place of the application the level of an area names, across its projects', () => {
    const held = (level: string) =>
      beneficiaryWhere(
        scope({
          areas: [
            { projectId: P1, locationId: DHAKA, level },
            { projectId: P2, locationId: DHAKA, level },
          ],
        }),
      );
    const projects = { projectId: { in: [P1, P2] }, ...SENT };
    const some = (placed: object) => ({
      OR: [{ applicationsBeneficiary: { some: { ...projects, ...placed } } }],
    });
    expect(held('division')).toEqual(some({ regionLocationId: DHAKA }));
    expect(held('district')).toEqual(some({ districtId: DHAKA }));
    expect(held('union')).toEqual(some({ unionId: DHAKA }));
    expect(held('upazila')).toEqual(some({ union: { parentId: DHAKA } }));
  });

  it('keeps the address for a location held without a project, and the applications for a project or a program', () => {
    const area = beneficiaryWhere(scope({ areas: [{ projectId: null, locationId: DHAKA }] })) as {
      OR: unknown[];
    };
    expect(area.OR).toEqual(
      ['divisionId', 'districtId', 'upazilaId', 'unionId'].map((column) => ({
        [column]: { in: [DHAKA] },
      })),
    );
    expect(beneficiaryWhere(scope({ projectIds: [P1] }))).toEqual({
      OR: [{ applicationsBeneficiary: { some: { projectId: { in: [P1] }, ...SENT } } }],
    });
    expect(beneficiaryWhere(scope({ programIds: [P2] }))).toEqual({
      OR: [
        { applicationsBeneficiary: { some: { project: { programId: { in: [P2] } }, ...SENT } } },
      ],
    });
  });

  it('reads how near a lookup lies by the address of every area, with or without a project', () => {
    const near = beneficiaryNearWhere(scope({ areas: [{ projectId: P1, locationId: DHAKA }] })) as {
      OR: unknown[];
    };
    for (const column of ['divisionId', 'districtId', 'upazilaId', 'unionId'])
      expect(near.OR).toContainEqual({ [column]: { in: [DHAKA] } });
    expect(beneficiaryNearWhere(scope({ global: true }))).toEqual({});
    expect(beneficiaryNearWhere(scope({}))).toEqual({ id: { in: [] } });
  });

  it('limits the rows of a profile to the projects of a project scope only', () => {
    expect(beneficiaryRowsProjectWhere(scope({ global: true }))).toBeNull();
    expect(
      beneficiaryRowsProjectWhere(scope({ areas: [{ projectId: null, locationId: RANGPUR }] })),
    ).toBeNull();
    expect(beneficiaryRowsProjectWhere(scope({ projectIds: [P1] }))).toEqual({
      OR: [{ id: { in: [P1] } }],
    });
    // a person reached through an area of a project shows that project's rows alone
    expect(
      beneficiaryRowsProjectWhere(scope({ areas: [{ projectId: P1, locationId: DHAKA }] })),
    ).toEqual({ OR: [{ id: P1 }] });
  });
});

describe('the media referral filter', () => {
  const where = (i: Partial<ScopeInstances>) =>
    mediaReferralWhere(
      makeScope('actor', 'media.work.view', 'application', { ...NO_INSTANCES, ...i }),
    );

  it('reaches the referrals of the applications the scope reaches', () => {
    expect(where({ global: true })).toEqual({ application: {} });
    expect(where({ programIds: [P1] })).toEqual({
      application: { AND: [{ OR: [{ project: { programId: { in: [P1] } } }] }, {}] },
    });
    expect(where({})).toEqual({ application: { id: { in: [] } } });
  });

  it('adds the works the caller is a member of for an ASSIGNED grant', () => {
    expect(where({ assigned: true })).toEqual({
      OR: [
        { application: { id: { in: [] } } },
        { work: { members: { some: { userId: 'actor' } } } },
      ],
    });
  });
});
