import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jpeg } from '../support/images.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The visit a tree planting application waits for: no approval passes without a visit recorded
// after the office's last request for another one, with its photo on the server, and the
// approval fixes the number of saplings.
const TREES = {
  workflow: 'open_application_visit',
  code: 'TRS',
  name: { bn: 'বৃক্ষরোপণ', en: 'Tree planting' },
};

let w: IssueWorld;
beforeAll(async () => {
  w = await issueWorld(TREES);
});
afterAll(async () => w.h.close());

const rpm = () => w.as(w.world.users.rpmDhaka);

const versionOf = async (s: Session, id: string) =>
  (await w.api().get(`/api/v1/applications/${id}`).set(bearer(s))).headers.etag as string;

const act = async (s: Session, id: string, action: string, body: object = {}) =>
  w
    .api()
    .post(`/api/v1/applications/${id}/actions/${action}`)
    .set(bearer(s))
    .set('If-Match', await versionOf(s, id))
    .send(body);

const visit = (s: Session, id: string, recommendation = 'approve') =>
  w
    .api()
    .post(`/api/v1/applications/${id}/visits`)
    .set(bearer(s))
    .send({ clientUuid: randomUUID(), comment: 'বাগানের জায়গা দেখা হয়েছে', recommendation });

const askAgain = async (s: Session, id: string, comment = 'জমির মাপ আবার দেখুন') =>
  w
    .api()
    .post(`/api/v1/applications/${id}/revisit-request`)
    .set(bearer(s))
    .set('If-Match', await versionOf(await rpm(), id))
    .send({ comment });

let fill = 0;
/** One visit photo, uploaded to the visit's activity; answers the finalize's response. */
async function visitPhoto(s: Session, activityId: string) {
  fill += 1;
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
  bytes.writeUInt32BE(fill + 7000, head.length);
  const created = await w
    .api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      kind: 'visit_photo',
      entityType: 'activity',
      entityId: activityId,
      slot: 'visit_photo',
      mime: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: 'camera',
    });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.data.id as string;
  await w
    .api()
    .put(`/api/v1/upload-sessions/${id}/parts/1`)
    .set(bearer(s))
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  return w.api().post(`/api/v1/upload-sessions/${id}/finalize`).set(bearer(s));
}

/** A visit by the Dhaka RPM with its photo stored, a second after what came before. */
async function visited(id: string, recommendation = 'approve') {
  w.h.clock.advance(1_000);
  const s = await rpm();
  const made = await visit(s, id, recommendation);
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const done = await visitPhoto(s, made.body.data.activityId as string);
  expect(done.status, JSON.stringify(done.body)).toBe(201);
}

const unitsOf = async (id: string) =>
  (
    await w.h.db.query<{ approved_units: number | null; status: string }>(
      'SELECT approved_units, status FROM applications WHERE id = $1',
      [id],
    )
  ).rows[0]!;

describe('the approval of a tree planting application', () => {
  it('waits for a visit with its photo, and fixes the number of saplings', async () => {
    const app = await w.house({ status: 'reviewed' });
    const s = await rpm();
    const none = await act(s, app.id, 'approve', { approvedUnits: 40 });
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('workflow.guard.site_verification_recorded');
    // a visit without its photo is not enough yet
    expect((await visit(s, app.id)).status).toBe(201);
    const noPhoto = await act(s, app.id, 'approve', { approvedUnits: 40 });
    expect(noPhoto.body.error.code).toBe('workflow.guard.site_verification_recorded');
    await visited(app.id);
    const noNumber = await act(s, app.id, 'approve');
    expect(noNumber.status).toBe(422);
    expect(noNumber.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'approvedUnits', code: 'validation.required' }),
    );
    expect((await act(s, app.id, 'approve', { approvedUnits: 0 })).status).toBe(422);
    const approved = await act(s, app.id, 'approve', { approvedUnits: 40 });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.data.approvedUnits).toBe(40);
    // the approval moves on to the work by itself
    expect(await unitsOf(app.id)).toEqual({ approved_units: 40, status: 'implementation' });
  });

  it('takes no number on a step that does not approve', async () => {
    const app = await w.house({ status: 'under_review' });
    const res = await act(await rpm(), app.id, 'send_for_approval', { approvedUnits: 5 });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'approvedUnits', code: 'validation.failed' }),
    );
  });
});

describe('another visit asked by the office', () => {
  it('needs a comment, tells the volunteer and holds the approval until a new visit', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'reviewed', owner: taker.volunteerId });
    await visited(app.id);
    const s = await rpm();
    expect((await askAgain(s, app.id, '  ')).status).toBe(422);
    const asked = await askAgain(s, app.id);
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    expect(asked.body.data.revisit).toMatchObject({
      comment: 'জমির মাপ আবার দেখুন',
      requestedBy: { id: w.world.users.rpmDhaka },
    });
    const told = await w.h.db.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND template_key = 'visit_requested'`,
      [taker.userId],
    );
    expect(told.rowCount).toBe(1);
    const held = await act(s, app.id, 'approve', { approvedUnits: 10 });
    expect(held.body.error.code).toBe('workflow.guard.site_verification_recorded');
    // a new visit that itself asks for another one does not open the approval either
    await visited(app.id, 'revisit');
    const again = await act(s, app.id, 'approve', { approvedUnits: 10 });
    expect(again.body.error.code).toBe('workflow.guard.site_verification_recorded');
    await visited(app.id);
    const opened = await act(s, app.id, 'approve', { approvedUnits: 10 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    // once approved, no other visit is asked
    const late = await askAgain(await rpm(), app.id);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('application.not_editable');
  });

  it('is asked by an official the application is in reach of, never by a volunteer', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'under_review', owner: taker.volunteerId });
    const other = await askAgain(await w.as(w.world.users.rpmRangpur), app.id);
    expect(other.status).toBe(404);
    const volunteer = await askAgain(await w.as(taker.userId), app.id);
    expect(volunteer.status).toBe(403);
    const approveOther = await w
      .api()
      .post(`/api/v1/applications/${app.id}/actions/approve`)
      .set(bearer(await w.as(w.world.users.rpmRangpur)))
      .set('If-Match', await versionOf(await rpm(), app.id))
      .send({ approvedUnits: 3 });
    expect(approveOther.status).toBe(404);
    const stale = await w
      .api()
      .post(`/api/v1/applications/${app.id}/revisit-request`)
      .set(bearer(await rpm()))
      .set('If-Match', '"0"')
      .send({ comment: 'আবার দেখুন' });
    expect(stale.status).toBe(412);
    const audit = await w.h.db.query(
      `SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'application.revisit_requested'`,
      [app.id],
    );
    expect(audit.rowCount).toBe(0);
  });
});
