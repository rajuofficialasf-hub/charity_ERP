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
// its photo and the vouchers with theirs are sent. An official decides the placard and each
// voucher on its own, never one they sent: a verified one locks, one sent back keeps its reason and
// is sent again as a new one. Once everything left is verified, an official who sent none of it
// completes the evidence, which books what was spent and completes the application.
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
const verifyItem = async (s: Session, id: string, itemId: string, ifMatch?: string) =>
  at(s, 'post', `/applications/${id}/evidence/${itemId}/verify`)
    .set('If-Match', ifMatch ?? (await etagOf(s, id)))
    .send({});
const returnItem = async (
  s: Session,
  id: string,
  itemId: string,
  reason = 'ছবি ঝাপসা',
  ifMatch?: string,
) =>
  at(s, 'post', `/applications/${id}/evidence/${itemId}/return`)
    .set('If-Match', ifMatch ?? (await etagOf(s, id)))
    .send({ reason });
const complete = async (s: Session, id: string, ifMatch?: string) =>
  at(s, 'post', `/applications/${id}/evidence/complete`)
    .set('If-Match', ifMatch ?? (await etagOf(s, id)))
    .send({});
/** Verifies each of these items, one after the other. */
const verifyEach = async (s: Session, id: string, itemIds: readonly string[]) => {
  for (const itemId of itemIds) {
    const res = await verifyItem(s, id, itemId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
};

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
/** How many photos of these placards and vouchers are locked. */
const lockedPhotos = async (itemIds: readonly string[]) =>
  (
    await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM files f JOIN file_links l ON l.file_id = f.id
        WHERE f.locked_at IS NOT NULL AND l.entity_id = ANY($1::uuid[])`,
      [itemIds],
    )
  ).rows[0]!.n;
/** Whether the caller's list marks this application as sent back. */
const returnedOnList = async (s: Session, id: string, own: boolean): Promise<boolean> => {
  const path = own ? '/me/applications' : `/projects/${project}/applications`;
  const res = await at(s, 'get', `${path}?limit=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const found = res.body.data.find((r: { id: string }) => r.id === id);
  expect(found, 'the application on the list').toBeDefined();
  return found.evidenceReturned;
};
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
      mayComplete: false,
      completed: null,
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
      mayComplete: false,
      // the placard and the first voucher wait for a decision; a voucher without its photo may
      // only be sent back
      placard: { verified: null, mayVerify: true, mayReturn: true },
    });
    expect(office.placard.photos).toHaveLength(1);
    expect(office.vouchers[1]).toMatchObject({ photos: [], mayVerify: false, mayReturn: true });

    // another volunteer and an official of another region do not reach it
    for (const other of [world.users.rangpurVolunteer, world.users.rpmRangpur]) {
      const res = await at(await as(other), 'get', `/applications/${id}/evidence`);
      expect(res.status).toBe(404);
    }
    const foreign = await placard(await as(world.users.rpmRangpur), id);
    expect(foreign.status).toBe(404);
  });

  it('is verified item by item, each locking alone, then completed by an official who sent none of it', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const { activityId, vouchers } = await sent(v, id, ['3000.00', '1000.00']);
    const exec = await as(world.users.executive);
    expect((await evidence(v, id)).placard).toMatchObject({ mayVerify: false, mayReturn: false });

    // a voucher of the evidence is decided on the application, not on its own page
    const alone = await at(exec, 'post', `/vouchers/${vouchers[0]}/verify`).send({});
    expect(alone.status).toBe(409);
    expect(alone.body.error.code).toBe('evidence.verify_on_application');
    // the volunteer and an RPM of another region are refused, and a stale version
    expect((await verifyItem(v, id, activityId)).status).toBe(403);
    expect((await verifyItem(await as(world.users.rpmRangpur), id, activityId, '"x"')).status).toBe(
      404,
    );
    expect((await verifyItem(exec, id, activityId, '"stale"')).status).toBe(412);
    // nothing is complete before it is verified
    const early = await complete(exec, id);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('evidence.not_all_verified');

    const seen = await etagOf(exec, id);
    const one = await verifyItem(exec, id, activityId);
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(one.body.data.placard).toMatchObject({
      verified: { by: { id: world.users.executive } },
      mayVerify: false,
      mayReturn: false,
    });
    // only the placard is decided and locked; the vouchers wait as they were
    expect(one.body.data.vouchers.map((x: { status: string }) => x.status)).toEqual([
      'submitted',
      'submitted',
    ]);
    expect(await lockedPhotos([activityId])).toBe(1);
    expect(await lockedPhotos(vouchers)).toBe(0);
    expect(await audits(id, 'evidence.item_verified')).toBe(1);
    expect((await row(id)).stage).toBe('purchase');
    // a decision is a change: whoever read the evidence before it reads it again
    expect((await verifyItem(exec, id, vouchers[0]!, seen)).status).toBe(412);
    const twice = await verifyItem(exec, id, activityId);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('evidence.item_decided');
    const morePhotos = await placardPhoto(v, activityId);
    expect(morePhotos.status).toBe(409);
    expect(morePhotos.body.error.code).toBe('evidence.item_decided');

    await verifyEach(exec, id, [vouchers[0]!]);
    expect(await ledger(id, 'voucher_verified')).toEqual(['3000.00']);
    expect((await evidence(exec, id)).mayComplete).toBe(false);
    expect((await complete(exec, id)).body.error.code).toBe('evidence.not_all_verified');
    await verifyEach(exec, id, [vouchers[1]!]);
    expect((await evidence(exec, id)).mayComplete).toBe(true);
    expect((await evidence(v, id)).mayComplete).toBe(false);
    expect((await complete(v, id)).status).toBe(403);
    expect((await complete(exec, id, '"stale"')).status).toBe(412);

    const done = await complete(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data).toMatchObject({
      locked: true,
      vouchersTotal: '4000.00',
      difference: { kind: 'less', amount: '1000.00', actualExpense: COST },
      completed: { by: { id: world.users.executive } },
      maySubmit: false,
      mayComplete: false,
    });
    expect(await row(id)).toMatchObject({
      stage: 'verified',
      status: 'completed',
      outcome: 'supported',
    });
    // nothing comes back: the rest is the family's own spending, and the whole support is spent
    expect(await ledger(id, 'actual_expense')).toEqual([COST]);
    expect(await ledger(id, 'voucher_verified')).toEqual(['1000.00', '3000.00']);
    expect(await audits(id, 'evidence.completed')).toBe(1);
    expect(await notices(world.users.general, 'application_completed')).toBeGreaterThan(0);
    expect(await lockedPhotos([activityId, ...vouchers])).toBe(3);

    // nothing more comes to a completed evidence, and nothing in it changes
    const late = await voucher(v, id, '200.00');
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('evidence.locked');
    expect((await placard(v, id)).body.error.code).toBe('evidence.locked');
    const photoLate = await voucherPhoto(v, vouchers[0]!);
    expect(photoLate.status).toBe(409);
    expect(photoLate.body.error.code).toBe('evidence.locked');
    expect((await placardPhoto(v, activityId)).body.error.code).toBe('evidence.locked');
    for (const res of [
      await complete(exec, id),
      await verifyItem(exec, id, activityId),
      await returnItem(exec, id, vouchers[0]!),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('evidence.locked');
    }
  });

  it('sends one voucher back with the reason, counts it no more, and takes it again as a new one', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const { activityId, vouchers } = await sent(v, id, ['3000.00', '1500.00']);
    const exec = await as(world.users.executive);
    const before = await notices(world.users.general, 'voucher_returned');

    // a reason is asked
    for (const reason of ['', '   ']) {
      const empty = await returnItem(exec, id, vouchers[1]!, reason);
      expect(empty.status).toBe(422);
    }
    const back = await returnItem(exec, id, vouchers[1]!, 'টাকার অঙ্ক পড়া যায় না');
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data).toMatchObject({
      vouchersTotal: '3000.00',
      difference: { kind: 'less', amount: '2000.00' },
      toResend: { placard: false, vouchers: 1 },
    });
    expect(back.body.data.vouchers[1]).toMatchObject({
      status: 'rejected',
      verified: null,
      returned: { by: { id: world.users.executive }, reason: 'টাকার অঙ্ক পড়া যায় না' },
      mayVerify: false,
      mayReturn: false,
    });
    // the other voucher and the placard stay as they were
    expect(back.body.data.vouchers[0]).toMatchObject({ status: 'submitted', returned: null });
    expect(back.body.data.placard.verified).toBeNull();
    // it no longer stands as submitted
    expect((await ledger(id, 'voucher_submitted')).map(Number).reduce((a, b) => a + b, 0)).toBe(
      3000,
    );
    expect(await audits(id, 'evidence.item_returned')).toBe(1);
    expect(await notices(world.users.general, 'voucher_returned')).toBe(before + 1);
    const notice = (
      await h.db.query<{ params: Record<string, unknown> }>(
        `SELECT params FROM notifications WHERE user_id = $1 AND template_key = 'voucher_returned'
          ORDER BY created_at DESC LIMIT 1`,
        [world.users.general],
      )
    ).rows[0]!;
    expect(notice.params).toMatchObject({
      message: 'টাকার অঙ্ক পড়া যায় না',
      applicationId: id,
      projectId: project,
    });
    expect(await returnedOnList(v, id, true)).toBe(true);
    expect(await returnedOnList(exec, id, false)).toBe(true);

    // a decided voucher stays decided and takes no photo
    expect((await verifyItem(exec, id, vouchers[1]!)).body.error.code).toBe(
      'evidence.item_decided',
    );
    expect((await voucherPhoto(v, vouchers[1]!)).body.error.code).toBe('evidence.item_decided');

    // the volunteer sends only that one again, and the office hears of it once its photo is in
    const heard = await notices(world.users.executive, 'vouchers_submitted');
    h.clock.advance(1000);
    const again = await voucher(v, id, '1500.00');
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(await notices(world.users.executive, 'vouchers_submitted')).toBe(heard);
    expect((await voucherPhoto(v, again.body.data.id)).status).toBe(201);
    expect(await notices(world.users.executive, 'vouchers_submitted')).toBe(heard + 1);
    expect(await returnedOnList(v, id, true)).toBe(false);
    expect((await evidence(exec, id)).toResend).toEqual({ placard: false, vouchers: 0 });

    await verifyEach(exec, id, [activityId, vouchers[0]!, again.body.data.id]);
    const done = await complete(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.vouchersTotal).toBe('4500.00');
    expect(done.body.data.vouchers).toHaveLength(3);
  });

  it('sends the placard back and takes a new one beside the kept one', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const { activityId, vouchers } = await sent(v, id, ['5000.00']);
    const exec = await as(world.users.executive);
    await verifyEach(exec, id, vouchers);
    const back = await returnItem(exec, id, activityId, 'পণ্য দেখা যায় না');
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data).toMatchObject({
      placard: null,
      toResend: { placard: true, vouchers: 0 },
      mayComplete: false,
    });
    expect(back.body.data.returnedPlacards).toMatchObject([
      { activityId, returned: { reason: 'পণ্য দেখা যায় না' } },
    ]);
    expect(back.body.data.returnedPlacards[0].photos).toHaveLength(1);
    expect(await notices(world.users.general, 'placard_returned')).toBe(1);
    expect((await complete(exec, id)).body.error.code).toBe('evidence.not_all_verified');
    expect((await row(id)).stage).toBe('purchase');

    const fresh = await placard(v, id);
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
    const next = fresh.body.data.placard.activityId as string;
    expect(next).not.toBe(activityId);
    // one that waits for a decision is the only one
    expect((await placard(v, id)).body.error.code).toBe('evidence.placard_exists');
    // without its photo it may be sent back, never verified
    expect((await evidence(exec, id)).placard).toMatchObject({ mayVerify: false, mayReturn: true });
    expect((await verifyItem(exec, id, next)).body.error.code).toBe('evidence.photos_pending');
    expect((await placardPhoto(v, next)).status).toBe(201);
    await verifyEach(exec, id, [next]);
    expect((await complete(exec, id)).status).toBe(200);
    // the whole support is spent on the placard that counts
    const spent = await h.db.query<{ reference_id: string }>(
      `SELECT reference_id FROM budget_ledger WHERE application_id = $1 AND bucket = 'actual_expense'`,
      [id],
    );
    expect(spent.rows).toEqual([{ reference_id: next }]);
  });

  it('completes without a voucher sent back and never sent again', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const { activityId, vouchers } = await sent(v, id, ['5000.00', '5000.00']);
    const exec = await as(world.users.executive);
    expect((await returnItem(exec, id, vouchers[1]!, 'একই ভাউচার দুবার')).status).toBe(200);
    await verifyEach(exec, id, [activityId, vouchers[0]!]);
    expect(await evidence(exec, id)).toMatchObject({
      mayComplete: true,
      toResend: { placard: false, vouchers: 1 },
    });
    const done = await complete(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.vouchersTotal).toBe('5000.00');
    // once complete there is nothing to send again
    expect(await returnedOnList(v, id, true)).toBe(false);
  });

  it('refuses an item of another application', async () => {
    const [mine, other] = [await paid(), await paid()];
    const v = await as(world.users.general);
    await sent(v, mine, ['5000.00']);
    const theirs = await sent(v, other, ['5000.00']);
    const exec = await as(world.users.executive);
    for (const itemId of [theirs.activityId, theirs.vouchers[0]!, randomUUID()]) {
      expect((await verifyItem(exec, mine, itemId)).status).toBe(404);
      expect((await returnItem(exec, mine, itemId)).status).toBe(404);
    }
    expect((await evidence(exec, other)).placard.verified).toBeNull();
  });

  it('books the support paid, no more, when the family added their own money', async () => {
    const id = await paid();
    const { activityId, vouchers } = await sent(await as(world.users.general), id, [
      '4000.00',
      '2500.00',
    ]);
    const rpm = await as(world.users.rpmDhaka);
    await verifyEach(rpm, id, [activityId, ...vouchers]);
    const done = await complete(rpm, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.difference).toEqual({
      kind: 'more',
      amount: '1500.00',
      actualExpense: COST,
    });
    expect(await ledger(id, 'actual_expense')).toEqual([COST]);
  });

  it('counts the support as used once its evidence completes, not when it is paid', async () => {
    const used = async () => {
      const res = await at(await as(world.users.pm), 'get', `/projects/${project}/account`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.data.used as string;
    };
    const actual = async () =>
      (
        await h.db.query<{ sum: string }>(
          `SELECT COALESCE(sum(amount), 0)::numeric(14,2)::text AS sum FROM budget_ledger
            WHERE project_id = $1 AND bucket = 'actual_expense'`,
          [project],
        )
      ).rows[0]!.sum;
    const before = await used();
    const id = await paid();
    // the support paid is not yet used
    expect(await used()).toBe(before);
    const { activityId, vouchers } = await sent(await as(world.users.general), id, [COST]);
    const rpm = await as(world.users.rpmDhaka);
    await verifyEach(rpm, id, [activityId, ...vouchers]);
    expect((await complete(rpm, id)).status).toBe(200);
    expect(await used()).toBe(await actual());
    expect(await used()).not.toBe(before);
  });

  it('is decided and completed by nobody who sent any of it', async () => {
    const id = await paid();
    const exec = await as(world.users.executive);
    const rpm = await as(world.users.rpmDhaka);
    const { activityId, vouchers } = await sent(exec, id, ['5000.00']);
    for (const itemId of [activityId, vouchers[0]!])
      for (const res of [await verifyItem(exec, id, itemId), await returnItem(exec, id, itemId)]) {
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('evidence.own_evidence');
      }
    expect((await evidence(exec, id)).placard).toMatchObject({
      mayVerify: false,
      mayReturn: false,
    });
    await verifyEach(rpm, id, [activityId, ...vouchers]);
    const own = await complete(exec, id);
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('evidence.own_evidence');
    expect((await evidence(exec, id)).mayComplete).toBe(false);
    expect((await complete(rpm, id)).status).toBe(200);
  });

  it('keeps an official who uploaded one photo from deciding that item and completing, not the rest', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const p = await placard(v, id);
    const activityId = p.body.data.placard.activityId as string;
    expect((await placardPhoto(v, activityId)).status).toBe(201);
    const v1 = await voucher(v, id, '5000.00');
    const exec = await as(world.users.executive);
    // the executive adds the voucher's photo for the volunteer
    expect((await voucherPhoto(exec, v1.body.data.id)).status).toBe(201);
    const own = await verifyItem(exec, id, v1.body.data.id);
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('evidence.own_evidence');
    await verifyEach(exec, id, [activityId]);
    const rpm = await as(world.users.rpmDhaka);
    await verifyEach(rpm, id, [v1.body.data.id]);
    expect((await complete(exec, id)).body.error.code).toBe('evidence.own_evidence');
    expect((await complete(rpm, id)).status).toBe(200);
  });

  it('counts a voucher that arrives after everything was verified', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const { activityId, vouchers } = await sent(v, id, ['3000.00']);
    const exec = await as(world.users.executive);
    await verifyEach(exec, id, [activityId, ...vouchers]);
    const seen = await etagOf(exec, id);
    const late = await voucher(v, id, '2000.00');
    expect(late.status).toBe(201);
    const afterVoucher = await etagOf(exec, id);
    expect(afterVoucher).not.toBe(seen);
    expect((await voucherPhoto(v, late.body.data.id)).status).toBe(201);
    expect(await etagOf(exec, id)).not.toBe(afterVoucher);
    expect((await complete(exec, id, seen)).status).toBe(412);
    expect((await complete(exec, id)).body.error.code).toBe('evidence.not_all_verified');
    await verifyEach(exec, id, [late.body.data.id]);
    const done = await complete(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.vouchersTotal).toBe('5000.00');
  });

  it('is refused on a project that is not running', async () => {
    const id = await paid();
    const { activityId } = await sent(await as(world.users.general), id, ['5000.00']);
    const exec = await as(world.users.executive);
    await h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [project]);
    try {
      for (const res of [
        await verifyItem(exec, id, activityId),
        await returnItem(exec, id, activityId),
        await complete(exec, id),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('workflow.guard.project_active');
      }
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
    // a phone that hears of the placard only after it came back still learns its own id
    expect(
      (await returnItem(await as(world.users.executive), id, placardResult.serverId)).status,
    ).toBe(200);
    const later = await send([placardRec]);
    expect(later.body.data.results[0]).toMatchObject({
      result: 'synced',
      serverId: placardResult.serverId,
    });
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

  it('waits for the photo of a voucher before it is verified, not before it is sent back', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const p = await placard(v, id);
    expect((await placardPhoto(v, p.body.data.placard.activityId)).status).toBe(201);
    const v1 = await voucher(v, id, '5000.00');
    expect((await row(id)).stage).toBe('purchase');
    const exec = await as(world.users.executive);
    const early = await verifyItem(exec, id, v1.body.data.id);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('evidence.photos_pending');
    expect((await returnItem(exec, id, v1.body.data.id)).status).toBe(200);
    // its photo, still on the phone, has nowhere to go
    expect((await voucherPhoto(v, v1.body.data.id)).body.error.code).toBe('evidence.item_decided');
  });

  it('is not decided before it is sent', async () => {
    const id = await paid();
    const v = await as(world.users.general);
    const v1 = await voucher(v, id, '5000.00');
    const exec = await as(world.users.executive);
    for (const res of [
      await verifyItem(exec, id, v1.body.data.id),
      await returnItem(exec, id, v1.body.data.id),
      await complete(exec, id),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('evidence.not_sent');
    }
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

describe('the database lock of a completed evidence', () => {
  it('refuses a new voucher, a new link and any change of a locked file', async () => {
    const id = await paid();
    const { activityId, vouchers } = await sent(await as(world.users.general), id, ['5000.00']);
    const exec = await as(world.users.executive);
    await verifyEach(exec, id, [activityId, ...vouchers]);
    expect((await complete(exec, id)).status).toBe(200);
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
