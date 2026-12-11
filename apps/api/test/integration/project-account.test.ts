import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import type { Principal } from '../../src/auth/principal.js';
import type { Tx } from '../../src/core/prisma.service.js';
import { LEDGER_BUCKETS, LEDGER_REFERENCES } from '@css/shared/projects';
import { syncClaimed } from '../../src/services/budget-ledger.js';
import { syncReferenceLists } from '../../src/services/reference-lists-sync.js';
import { accessWorld } from './support/access-fixtures.js';
import {
  applicationProject,
  applicationRow,
  IDENTITY_ANSWERS,
  principalOf,
} from './support/applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import { fakeMobile, fakeNid, project } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// A project's account and its ledger rows: the figures after a known sequence of setup, approvals,
// a distribution and the volunteers' claims match the ones worked out by hand, the two lines stay
// apart, and only the officials who reach the project read them.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const as = (userId: string) => login(h, accounts.get(userId)!);
const api = () => request(h.server());
const at = (s: Session, method: 'get' | 'post' | 'patch', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

const COST = '1500.00';
let generalVolunteer: string;
let finance: string;
let projectId: string;
let versionId: string;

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
  ({ projectId, versionId } = await runningProject());
});
afterAll(async () => h.close());

/**
 * A running project of the PM's program in its Dhaka area, with the Dhaka RPM and executive on it
 * and the general volunteer at work; its budget is set through the setup, so Allocated is written.
 */
async function runningProject() {
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'ACC',
    year: 2026,
    name: { bn: 'হিসাব', en: 'Account' },
    source: { kind: 'workflow', workflowKey: 'distribution' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = made.body.data.id as string;
  const placed = await applicationProject(h, await as(world.users.monitoring), id);
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
     VALUES ($1, $2, $3, 'project_executive', $4, '{}', $5)`,
    [randomUUID(), id, world.users.executive, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), id, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [id]);
  const budget = await at(await as(world.users.pm), 'patch', `/projects/${id}/fund-sources`).send({
    costPerBeneficiary: COST,
    targetBeneficiaries: 10,
    fundSources: [{ source: 'sadaqah', amount: '15000.00' }],
  });
  expect(budget.status, JSON.stringify(budget.body)).toBe(200);
  return { projectId: id, versionId: placed.versionId };
}

const inTx = <T>(work: (tx: Tx) => Promise<T>) => h.container.prisma.$transaction(work);

async function act(userId: string, id: string, action: string) {
  const p: Principal = await principalOf(h.db, userId);
  return inTx((tx) =>
    h.container.workflow.transition(
      tx,
      p,
      id,
      action as Parameters<typeof h.container.workflow.transition>[3],
      {},
    ),
  );
}

/** An application of the project approved by the Dhaka RPM, in implementation. */
async function approved() {
  const id = await applicationRow(h.db, {
    projectId,
    versionId,
    loc: world.dhaka,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
  });
  await act(world.users.general, id, 'submit');
  await act(world.users.executive, id, 'review');
  await act(world.users.executive, id, 'send_for_approval');
  await act(world.users.rpmDhaka, id, 'approve');
  return id;
}

/** A claim of the volunteer verified at the given total, with its Claimed row. */
async function verifiedClaim(total: string) {
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO expense_claims (id, project_id, volunteer_id, status, submitted_at, total, verified_total, verified_at, verified_by)
     VALUES ($1, $2, $3, 'verified', now(), $4, $4, now(), $5)`,
    [id, projectId, generalVolunteer, total, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO expense_items (id, expense_claim_id, category_code, amount, verified_amount, description)
     VALUES ($1, $2, 'food', $3, $3, 'Lunch for the team')`,
    [randomUUID(), id, total],
  );
  await inTx((tx) => syncClaimed(tx, id, world.users.rpmDhaka));
  return id;
}

describe('the account of a project', () => {
  beforeAll(async () => {
    await approved();
    const given = await approved();
    // the package handed over: the Spent row a distribution writes
    await h.db.query(
      `INSERT INTO budget_ledger (id, project_id, application_id, bucket, amount, reference_type, reference_id)
       VALUES ($1, $2, $3, 'spent', $4, 'activity', $5)`,
      [randomUUID(), projectId, given, COST, randomUUID()],
    );
    const paid = await verifiedClaim('450.00');
    await verifiedClaim('200.00');
    const payment = await at(
      await as(world.users.executive),
      'post',
      `/expense-claims/${paid}/payment`,
    )
      .set('Idempotency-Key', randomUUID())
      .send({
        paidOn: '2026-12-05',
        amount: '450.00',
        methodCode: 'bkash',
        transactionId: 'ACC001',
      });
    expect(payment.status, JSON.stringify(payment.body)).toBe(201);
  });

  it('matches the figures worked out by hand, the two lines kept apart', async () => {
    const res = await at(await as(world.users.pm), 'get', `/projects/${projectId}/account`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // planned 1500 × 10; two approvals hold 3000; one package handed over spent 1500
    expect(res.body.data).toMatchObject({
      projectId,
      planned: '15000.00',
      used: '1500.00',
      remaining: '13500.00',
      remainingAfterApproved: '12000.00',
      exceededBy: '0.00',
      beneficiaryCost: {
        costPerBeneficiary: COST,
        targetBeneficiaries: 10,
        approved: '3000.00',
        spent: '1500.00',
      },
      // two claims verified at 450 and 200, the first paid; never part of the money spent above
      operationalExpenses: { claimed: '650.00', verified: '650.00', paid: '450.00' },
      fund: { source: 'sadaqah', label: null, amount: '15000.00' },
    });
    expect(res.body.data.buckets).toEqual({
      allocated: '15000.00',
      approved: '3000.00',
      spent: '1500.00',
      beneficiary_support: '0.00',
      advance: '0.00',
      actual_expense: '0.00',
      voucher_submitted: '0.00',
      voucher_verified: '0.00',
      returned: '0.00',
      expense_claimed: '650.00',
      expense_paid: '450.00',
    });
  });

  it('is read by the Finance Team and the officials of its area, never a volunteer or another region', async () => {
    for (const userId of [
      finance,
      world.users.rpmDhaka,
      world.users.executive,
      world.users.monitoring,
    ]) {
      const res = await at(await as(userId), 'get', `/projects/${projectId}/account`);
      expect(res.status, userId).toBe(200);
    }
    const other = await at(
      await as(world.users.rpmRangpur),
      'get',
      `/projects/${projectId}/account`,
    );
    expect(other.status).toBe(404);
    const volunteer = await at(
      await as(world.users.general),
      'get',
      `/projects/${projectId}/account`,
    );
    expect(volunteer.status).toBe(403);
    const missing = await at(await as(finance), 'get', `/projects/${randomUUID()}/account`);
    expect(missing.status).toBe(404);
  });
});

describe('the budget passed', () => {
  it('is named with its amount, and read by the Finance Team', async () => {
    // a target of 100 at 1500 each, and 116 approved at that cost
    const p = await project(h.db, {
      program_id: world.a1.program,
      status: 'active',
      target_beneficiaries: 100,
      cost_per_beneficiary: '1500.00',
    });
    for (const [bucket, amount] of [
      ['allocated', '150000.00'],
      ['approved', '174000.00'],
    ] as const)
      await h.db.query(
        `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
         VALUES ($1, $2, $3, $4, 'payment', $5)`,
        [randomUUID(), p.id, bucket, amount, randomUUID()],
      );
    const res = await at(await as(finance), 'get', `/projects/${p.id}/account`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      exceededBy: '24000.00',
      remainingAfterApproved: '-24000.00',
    });
  });
});

describe('the ledger of a project', () => {
  it('pages every row once, newest first, with who wrote it', async () => {
    const { rows: stored } = await h.db.query<{ id: string }>(
      'SELECT id FROM budget_ledger WHERE project_id = $1 ORDER BY created_at DESC, id DESC',
      [projectId],
    );
    expect(stored.length).toBeGreaterThan(3);
    const reader = await as(finance);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await at(
        reader,
        'get',
        `/projects/${projectId}/ledger?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      seen.push(...res.body.data.map((r: { id: string }) => r.id));
      cursor = res.body.meta.nextCursor;
    } while (cursor);
    expect(seen).toEqual(stored.map((r) => r.id));
    const first = await at(reader, 'get', `/projects/${projectId}/ledger?limit=50`);
    const allocated = first.body.data.find((r: { bucket: string }) => r.bucket === 'allocated');
    expect(allocated).toMatchObject({
      amount: '15000.00',
      referenceType: 'project',
      referenceId: projectId,
      reversesId: null,
      createdByName: expect.any(String),
    });
    // a row of an application names it, and a row an official wrote names who and when
    const approvedRow = first.body.data.find((r: { bucket: string }) => r.bucket === 'approved');
    expect(approvedRow).toMatchObject({
      applicationId: expect.any(String),
      amount: expect.stringMatching(/^\d+\.\d{2}$/),
      referenceType: expect.any(String),
      referenceId: expect.any(String),
    });
    const { rows: who } = await h.db.query<{ display_name: string }>(
      'SELECT display_name FROM users WHERE id = $1',
      [world.users.executive],
    );
    const paidRow = first.body.data.find((r: { bucket: string }) => r.bucket === 'expense_paid');
    expect(paidRow).toMatchObject({
      amount: '450.00',
      referenceType: 'payment',
      createdByName: who[0]!.display_name,
    });
    const { rows: stamped } = await h.db.query<{ created_at: Date }>(
      'SELECT created_at FROM budget_ledger WHERE id = $1',
      [paidRow.id],
    );
    expect(paidRow.createdAt).toBe(stamped[0]!.created_at.toISOString());
  });

  it('is refused to a volunteer and hidden from another region', async () => {
    const volunteer = await at(
      await as(world.users.general),
      'get',
      `/projects/${projectId}/ledger`,
    );
    expect(volunteer.status).toBe(403);
    const other = await at(
      await as(world.users.rpmRangpur),
      'get',
      `/projects/${projectId}/ledger`,
    );
    expect(other.status).toBe(404);
  });
});

describe('the lists of the ledger', () => {
  /** The values a CHECK of the ledger table allows, read from its definition. */
  async function allowed(name: string): Promise<string[]> {
    const { rows } = await h.db.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = $1`,
      [name],
    );
    return [...rows[0]!.def.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!).sort();
  }

  it('names the same buckets and references as the database allows', async () => {
    expect(await allowed('budget_ledger_bucket_check')).toEqual([...LEDGER_BUCKETS].sort());
    expect(await allowed('budget_ledger_reference_type_check')).toEqual(
      [...LEDGER_REFERENCES].sort(),
    );
  });
});
