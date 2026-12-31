import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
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
// an official of an area reads each project of the area whole and on it the money of the area, a
// volunteer is refused, and the bank details stay with the readers of their class.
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

/** A claim of a volunteer (the general one unless named) in the given state, sent on the given day. */
async function claim(
  projectId: string,
  status: string,
  total: string,
  sentOn: string | null,
  volunteerId = generalVolunteer,
) {
  const id = randomUUID();
  const verified = status === 'verified';
  await h.db.query(
    `INSERT INTO expense_claims (id, project_id, volunteer_id, status, submitted_at, total, verified_total, verified_at, verified_by)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8::timestamptz, $9)`,
    [
      id,
      projectId,
      volunteerId,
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
        used: '0.00',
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

  it('refuses a filter its list does not take, and a caller who is not signed in', async () => {
    for (const query of [
      'projects?programId=not-a-uuid',
      'expense-claims?status=draft',
      'expense-claims?from=2026-13-40',
      'payments?type=salary',
      'payments?methodCode=BKASH!',
      'vouchers?status=lost',
    ]) {
      const res = await read(finance, `/finance/${query}`);
      expect(res.status, query).toBe(422);
    }
    // a range that ends before it starts selects nothing, as every range filter does
    const reversed = await read(finance, '/finance/vouchers?from=2026-12-05&to=2026-12-01');
    expect(reversed.status).toBe(200);
    expect(reversed.body.data).toEqual([]);
    // the budgets list takes no days at all: an unknown parameter
    expect((await read(finance, '/finance/projects?from=2026-12-01')).status).toBe(400);
    for (const list of lists) {
      const res = await api().get(`/api/v1/finance/${list}`);
      expect(res.status, list).toBe(401);
    }
  });

  it('refuses a volunteer every list', async () => {
    for (const list of lists) {
      const res = await read(world.users.general, `/finance/${list}`);
      expect(res.status, list).toBe(403);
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

/** A finished export of the reader, its job and its file's bytes read back from storage. */
async function exported(userId: string, body: Record<string, unknown>) {
  const s = await as(userId);
  const made = await at(s, 'post', '/exports').send(body);
  expect(made.status, JSON.stringify(made.body)).toBe(202);
  await h.container.exportRunner.run(made.body.data.id as string, 0);
  const done = (await at(s, 'get', `/exports/${made.body.data.id}`)).body.data;
  expect(done.status, JSON.stringify(done)).toBe('done');
  const file = await h.db.query<{ object_key: string }>(
    'SELECT object_key FROM files WHERE id = $1',
    [done.fileId],
  );
  const stored = await h.container.storage.get('exports', file.rows[0]!.object_key);
  const chunks: Buffer[] = [];
  for await (const chunk of stored as Readable) chunks.push(chunk as Buffer);
  return { s, job: done, bytes: Buffer.concat(chunks) };
}

describe('the exports of the finance lists', () => {
  const LISTS = [
    {
      kind: 'budgets',
      columns: ['code', 'planned', 'expense_paid'],
      filters: { projectId: own },
      rows: 1,
    },
    { kind: 'expense_claims', columns: ['claimant', 'total', 'status'], filters: {}, rows: 3 },
    { kind: 'payments', columns: ['transaction_id', 'amount', 'paid_on'], filters: {}, rows: 1 },
    { kind: 'vouchers', columns: ['application', 'amount', 'status'], filters: {}, rows: 3 },
  ];

  it('writes each list as CSV, Excel and PDF with its rows', async () => {
    for (const list of LISTS) {
      // the own project's id is known only once the setup ran
      const filters = list.kind === 'budgets' ? { projectId: own } : list.filters;
      for (const format of ['csv', 'xlsx', 'pdf']) {
        const { job, bytes } = await exported(finance, {
          kind: list.kind,
          columns: list.columns,
          filters,
          format,
        });
        expect(job.rowCount, `${list.kind} ${format}`).toBe(list.rows);
        const start = bytes.subarray(0, 5).toString('latin1');
        if (format === 'xlsx') expect(start.slice(0, 2)).toBe('PK');
        if (format === 'pdf') expect(start).toBe('%PDF-');
        if (format === 'csv')
          expect(bytes.subarray(3).toString('utf8').split('\r\n'), list.kind).toHaveLength(
            list.rows + 2,
          );
      }
    }
  });

  it('writes the money as figures and the codes in words, and downloads to its requester', async () => {
    const { s, job } = await exported(finance, {
      kind: 'payments',
      format: 'csv',
      columns: ['paid_on', 'transaction_id', 'type', 'amount'],
      filters: { from: '2026-12-04' },
    });
    const got = await at(s, 'get', `/files/${job.fileId}/content`);
    expect(got.status).toBe(200);
    expect(got.text.slice(1).split('\r\n').slice(0, 2)).toEqual([
      'ধরন,পরিমাণ,ট্রানজেকশন আইডি,পরিশোধের তারিখ',
      'স্বেচ্ছাসেবকের খরচ পরিশোধ,450,FIN001,04-12-2026',
    ]);
    const budget = await exported(finance, {
      kind: 'budgets',
      format: 'csv',
      columns: ['code', 'fund', 'planned', 'spent', 'expense_claimed', 'expense_paid'],
      filters: { projectId: own },
    });
    // the claims of this file were written without the ledger, so only the payment shows
    expect(budget.bytes.subarray(3).toString('utf8').split('\r\n')[1]).toBe(
      'FIN,সাদাকাহ,15000,0,0,450',
    );
  });

  it('exports an advance apart from the money used and the volunteers expenses', async () => {
    await h.db.query(
      `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
       VALUES ($1, $2, 'advance', '700.00', 'payment', $3)`,
      [randomUUID(), own, randomUUID()],
    );
    const budget = await exported(finance, {
      kind: 'budgets',
      format: 'csv',
      columns: ['code', 'used', 'remaining', 'expense_paid'],
      filters: { projectId: own },
    });
    expect(budget.bytes.subarray(3).toString('utf8').split('\r\n')[1]).toBe('FIN,0,15000,450');
  });

  it("exports a PM's own program only", async () => {
    const { job } = await exported(world.users.pm, {
      kind: 'vouchers',
      format: 'csv',
      columns: ['amount'],
      filters: {},
    });
    expect(job.rowCount).toBe(2);
  });

  it('carries the bank details with the volunteers export, which the Finance Team holds', async () => {
    const columns = ['claimant', 'bank_account_number'];
    const finances = await exported(finance, {
      kind: 'expense_claims',
      format: 'csv',
      columns,
      filters: { projectId: own },
    });
    const rows = finances.bytes.subarray(3).toString('utf8').split('\r\n');
    expect(rows.slice(1, 3).every((l) => l.endsWith(',0099887766'))).toBe(true);
    // an Executive sees the bank details but holds no volunteers export: they stay on the screen
    const reader = await make('staff')('project_executive');
    for (const permission of ['export.finance', 'export.list'])
      await h.db.query(
        `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, reason, granted_by)
         VALUES ($1, $2, $3, 'grant', 'GLOBAL', 'Test override', $4)`,
        [randomUUID(), reader, permission, world.users.admin],
      );
    const offered = await at(await as(reader), 'get', '/exports/columns?list=expense_claims');
    expect(offered.status, JSON.stringify(offered.body)).toBe(200);
    expect((offered.body.data.columns as { id: string }[]).map((c) => c.id)).not.toContain(
      'bank_account_number',
    );
    const { bytes } = await exported(world.users.pm, {
      kind: 'expense_claims',
      format: 'csv',
      columns,
      filters: { projectId: own },
    });
    const lines = bytes.subarray(3).toString('utf8').split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines.slice(1, 3).every((l) => l.endsWith(',0099887766'))).toBe(true);
  });

  it('refuses a reader without the finance export', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const columns = await at(rpm, 'get', '/exports/columns?list=payments');
    expect(columns.status).toBe(403);
    const made = await at(rpm, 'post', '/exports').send({
      kind: 'payments',
      format: 'csv',
      columns: ['amount'],
      filters: {},
    });
    expect(made.status).toBe(403);
    const offered = await at(await as(finance), 'get', '/exports/columns?list=payments');
    expect(offered.status, JSON.stringify(offered.body)).toBe(200);
    expect((offered.body.data.columns as { id: string }[]).map((c) => c.id)).toEqual([
      'project',
      'type',
      'payee',
      'amount',
      'method',
      'transaction_id',
      'paid_on',
      'recorded_by',
      'reconciled',
      'cancelled',
    ]);
  });
});

describe('an official of an area', () => {
  it('sees each project of the area whole, and on it the money of the area only', async () => {
    // a volunteer of Rangpur works on the same project under the Rangpur RPM, and claims too
    const rangpurVolunteer = (
      await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
        world.users.rangpurVolunteer,
      ])
    ).rows[0]!.id;
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), own, world.rangpur.division, world.users.rpmRangpur],
    );
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
      [randomUUID(), own, rangpurVolunteer, world.rangpur.division, world.users.rpmRangpur],
    );
    const rangpurClaim = await claim(own, 'submitted', '90.00', '2026-12-03', rangpurVolunteer);

    for (const official of [world.users.rpmDhaka, world.users.executive]) {
      const budgets = await read(official, '/finance/projects');
      expect(budgets.status, JSON.stringify(budgets.body)).toBe(200);
      const project = budgets.body.data.find((p: { id: string }) => p.id === own);
      // the budget is the whole project's, as on its account tab
      expect(project).toMatchObject({ planned: '15000.00' });
      const claims = await read(official, '/finance/expense-claims');
      expect(claims.status, JSON.stringify(claims.body)).toBe(200);
      expect(ids(claims.body)).toEqual([paidClaim, sentClaim].sort());
      const payments = await read(official, `/finance/payments?projectId=${own}`);
      expect(payments.body.data.map((p: { transactionId: string }) => p.transactionId)).toEqual([
        'FIN001',
      ]);
      const vouchers = await read(official, `/finance/vouchers?projectId=${own}`);
      expect(vouchers.body.data).toHaveLength(2);
    }

    const rangpur = await read(world.users.rpmRangpur, `/finance/expense-claims?projectId=${own}`);
    expect(ids(rangpur.body)).toEqual([rangpurClaim]);
    // the Dhaka volunteer's payment and the Dhaka applications' vouchers are not Rangpur's
    expect(
      (await read(world.users.rpmRangpur, `/finance/payments?projectId=${own}`)).body.data,
    ).toEqual([]);
    expect(
      (await read(world.users.rpmRangpur, `/finance/vouchers?projectId=${own}`)).body.data,
    ).toEqual([]);
    // the filters hold for the area's rows too
    const sent = await read(world.users.rpmDhaka, '/finance/expense-claims?status=paid');
    expect(ids(sent.body)).toEqual([paidClaim]);
    // the Finance Team reads both areas
    const all = await read(finance, `/finance/expense-claims?projectId=${own}`);
    expect(ids(all.body)).toEqual([paidClaim, sentClaim, rangpurClaim].sort());
  });

  it('exports nothing without the finance export', async () => {
    const made = await at(await as(world.users.executive), 'post', '/exports').send({
      kind: 'expense_claims',
      format: 'csv',
      columns: ['claimant'],
      filters: {},
    });
    expect(made.status).toBe(403);
  });
});

describe('the money by fund source', () => {
  const rowOf = (body: { data: { source: string }[] }, source: string) =>
    body.data.find((r) => r.source === source);

  it('sums the projects a reader reaches whole by their fund, narrowed by program and year', async () => {
    // B1, of another program, holds zakat money, and an advance paid ahead on it
    await h.db.query(
      `INSERT INTO fund_sources (id, project_id, source, amount) VALUES ($1, $2, 'zakat', 1000)`,
      [randomUUID(), other],
    );
    for (const [bucket, amount] of [
      ['allocated', '1000.00'],
      ['advance', '400.00'],
    ])
      await h.db.query(
        `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
         VALUES ($1, $2, $3, $4, 'payment', $5)`,
        [randomUUID(), other, bucket, amount, randomUUID()],
      );

    const all = await read(finance, '/finance/fund-sources');
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.data.map((r: { source: string }) => r.source)).toEqual(['zakat', 'sadaqah']);
    // the advance is its own figure, never money used
    expect(rowOf(all.body, 'zakat')).toEqual({
      source: 'zakat',
      label: null,
      projects: 1,
      planned: '0.00',
      allocated: '1000.00',
      used: '0.00',
      remaining: '1000.00',
      advance: '400.00',
      expenseClaimed: '0.00',
      expensePaid: '0.00',
    });
    // the sadaqah row is the one project's account, as its budgets row reads it
    const budget = (await read(finance, `/finance/projects?projectId=${own}`)).body.data[0];
    expect(rowOf(all.body, 'sadaqah')).toMatchObject({
      projects: 1,
      planned: budget.planned,
      allocated: budget.allocated,
      used: budget.used,
      remaining: budget.remaining,
      expenseClaimed: budget.expenseClaimed,
      expensePaid: budget.expensePaid,
    });

    // a PM reads their own program only
    const pm = await read(world.users.pm, '/finance/fund-sources');
    expect(pm.body.data.map((r: { source: string }) => r.source)).toEqual(['sadaqah']);
    // the filters narrow the projects summed
    const ofProgram = await read(finance, `/finance/fund-sources?programId=${world.b1.program}`);
    expect(ofProgram.body.data.map((r: { source: string }) => r.source)).toEqual(['zakat']);
    const year = (
      await h.db.query<{ year: number }>('SELECT year FROM projects WHERE id = $1', [own])
    ).rows[0]!.year;
    const ofYear = await read(finance, `/finance/fund-sources?year=${year}`);
    expect(ofYear.body.data.map((r: { source: string }) => r.source)).toContain('sadaqah');
    expect((await read(finance, '/finance/fund-sources?year=2001')).body.data).toEqual([]);
  });

  it('gives a named donor a row of their own', async () => {
    const donorProject = await draftProject(h, await as(world.users.pm), {
      programId: world.a1.program,
      code: 'DNR',
      year: 2026,
      name: { bn: 'দাতা', en: 'Donor' },
      source: { kind: 'workflow', workflowKey: 'distribution' },
    });
    expect(donorProject.status, JSON.stringify(donorProject.body)).toBe(201);
    await h.db.query(
      `INSERT INTO fund_sources (id, project_id, source, label, amount)
       VALUES ($1, $2, 'donor', 'নমুনা ট্রাস্ট', 500)`,
      [randomUUID(), donorProject.body.data.id],
    );
    const res = await read(finance, `/finance/fund-sources?programId=${world.a1.program}`);
    expect(rowOf(res.body, 'donor')).toMatchObject({ label: 'নমুনা ট্রাস্ট', projects: 1 });
  });

  it('leaves as a file with its own columns, a PM’s holding their own program only', async () => {
    const all = await exported(finance, {
      kind: 'fund_sources',
      format: 'csv',
      columns: ['source', 'label', 'projects', 'used', 'advance'],
      filters: {},
    });
    const lines = all.bytes.subarray(3).toString('utf8').split('\r\n');
    expect(lines[0]).toBe('তহবিলের ধরন,দাতার নাম,প্রজেক্ট,ব্যবহৃত,অগ্রিম');
    // the advance leaves as its own figure, never in the money used
    expect(lines).toContain('যাকাত,,1,0,400');
    expect(lines).toContain('নির্দিষ্ট দাতা,নমুনা ট্রাস্ট,1,0,0');

    const pm = await exported(world.users.pm, {
      kind: 'fund_sources',
      format: 'csv',
      columns: ['source'],
      filters: {},
    });
    const pmLines = pm.bytes.subarray(3).toString('utf8').split('\r\n');
    expect(pmLines).not.toContain('যাকাত');
    expect(pmLines).toContain('সাদাকাহ');
    // naming another program's projects selects none of them
    const elsewhere = await exported(world.users.pm, {
      kind: 'fund_sources',
      format: 'csv',
      columns: ['source'],
      filters: { programId: world.b1.program },
    });
    expect(elsewhere.job.rowCount).toBe(0);
  });

  it('is refused as a file to a reader without the finance export', async () => {
    for (const userId of [world.users.rpmDhaka, world.users.general]) {
      const made = await at(await as(userId), 'post', '/exports').send({
        kind: 'fund_sources',
        format: 'csv',
        columns: ['source'],
        filters: {},
      });
      expect(made.status, userId).toBe(403);
    }
  });

  it('reads none for an official who reaches projects by area only, and refuses a volunteer', async () => {
    const rpm = await read(world.users.rpmDhaka, '/finance/fund-sources');
    expect(rpm.status, JSON.stringify(rpm.body)).toBe(200);
    expect(rpm.body.data).toEqual([]);
    expect((await read(world.users.general, '/finance/fund-sources')).status).toBe(403);
    expect((await api().get('/api/v1/finance/fund-sources')).status).toBe(401);
    expect((await read(finance, '/finance/fund-sources?year=soon')).status).toBe(422);
  });
});
