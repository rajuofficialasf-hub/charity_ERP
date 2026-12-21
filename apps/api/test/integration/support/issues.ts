import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';
import { SeedContext } from '../../../seed/context.js';
import { seedReferenceLists } from '../../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../../seed/sets/base/workflows.js';
import { jpeg } from '../../support/images.js';
import { accessWorld } from './access-fixtures.js';
import { applicationProject, applicationRow, IDENTITY_ANSWERS } from './applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './auth-app.js';
import { beneficiary, fakeMobile, fakeNid, volunteer } from './fixtures.js';
import { draftProject } from './projects.js';

/** The name of every beneficiary of the world, which only some readers of an issue may meet. */
export const BENEFICIARY = 'গোপন উপকারভোগী';

const SETS = {
  paid: 'work_progress',
  general: 'application_distribution',
  local_daee: 'application_distribution_dawah',
} as const;
type WorkerType = keyof typeof SETS;

/** The project a world of staged work is made around. */
interface StagedProject {
  workflow: string;
  code: string;
  name: { bn: string; en: string };
}
const HOUSES: StagedProject = {
  workflow: 'construction',
  code: 'ISS',
  name: { bn: 'ঘর নির্মাণ', en: 'House construction' },
};
/** A safe water project, whose tube wells are worked stage by stage as houses are. */
export const TUBE_WELLS: StagedProject = {
  workflow: 'advance_voucher',
  code: 'WTR',
  name: { bn: 'নিরাপদ পানি', en: 'Safe water' },
};

/**
 * An active house-construction project (or the staged project named) with an RPM in Dhaka and one
 * in Rangpur, and in Dhaka a Project Executive, an Official দায়ী and a member of the Procurement
 * Team, with the calls the tests of the issue log repeat.
 */
export async function issueWorld(staged: StagedProject = HOUSES) {
  const h: AuthHarness = await authHarness();
  const accounts = new Map<string, Account>();
  const api = () => request(h.server());
  const as = (userId: string) => login(h, accounts.get(userId)!);
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  const world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  type Loc = typeof world.dhaka;
  const ctx = new SeedContext(h.container.prisma);
  await seedWorkflows(ctx);
  await seedReferenceLists(ctx);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: staged.code,
    year: 2026,
    name: staged.name,
    source: { kind: 'workflow', workflowKey: staged.workflow },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const project = made.body.data.id as string;
  const { versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: staged.workflow,
  });
  for (const [loc, rpm] of [
    [world.dhaka, world.users.rpmDhaka],
    [world.rangpur, world.users.rpmRangpur],
  ] as const)
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), project, loc.division, rpm],
    );
  const procurement = await make('staff')('procurement_team');
  const officialDaee = await make('staff')('official_daee');
  for (const [userId, role, area] of [
    [world.users.executive, 'project_executive', world.dhaka.division],
    [procurement, 'procurement_team', null],
    [officialDaee, 'official_daee', world.dhaka.division],
  ] as const)
    await h.db.query(
      `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, granted_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), project, userId, role, area, world.users.rpmDhaka],
    );

  let houses = 0;
  const house = async (opts: { loc?: Loc; owner?: string; status?: string } = {}) => {
    const loc = opts.loc ?? world.dhaka;
    const nid = fakeNid();
    const appNo = `${staged.code}-2026-${String((houses += 1)).padStart(5, '0')}`;
    const person = await beneficiary(h.db, loc, { nid, name: BENEFICIARY });
    const id = await applicationRow(h.db, {
      projectId: project,
      versionId,
      loc,
      status: opts.status ?? 'implementation',
      beneficiaryId: person,
      ownerVolunteerId: opts.owner ?? null,
      answers: IDENTITY_ANSWERS(nid, fakeMobile(), loc),
      over: {
        app_no: appNo,
        submitted_at: new Date(),
        reviewed_at: new Date(),
        approved_at: new Date(),
      },
    });
    return { id, nid, appNo };
  };

  /** A volunteer working on the project, in the Dhaka area unless another is named. */
  const worker = async (type: WorkerType, loc: Loc = world.dhaka) => {
    const a = await account(h.db, { kind: 'volunteer', role: `volunteer_${type}` });
    accounts.set(a.id, a);
    const volunteerId = await volunteer(h.db, loc, a.id, { type });
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status, is_paid)
       VALUES ($1, $2, $3, $4, $5, '{}', $6, 'accepted', $7)`,
      [
        randomUUID(),
        project,
        volunteerId,
        loc.division,
        // eslint-disable-next-line security/detect-object-injection -- one of the three keys
        SETS[type],
        world.users.rpmDhaka,
        type === 'paid',
      ],
    );
    return { userId: a.id, volunteerId };
  };
  const endWork = (volunteerId: string) =>
    h.db.query(
      `UPDATE project_volunteers SET ended_at = now() WHERE volunteer_id = $1 AND project_id = $2`,
      [volunteerId, project],
    );
  /** Puts a house into a person's hands for one kind of work. */
  const hold = (userId: string, applicationId: string, kind: 'paid_volunteer' | 'local_daee') =>
    h.db.query(
      `INSERT INTO work_assignments (id, project_id, target_type, target_id, kind, assignee_user_id)
       VALUES ($1, $2, 'application', $3, $4, $5)`,
      [randomUUID(), project, applicationId, kind, userId],
    );
  const issueLog = (changes: { enabled?: boolean; settings?: object }) =>
    h.db.query(
      `UPDATE project_components
          SET enabled = coalesce($2, enabled), settings = coalesce($3::jsonb, settings)
        WHERE project_id = $1 AND component_key = 'issue_log'`,
      [
        project,
        changes.enabled ?? null,
        changes.settings ? JSON.stringify(changes.settings) : null,
      ],
    );

  const raise = (s: Session, body: object = {}, projectId = project) =>
    api()
      .post(`/api/v1/projects/${projectId}/issues`)
      .set(bearer(s))
      .send({
        clientUuid: randomUUID(),
        typeCode: 'material_shortage',
        description: 'রড আসেনি',
        ...body,
      });
  /** An issue raised by the person, by its id. */
  const raised = async (userId: string, body: object = {}) => {
    const res = await raise(await as(userId), body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data.id as string;
  };
  const read = (s: Session, id: string) => api().get(`/api/v1/issues/${id}`).set(bearer(s));
  const list = (s: Session, query = '', projectId = project) =>
    api().get(`/api/v1/projects/${projectId}/issues${query}`).set(bearer(s));
  const summary = (s: Session) =>
    api().get(`/api/v1/projects/${project}/issues/summary`).set(bearer(s));
  /** A step of an issue, from the version the Monitoring Team reads now unless one is given. */
  const step = async (
    s: Session,
    id: string,
    name: 'assign' | 'resolve' | 'reopen',
    body: object,
    ifMatch?: string,
  ) => {
    const version =
      ifMatch ?? ((await read(await as(world.users.monitoring), id)).body.data?.version as string);
    return api()
      .post(`/api/v1/issues/${id}/${name}`)
      .set(bearer(s))
      .set('If-Match', version)
      .send(body);
  };
  /** The notices of one kind a person holds about an issue. */
  const told = async (userId: string, key: string, issueId: string) =>
    (
      await h.db.query<{ params: Record<string, unknown> }>(
        `SELECT params FROM notifications
          WHERE user_id = $1 AND template_key = $2 AND params->>'issueId' = $3`,
        [userId, key, issueId],
      )
    ).rows.map((r) => r.params);

  let fill = 0;
  /** Uploads a photo to an issue, or to the record `over` names. */
  const uploadPhoto = async (
    s: Session,
    entityId: string,
    slot = 'issue_photo',
    over: object = {},
  ) => {
    fill += 1;
    const head = jpeg({ metadata: false });
    const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
    bytes.writeUInt32BE(fill, head.length);
    const created = await api()
      .post('/api/v1/upload-sessions')
      .set(bearer(s))
      .send({
        clientUuid: randomUUID(),
        kind: 'issue_photo',
        entityType: 'issue',
        entityId,
        slot,
        mime: 'image/jpeg',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        source: 'camera',
        ...over,
      });
    if (created.status !== 201) return created;
    const id = created.body.data.id as string;
    const part = await api()
      .put(`/api/v1/upload-sessions/${id}/parts/1`)
      .set(bearer(s))
      .set('Content-Type', 'application/octet-stream')
      .send(bytes);
    expect(part.status).toBe(200);
    return api().post(`/api/v1/upload-sessions/${id}/finalize`).set(bearer(s));
  };

  /** The data set the person's phone pulls. */
  const snapshot = async (s: Session) => {
    const res = await api().get('/api/v1/sync/snapshot').set(bearer(s));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.data;
  };
  /** The records the person's phone sends in one batch, with the result of each. */
  const sync = async (s: Session, records: object[]) => {
    const res = await api()
      .post('/api/v1/sync/batch')
      .set(bearer(s))
      .set('Idempotency-Key', randomUUID())
      .send({ deviceTime: h.clock.now().toISOString(), records });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.data.results as {
      result: string;
      code?: string;
      serverId?: string;
      status?: string;
    }[];
  };
  return {
    h,
    world,
    api,
    snapshot,
    sync,
    as,
    project,
    procurement,
    officialDaee,
    house,
    worker,
    staff: make('staff'),
    endWork,
    hold,
    issueLog,
    raise,
    raised,
    read,
    list,
    summary,
    step,
    told,
    uploadPhoto,
  };
}
export type IssueWorld = Awaited<ReturnType<typeof issueWorld>>;

/** The ids of a list's rows, in its order. */
export const idsOf = (body: { data: { id: string }[] }) => body.data.map((r) => r.id);
