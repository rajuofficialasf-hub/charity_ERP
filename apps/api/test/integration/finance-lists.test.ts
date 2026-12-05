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
import { draftProject } from './support/projects.js';

// The Finance Team's lists: every project's budget, the claims, the payments and the vouchers
// across the projects a reader reaches whole, with their filters; a PM reads their own program's,
// an official of an area reads none here, a volunteer is refused, and the bank details stay with
// the readers of their class.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const as = (userId: string) => login(h, accounts.get(userId)!);
const api = () => request(h.server());
const at = (s: Session, method: 'get' | 'post' | 'patch', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let finance: string;
let generalVolunteer: string;
/** The PM's running project in program P, with a budget. */
let own: string;
/** The project B1 of another program. */
let other: string;
let paidClaim: string;
let sentClaim: string;
let otherClaim: string;

const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
  const a = await account(h.db, { kind, role });
  accounts.set(a.id, a);
  return a.id;
};

beforeAll(async () => {
  h = await authHarness();
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  finance = await make('staff')('finance_team');
  await syncReferenceLists(h.container.prisma);
  await seedWorkflows(new SeedContext(h.container.prisma));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  await h.db.query(
    `UPDATE volunteers SET bank_name = 'Sonali Bank', bank_account_number = '0099887766' WHERE id = $1`,
    [generalVolunteer],
  );
  const placed = await runningProject();
  own = placed.id;
  other = world.b1.id;
  // B1 holds a form of its own already
  const otherVersion = (
    await h.db.query<{ id: string }>(
      `SELECT v.id FROM form_versions v JOIN forms f ON f.id = v.form_id
        WHERE f.project_id = $1 ORDER BY v.id LIMIT 1`,
      [other],
    )
  ).rows[0]!.id;
  const applicationOf = (projectId: string, versionId: string) =>
    applicationRow(h.db, {
      projectId,
      versionId,
      loc: world.dhaka,
      status: 'implementation',
      ownerVolunteerId: generalVolunteer,
      createdByUserId: world.users.general,
    });
  const ownApplication = await applicationOf(own, placed.versionId);
  const otherApplication = await applicationOf(other, otherVersion);
  paidClaim = await claim(own, 'verified', '450.00', '2026-12-01');
  sentClaim = await claim(own, 'submitted', '300.00', '2026-12-03');
  otherClaim = await claim(other, 'submitted', '120.00', '2026-12-02');
  await claim(own, 'draft', '80.00', null);
  const paid = await at(
    await as(world.users.executive),
    'post',
    `/expense-claims/${paidClaim}/payment`,
  )
    .set('Idempotency-Key', randomUUID())
    .send({ paidOn: '2026-12-04', amount: '450.00', methodCode: 'bkash', transactionId: 'FIN001' });
  expect(paid.status, JSON.stringify(paid.body)).toBe(201);
  for (const [projectId, applicationId, status] of [
    [own, ownApplication, 'submitted'],
    [own, ownApplication, 'verified'],
    [other, otherApplication, 'submitted'],
  ] as const)
    await h.db.query(
      `INSERT INTO vouchers (id, project_id, application_id, kind, amount, status, submitted_by, created_by, updated_by)
       VALUES ($1, $2, $3, 'purchase', '100.00', $4, $5, $5, $5)`,
      [randomUUID(), projectId, applicationId, status, world.users.executive],
    );
});
afterAll(async () => h.close());

/** A running project of program P in its Dhaka area, its budget set through the setup. */
async function runningProject() {
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'FIN',
    year: 2026,
    name: { bn: 'অর্থ', en: 'Finance' },
    source: { kind: 'workflow', workflowKey: 'distribution' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = made.body.data.id as string;
  const { versionId } = await applicationProject(h, await as(world.users.monitoring), id);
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
    costPerBeneficiary: '1500.00',
    targetBeneficiaries: 10,
    fundSources: [{ source: 'sadaqah', amount: '15000.00' }],
  });
  expect(budget.status, JSON.stringify(budget.body)).toBe(200);
  return { id, versionId };
}

/** A claim of the general volunteer on a project, in the given state, sent on the given day. */
async function claim(projectId: string, status: string, total: string, sentOn: string | null) {
  const id = randomUUID();
  const verified = status === 'verified';
  await h.db.query(
    `INSERT INTO expense_claims (id, project_id, volunteer_id, status, submitted_at, total, verified_total, verified_at, verified_by)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8::timestamptz, $9)`,
    [
      id,
      projectId,
      generalVolunteer,
      status,
      sentOn ? `${sentOn}T10:00:00+06:00` : null,
      total,
      verified ? total : null,
      verified ? `${sentOn}T12:00:00+06:00` : null,
      verified ? world.users.rpmDhaka : null,
    ],
  );
  await h.db.query(
    `INSERT INTO expense_items (id, expense_claim_id, category_code, amount, verified_amount, description)
     VALUES ($1, $2, 'food', $3, $4, 'Lunch for the team')`,
    [randomUUID(), id, total, verified ? total : null],
  );
  return id;
}

const ids = (body: { data: { id: string }[] }) => body.data.map((r) => r.id).sort();
const read = async (userId: string, path: string) => at(await as(userId), 'get', path);

describe('the claims list', () => {
  it('shows the Finance Team every program, a PM their own, never a draft', async () => {
    const all = await read(finance, '/finance/expense-claims');
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(ids(all.body)).toEqual([paidClaim, sentClaim, otherClaim].sort());
    expect(all.body.data.find((c: { id: string }) => c.id === otherClaim).project).toMatchObject({
      year: expect.any(Number),
      name: { bn: expect.any(String), en: expect.any(String) },
    });
    const pm = await read(world.users.pm, '/finance/expense-claims');
    expect(ids(pm.body)).toEqual([paidClaim, sentClaim].sort());
  });

  it('filters by state, project, program and the day sent', async () => {
    const check = async (query: string, expected: string[]) => {
      const res = await read(finance, `/finance/expense-claims?${query}`);
      expect(res.status, `${query} ${JSON.stringify(res.body)}`).toBe(200);
      expect(ids(res.body), query).toEqual([...expected].sort());
    };
    await check('status=submitted', [sentClaim, otherClaim]);
    await check(`projectId=${own}`, [paidClaim, sentClaim]);
    await check(`programId=${world.b1.program}`, [otherClaim]);
    await check('from=2026-12-02&to=2026-12-03', [sentClaim, otherClaim]);
    const draft = await read(finance, '/finance/expense-claims?status=draft');
    expect(draft.status).toBe(422);
  });

  it('carries the bank details only to a reader of their class', async () => {
    const pm = await read(world.users.pm, `/finance/expense-claims?projectId=${own}`);
    const row = pm.body.data.find((c: { id: string }) => c.id === paidClaim);
    expect(row.claimant.bank).toMatchObject({ accountNumber: '0099887766' });
    // a Media Team official given the ledger reads the claims, but the bank details are not theirs
    const reader = await make('staff')('media_team');
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, reason, granted_by)
       VALUES ($1, $2, 'ledger.view', 'grant', 'GLOBAL', 'Test override', $3)`,
      [randomUUID(), reader, world.users.admin],
    );
    const limited = await read(reader, `/finance/expense-claims?projectId=${own}`);
    expect(limited.status, JSON.stringify(limited.body)).toBe(200);
    const masked = limited.body.data.find((c: { id: string }) => c.id === paidClaim);
    expect(masked).toBeDefined();
    expect(masked.claimant.bank).toBeUndefined();
  });
});

describe('the payments list', () => {
  it('lists the payments with their filters', async () => {
    const all = await read(finance, '/finance/payments');
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.data).toEqual([
      expect.objectContaining({
        expenseClaimId: paidClaim,
        amount: '450.00',
        methodCode: 'bkash',
        transactionId: 'FIN001',
        paidOn: '2026-12-04',
      }),
    ]);
    for (const [query, count] of [
      ['methodCode=bkash', 1],
      ['methodCode=nagad', 0],
      ['type=volunteer_reimbursement', 1],
      ['type=advance', 0],
      ['from=2026-12-04&to=2026-12-04', 1],
      ['from=2026-12-05', 0],
      [`programId=${world.b1.program}`, 0],
    ] as const) {
      const res = await read(finance, `/finance/payments?${query}`);
      expect(res.body.data, query).toHaveLength(count);
    }
  });
});

describe('the vouchers list', () => {
  it('lists the vouchers of every program, of one state when asked', async () => {
    const all = await read(finance, '/finance/vouchers');
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.data).toHaveLength(3);
    const verified = await read(finance, '/finance/vouchers?status=verified');
    expect(verified.body.data).toEqual([
      expect.objectContaining({ status: 'verified', projectId: own }),
    ]);
    const pm = await read(world.users.pm, '/finance/vouchers');
    expect(pm.body.data).toHaveLength(2);
  });
});

describe('the projects list', () => {
  it("gives each project's budget, and a PM only their own program's", async () => {
    const res = await read(finance, `/finance/projects?projectId=${own}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({
        id: own,
        code: 'FIN',
        status: 'active',
        fund: { source: 'sadaqah', label: null },
        planned: '15000.00',
        allocated: '15000.00',
        approved: '0.00',
        spent: '0.00',
        remaining: '15000.00',
        expensePaid: '450.00',
      }),
    ]);
    const all = await read(finance, '/finance/projects');
    expect(ids(all.body)).toEqual(expect.arrayContaining([own, other]));
    const pm = await read(world.users.pm, '/finance/projects');
    expect(ids(pm.body)).toContain(own);
    expect(ids(pm.body)).not.toContain(other);
    const closed = await read(finance, `/finance/projects?projectId=${own}&status=closed`);
    expect(closed.body.data).toEqual([]);
  });
});

describe('the readers of the finance lists', () => {
  const lists = ['projects', 'expense-claims', 'payments', 'vouchers'];

  it('refuses a volunteer every list', async () => {
    for (const list of lists) {
      const res = await read(world.users.general, `/finance/${list}`);
      expect(res.status, list).toBe(403);
    }
  });

  it('shows an official of an area no project here, whose money is on each project', async () => {
    for (const list of lists) {
      const res = await read(world.users.rpmDhaka, `/finance/${list}`);
      expect(res.status, list).toBe(200);
      expect(res.body.data, list).toEqual([]);
    }
  });

  it('pages each list with a cursor bound to its filters', async () => {
    const first = await read(finance, '/finance/expense-claims?limit=2');
    expect(first.body.data).toHaveLength(2);
    const cursor = encodeURIComponent(first.body.meta.nextCursor);
    const next = await read(finance, `/finance/expense-claims?limit=2&cursor=${cursor}`);
    expect(next.status).toBe(200);
    expect([...ids(first.body), ...ids(next.body)].sort()).toEqual(
      [paidClaim, sentClaim, otherClaim].sort(),
    );
    const moved = await read(
      finance,
      `/finance/expense-claims?limit=2&status=submitted&cursor=${cursor}`,
    );
    expect(moved.status).toBe(422);
  });
});
