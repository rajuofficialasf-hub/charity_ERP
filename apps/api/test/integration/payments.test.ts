import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { syncReferenceLists } from '../../src/services/reference-lists-sync.js';
import { accessWorld } from './support/access-fixtures.js';
import { applicationProject, applicationRow } from './support/applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import { volunteer } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The payments an official records and the vouchers of a project: a claim paid once at its
// verified total, a transaction id used once, a replay of the same request answered without a
// second write, an advance reconciled once, a voucher verified once by someone other than its
// submitter; each with its ledger rows and audit entry, and the reach of each caller.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const as = (userId: string) => login(h, accounts.get(userId)!);
const api = () => request(h.server());
const at = (s: Session, method: 'get' | 'post', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let generalVolunteer: string;
let finance: string;
let codes = 0;

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  finance = await make('staff')('finance_team');
  await syncReferenceLists(h.container.prisma);
  await seedWorkflows(new SeedContext(h.container.prisma));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
});
afterAll(async () => h.close());

/**
 * A running project of the PM's program with its form published: the Dhaka RPM and executive on
 * its Dhaka area, the Rangpur RPM on its Rangpur area, and the general volunteer at work on it.
 */
async function runningProject(workflowKey = 'distribution') {
  codes += 1;
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: `PY${String.fromCharCode(64 + codes)}`,
    year: 2026,
    name: { bn: 'পরিশোধ', en: 'Payments' },
    source: { kind: 'workflow', workflowKey },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = made.body.data.id as string;
  const { versionId } = await applicationProject(h, await as(world.users.monitoring), id, {
    workflow: workflowKey,
  });
  for (const [division, rpm] of [
    [world.dhaka.division, world.users.rpmDhaka],
    [world.rangpur.division, world.users.rpmRangpur],
  ] as const)
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), id, division, rpm],
    );
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
     VALUES ($1, $2, $3, 'project_executive', $4, '{}', $5)`,
    [randomUUID(), id, world.users.executive, world.dhaka.division, world.users.rpmDhaka],
  );
  await assign(id, generalVolunteer);
  return { id, versionId };
}
type Running = Awaited<ReturnType<typeof runningProject>>;

const assign = (projectId: string, volunteerId: string) =>
  h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), projectId, volunteerId, world.dhaka.division, world.users.rpmDhaka],
  );

/** A claim of the volunteer, verified at the given total. */
async function verifiedClaim(projectId: string, volunteerId = generalVolunteer, total = '450.00') {
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO expense_claims (id, project_id, volunteer_id, status, submitted_at, total, verified_total, verified_at, verified_by)
     VALUES ($1, $2, $3, 'verified', now(), $4, $4, now(), $5)`,
    [id, projectId, volunteerId, total, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO expense_items (id, expense_claim_id, category_code, amount, verified_amount, description)
     VALUES ($1, $2, 'food', $3, $3, 'Lunch for the team')`,
    [randomUUID(), id, total],
  );
  return id;
}

/** An application of the general volunteer in the Dhaka area, in implementation unless told. */
const application = (project: Running, status = 'implementation') =>
  applicationRow(h.db, {
    projectId: project.id,
    versionId: project.versionId,
    loc: world.dhaka,
    status,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
  });

/** The ledger rows of a bucket of the project, as text amounts in the order written. */
async function bucket(projectId: string, name: string): Promise<string[]> {
  const { rows } = await h.db.query<{ amount: string }>(
    `SELECT amount::text AS amount FROM budget_ledger WHERE project_id = $1 AND bucket = $2 ORDER BY id`,
    [projectId, name],
  );
  return rows.map((r) => r.amount);
}

async function auditOf(entityId: string, action: string) {
  const { rows } = await h.db.query<{ new: Record<string, unknown> }>(
    `SELECT new FROM audit_log WHERE entity_id = $1 AND action = $2`,
    [entityId, action],
  );
  return rows.map((r) => r.new);
}

async function notices(userId: string, key: string): Promise<number> {
  const { rows } = await h.db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND template_key = $2`,
    [userId, key],
  );
  return rows[0]!.n;
}

const bkash = (transactionId: string, amount = '450.00') => ({
  paidOn: '2026-12-05',
  amount,
  methodCode: 'bkash',
  transactionId,
});

/** An advance of 10,000 on an application, paid by bKash. */
const advance = (applicationId: string, transactionId: string) => ({
  ...bkash(transactionId, '10000.00'),
  type: 'advance',
  applicationId,
});

const pay = (s: Session, claimId: string, body: object, key = randomUUID()) =>
  at(s, 'post', `/expense-claims/${claimId}/payment`).set('Idempotency-Key', key).send(body);

describe('the payment of a claim', () => {
  it('pays the verified total once, writes Expense Paid and tells the claimant', async () => {
    const project = await runningProject();
    const claimId = await verifiedClaim(project.id);
    const exec = await as(world.users.executive);
    const before = await at(exec, 'get', `/expense-claims/${claimId}`);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(before.body.data.payment).toBeNull();
    const wrong = await pay(exec, claimId, bkash('PYA001', '500.00'));
    expect(wrong.status).toBe(422);
    expect(JSON.stringify(wrong.body)).toContain('validation.payment_amount_mismatch');

    const res = await pay(exec, claimId, bkash(' pya 001 '));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.data).toMatchObject({
      type: 'volunteer_reimbursement',
      expenseClaimId: claimId,
      amount: '450.00',
      transactionId: 'PYA001',
      paidOn: '2026-12-05',
    });
    const claim = await at(await as(world.users.general), 'get', `/me/expense-claims/${claimId}`);
    expect(claim.body.data.status).toBe('paid');
    // the office's read of the claim shows how it was paid
    const read = await at(exec, 'get', `/expense-claims/${claimId}`);
    expect(read.body.data.payment).toMatchObject({
      id: res.body.data.id,
      methodCode: 'bkash',
      transactionId: 'PYA001',
      amount: '450.00',
    });
    expect(await bucket(project.id, 'expense_paid')).toEqual(['450.00']);
    expect(await notices(world.users.general, 'expense_claim_paid')).toBeGreaterThan(0);
    // the Finance Team hears of it in words of the accounts, not as the claimant
    expect(await notices(finance, 'expense_claim_paid')).toBe(0);
    expect(await notices(finance, 'expense_claim_paid_office')).toBeGreaterThan(0);
    expect(await auditOf(res.body.data.id, 'payment.record')).toEqual([
      expect.objectContaining({ amount: '450.00', transactionId: 'PYA001' }),
    ]);

    const second = await pay(exec, claimId, bkash('PYA002'));
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('payment.claim_already_paid');
  });

  it('answers a repeat of the same request with the first payment and writes nothing again', async () => {
    const project = await runningProject();
    const claimId = await verifiedClaim(project.id);
    const exec = await as(world.users.executive);
    const key = randomUUID();
    const first = await pay(exec, claimId, bkash('PYB001'), key);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await pay(exec, claimId, bkash('PYB001'), key);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.id).toBe(first.body.data.id);
    const { rows } = await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments WHERE expense_claim_id = $1`,
      [claimId],
    );
    expect(rows[0]!.n).toBe(1);
    expect(await bucket(project.id, 'expense_paid')).toEqual(['450.00']);

    const keyless = await at(exec, 'post', `/expense-claims/${claimId}/payment`).send(
      bkash('PYB002'),
    );
    expect(keyless.status).toBe(422);
    expect(JSON.stringify(keyless.body)).toContain('Idempotency-Key');
  });

  it('refuses a claim not verified yet', async () => {
    const project = await runningProject();
    const claimId = await verifiedClaim(project.id);
    await h.db.query(
      `UPDATE expense_claims SET status = 'submitted', verified_total = NULL WHERE id = $1`,
      [claimId],
    );
    const res = await pay(await as(world.users.executive), claimId, bkash('PYC001'));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('payment.claim_not_verified');
  });

  it('uses a transaction id once, compared without spaces and in capitals', async () => {
    const project = await runningProject();
    const exec = await as(world.users.executive);
    const first = await pay(exec, await verifiedClaim(project.id), bkash('TX123'));
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const reused = await pay(exec, await verifiedClaim(project.id), bkash('tx123 '));
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('payment.transaction_id_exists');
  });

  it('records a cash payment without a transaction id, and asks one of every other method', async () => {
    const project = await runningProject();
    const exec = await as(world.users.executive);
    const noId = await pay(exec, await verifiedClaim(project.id), {
      paidOn: '2026-12-05',
      amount: '450.00',
      methodCode: 'bkash',
    });
    expect(noId.status).toBe(422);
    expect(JSON.stringify(noId.body)).toContain('validation.transaction_id_required');
    const cash = await pay(exec, await verifiedClaim(project.id), {
      paidOn: '2026-12-05',
      amount: '450.00',
      methodCode: 'cash',
    });
    expect(cash.status, JSON.stringify(cash.body)).toBe(201);
    expect(cash.body.data).toMatchObject({ methodCode: 'cash', transactionId: null });
    const unknown = await pay(exec, await verifiedClaim(project.id), {
      ...bkash('PYD001'),
      methodCode: 'cheque',
    });
    expect(unknown.status).toBe(422);
  });

  it('takes the methods the admin keeps on the list, and keeps cash on it', async () => {
    const project = await runningProject();
    const head = await as(world.users.head);
    const methods = '/api/v1/reference-lists/payment_method';
    // the list goes back as it was for the other cases of this file, whatever the outcome
    const restore = async () => {
      await api().patch(`${methods}/items/rocket`).set(bearer(head)).send({ active: true });
      // a method a payment names stays on the list, switched off
      await api().patch(`${methods}/items/upay`).set(bearer(head)).send({ active: false });
    };
    try {
      // the Department Head adds a mobile wallet and switches one off on the settings page
      const added = await api()
        .post(methods)
        .set(bearer(head))
        .send({ code: 'upay', label: { bn: 'উপায়', en: 'Upay' } });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      const off = await api()
        .patch(`${methods}/items/rocket`)
        .set(bearer(head))
        .send({ active: false });
      expect(off.status, JSON.stringify(off.body)).toBe(200);
      // cash is the one method without a transaction id, so it stays on the list
      const cashOff = await api()
        .patch(`${methods}/items/cash`)
        .set(bearer(head))
        .send({ active: false });
      expect(cashOff.status).toBe(409);
      expect(cashOff.body.error.code).toBe('reference.system_entry');
      // a PM keeps the list as it is
      const pm = await api()
        .post(methods)
        .set(bearer(await as(world.users.pm)))
        .send({ code: 'surecash', label: { bn: 'শিওরক্যাশ', en: 'SureCash' } });
      expect(pm.status).toBe(403);

      const exec = await as(world.users.executive);
      const upay = await pay(exec, await verifiedClaim(project.id), {
        ...bkash('PYM001'),
        methodCode: 'upay',
      });
      expect(upay.status, JSON.stringify(upay.body)).toBe(201);
      expect(upay.body.data).toMatchObject({ methodCode: 'upay', transactionId: 'PYM001' });
      const rocket = await pay(exec, await verifiedClaim(project.id), {
        ...bkash('PYM002'),
        methodCode: 'rocket',
      });
      expect(rocket.status).toBe(422);
      expect(JSON.stringify(rocket.body)).toContain('validation.option_unknown');
    } finally {
      await restore();
    }
  });

  it('refuses an official paying a claim of their own', async () => {
    const project = await runningProject();
    const own = await volunteer(h.db, world.dhaka, world.users.executive);
    await assign(project.id, own);
    const claimId = await verifiedClaim(project.id, own);
    const res = await pay(await as(world.users.executive), claimId, bkash('PYE001'));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('expense_claim.own_claim');
    // another official of the area pays it
    const rpm = await pay(await as(world.users.rpmDhaka), claimId, bkash('PYE001'));
    expect(rpm.status, JSON.stringify(rpm.body)).toBe(201);
  });

  it('refuses a volunteer, the Finance Team and an RPM of another region', async () => {
    const project = await runningProject();
    const claimId = await verifiedClaim(project.id);
    expect((await pay(await as(world.users.general), claimId, bkash('PYF001'))).status).toBe(403);
    expect((await pay(await as(finance), claimId, bkash('PYF001'))).status).toBe(403);
    expect((await pay(await as(world.users.rpmRangpur), claimId, bkash('PYF001'))).status).toBe(
      404,
    );
    const { rows } = await h.db.query<{ status: string }>(
      `SELECT status FROM expense_claims WHERE id = $1`,
      [claimId],
    );
    expect(rows[0]!.status).toBe('verified');
  });
});

describe('a payment on an application', () => {
  it('reconciles an advance once: the actual expense, and the rest returned', async () => {
    const project = await runningProject();
    const applicationId = await application(project);
    const exec = await as(world.users.executive);
    const paid = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send(advance(applicationId, 'PYG001'));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(paid.body.data).toMatchObject({ type: 'advance', applicationId, reconciledAt: null });
    expect(await bucket(project.id, 'advance')).toEqual(['10000.00']);
    const paymentId = paid.body.data.id as string;

    const above = await at(exec, 'post', `/payments/${paymentId}/reconcile`).send({
      actualExpense: '10000.01',
    });
    expect(above.status).toBe(422);
    expect(JSON.stringify(above.body)).toContain('validation.not_above_advance');
    expect(
      (
        await at(await as(world.users.general), 'post', `/payments/${paymentId}/reconcile`).send({
          actualExpense: '8500.00',
        })
      ).status,
    ).toBe(403);

    const done = await at(exec, 'post', `/payments/${paymentId}/reconcile`).send({
      actualExpense: '8500.00',
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.reconciledAt).not.toBeNull();
    expect(await bucket(project.id, 'actual_expense')).toEqual(['8500.00']);
    expect(await bucket(project.id, 'returned')).toEqual(['1500.00']);
    expect(await auditOf(paymentId, 'payment.reconcile')).toHaveLength(1);
    const again = await at(exec, 'post', `/payments/${paymentId}/reconcile`).send({
      actualExpense: '8500.00',
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('payment.already_reconciled');
    // the official who recorded the advance reconciled it; a further advance may follow
    const more = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send(advance(applicationId, 'PYG002'));
    expect(more.status, JSON.stringify(more.body)).toBe(201);
  });

  it("writes a beneficiary's support on the application once, never reconciled", async () => {
    const project = await runningProject();
    const applicationId = await application(project);
    const exec = await as(world.users.executive);
    const paid = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send({ ...bkash('PYH001', '3000.00'), type: 'beneficiary_support', applicationId });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(await bucket(project.id, 'beneficiary_support')).toEqual(['3000.00']);
    expect(await auditOf(paid.body.data.id, 'payment.record')).toEqual([
      expect.objectContaining({ amount: '3000.00', transactionId: 'PYH001' }),
    ]);
    // the support is paid once per application
    const twice = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send({ ...bkash('PYH002', '3000.00'), type: 'beneficiary_support', applicationId });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('payment.support_already_paid');
    expect(await bucket(project.id, 'beneficiary_support')).toEqual(['3000.00']);
    const reconcile = await at(exec, 'post', `/payments/${paid.body.data.id}/reconcile`).send({
      actualExpense: '100.00',
    });
    expect(reconcile.status).toBe(409);
    expect(reconcile.body.error.code).toBe('payment.not_advance');
  });

  it('refuses the Finance Team, a volunteer and an RPM of another region', async () => {
    const project = await runningProject();
    const applicationId = await application(project);
    const send = async (userId: string) =>
      (
        await at(await as(userId), 'post', `/projects/${project.id}/payments`)
          .set('Idempotency-Key', randomUUID())
          .send(advance(applicationId, 'PYI001'))
      ).status;
    expect(await send(finance)).toBe(403);
    expect(await send(world.users.general)).toBe(403);
    expect(await send(world.users.rpmRangpur)).toBe(404);
    expect(await bucket(project.id, 'advance')).toEqual([]);
  });

  it('pays only an application that holds its approval, on a running project', async () => {
    const project = await runningProject();
    const exec = await as(world.users.executive);
    const pending = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send(advance(await application(project, 'submitted'), 'PYK001'));
    expect(pending.status).toBe(409);
    expect(pending.body.error.code).toBe('payment.application_not_approved');
    const paid = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send(advance(await application(project), 'PYK002'));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    // a closed project is read-only, so its advance is no longer reconciled
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [project.id]);
    const closed = await at(exec, 'post', `/payments/${paid.body.data.id}/reconcile`).send({
      actualExpense: '9000.00',
    });
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('workflow.guard.project_active');
    expect(await bucket(project.id, 'actual_expense')).toEqual([]);
  });

  it('lists the payments to the Finance Team, of one type or of all', async () => {
    const project = await runningProject();
    const exec = await as(world.users.executive);
    expect((await pay(exec, await verifiedClaim(project.id), bkash('PYJ001'))).status).toBe(201);
    const paid = await at(exec, 'post', `/projects/${project.id}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send(advance(await application(project), 'PYJ002'));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const reader = await as(finance);
    const all = await at(reader, 'get', `/projects/${project.id}/payments`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.data).toHaveLength(2);
    const advances = await at(reader, 'get', `/projects/${project.id}/payments?type=advance`);
    expect(advances.body.data.map((p: { type: string }) => p.type)).toEqual(['advance']);
    expect(
      (await at(await as(world.users.general), 'get', `/projects/${project.id}/payments`)).status,
    ).toBe(403);
  });
});

describe('an advance of a tube well', () => {
  const send = (s: Session, projectId: string, body: object) =>
    at(s, 'post', `/projects/${projectId}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const stageOf = async (id: string) =>
    (
      await h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [
        id,
      ])
    ).rows[0]!.stage;
  const advancesOf = async (userId: string, applicationId: string) => {
    const res = await at(await as(userId), 'get', `/applications/${applicationId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.data.advances;
  };

  it('opens the work with the first one, tells the volunteer, and adds every further one', async () => {
    const project = await runningProject('advance_voucher');
    await h.db.query(`UPDATE projects SET cost_per_beneficiary = 15000 WHERE id = $1`, [
      project.id,
    ]);
    const applicationId = await application(project);
    const rpm = await as(world.users.rpmDhaka);
    expect(await advancesOf(world.users.rpmDhaka, applicationId)).toEqual({
      items: [],
      total: '0.00',
      plannedCost: '15000.00',
      mayRecord: true,
      // nothing is to return before the tube well is settled
      returns: {
        items: [],
        returned: '0.00',
        received: '0.00',
        outstanding: '0.00',
        mayRecord: false,
        mayCancel: false,
      },
    });

    const first = await send(rpm, project.id, advance(applicationId, 'PYS001'));
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(await stageOf(applicationId)).toBe('fund_sent');
    expect(await bucket(project.id, 'advance')).toEqual(['10000.00']);
    expect(await notices(world.users.general, 'advance_sent')).toBe(1);

    // a second one passes the planned cost of a tube well, and is accepted
    const second = await send(rpm, project.id, advance(applicationId, 'PYS002'));
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(await stageOf(applicationId)).toBe('fund_sent');
    expect(await bucket(project.id, 'advance')).toEqual(['10000.00', '10000.00']);
    expect(await notices(world.users.general, 'advance_sent')).toBe(2);
    expect(await notices(world.users.team, 'advance_sent')).toBe(0);

    const office = await advancesOf(world.users.rpmDhaka, applicationId);
    expect(office).toMatchObject({ total: '20000.00', plannedCost: '15000.00', mayRecord: true });
    expect(office.items).toEqual([
      {
        id: first.body.data.id,
        paidOn: '2026-12-05',
        amount: '10000.00',
        methodCode: 'bkash',
        transactionId: 'PYS001',
      },
      {
        id: second.body.data.id,
        paidOn: '2026-12-05',
        amount: '10000.00',
        methodCode: 'bkash',
        transactionId: 'PYS002',
      },
    ]);
    // the volunteer reads what was sent, never the project's planned cost
    const own = await advancesOf(world.users.general, applicationId);
    expect(own).toMatchObject({ total: '20000.00', plannedCost: null, mayRecord: false });
    expect(own.items).toHaveLength(2);

    // the tube well is settled by its vouchers, never advance by advance
    const reconcile = await at(rpm, 'post', `/payments/${first.body.data.id}/reconcile`).send({
      actualExpense: '8500.00',
    });
    expect(reconcile.status).toBe(409);
    expect(reconcile.body.error.code).toBe('payment.settled_with_application');
    expect(await bucket(project.id, 'actual_expense')).toEqual([]);

    // a team member who created an application reads it, never the money sent to its volunteer
    const member = await volunteer(h.db, world.dhaka, world.users.team, { type: 'team_member' });
    await h.db.query(
      `INSERT INTO volunteer_teams (id, project_id, lead_volunteer_id, member_volunteer_id, consent_status, consent_at, created_by)
       VALUES ($1, $2, $3, $4, 'accepted', now(), $5)`,
      [randomUUID(), project.id, generalVolunteer, member, world.users.general],
    );
    const byTeam = await applicationRow(h.db, {
      projectId: project.id,
      versionId: project.versionId,
      loc: world.dhaka,
      status: 'implementation',
      ownerVolunteerId: generalVolunteer,
      createdByUserId: world.users.team,
    });
    expect((await send(rpm, project.id, advance(byTeam, 'PYS003'))).status).toBe(201);
    expect(await advancesOf(world.users.team, byTeam)).toBeNull();
    expect((await advancesOf(world.users.general, byTeam)).items).toHaveLength(1);

    // once the work is over the office reads the advances and records no more
    await h.db.query(`UPDATE applications SET status = 'completed' WHERE id = $1`, [applicationId]);
    expect(await advancesOf(world.users.rpmDhaka, applicationId)).toMatchObject({
      total: '20000.00',
      mayRecord: false,
    });
  });

  it('takes no advance before the approval, after the work is settled or without a volunteer', async () => {
    const project = await runningProject('advance_voucher');
    const rpm = await as(world.users.rpmDhaka);
    const refused = async (applicationId: string, id: string, body: object = {}) => {
      const res = await send(rpm, project.id, { ...advance(applicationId, id), ...body });
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      return res.body.error.code as string;
    };
    expect(await refused(await application(project, 'submitted'), 'PYT001')).toBe(
      'payment.application_not_approved',
    );
    for (const status of ['completed', 'closed'])
      expect(await refused(await application(project, status), 'PYT002')).toBe(
        'payment.application_settled',
      );
    const unowned = await applicationRow(h.db, {
      projectId: project.id,
      versionId: project.versionId,
      loc: world.dhaka,
      status: 'implementation',
    });
    expect(await refused(unowned, 'PYT003')).toBe('payment.advance_needs_volunteer');
    // the money of a tube well goes as advances, never as a beneficiary's support
    const applicationId = await application(project);
    expect(await refused(applicationId, 'PYT004', { type: 'beneficiary_support' })).toBe(
      'payment.support_not_allowed',
    );
    expect(await stageOf(applicationId)).toBeNull();
    expect(await bucket(project.id, 'advance')).toEqual([]);
    expect(await bucket(project.id, 'beneficiary_support')).toEqual([]);

    const paid = await send(rpm, project.id, advance(applicationId, 'PYT005'));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(await refused(applicationId, 'pyt 005')).toBe('payment.transaction_id_exists');
  });

  it('refuses the Finance Team, a volunteer and an RPM of another region', async () => {
    const project = await runningProject('advance_voucher');
    const applicationId = await application(project);
    const told = await notices(world.users.general, 'advance_sent');
    const status = async (userId: string) =>
      (await send(await as(userId), project.id, advance(applicationId, 'PYU001'))).status;
    expect(await status(finance)).toBe(403);
    expect(await status(world.users.general)).toBe(403);
    expect(await status(world.users.rpmRangpur)).toBe(404);
    expect(await stageOf(applicationId)).toBeNull();
    expect(await notices(world.users.general, 'advance_sent')).toBe(told);
  });
});

describe('a voucher', () => {
  it('is submitted on an own application and verified once by an official, each bucket once', async () => {
    const project = await runningProject();
    const applicationId = await application(project);
    const v = await as(world.users.general);
    const submitted = await at(v, 'post', `/projects/${project.id}/vouchers`).send({
      applicationId,
      kind: 'purchase',
      amount: '1200.00',
    });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
    expect(submitted.body.data).toMatchObject({ status: 'submitted', amount: '1200.00' });
    const voucherId = submitted.body.data.id as string;
    expect(await bucket(project.id, 'voucher_submitted')).toEqual(['1200.00']);
    expect(await auditOf(voucherId, 'voucher.submit')).toHaveLength(1);

    expect((await at(v, 'post', `/vouchers/${voucherId}/verify`).send({})).status).toBe(403);
    expect(
      (await at(await as(finance), 'post', `/vouchers/${voucherId}/verify`).send({})).status,
    ).toBe(403);
    expect(
      (await at(await as(world.users.rpmRangpur), 'post', `/vouchers/${voucherId}/verify`).send({}))
        .status,
    ).toBe(404);

    const exec = await as(world.users.executive);
    const verified = await at(exec, 'post', `/vouchers/${voucherId}/verify`).send({});
    expect(verified.status, JSON.stringify(verified.body)).toBe(200);
    expect(verified.body.data.status).toBe('verified');
    expect(await bucket(project.id, 'voucher_verified')).toEqual(['1200.00']);
    expect(await auditOf(voucherId, 'voucher.verify')).toEqual([
      expect.objectContaining({ amount: '1200.00' }),
    ]);
    const again = await at(exec, 'post', `/vouchers/${voucherId}/verify`).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('voucher.already_verified');
    expect(await bucket(project.id, 'voucher_verified')).toEqual(['1200.00']);
  });

  it('is never verified by the official who submitted it', async () => {
    const project = await runningProject();
    const applicationId = await application(project);
    const exec = await as(world.users.executive);
    const submitted = await at(exec, 'post', `/projects/${project.id}/vouchers`).send({
      applicationId,
      kind: 'advance_settlement',
      amount: '800.00',
    });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
    const own = await at(exec, 'post', `/vouchers/${submitted.body.data.id}/verify`).send({});
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('voucher.own_voucher');
    const rpm = await at(
      await as(world.users.rpmDhaka),
      'post',
      `/vouchers/${submitted.body.data.id}/verify`,
    ).send({});
    expect(rpm.status, JSON.stringify(rpm.body)).toBe(200);
  });

  it("is refused to the Finance Team, to a volunteer on another volunteer's application and to another region", async () => {
    const project = await runningProject();
    const applicationId = await application(project);
    const daee = (
      await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
        world.users.daee,
      ])
    ).rows[0]!.id;
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
      [randomUUID(), project.id, daee, world.dhaka.division, world.users.rpmDhaka],
    );
    const submit = async (userId: string) =>
      (
        await at(await as(userId), 'post', `/projects/${project.id}/vouchers`).send({
          applicationId,
          kind: 'purchase',
          amount: '100.00',
        })
      ).status;
    expect(await submit(finance)).toBe(403);
    expect(await submit(world.users.daee)).toBe(404);
    expect(await submit(world.users.rangpurVolunteer)).toBe(404);
    expect(await submit(world.users.rpmRangpur)).toBe(404);
    expect(await bucket(project.id, 'voucher_submitted')).toEqual([]);
    // the volunteer whose application it is submits it, so the refusals above are of the person
    expect(await submit(world.users.general)).toBe(201);

    // an advance's reconciliation is the office's of the area alone
    const paid = await at(
      await as(world.users.executive),
      'post',
      `/projects/${project.id}/payments`,
    )
      .set('Idempotency-Key', randomUUID())
      .send(advance(applicationId, 'PYR001'));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const reconcile = async (userId: string) =>
      (
        await at(await as(userId), 'post', `/payments/${paid.body.data.id}/reconcile`).send({
          actualExpense: '100.00',
        })
      ).status;
    expect(await reconcile(finance)).toBe(403);
    expect(await reconcile(world.users.daee)).toBe(403);
    expect(await reconcile(world.users.rpmRangpur)).toBe(404);
    expect(await bucket(project.id, 'actual_expense')).toEqual([]);
  });

  it('is submitted only on an approved application, and verified only while the project runs', async () => {
    const project = await runningProject();
    const v = await as(world.users.general);
    const pending = await at(v, 'post', `/projects/${project.id}/vouchers`).send({
      applicationId: await application(project, 'submitted'),
      kind: 'purchase',
      amount: '100.00',
    });
    expect(pending.status).toBe(409);
    expect(pending.body.error.code).toBe('voucher.application_not_approved');
    const submitted = await at(v, 'post', `/projects/${project.id}/vouchers`).send({
      applicationId: await application(project),
      kind: 'purchase',
      amount: '100.00',
    });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [project.id]);
    const closed = await at(
      await as(world.users.executive),
      'post',
      `/vouchers/${submitted.body.data.id}/verify`,
    ).send({});
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('workflow.guard.project_active');
  });
});

describe('the close of a project', () => {
  /** The PM moves the project, with the If-Match of its current version. */
  async function move(projectId: string, path: string) {
    const pm = await as(world.users.pm);
    const read = await at(pm, 'get', `/projects/${projectId}`);
    return at(pm, 'post', `/projects/${projectId}/${path}`)
      .set('If-Match', read.headers.etag!)
      .send({ reason: 'কাজ শেষ' });
  }

  it('waits for every sent claim to be decided and every verified one paid, never for a draft', async () => {
    const project = await runningProject();
    const verified = await verifiedClaim(project.id);
    const returned = await verifiedClaim(project.id, generalVolunteer, '120.00');
    await h.db.query(
      `UPDATE expense_claims SET status = 'returned', verified_total = NULL WHERE id = $1`,
      [returned],
    );
    const draft = await verifiedClaim(project.id, generalVolunteer, '80.00');
    await h.db.query(
      `UPDATE expense_claims SET status = 'draft', verified_total = NULL, submitted_at = NULL WHERE id = $1`,
      [draft],
    );
    const executive = await as(world.users.executive);
    const reject = async () => {
      const read = await at(executive, 'get', `/expense-claims/${returned}`);
      return at(executive, 'post', `/expense-claims/${returned}/decision`)
        .set('If-Match', read.headers.etag!)
        .send({ decision: 'reject', reason: 'সংশোধন করে পাঠানো হয়নি' });
    };
    // a running project waits for its volunteer to correct and send the claim again
    const early = await reject();
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('expense_claim.already_decided');
    expect((await move(project.id, 'start-closing')).status).toBe(200);
    const refused = await move(project.id, 'close');
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('project.expenses_unsettled');
    const name = (
      await h.db.query<{ name: string }>('SELECT display_name AS name FROM users WHERE id = $1', [
        world.users.general,
      ])
    ).rows[0]!.name;
    expect(refused.body.error.details).toHaveLength(2);
    expect(refused.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: verified,
          params: { volunteer: name, amount: '450.00', status: 'verified' },
        }),
        expect.objectContaining({
          path: returned,
          params: { volunteer: name, amount: '120.00', status: 'returned' },
        }),
      ]),
    );

    // the verified claim paid in the closing project, the sent-back one rejected by the office
    expect((await pay(executive, verified, bkash('PYL001'))).status).toBe(201);
    // the volunteer whose claim it is never decides it
    const claimant = await as(world.users.general);
    const read = await at(claimant, 'get', `/me/expense-claims/${returned}`);
    const own = await at(claimant, 'post', `/expense-claims/${returned}/decision`)
      .set('If-Match', read.headers.etag!)
      .send({ decision: 'reject', reason: 'আমার দাবি' });
    expect(own.status).toBe(403);
    const rejected = await reject();
    expect(rejected.status, JSON.stringify(rejected.body)).toBe(200);
    expect(rejected.body.data.status).toBe('rejected');
    const closed = await move(project.id, 'close');
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(closed.body.data.status).toBe('closed');
  });
});
