import { uuidv7 } from '@css/shared';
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
    .send({
      clientUuid: randomUUID(),
      comment: 'বাগানের জায়গা দেখা হয়েছে',
      recommendation,
      photoCount: 1,
      ...(recommendation === 'approve' ? { recommendedUnits: 40 } : {}),
    });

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
    expect(asked.body.data).toMatchObject({
      revisit: { comment: 'জমির মাপ আবার দেখুন', requestedBy: { id: w.world.users.rpmDhaka } },
      visitRecorded: false,
      mayAskRevisit: true,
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
    expect(opened.body.data.mayAskRevisit).toBe(false);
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
    const theirs = await w
      .api()
      .get(`/api/v1/applications/${app.id}`)
      .set(bearer(await w.as(taker.userId)));
    expect(theirs.body.data.mayAskRevisit).toBe(false);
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

/** A visit with the tree planting fields, by whoever sends it. */
const treeVisit = (s: Session, id: string, body: Record<string, unknown>) =>
  w
    .api()
    .post(`/api/v1/applications/${id}/visits`)
    .set(bearer(s))
    .send({ clientUuid: randomUUID(), comment: 'স্কুলের মাঠে জায়গা আছে', ...body });

/** The RPM gives a volunteer the direct decision on the project. */
async function giveDecision(userId: string) {
  const granted = await w
    .api()
    .post(`/api/v1/projects/${w.project}/grants`)
    .set(bearer(await rpm()))
    .send({ userId, permissions: ['site_verification.decide'], reason: 'Decides with the visit' });
  expect(granted.status, JSON.stringify(granted.body)).toBe(200);
}

const stateOf = async (id: string) =>
  (
    await w.h.db.query<{
      status: string;
      approved_units: number | null;
      decision_comment: string | null;
    }>('SELECT status, approved_units, decision_comment FROM applications WHERE id = $1', [id])
  ).rows[0]!;

describe("the volunteer's own visit", () => {
  it('is recorded with the saplings and the photos that follow, and only records without the decision', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: taker.volunteerId });
    const s = await w.as(taker.userId);
    const noPhotos = await treeVisit(s, app.id, {
      recommendation: 'approve',
      recommendedUnits: 30,
    });
    expect(noPhotos.status).toBe(422);
    expect(noPhotos.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'photoCount', code: 'validation.required' }),
    );
    const noNumber = await treeVisit(s, app.id, { recommendation: 'approve', photoCount: 1 });
    expect(noNumber.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'recommendedUnits', code: 'validation.required' }),
    );
    const made = await treeVisit(s, app.id, {
      recommendation: 'approve',
      recommendedUnits: 30,
      photoCount: 1,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.data.recommendedUnits).toBe(30);
    // the visit an approval waits for is in once its photo is stored
    const office = async () =>
      (
        await w
          .api()
          .get(`/api/v1/applications/${app.id}`)
          .set(bearer(await rpm()))
      ).body.data;
    expect((await office()).visitRecorded).toBe(false);
    const photo = await visitPhoto(s, made.body.data.activityId as string);
    expect(photo.status, JSON.stringify(photo.body)).toBe(201);
    expect(await office()).toMatchObject({
      visitRecorded: true,
      visits: [expect.objectContaining({ recommendation: 'approve', recommendedUnits: 30 })],
    });
    // no direct decision was given: the application waits for the office
    expect(await stateOf(app.id)).toMatchObject({ status: 'submitted', approved_units: null });
    // another volunteer of the project neither visits it nor adds a photo to the visit
    const other = await w.worker('general');
    const theirs = await w.as(other.userId);
    expect(
      (await treeVisit(theirs, app.id, { recommendation: 'reject', photoCount: 1 })).status,
    ).toBe(404);
    const foreign = await w
      .api()
      .post('/api/v1/upload-sessions')
      .set(bearer(theirs))
      .send({
        clientUuid: randomUUID(),
        kind: 'visit_photo',
        entityType: 'activity',
        entityId: made.body.data.activityId,
        slot: 'visit_photo',
        mime: 'image/jpeg',
        sizeBytes: 3000,
        sha256: 'a'.repeat(64),
        source: 'camera',
      });
    expect(foreign.status, JSON.stringify(foreign.body)).toBe(404);
    // the visits stay the office's: the volunteer it was given to reads none of them, also not
    // an official's comment
    const record = await w.api().get(`/api/v1/applications/${app.id}`).set(bearer(s));
    expect(record.status).toBe(200);
    expect(record.body.data.visits).toBeUndefined();
  });

  it('approves with the saplings it recommends once its last photo is stored, where the RPM gave the decision', async () => {
    const decider = await w.worker('general');
    await giveDecision(decider.userId);
    const app = await w.house({ status: 'under_review', owner: decider.volunteerId });
    const s = await w.as(decider.userId);
    const made = await treeVisit(s, app.id, {
      recommendation: 'approve',
      recommendedUnits: 25,
      photoCount: 2,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const activityId = made.body.data.activityId as string;
    expect((await visitPhoto(s, activityId)).status).toBe(201);
    expect(await stateOf(app.id)).toMatchObject({ status: 'under_review', approved_units: null });
    expect((await visitPhoto(s, activityId)).status).toBe(201);
    expect(await stateOf(app.id)).toMatchObject({ status: 'implementation', approved_units: 25 });
    const audit = await w.h.db.query(
      `SELECT actor_user_id FROM audit_log WHERE entity_id = $1 AND action = 'application.approve_from_visit'`,
      [app.id],
    );
    expect(audit.rows).toEqual([{ actor_user_id: decider.userId }]);
  });

  it('rejects with its comment as the reason once its photo is stored', async () => {
    const decider = await w.worker('general');
    await giveDecision(decider.userId);
    const app = await w.house({ status: 'submitted', owner: decider.volunteerId });
    const s = await w.as(decider.userId);
    const made = await treeVisit(s, app.id, {
      recommendation: 'reject',
      comment: 'জমি নেই, চারা লাগানোর জায়গা নেই',
      photoCount: 1,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await visitPhoto(s, made.body.data.activityId as string)).status).toBe(201);
    expect(await stateOf(app.id)).toMatchObject({
      status: 'rejected',
      decision_comment: 'জমি নেই, চারা লাগানোর জায়গা নেই',
    });
  });

  it('shows the volunteer the place and the mobile, never the identity number', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: taker.volunteerId });
    const res = await w
      .api()
      .get(`/api/v1/applications/${app.id}`)
      .set(bearer(await w.as(taker.userId)));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(app.nid);
    expect(res.body.data.mayVisit).toBe(true);
    const keys = (res.body.data.answers as { fieldKey: string }[]).map((a) => a.fieldKey);
    expect(keys).toContain('q_mobile');
  });
});

/** A site visit the phone sends in a batch. */
const siteVisit = (target: string, payload: object, clientUuid = randomUUID()) => {
  const now = w.h.clock.now().toISOString();
  return {
    clientUuid,
    kind: 'site_visit',
    target,
    projectId: w.project,
    payload: { comment: 'মাঠে জায়গা আছে', recommendation: 'approve', ...payload },
    clientCreatedAt: now,
    clientUpdatedAt: now,
  };
};

describe('the visit on the phone', () => {
  it('lists the applications waiting for the visit without an identity number', async () => {
    const taker = await w.worker('general');
    const waiting = await w.house({ status: 'submitted', owner: taker.volunteerId });
    const approved = await w.house({ status: 'approved', owner: taker.volunteerId });
    const another = await w.house({ status: 'submitted' });
    const data = await w.snapshot(await w.as(taker.userId));
    expect(data.visits).toHaveLength(1);
    const [set] = data.visits;
    expect(set).toMatchObject({ projectId: w.project, photoSource: 'camera_only' });
    expect(set.applications).toEqual([
      expect.objectContaining({
        applicationId: waiting.id,
        status: 'submitted',
        revisitComment: null,
        visited: false,
        decides: false,
      }),
    ]);
    const text = JSON.stringify(data.visits);
    expect(text).not.toContain(waiting.nid);
    expect(text).not.toContain(approved.id);
    expect(text).not.toContain(another.id);
    // an official's phone holds none
    expect((await w.snapshot(await rpm())).visits).toEqual([]);
  });

  it('tells the phone which visits decide by themselves', async () => {
    const decider = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: decider.volunteerId });
    const reviewed = await w.house({ status: 'reviewed', owner: decider.volunteerId });
    const s = await w.as(decider.userId);
    const before = (await w.snapshot(s)).visits[0].applications;
    expect(before.every((a: { decides: boolean }) => !a.decides)).toBe(true);
    await giveDecision(decider.userId);
    const after = (await w.snapshot(await w.as(decider.userId))).visits[0].applications;
    // a reviewed application waits for the office's approval, whatever the visit says
    expect(after).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ applicationId: app.id, decides: true }),
        expect.objectContaining({ applicationId: reviewed.id, decides: false }),
      ]),
    );
  });

  it('reads the visits of several applications in one pull, each by its own newest visit', async () => {
    const taker = await w.worker('general');
    const s = await w.as(taker.userId);
    const owner = taker.volunteerId;
    const done = await w.house({ status: 'submitted', owner });
    const waitingPhoto = await w.house({ status: 'submitted', owner });
    const visitAgain = await w.house({ status: 'submitted', owner });
    const untouched = await w.house({ status: 'submitted', owner });
    const made = await treeVisit(s, done.id, {
      recommendation: 'approve',
      recommendedUnits: 10,
      photoCount: 1,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await visitPhoto(s, made.body.data.activityId as string)).status).toBe(201);
    const pending = await treeVisit(s, waitingPhoto.id, {
      recommendation: 'approve',
      recommendedUnits: 10,
      photoCount: 1,
    });
    expect(pending.status, JSON.stringify(pending.body)).toBe(201);
    w.h.clock.advance(1_000);
    // a visit with its photo, then a newer one that asks to come again: the newer one decides
    const first = await treeVisit(s, visitAgain.id, {
      recommendation: 'approve',
      recommendedUnits: 10,
      photoCount: 1,
    });
    expect((await visitPhoto(s, first.body.data.activityId as string)).status).toBe(201);
    w.h.clock.advance(1_000);
    const later = await treeVisit(s, visitAgain.id, { recommendation: 'revisit', photoCount: 1 });
    expect(later.status, JSON.stringify(later.body)).toBe(201);
    const [set] = (await w.snapshot(s)).visits;
    const visited = Object.fromEntries(
      set.applications.map((a: { applicationId: string; visited: boolean }) => [
        a.applicationId,
        a.visited,
      ]),
    );
    expect(visited).toEqual({
      [done.id]: true,
      [waitingPhoto.id]: false,
      [visitAgain.id]: false,
      [untouched.id]: false,
    });
  });

  it('records a visit once however often it is sent, and its photo after it', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: taker.volunteerId });
    const s = await w.as(taker.userId);
    const sent = siteVisit(app.id, { recommendedUnits: 12, photoCount: 1 });
    const [first] = await w.sync(s, [sent]);
    expect(first, JSON.stringify(first)).toMatchObject({ result: 'synced' });
    const [again] = await w.sync(s, [sent]);
    expect(again).toMatchObject({ result: 'synced', serverId: first!.serverId });
    expect((await visitPhoto(s, first!.serverId!)).status).toBe(201);
    const [set] = (await w.snapshot(s)).visits;
    expect(set.applications).toEqual([
      expect.objectContaining({ applicationId: app.id, visited: true }),
    ]);
    // a visit with no photo announced is refused in its own row
    const [bare] = await w.sync(s, [siteVisit(app.id, { recommendedUnits: 12 })]);
    expect(bare).toMatchObject({ result: 'failed', code: 'validation.failed' });
  });

  it('refuses a visit queued before the application moved to another volunteer', async () => {
    const first = await w.worker('general');
    const second = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: first.volunteerId });
    const s = await w.as(first.userId);
    expect((await w.snapshot(s)).visits[0].applications).toHaveLength(1);
    // the office moves the application to the second volunteer
    await w.h.db.query('UPDATE applications SET owner_volunteer_id = $2 WHERE id = $1', [
      app.id,
      second.volunteerId,
    ]);
    const [queued] = await w.sync(s, [siteVisit(app.id, { recommendedUnits: 5, photoCount: 1 })]);
    expect(queued).toMatchObject({ result: 'failed', code: 'sync.not_permitted' });
    expect((await w.snapshot(s)).visits).toEqual([]);
    const theirs = await w.snapshot(await w.as(second.userId));
    expect(
      theirs.visits[0].applications.map((a: { applicationId: string }) => a.applicationId),
    ).toEqual([app.id]);
  });
});

describe('what the review of the visits fixed', () => {
  it('only records the visit of a reviewed application, where the office approves', async () => {
    const decider = await w.worker('general');
    await giveDecision(decider.userId);
    const app = await w.house({ status: 'reviewed', owner: decider.volunteerId });
    const s = await w.as(decider.userId);
    const made = await treeVisit(s, app.id, {
      recommendation: 'approve',
      recommendedUnits: 8,
      photoCount: 1,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await visitPhoto(s, made.body.data.activityId as string)).status).toBe(201);
    expect(await stateOf(app.id)).toMatchObject({ status: 'reviewed', approved_units: null });
    const flag = await w.h.db.query<{ direct_decision: boolean }>(
      'SELECT direct_decision FROM site_verifications WHERE application_id = $1',
      [app.id],
    );
    expect(flag.rows).toEqual([{ direct_decision: false }]);
  });

  it('keeps in the audit log why a visit did not decide', async () => {
    const decider = await w.worker('general');
    await giveDecision(decider.userId);
    const app = await w.house({ status: 'submitted', owner: decider.volunteerId });
    // the volunteer brought it themselves, and nobody decides their own application
    await w.h.db.query('UPDATE applications SET created_by_user_id = $2 WHERE id = $1', [
      app.id,
      decider.userId,
    ]);
    const s = await w.as(decider.userId);
    const made = await treeVisit(s, app.id, {
      recommendation: 'approve',
      recommendedUnits: 8,
      photoCount: 1,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await visitPhoto(s, made.body.data.activityId as string)).status).toBe(201);
    expect((await stateOf(app.id)).status).toBe('submitted');
    const refused = await w.h.db.query<{ new: { code: string } }>(
      `SELECT new FROM audit_log WHERE entity_id = $1 AND action = 'application.visit_decision_refused'`,
      [app.id],
    );
    expect(refused.rows).toHaveLength(1);
    expect(refused.rows[0]!.new.code).toMatch(/not_creator/);
  });

  it('takes no more photos than the visit named', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: taker.volunteerId });
    const s = await w.as(taker.userId);
    const made = await treeVisit(s, app.id, { recommendation: 'reject', photoCount: 1 });
    const activityId = made.body.data.activityId as string;
    expect((await visitPhoto(s, activityId)).status).toBe(201);
    const extra = await visitPhoto(s, activityId).catch((e: Error) => e);
    expect(String(extra)).toContain('file.photos_complete');
  });

  it('dates a visit sent offline from when it was made, so one made before another visit was asked never counts', async () => {
    const taker = await w.worker('general');
    const app = await w.house({ status: 'submitted', owner: taker.volunteerId });
    const s = await w.as(taker.userId);
    // the visit is made on the site without network...
    const made = siteVisit(app.id, { recommendedUnits: 12, photoCount: 1 });
    w.h.clock.advance(1_000);
    // ...and the office asks for another one before the phone sends it
    const asked = await askAgain(await rpm(), app.id);
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    w.h.clock.advance(1_000);
    const [sent] = await w.sync(s, [made]);
    expect(sent).toMatchObject({ result: 'synced' });
    expect((await visitPhoto(s, sent!.serverId!)).status).toBe(201);
    const [set] = (await w.snapshot(s)).visits;
    expect(set.applications).toEqual([
      expect.objectContaining({ applicationId: app.id, visited: false }),
    ]);
    expect(set.applications[0].revisitComment).toBeTruthy();
  });
});

describe('the budget per sapling', () => {
  it('approves 40 saplings at 25.00 as 1,000.00, and reads the approval room in saplings', async () => {
    await w.h.db.query(
      `UPDATE projects SET cost_per_beneficiary = 25.00, target_beneficiaries = 10000 WHERE id = $1`,
      [w.project],
    );
    const app = await w.house({ status: 'reviewed' });
    await visited(app.id);
    const approved = await act(await rpm(), app.id, 'approve', { approvedUnits: 40 });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    const rows = await w.h.db.query<{ amount: string }>(
      `SELECT amount::text FROM budget_ledger WHERE application_id = $1 AND bucket = 'approved'`,
      [app.id],
    );
    expect(rows.rows).toEqual([{ amount: '1000.00' }]);
    // the room counts the saplings every approval fixed against the target in saplings
    const held = await w.h.db.query<{ units: string }>(
      `SELECT coalesce(sum(approved_units), 0)::text AS units FROM applications
        WHERE project_id = $1 AND approved_at IS NOT NULL
          AND status NOT IN ('draft', 'deleted', 'needs_verification')`,
      [w.project],
    );
    const units = Number(held.rows[0]!.units);
    expect(units).toBeGreaterThanOrEqual(40);
    const room = (count: number) =>
      rpm().then((s) =>
        w.api().get(`/api/v1/projects/${w.project}/approval-room?count=${count}`).set(bearer(s)),
      );
    const fits = await room(10000 - units);
    expect(fits.status, JSON.stringify(fits.body)).toBe(200);
    expect(fits.body.data).toMatchObject({ target: 10000, approved: units, warnings: [] });
    const over = await room(10000 - units + 1);
    expect(over.body.data.warnings).toContain('over_target');
  });

  it('pulls a waitlisted application only on its own, with its number', async () => {
    // visited while it waited for its review, then put on the waitlist
    const app = await w.house({ status: 'reviewed' });
    await visited(app.id);
    await w.h.db.query(`UPDATE applications SET status = 'waitlisted' WHERE id = $1`, [app.id]);
    const s = await rpm();
    const next = await w
      .api()
      .post(`/api/v1/projects/${w.project}/waitlist/pull-next`)
      .set(bearer(s))
      .set('Idempotency-Key', uuidv7())
      .send({});
    expect(next.status).toBe(409);
    expect(next.body.error.code).toBe('workflow.pull_needs_units');
    expect((await stateOf(app.id)).status).toBe('waitlisted');
    const pulled = await act(s, app.id, 'pull_from_waitlist', { approvedUnits: 12 });
    expect(pulled.status, JSON.stringify(pulled.body)).toBe(200);
    expect(await stateOf(app.id)).toMatchObject({ approved_units: 12 });
  });
});
