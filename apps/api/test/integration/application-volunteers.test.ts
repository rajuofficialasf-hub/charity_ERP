import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The volunteer of a tree planting application: the office gives up to fifty applications that
// have none to one volunteer of the project, each on its own, and the volunteer is told once.
const TREES = {
  workflow: 'open_application_visit',
  code: 'TRV',
  name: { bn: 'বৃক্ষরোপণ', en: 'Tree planting' },
};

let w: IssueWorld;
beforeAll(async () => {
  w = await issueWorld(TREES);
});
afterAll(async () => w.h.close());

const versionOf = async (id: string) =>
  (
    await w
      .api()
      .get(`/api/v1/applications/${id}`)
      .set(bearer(await w.as(w.world.users.monitoring)))
  ).headers.etag as string;

const give = async (
  s: Session,
  volunteerUserId: string,
  ids: string[],
  opts: { projectId?: string; ifMatch?: string } = {},
) =>
  w
    .api()
    .put(`/api/v1/projects/${opts.projectId ?? w.project}/application-volunteers`)
    .set(bearer(s))
    .set('Idempotency-Key', randomUUID())
    .send({
      volunteerUserId,
      applications: await Promise.all(
        ids.map(async (applicationId) => ({
          clientUuid: randomUUID(),
          applicationId,
          ifMatch: opts.ifMatch ?? (await versionOf(applicationId)),
        })),
      ),
    });

const results = (body: { data: { results: { result: string; code: string | null }[] } }) =>
  body.data.results.map((r) => (r.result === 'done' ? 'done' : r.code));

const ownerOf = async (id: string) =>
  (
    await w.h.db.query<{ owner_volunteer_id: string | null }>(
      'SELECT owner_volunteer_id FROM applications WHERE id = $1',
      [id],
    )
  ).rows[0]!.owner_volunteer_id;

describe('giving tree planting applications to a volunteer', () => {
  it('gives three at once, each on its own, and tells the volunteer once', async () => {
    const taker = await w.worker('general');
    const apps = await Promise.all([
      w.house({ status: 'submitted' }),
      w.house({ status: 'under_review' }),
      w.house({ status: 'submitted' }),
    ]);
    const res = await give(
      await w.as(w.world.users.rpmDhaka),
      taker.userId,
      apps.map((a) => a.id),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual(['done', 'done', 'done']);
    for (const a of apps) expect(await ownerOf(a.id)).toBe(taker.volunteerId);
    const told = await w.h.db.query<{ params: { quantity: number } }>(
      `SELECT params FROM notifications WHERE user_id = $1 AND template_key = 'workers_assigned'`,
      [taker.userId],
    );
    expect(told.rows.map((r) => r.params.quantity)).toEqual([3]);
    const audit = await w.h.db.query(
      `SELECT 1 FROM audit_log WHERE action = 'application.volunteer_given' AND entity_id = ANY($1)`,
      [apps.map((a) => a.id)],
    );
    expect(audit.rowCount).toBe(3);
  });

  it('refuses in its own row an application that is given, closed, stale, of another area or the volunteer’s own', async () => {
    const rpm = await w.as(w.world.users.rpmDhaka);
    const taker = await w.worker('general');
    const other = await w.worker('general');
    const given = await w.house({ owner: other.volunteerId, status: 'submitted' });
    const approved = await w.house({ status: 'approved' });
    const fine = await w.house({ status: 'submitted' });
    const own = await w.house({ status: 'submitted' });
    // the person's mobile is the volunteer's own
    await w.h.db.query(
      `UPDATE beneficiaries SET mobile = (SELECT mobile FROM users WHERE id = $1)
        WHERE id = (SELECT beneficiary_id FROM applications WHERE id = $2)`,
      [taker.userId, own.id],
    );
    const res = await give(rpm, taker.userId, [given.id, approved.id, fine.id, own.id]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual([
      'application.volunteer_given',
      'application.volunteer_not_open',
      'done',
      'beneficiary.mobile_is_volunteer_mobile',
    ]);
    expect(await ownerOf(given.id)).toBe(other.volunteerId);
    const stale = await w.house({ status: 'submitted' });
    const late = await give(rpm, taker.userId, [stale.id], { ifMatch: '"old"' });
    expect(results(late.body)).toEqual(['conflict.stale_version']);
    // the Rangpur RPM's own area, for a volunteer who works in Dhaka
    const rangpur = await w.house({ loc: w.world.rangpur, status: 'submitted' });
    const far = await give(await w.as(w.world.users.rpmRangpur), taker.userId, [rangpur.id]);
    expect(results(far.body)).toEqual(['application.volunteer_other_area']);
  });

  it('refuses a volunteer who is blocked or no longer works on the project', async () => {
    const rpm = await w.as(w.world.users.rpmDhaka);
    const app = await w.house({ status: 'submitted' });
    const blocked = await w.worker('general');
    await w.h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by, active)
       VALUES ($1, 'volunteer', $2, 'পরীক্ষা', $3, true)`,
      [randomUUID(), blocked.volunteerId, w.world.users.rpmDhaka],
    );
    const gone = await w.worker('general');
    await w.endWork(gone.volunteerId);
    for (const userId of [blocked.userId, gone.userId]) {
      const res = await give(rpm, userId, [app.id]);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(res.body.error.code).toBe('application.volunteer_unfit');
    }
    expect(await ownerOf(app.id)).toBeNull();
  });

  it('answers 404 rows outside the caller’s reach, 404 for another project and 403 for a volunteer', async () => {
    const taker = await w.worker('general');
    const dhaka = await w.house({ status: 'submitted' });
    const rangpur = await w.house({ loc: w.world.rangpur, status: 'submitted' });
    const res = await give(await w.as(w.world.users.rpmRangpur), taker.userId, [
      dhaka.id,
      rangpur.id,
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual(['permission.not_found', 'application.volunteer_other_area']);
    expect(await ownerOf(dhaka.id)).toBeNull();
    const none = await give(await w.as(w.world.users.rpmRangpur), taker.userId, [dhaka.id]);
    expect(none.status).toBe(404);
    const elsewhere = await give(await w.as(w.world.users.rpmDhaka), taker.userId, [dhaka.id], {
      projectId: randomUUID(),
    });
    expect(elsewhere.status).toBe(404);
    const byVolunteer = await give(await w.as(taker.userId), taker.userId, [dhaka.id]);
    expect(byVolunteer.status).toBe(403);
  });

  it('refuses a body that breaks the request rules, a caller without a session and a project that does not run', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'submitted' });
    const rpm = await w.as(w.world.users.rpmDhaka);
    const put = (body: object) =>
      w
        .api()
        .put(`/api/v1/projects/${w.project}/application-volunteers`)
        .set(bearer(rpm))
        .set('Idempotency-Key', randomUUID())
        .send(body);
    const row = () => ({ clientUuid: randomUUID(), applicationId: app.id, ifMatch: '"v1"' });
    for (const body of [
      { volunteerUserId: taker.userId, applications: Array.from({ length: 51 }, row) },
      { volunteerUserId: taker.userId, applications: [row(), row()] },
      { volunteerUserId: 'someone', applications: [row()] },
      { volunteerUserId: taker.userId, applications: [] },
    ]) {
      const refused = await put(body);
      expect(refused.status).toBe(422);
      expect(refused.body.error.code).toBe('validation.failed');
    }
    const anonymous = await w
      .api()
      .put(`/api/v1/projects/${w.project}/application-volunteers`)
      .set('Idempotency-Key', randomUUID())
      .send({ volunteerUserId: taker.userId, applications: [row()] });
    expect(anonymous.status).toBe(401);
    await w.h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [w.project]);
    try {
      const closing = await give(rpm, taker.userId, [app.id]);
      expect(closing.status).toBe(409);
      expect(closing.body.error.code).toBe('workflow.guard.project_active');
    } finally {
      await w.h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [w.project]);
    }
    expect(await ownerOf(app.id)).toBeNull();
  });

  it('lists the applications without a volunteer, with their kind and saplings', async () => {
    const taker = await w.worker('general');
    const open = await w.house({ status: 'submitted' });
    const held = await w.house({ owner: taker.volunteerId, status: 'submitted' });
    await w.h.db.query(
      `UPDATE applications SET kind_code = 'personal_garden', requested_units = 40 WHERE id = $1`,
      [open.id],
    );
    const res = await w
      .api()
      .get(`/api/v1/projects/${w.project}/applications?withoutVolunteer=true&kind=personal_garden`)
      .set(bearer(await w.as(w.world.users.rpmDhaka)));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ids = (res.body.data as { id: string }[]).map((r) => r.id);
    expect(ids).toContain(open.id);
    expect(ids).not.toContain(held.id);
    const row = (
      res.body.data as {
        id: string;
        kindCode: string;
        requestedUnits: number;
        approvedUnits: null;
      }[]
    ).find((r) => r.id === open.id)!;
    expect(row).toMatchObject({
      kindCode: 'personal_garden',
      requestedUnits: 40,
      approvedUnits: null,
    });
  });
});

// Last in the file: the session's Dhaka district becomes one of its areas, so a volunteer of that
// district is assigned on it while an application keeps its division as its region.
describe('a session whose area is a district', () => {
  it('gives an application of the district to a volunteer assigned on the district', async () => {
    await w.h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), w.project, w.world.dhaka.district, w.world.users.rpmDhaka],
    );
    const taker = await w.worker('general');
    await w.h.db.query(
      'UPDATE project_volunteers SET region_location_id = $1 WHERE project_id = $2 AND volunteer_id = $3',
      [w.world.dhaka.district, w.project, taker.volunteerId],
    );
    const app = await w.house({ status: 'submitted' });
    const res = await give(await w.as(w.world.users.rpmDhaka), taker.userId, [app.id]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual(['done']);
    expect(await ownerOf(app.id)).toBe(taker.volunteerId);
  });

  it('still gives it to a volunteer assigned on the division before the district became an area too', async () => {
    const taker = await w.worker('general');
    await w.h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [randomUUID(), w.project, w.world.dhaka.district, w.world.users.rpmDhaka],
    );
    const app = await w.house({ status: 'submitted' });
    const res = await give(await w.as(w.world.users.rpmDhaka), taker.userId, [app.id]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual(['done']);
    expect(await ownerOf(app.id)).toBe(taker.volunteerId);
  });
});
