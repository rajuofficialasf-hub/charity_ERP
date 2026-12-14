import { createHash, randomUUID } from 'node:crypto';
import { isoDateInDhaka } from '@css/shared/format';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { syncReferenceLists } from '../../src/services/reference-lists-sync.js';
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
import { expectSqlError, SQLSTATE } from './support/expect-sql.js';
import { beneficiary, fakeMobile, fakeNid } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The purchase evidence of a self-reliance family: after the support is paid, the placard with
// its photo and the vouchers with theirs are sent; an official who sent none of it verifies it as
// a whole, which books what was spent up to the support paid, locks every voucher and photo for
// good and completes the application.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'put' | 'post', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let project: string;
let versionId: string;
let generalVolunteer: string;
let codes = 0;
let examId: string | undefined;

const COST = '5000.00';
const DAY = 24 * 60 * 60 * 1000;
const today = () => isoDateInDhaka(h.clock.now());

/** An application of the general volunteer at a stage after its approval, for a new person. */
const application = async (stage: string | null) => {
  const person = await beneficiary(h.db, world.dhaka, { gender_code: 'male' });
  const approved = new Date(h.clock.now().getTime() - 30 * DAY);
  return applicationRow(h.db, {
    projectId: project,
    versionId,
    loc: world.dhaka,
    status: 'implementation',
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
    over: { submitted_at: approved, reviewed_at: approved, approved_at: approved, stage },
  });
};

/**
 * An application whose family passed its final exam and whose support is paid: the exam, the
 * payment and the stage written directly.
 */
const paid = async () => {
  const id = await application('payment');
  // one sitting of the final exam serves every family of the test
  examId ??= randomUUID();
  await h.db.query(
    `INSERT INTO exams (id, project_id, type, held_on, conducted_by) VALUES ($1, $2, 'final', $3, $4)
     ON CONFLICT DO NOTHING`,
    [examId, project, today(), world.users.executive],
  );
  await h.db.query(
    `INSERT INTO exam_results (id, exam_id, beneficiary_id, passed)
     SELECT $1, $2, beneficiary_id, true FROM applications WHERE id = $3`,
    [randomUUID(), examId, id],
  );
  codes += 1;
  await h.db.query(
    `INSERT INTO payments (id, project_id, application_id, type, amount, paid_on, method_code, transaction_id, recorded_by, created_by, updated_by)
     VALUES ($1, $2, $3, 'beneficiary_support', $4, $5, 'bkash', $6, $7, $7, $7)`,
    [
      randomUUID(),
      project,
      id,
      COST,
      today(),
      `EVD${String(codes).padStart(4, '0')}`,
      world.users.executive,
    ],
  );
  return id;
};

const placard = (s: Session, id: string, clientUuid = randomUUID(), comment?: string) =>
  at(s, 'post', `/applications/${id}/evidence/placard`).send({
    clientUuid,
    ...(comment === undefined ? {} : { comment }),
  });
const voucher = (s: Session, id: string, amount: string, clientUuid?: string) =>
  at(s, 'post', `/projects/${project}/vouchers`).send({
    applicationId: id,
    kind: 'purchase',
    amount,
    ...(clientUuid ? { clientUuid } : {}),
  });
const evidence = async (s: Session, id: string) => {
  const res = await at(s, 'get', `/applications/${id}/evidence`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
};

let fill = 0;
/** A small JPEG whose bytes no other upload of the run shares. */
const photo = () => {
  fill += 1;
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
  bytes.writeUInt32BE(fill, head.length);
  return bytes;
};
/** Uploads one photo to a record; answers the create's refusal or the finalize's response. */
async function upload(
  s: Session,
  target: { kind: string; entityType: string; entityId: string; slot: string },
) {
  const bytes = photo();
  const created = await api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      ...target,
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
const placardPhoto = (s: Session, activityId: string, slot = 'placard_photo') =>
  upload(s, { kind: 'placard_photo', entityType: 'activity', entityId: activityId, slot });
const voucherPhoto = (s: Session, voucherId: string) =>
  upload(s, { kind: 'voucher', entityType: 'voucher', entityId: voucherId, slot: 'voucher' });

/** The placard with its photo and vouchers of these amounts with theirs, sent by one person. */
const sent = async (s: Session, id: string, amounts: readonly string[]) => {
  const p = await placard(s, id);
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  const photoRes = await placardPhoto(s, p.body.data.placard.activityId);
  expect(photoRes.status, JSON.stringify(photoRes.body)).toBe(201);
  const vouchers: string[] = [];
  for (const amount of amounts) {
    const v = await voucher(s, id, amount);
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const vp = await voucherPhoto(s, v.body.data.id);
    expect(vp.status, JSON.stringify(vp.body)).toBe(201);
    vouchers.push(v.body.data.id as string);
  }
  return { activityId: p.body.data.placard.activityId as string, vouchers };
};

const etagOf = async (s: Session, id: string) =>
  (await at(s, 'get', `/applications/${id}`)).headers.etag as string;
const verify = async (s: Session, id: string, ifMatch?: string) =>
  at(s, 'post', `/applications/${id}/evidence/verify`)
    .set('If-Match', ifMatch ?? (await etagOf(s, id)))
    .send({});

const row = async (id: string) =>
  (
    await h.db.query<{ stage: string | null; status: string; outcome: string | null }>(
      'SELECT stage, status, outcome FROM applications WHERE id = $1',
      [id],
    )
  ).rows[0]!;
const ledger = async (id: string, bucket: string) =>
  (
    await h.db.query<{ amount: string }>(
      `SELECT amount::text AS amount FROM budget_ledger WHERE application_id = $1 AND bucket = $2 ORDER BY amount`,
      [id, bucket],
    )
  ).rows.map((r) => r.amount);
const notices = async (userId: string, key: string) =>
  (
    await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND template_key = $2`,
      [userId, key],
    )
  ).rows[0]!.n;
const audits = async (id: string, action: string) =>
  (
    await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE entity_id = $1 AND action = $2`,
      [id, action],
    )
  ).rows[0]!.n;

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
  await syncReferenceLists(h.container.prisma);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'EVD',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
  }));
  await h.db.query(`UPDATE projects SET cost_per_beneficiary = $2 WHERE id = $1`, [project, COST]);
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  for (const [division, rpm] of [
    [world.dhaka.division, world.users.rpmDhaka],
    [world.rangpur.division, world.users.rpmRangpur],
  ] as const)
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), project, division, rpm],
    );
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
     VALUES ($1, $2, $3, 'project_executive', $4, '{}', $5)`,
    [randomUUID(), project, world.users.executive, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

describe('the purchase evidence', () => {
  it('is refused before the support is paid', async () => {
    const id = await application('final_exam');
    const v = await as(world.users.general);
    const p = await placard(v, id);
    expect(p.status, JSON.stringify(p.body)).toBe(409);
    expect(p.body.error.code).toBe('evidence.not_paid');
    const res = await voucher(v, id, '100.00');
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error.code).toBe('evidence.not_paid');
    expect((await evidence(v, id)).maySubmit).toBe(false);
  });

  it('is sent once the placard photo and a voucher are in, and the verifiers hear of it', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    expect(await evidence(v, id)).toMatchObject({
      stage: 'payment',
      paid: { amount: COST },
      placard: null,
      vouchers: [],
      maySubmit: true,
      mayVerify: false,
    });

    const clientUuid = randomUUID();
    const first = await placard(v, id, clientUuid, 'সেলাই মেশিন কেনা হয়েছে');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.data.placard).toMatchObject({
      comment: 'সেলাই মেশিন কেনা হয়েছে',
      photos: [],
    });
    const activityId = first.body.data.placard.activityId as string;
    // the same placard sent again is the same one; another is refused
    const again = await placard(v, id, clientUuid, 'সেলাই মেশিন কেনা হয়েছে');
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.placard.activityId).toBe(activityId);
    const second = await placard(v, id);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('evidence.placard_exists');

    // a voucher resent from the phone is the same voucher
    const voucherUuid = randomUUID();
    const v1 = await voucher(v, id, '3000.00', voucherUuid);
    expect(v1.status, JSON.stringify(v1.body)).toBe(201);
    const v1Again = await voucher(v, id, '3000.00', voucherUuid);
    expect(v1Again.status).toBe(200);
    expect(v1Again.body.data.id).toBe(v1.body.data.id);
    // still waiting for the placard's photo
    expect((await row(id)).stage).toBe('payment');

    expect((await placardPhoto(v, activityId)).status).toBe(201);
    expect((await row(id)).stage).toBe('purchase');
    expect(await audits(id, 'evidence.submitted')).toBe(1);
    expect(await notices(world.users.executive, 'vouchers_submitted')).toBeGreaterThan(0);
    expect(await notices(world.users.rpmRangpur, 'vouchers_submitted')).toBe(0);

    // a later voucher still comes in, and sends nothing again
    const v2 = await voucher(v, id, '1500.00');
    expect(v2.status).toBe(201);
    expect(await audits(id, 'evidence.submitted')).toBe(1);

    const office = await evidence(await as(world.users.executive), id);
    expect(office).toMatchObject({
      stage: 'purchase',
      vouchersTotal: '4500.00',
      difference: { kind: 'less', amount: '500.00', actualExpense: COST },
      photosComplete: false,
      mayVerify: false,
    });
    expect(office.placard.photos).toHaveLength(1);

    // another volunteer and an official of another region do not reach it
    for (const other of [world.users.rangpurVolunteer, world.users.rpmRangpur]) {
      const res = await at(await as(other), 'get', `/applications/${id}/evidence`);
      expect(res.status).toBe(404);
    }
    const foreign = await placard(await as(world.users.rpmRangpur), id);
    expect(foreign.status).toBe(404);
  });

  it('is verified as a whole by an official who sent none of it, then locked and completed', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const { activityId, vouchers } = await sent(v, id, ['3000.00', '1000.00']);
    const exec = await as(world.users.executive);
    expect((await evidence(exec, id)).mayVerify).toBe(true);
    expect((await evidence(v, id)).mayVerify).toBe(false);

    // a voucher of the evidence is not verified alone
    const alone = await at(exec, 'post', `/vouchers/${vouchers[0]}/verify`).send({});
    expect(alone.status).toBe(409);
    expect(alone.body.error.code).toBe('evidence.verify_whole');
    // the volunteer, the Finance Team and an RPM of another region are refused
    expect((await verify(v, id)).status).toBe(403);
    expect((await verify(await as(world.users.rpmRangpur), id, '"x"')).status).toBe(404);
    // a stale version is refused
    expect((await verify(exec, id, '"stale"')).status).toBe(412);

    const done = await verify(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data).toMatchObject({
      locked: true,
      vouchersTotal: '4000.00',
      difference: { kind: 'less', amount: '1000.00', actualExpense: COST },
      verified: { by: { id: world.users.executive } },
      maySubmit: false,
      mayVerify: false,
    });
    expect(done.body.data.vouchers.every((x: { status: string }) => x.status === 'verified')).toBe(
      true,
    );
    expect(await row(id)).toMatchObject({
      stage: 'verified',
      status: 'completed',
      outcome: 'supported',
    });
    // nothing comes back: the rest is the family's own spending, and the whole support is spent
    expect(await ledger(id, 'actual_expense')).toEqual([COST]);
    expect(await ledger(id, 'voucher_verified')).toEqual(['1000.00', '3000.00']);
    expect(await audits(id, 'evidence.verified')).toBe(1);
    expect(await notices(world.users.general, 'application_completed')).toBeGreaterThan(0);

    const locked = await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM files f JOIN file_links l ON l.file_id = f.id
        WHERE f.locked_at IS NOT NULL AND l.entity_id = ANY($1::uuid[])`,
      [[activityId, ...vouchers]],
    );
    expect(locked.rows[0]!.n).toBe(3);

    // nothing more comes to a verified evidence
    const late = await voucher(v, id, '200.00');
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('evidence.locked');
    expect((await placard(v, id)).body.error.code).toBe('evidence.locked');
    const photoLate = await voucherPhoto(v, vouchers[0]!);
    expect(photoLate.status).toBe(409);
    expect(photoLate.body.error.code).toBe('evidence.locked');
    const placardLate = await placardPhoto(v, activityId);
    expect(placardLate.status).toBe(409);
    const twice = await verify(exec, id);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('evidence.locked');
  });

  it('books the support paid, no more, when the family added their own money', async () => {
    const id = await paid();
    await sent(await as(world.users.general), id, ['4000.00', '2500.00']);
    const done = await verify(await as(world.users.rpmDhaka), id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.difference).toEqual({
      kind: 'more',
      amount: '1500.00',
      actualExpense: COST,
    });
    expect(await ledger(id, 'actual_expense')).toEqual([COST]);
  });

  it('is never verified by an official who sent any of it', async () => {
    const id = await paid();
    const exec = await as(world.users.executive);
    await sent(exec, id, ['5000.00']);
    const own = await verify(exec, id);
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('evidence.own_evidence');
    expect((await evidence(exec, id)).mayVerify).toBe(false);
    expect((await verify(await as(world.users.rpmDhaka), id)).status).toBe(200);
  });

  it('is never verified by an official who uploaded one of its photos', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const p = await placard(v, id);
    expect((await placardPhoto(v, p.body.data.placard.activityId)).status).toBe(201);
    const v1 = await voucher(v, id, '5000.00');
    const exec = await as(world.users.executive);
    // the executive adds the voucher's photo for the volunteer
    expect((await voucherPhoto(exec, v1.body.data.id)).status).toBe(201);
    expect((await evidence(exec, id)).mayVerify).toBe(false);
    const own = await verify(exec, id);
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('evidence.own_evidence');
    expect((await verify(await as(world.users.rpmDhaka), id)).status).toBe(200);
  });

  it('takes a new version with every change of sent evidence, so a verifier reads it again', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    await sent(v, id, ['3000.00']);
    const exec = await as(world.users.executive);
    const seen = await etagOf(exec, id);
    // a voucher and its photo come after the verifier read the evidence
    const late = await voucher(v, id, '2000.00');
    expect(late.status).toBe(201);
    const afterVoucher = await etagOf(exec, id);
    expect(afterVoucher).not.toBe(seen);
    expect((await voucherPhoto(v, late.body.data.id)).status).toBe(201);
    expect(await etagOf(exec, id)).not.toBe(afterVoucher);
    expect((await verify(exec, id, seen)).status).toBe(412);
    const done = await verify(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.vouchersTotal).toBe('5000.00');
  });

  it('is refused on a project that is not running', async () => {
    const id = await paid();
    await sent(await as(world.users.general), id, ['5000.00']);
    await h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [project]);
    try {
      const res = await verify(await as(world.users.executive), id);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('workflow.guard.project_active');
    } finally {
      await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [project]);
    }
  });

  it('takes the placard and the vouchers the phone held offline, once each', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const now = new Date().toISOString();
    const record = (kind: string, payload: Record<string, unknown>, clientUuid = randomUUID()) => ({
      clientUuid,
      kind,
      target: id,
      projectId: project,
      payload,
      clientCreatedAt: now,
      clientUpdatedAt: now,
    });
    const placardRec = record('evidence_placard', { comment: 'দোকান থেকে কেনা' });
    const voucherRec = record('evidence_voucher', { amount: '4000.00' });
    const send = (records: unknown[]) =>
      at(v, 'post', '/sync/batch')
        .set('Idempotency-Key', randomUUID())
        .send({ deviceTime: now, records });
    const first = await send([placardRec, voucherRec]);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const [placardResult, voucherResult] = first.body.data.results;
    expect(placardResult).toMatchObject({ result: 'synced', status: 'payment' });
    expect(voucherResult).toMatchObject({ result: 'synced', status: 'submitted' });
    const seen = await evidence(v, id);
    expect(placardResult.serverId).toBe(seen.placard.activityId);
    expect(seen.vouchers.map((x: { id: string }) => x.id)).toEqual([voucherResult.serverId]);
    // sent again, as a phone that never heard the answer does: the same records
    const again = await send([placardRec, voucherRec]);
    expect(again.body.data.results.map((r: { serverId: string }) => r.serverId)).toEqual([
      placardResult.serverId,
      voucherResult.serverId,
    ]);
    expect((await evidence(v, id)).vouchers).toHaveLength(1);
    // the photos follow to the ids the server named, and the evidence is sent
    expect((await placardPhoto(v, placardResult.serverId)).status).toBe(201);
    expect((await voucherPhoto(v, voucherResult.serverId)).status).toBe(201);
    expect((await row(id)).stage).toBe('purchase');
    // a shape the phone should never send, and a record on a family not yet paid
    const wrong = await send([record('evidence_voucher', { amount: '-1' })]);
    expect(wrong.body.data.results[0]).toMatchObject({
      result: 'failed',
      code: 'validation.failed',
    });
    const unpaid = await application('exam');
    const early = await send([{ ...record('evidence_placard', {}), target: unpaid }]);
    expect(early.body.data.results[0]).toMatchObject({
      result: 'failed',
      code: 'evidence.not_paid',
    });
  });

  it('waits for every voucher photo before it is verified', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const p = await placard(v, id);
    expect((await placardPhoto(v, p.body.data.placard.activityId)).status).toBe(201);
    expect((await voucher(v, id, '5000.00')).status).toBe(201);
    expect((await row(id)).stage).toBe('purchase');
    const early = await verify(await as(world.users.executive), id);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('evidence.photos_pending');
  });

  it('takes placard photos only on a purchase, by their own slot', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const p = await placard(v, id);
    const activityId = p.body.data.placard.activityId as string;
    const slot = await placardPhoto(v, activityId, 'evidence');
    expect(slot.status).toBe(422);
    const other = await upload(await as(world.users.executive), {
      kind: 'visit_photo',
      entityType: 'activity',
      entityId: activityId,
      slot: 'visit_photo',
    });
    expect(other.status).toBe(422);
  });
});

describe('the database lock of a verified evidence', () => {
  it('refuses a new voucher, a new link and any change of a locked file', async () => {
    const id = await paid();
    const { activityId, vouchers } = await sent(await as(world.users.general), id, ['5000.00']);
    expect((await verify(await as(world.users.executive), id)).status).toBe(200);
    const file = (
      await h.db.query<{ file_id: string }>('SELECT file_id FROM file_links WHERE entity_id = $1', [
        activityId,
      ])
    ).rows[0]!.file_id;

    await expectSqlError(
      h.db.query(
        `INSERT INTO vouchers (id, project_id, application_id, kind, amount, status, submitted_by, created_by, updated_by)
         VALUES ($1, $2, $3, 'purchase', 10, 'submitted', $4, $4, $4)`,
        [randomUUID(), project, id, world.users.general],
      ),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      h.db.query(
        `INSERT INTO file_links (id, file_id, entity_type, entity_id, slot, created_by)
         VALUES ($1, $2, 'voucher', $3, 'voucher', $4)`,
        [randomUUID(), file, vouchers[0], world.users.general],
      ),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      h.db.query(`UPDATE files SET object_key = 'x' WHERE id = $1`, [file]),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      h.db.query(`UPDATE files SET locked_at = NULL WHERE id = $1`, [file]),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      h.db.query(`DELETE FROM files WHERE id = $1`, [file]),
      SQLSTATE.checkViolation,
    );
    // a locked voucher is neither changed nor removed
    await expect(
      h.db.query(`UPDATE vouchers SET amount = 1 WHERE id = $1`, [vouchers[0]]),
    ).rejects.toThrow();
    await expect(h.db.query(`DELETE FROM vouchers WHERE id = $1`, [vouchers[0]])).rejects.toThrow();
    await expectSqlError(
      h.db.query(`DELETE FROM file_links WHERE file_id = $1`, [file]),
      SQLSTATE.checkViolation,
    );
    // the processing of a photo may still write what it reads from the photo
    await h.db.query(`UPDATE files SET width = 10, height = 10 WHERE id = $1`, [file]);
  });
});
