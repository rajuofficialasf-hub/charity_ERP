import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { jpeg } from '../support/images.js';
import { accessWorld } from './support/access-fixtures.js';
import { applicationProject, applicationRow, IDENTITY_ANSWERS } from './support/applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import { beneficiary, fakeMobile, fakeNid } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The field visit of an application under review: an official of the area records what they
// found, with photos and a recommendation; the record and the office's timeline show it, a
// volunteer neither records nor reads it, and a resent visit is the same visit.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'post' | 'put', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let project: string;
let versionId: string;
let generalVolunteer: string;
let daeeDhaka: string;
let daeeRangpur: string;

const application = async (status = 'under_review') => {
  const person = await beneficiary(h.db, world.dhaka, {});
  return applicationRow(h.db, {
    projectId: project,
    versionId,
    loc: world.dhaka,
    status,
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
    over: { submitted_at: new Date() },
  });
};
const visit = (s: Session, id: string, body: Record<string, unknown> = {}) =>
  at(s, 'post', `/applications/${id}/visits`).send({
    clientUuid: randomUUID(),
    comment: 'ঘর ভাঙা, আয়ের উৎস নেই',
    recommendation: 'approve',
    ...body,
  });

let fill = 0;
/** A small JPEG whose bytes no other upload of the run shares. */
const photo = () => {
  fill += 1;
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
  bytes.writeUInt32BE(fill, head.length);
  return bytes;
};
/** Uploads one visit photo to the visit's activity; answers the finalize's response. */
async function uploadVisitPhoto(s: Session, activityId: string, slot = 'visit_photo') {
  const bytes = photo();
  const created = await api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      kind: 'visit_photo',
      entityType: 'activity',
      entityId: activityId,
      slot,
      mime: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: 'camera',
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
}

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  const ctx = new SeedContext(h.container.prisma);
  await seedWorkflows(ctx);
  await seedReferenceLists(ctx);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'VST',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
  }));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), project, world.dhaka.division, world.users.rpmDhaka],
  );
  // the executive and the Rangpur RPM are officials of the project, each in their own region
  for (const [userId, role, area] of [
    [world.users.executive, 'project_executive', world.dhaka.division],
    [world.users.rpmRangpur, 'regional_program_manager', world.rangpur.division],
  ] as const)
    await h.db.query(
      `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
       VALUES ($1, $2, $3, $4, $5, '{}', $6)`,
      [randomUUID(), project, userId, role, area, world.users.rpmDhaka],
    );
  // an Official দায়ী on the project in each of two areas
  daeeDhaka = await make('staff')('official_daee');
  daeeRangpur = await make('staff')('official_daee');
  for (const [userId, area] of [
    [daeeDhaka, world.dhaka.division],
    [daeeRangpur, world.rangpur.division],
  ] as const)
    await h.db.query(
      `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
       VALUES ($1, $2, $3, 'official_daee', $4, '{}', $5)`,
      [randomUUID(), project, userId, area, world.users.rpmDhaka],
    );
  // the general volunteer works on the project, and so holds the visit permission by assignment
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

describe('the field visit of an application', () => {
  it('is recorded by an official of the area and shown on the record and the timeline', async () => {
    const executive = await as(world.users.executive);
    const id = await application('under_review');
    const res = await visit(executive, id, { recommendation: 'revisit', comment: 'আবার আসতে হবে' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.data).toMatchObject({
      applicationId: id,
      recommendation: 'revisit',
      comment: 'আবার আসতে হবে',
      visitedBy: { id: world.users.executive },
      photos: [],
    });
    const rows = await h.db.query<{ type: string; application_id: string; recommendation: string }>(
      `SELECT a.type, a.application_id, s.recommendation
         FROM site_verifications s JOIN activities a ON a.id = s.activity_id
        WHERE s.application_id = $1`,
      [id],
    );
    expect(rows.rows).toEqual([{ type: 'visit', application_id: id, recommendation: 'revisit' }]);
    const record = await at(executive, 'get', `/applications/${id}`);
    expect(record.body.data.mayVisit).toBe(true);
    expect(record.body.data.visits).toEqual([
      expect.objectContaining({
        id: res.body.data.id,
        recommendation: 'revisit',
        recommendedUnits: null,
      }),
    ]);
    // the visit an approval waits for is a tree planting rule
    expect(record.body.data).toMatchObject({ visitRecorded: null, mayAskRevisit: false });
    const steps = await at(executive, 'get', `/applications/${id}/timeline`);
    expect(steps.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'application.visit_recorded',
          comment: 'আবার আসতে হবে',
          actor: expect.objectContaining({ id: world.users.executive }),
        }),
      ]),
    );
    // a reviewed application is visited too
    expect((await visit(executive, await application('reviewed'))).status).toBe(201);
  });

  it('answers a resent visit with the same visit', async () => {
    const executive = await as(world.users.executive);
    const id = await application();
    const body = { clientUuid: randomUUID() };
    const first = await visit(executive, id, body);
    expect(first.status).toBe(201);
    const again = await visit(executive, id, body);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.id).toBe(first.body.data.id);
    const count = await h.db.query('SELECT 1 FROM site_verifications WHERE application_id = $1', [
      id,
    ]);
    expect(count.rowCount).toBe(1);
  });

  it('is refused after the approval, and taken while the application waits for its review', async () => {
    const executive = await as(world.users.executive);
    const res = await visit(executive, await application('approved'));
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error.code).toBe('application.not_editable');
    // a visit before the review starts is the field visit of a submitted application
    expect((await visit(executive, await application('submitted'))).status).toBe(201);
    // the record offers no visit after the approval
    for (const state of ['approved']) {
      const record = await at(executive, 'get', `/applications/${await application(state)}`);
      expect(record.body.data.mayVisit, state).toBe(false);
    }
  });

  it('is an official’s of the area alone, and only the office reads it', async () => {
    const id = await application();
    // the Rangpur RPM holds the permission, but not over a Dhaka application
    const rangpur = await visit(await as(world.users.rpmRangpur), id);
    expect(rangpur.status).toBe(404);
    // the project's volunteer holds it by assignment, and still records no visit
    const volunteer = await as(world.users.general);
    const refused = await visit(volunteer, id);
    expect(refused.status).toBe(403);
    const recorded = await visit(await as(world.users.executive), id);
    expect(recorded.status).toBe(201);
    const own = await at(volunteer, 'get', `/applications/${id}`);
    expect(own.status).toBe(200);
    expect(own.body.data.visits ?? null).toBeNull();
    expect(own.body.data.mayVisit).toBe(false);
    // the Department Head reads the visit, and records none without the permission
    const head = await at(await as(world.users.head), 'get', `/applications/${id}`);
    expect(head.body.data.visits).toHaveLength(1);
    // nor through the activities: what the official found stays in the office
    const activities = await at(volunteer, 'get', `/applications/${id}/activities`);
    expect(activities.status).toBe(200);
    expect((activities.body.data as { type: string }[]).some((a) => a.type === 'visit')).toBe(
      false,
    );
    const office = await at(
      await as(world.users.executive),
      'get',
      `/applications/${id}/activities`,
    );
    expect(office.body.data).toEqual([
      expect.objectContaining({ type: 'visit', comment: expect.any(String) }),
    ]);
    const steps = await at(volunteer, 'get', `/applications/${id}/timeline`);
    expect((steps.body.data as { action: string }[]).some((e) => e.action.includes('visit'))).toBe(
      false,
    );
    const audits = await h.db.query(
      `SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'application.visit_recorded'`,
      [id],
    );
    expect(audits.rowCount).toBe(1);
  });

  it('takes photos the office reads and the volunteer never does', async () => {
    const executive = await as(world.users.executive);
    const id = await application();
    const made = await visit(executive, id);
    expect(made.status).toBe(201);
    const activityId = made.body.data.activityId as string;
    // the volunteer may upload to the project, but no visit photo
    const volunteer = await as(world.users.general);
    const theirs = await uploadVisitPhoto(volunteer, activityId);
    expect(theirs.status).toBe(403);
    // the Dhaka RPM may record visits here, but adds no photo to another official's visit
    const rpm = await uploadVisitPhoto(await as(world.users.rpmDhaka), activityId);
    expect(rpm.status).toBe(403);
    // a visit photo goes under its own slot, where the visits card reads it
    const slot = await uploadVisitPhoto(executive, activityId, 'evidence');
    expect(slot.status).toBe(422);
    const done = await uploadVisitPhoto(executive, activityId);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const fileId = done.body.data.id as string;
    const record = await at(executive, 'get', `/applications/${id}`);
    expect(record.body.data.visits[0].photos).toEqual([fileId]);
    // the scan clears it, as the photo job does
    await h.db.query(`UPDATE files SET virus_scan = 'clean' WHERE id = $1`, [fileId]);
    const content = await at(executive, 'get', `/files/${fileId}/content`);
    expect(content.status).toBe(200);
    const hidden = await at(volunteer, 'get', `/files/${fileId}/content`);
    expect(hidden.status).toBe(404);
    // the Department Head reads it through the official section
    const head = await at(await as(world.users.head), 'get', `/files/${fileId}/content`);
    expect(head.status).toBe(200);
    // the Official দায়ী of the area reads it as the review page shows it, and the visit's file
    // list; the one of another area does not
    for (const [daee, status] of [
      [daeeDhaka, 200],
      [daeeRangpur, 404],
    ] as const) {
      const s = await as(daee);
      expect((await at(s, 'get', `/files/${fileId}/content`)).status, daee).toBe(status);
      const files = await at(s, 'get', `/files?entityType=activity&entityId=${activityId}`);
      expect(JSON.stringify(files.body).includes(fileId), daee).toBe(status === 200);
    }
  });
});
