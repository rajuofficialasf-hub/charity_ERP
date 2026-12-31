import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { accountOf, fromPaisa, toPaisa } from '@css/shared/projects';
import { workflowDefinitionSchema } from '@css/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import type { Principal } from '../../src/auth/principal.js';
import { etagOf } from '../../src/core/etag.js';
import type { Tx } from '../../src/core/prisma.service.js';
import { syncApproved } from '../../src/services/budget-ledger.js';
import { usedBucketOfProject, usedBucketsOf } from '../../src/services/project-account.js';
import {
  closeProjectApplications,
  reopenProjectApplications,
} from '../../src/workflow/project-close.js';
import { accessWorld } from './support/access-fixtures.js';
import {
  applicationProject,
  applicationRow,
  IDENTITY_ANSWERS,
  principalOf,
  statusOf,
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
import { fakeMobile, fakeNid } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The budget ledger's Allocated and Approved: Allocated follows the planned budget by its
// difference, and Approved follows the applications that hold their approval through every move
// that gives or takes it, the project's close and reopen included, so its net always equals the
// cost of those applications.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const as = (userId: string) => login(h, accounts.get(userId)!);
const api = () => request(h.server());
const at = (s: Session, method: 'get' | 'post' | 'patch', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

const COST = '1500.00';
let generalVolunteer: string;
let codes = 0;

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  await seedWorkflows(new SeedContext(h.container.prisma));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
});
afterAll(async () => h.close());

/** A draft of the PM's program on the distribution workflow. */
async function draft(workflowKey = 'distribution') {
  codes += 1;
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: `BL${String.fromCharCode(64 + codes)}`,
    year: 2026,
    name: { bn: 'হিসাব', en: 'Account' },
    source: { kind: 'workflow', workflowKey },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.data.id as string;
}

/**
 * A running project with the form placed, a cost per beneficiary written straight to its row (so
 * it has no Allocated of its own), the Dhaka RPM and executive on its Dhaka area, and the general
 * volunteer at work on it.
 */
async function runningProject() {
  const id = await draft();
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
  await h.db.query(
    `UPDATE projects SET status = 'active', cost_per_beneficiary = $2 WHERE id = $1`,
    [id, COST],
  );
  return { id, versionId };
}
type Running = Awaited<ReturnType<typeof runningProject>>;

const inTx = <T>(work: (tx: Tx) => Promise<T>) => h.container.prisma.$transaction(work);

async function act(userId: string, id: string, action: string, input = {}) {
  const p: Principal = await principalOf(h.db, userId);
  return inTx((tx) =>
    h.container.workflow.transition(
      tx,
      p,
      id,
      action as Parameters<typeof h.container.workflow.transition>[3],
      input,
    ),
  );
}

/** The service's own moves of the distribution day and of a confirmed death. */
const SHORTAGE = {
  from: ['implementation'],
  to: 'waitlisted',
  texts: 'reason',
  name: 'shortage',
} as const;
const DEATH = {
  from: ['implementation'],
  to: 'closed',
  texts: 'reason',
  name: 'status_confirmed',
} as const;
async function move(userId: string, id: string, step: typeof SHORTAGE | typeof DEATH) {
  const p = await principalOf(h.db, userId);
  return inTx((tx) => h.container.workflow.move(tx, p, id, step, { reason: 'নথিতে লেখা কারণ' }));
}

/** An application of the project sent for approval. */
async function reviewed(project: Running) {
  const id = await applicationRow(h.db, {
    projectId: project.id,
    versionId: project.versionId,
    loc: world.dhaka,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
  });
  await act(world.users.general, id, 'submit');
  await act(world.users.executive, id, 'review');
  await act(world.users.executive, id, 'send_for_approval');
  return id;
}
/** An approved application, in implementation. */
async function approved(project: Running) {
  const id = await reviewed(project);
  await act(world.users.rpmDhaka, id, 'approve');
  return id;
}
/** The package handed over: the Spent row a distribution writes. */
const delivered = (project: Running, id: string) =>
  h.db.query(
    `INSERT INTO budget_ledger (id, project_id, application_id, bucket, amount, reference_type, reference_id)
     VALUES ($1, $2, $3, 'spent', $4, 'activity', $5)`,
    [randomUUID(), project.id, id, COST, randomUUID()],
  );

async function ledgerOf(where: { application?: string; project?: string }, bucket: string) {
  const { rows } = await h.db.query<{
    amount: string;
    reference_type: string;
    reverses_id: string | null;
  }>(
    `SELECT amount::text, reference_type, reverses_id FROM budget_ledger
      WHERE ${where.application ? 'application_id' : 'project_id'} = $1 AND bucket = $2
      ORDER BY id`,
    [where.application ?? where.project, bucket],
  );
  return rows;
}
const net = async (applicationId: string) =>
  fromPaisa(
    accountOf(
      (await ledgerOf({ application: applicationId }, 'approved')).map((r) => ({
        bucket: 'approved',
        amount: r.amount,
      })),
      'spent',
    ).approved,
  );

async function definitionOf(projectId: string) {
  const { rows } = await h.db.query<{ definition: unknown }>(
    `SELECT coalesce(p.workflow_snapshot, w.definition) AS definition
       FROM projects p JOIN workflow_definitions w ON w.id = p.workflow_definition_id
      WHERE p.id = $1`,
    [projectId],
  );
  return workflowDefinitionSchema.parse(rows[0]!.definition);
}
async function closeAndReopen(projectId: string, reopen = true) {
  const definition = await definitionOf(projectId);
  const move = { projectId, actor: world.users.pm, now: new Date() };
  await inTx((tx) => closeProjectApplications(tx, h.container.audit, definition, move));
  if (reopen) await inTx((tx) => reopenProjectApplications(tx, h.container.audit, move));
}

describe('Approved', () => {
  let project: Running;
  beforeAll(async () => {
    project = await runningProject();
  });

  it('takes the cost once at an approval, and a second reconciliation writes nothing', async () => {
    const id = await approved(project);
    expect(await statusOf(h.db, id)).toBe('implementation');
    expect(await ledgerOf({ application: id }, 'approved')).toEqual([
      { amount: COST, reference_type: 'application', reverses_id: null },
    ]);
    expect(await inTx((tx) => syncApproved(tx, { applicationId: id }, world.users.pm))).toBe(0);
    expect(await ledgerOf({ application: id }, 'approved')).toHaveLength(1);
    const audit = await h.db.query<{ new: { effectsPending?: string[] } }>(
      `SELECT "new" FROM audit_log WHERE entity_id = $1 AND action = 'application.approve'`,
      [id],
    );
    expect(audit.rows[0]!.new.effectsPending).not.toContain('ledger.post:approved');
  });

  it('takes the cost at a pull from the waitlist and at a bulk approval', async () => {
    const waiting = await reviewed(project);
    await act(world.users.rpmDhaka, waiting, 'waitlist', { reason: 'কোটা পূর্ণ', comment: 'পরে' });
    expect(await net(waiting)).toBe('0.00');
    await act(world.users.rpmDhaka, waiting, 'pull_from_waitlist', { comment: 'জায়গা হয়েছে' });
    expect(await net(waiting)).toBe(COST);

    const bulk = await reviewed(project);
    const { rows } = await h.db.query<{ updated_at: Date }>(
      'SELECT updated_at FROM applications WHERE id = $1',
      [bulk],
    );
    const result = await at(
      await as(world.users.rpmDhaka),
      'post',
      `/projects/${project.id}/bulk/review`,
    )
      .set('Idempotency-Key', randomUUID())
      .send({
        action: 'approve',
        rows: [
          { clientUuid: randomUUID(), applicationId: bulk, ifMatch: etagOf(rows[0]!.updated_at) },
        ],
      });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.results[0]).toMatchObject({ result: 'done' });
    expect(await net(bulk)).toBe(COST);
  });

  it('gives the cost back at a shortage and a confirmed death, and takes it again at the pull', async () => {
    const short = await approved(project);
    await move(world.users.general, short, SHORTAGE);
    expect(await statusOf(h.db, short)).toBe('waitlisted');
    const rows = await ledgerOf({ application: short }, 'approved');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ amount: `-${COST}`, reverses_id: expect.any(String) });
    expect(await net(short)).toBe('0.00');
    await act(world.users.rpmDhaka, short, 'pull_from_waitlist', { comment: 'মাল এসেছে' });
    expect(await net(short)).toBe(COST);
    expect(await ledgerOf({ application: short }, 'approved')).toHaveLength(3);

    const died = await approved(project);
    await move(world.users.rpmDhaka, died, DEATH);
    expect(await statusOf(h.db, died)).toBe('closed');
    expect(await net(died)).toBe('0.00');
  });

  it('gives back the cost of the undelivered at the close, keeps the delivered, and restores at the reopen', async () => {
    const own = await runningProject();
    const given = await approved(own);
    await delivered(own, given);
    const waiting = await approved(own);
    await closeAndReopen(own.id, false);
    expect(await statusOf(h.db, waiting)).toBe('closed');
    expect(await net(given)).toBe(COST);
    expect(await net(waiting)).toBe('0.00');
    await inTx((tx) =>
      reopenProjectApplications(tx, h.container.audit, {
        projectId: own.id,
        actor: world.users.pm,
        now: new Date(),
      }),
    );
    expect(await statusOf(h.db, waiting)).toBe('implementation');
    expect(await net(waiting)).toBe(COST);
    // the delivered one held its approval throughout and was written once
    expect(await ledgerOf({ application: given }, 'approved')).toHaveLength(1);
  });

  it('equals the cost of the applications that hold their approval after any order of moves', async () => {
    const own = await runningProject();
    const apps = await Promise.all(Array.from({ length: 5 }, () => reviewed(own)));
    const handedOver = new Set<string>();
    // a fixed sequence of pseudo-random choices, so a failure repeats
    let seed = 20261205;
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let step = 0; step < 30; step += 1) {
      if (pick(10) === 0) {
        await closeAndReopen(own.id);
        continue;
      }
      const id = apps[pick(apps.length)]!;
      if (handedOver.has(id)) continue;
      const status = await statusOf(h.db, id);
      const choice = pick(2);
      if (status === 'reviewed')
        await (choice === 0
          ? act(world.users.rpmDhaka, id, 'approve', { comment: 'ঠিক আছে' })
          : act(world.users.rpmDhaka, id, 'waitlist', { reason: 'অপেক্ষা', comment: 'পরে' }));
      else if (status === 'waitlisted')
        await act(world.users.rpmDhaka, id, 'pull_from_waitlist', { comment: 'জায়গা হয়েছে' });
      else if (status === 'implementation') {
        if (choice === 0) await move(world.users.general, id, SHORTAGE);
        else {
          await delivered(own, id);
          handedOver.add(id);
        }
      }
    }
    // each application holds what was spent on it once delivered, the cost while it holds its
    // approval otherwise, and nothing else
    let total = 0n;
    for (const id of apps) {
      const spent = await ledgerOf({ application: id }, 'spent');
      const { rows } = await h.db.query<{ holds: boolean }>(
        `SELECT status IN ('approved', 'implementation', 'completed')
                OR (status = 'closed' AND outcome IN ('distributed', 'partial')) AS holds
           FROM applications WHERE id = $1`,
        [id],
      );
      const due = spent.length ? spent[0]!.amount : rows[0]!.holds ? COST : '0.00';
      expect(await net(id), id).toBe(due);
      total += toPaisa(due);
      if (handedOver.has(id)) expect(spent).toHaveLength(1);
    }
    const account = accountOf(
      (await ledgerOf({ project: own.id }, 'approved')).map((r) => ({
        bucket: 'approved',
        amount: r.amount,
      })),
      'spent',
    );
    expect(fromPaisa(account.approved)).toBe(fromPaisa(total));
  });

  it('reprices an undelivered approval at a change of the cost, and keeps what a delivered one spent', async () => {
    const own = await runningProject();
    const waiting = await approved(own);
    const given = await approved(own);
    await delivered(own, given);
    const changed = await at(
      await as(world.users.pm),
      'patch',
      `/projects/${own.id}/fund-sources`,
    ).send({
      costPerBeneficiary: '2000.00',
      targetBeneficiaries: 10,
      fundSources: [{ source: 'sadaqah', amount: '20000.00' }],
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(await net(waiting)).toBe('2000.00');
    const rows = await ledgerOf({ application: waiting }, 'approved');
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        { amount: `-${COST}`, reference_type: 'application', reverses_id: expect.any(String) },
        { amount: '2000.00', reference_type: 'application', reverses_id: null },
      ]),
    );
    expect(await net(given)).toBe(COST);
    expect(await ledgerOf({ application: given }, 'approved')).toHaveLength(1);
  });
});

describe('the fund of a project', () => {
  const setFund = async (projectId: string, source: string, cost = COST) =>
    at(await as(world.users.pm), 'patch', `/projects/${projectId}/fund-sources`).send({
      costPerBeneficiary: cost,
      targetBeneficiaries: 10,
      fundSources: [{ source, amount: fromPaisa(toPaisa(cost) * 10n) }],
    });

  it('changes its kind until the first approval, and after it only its amount', async () => {
    const own = await runningProject();
    expect((await setFund(own.id, 'sadaqah')).status).toBe(200);
    expect((await setFund(own.id, 'general')).status).toBe(200);
    // a sadaqah or general project approves without a zakat decision
    await approved(own);
    const locked = await setFund(own.id, 'sadaqah');
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('project.fund_source_locked');
    const amount = await setFund(own.id, 'general', '2000.00');
    expect(amount.status, JSON.stringify(amount.body)).toBe(200);
    expect(amount.body.data).toEqual([expect.objectContaining({ amount: '20000.00' })]);
  });

  it('approves on a zakat project only the applications decided eligible for zakat', async () => {
    const own = await runningProject();
    expect((await setFund(own.id, 'zakat')).status).toBe(200);
    const id = await reviewed(own);
    const p = await principalOf(h.db, world.users.rpmDhaka);
    const refused = await inTx((tx) => h.container.workflow.transition(tx, p, id, 'approve', {}))
      .then(() => null)
      .catch((error: { code?: string; status?: number }) => error);
    expect(refused).toMatchObject({
      code: 'workflow.guard.zakat_eligible_if_zakat_fund',
      status: 409,
    });
    expect(await net(id)).toBe('0.00');
    await h.db.query(`UPDATE applications SET zakat_decision = 'eligible' WHERE id = $1`, [id]);
    await act(world.users.rpmDhaka, id, 'approve');
    expect(await statusOf(h.db, id)).toBe('implementation');
    expect(await net(id)).toBe(COST);
  });

  it('answers the zakat refusal in the language of the request', async () => {
    const own = await runningProject();
    expect((await setFund(own.id, 'zakat')).status).toBe(200);
    const id = await reviewed(own);
    const { rows } = await h.db.query<{ updated_at: Date }>(
      'SELECT updated_at FROM applications WHERE id = $1',
      [id],
    );
    const res = await at(
      await as(world.users.rpmDhaka),
      'post',
      `/applications/${id}/actions/approve`,
    )
      .set('If-Match', etagOf(rows[0]!.updated_at))
      .set('Accept-Language', 'en')
      .send({});
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'workflow.guard.zakat_eligible_if_zakat_fund',
      message: expect.stringContaining('eligible for zakat'),
    });
  });
});

describe('Allocated', () => {
  const allocated = async (projectId: string) =>
    (await ledgerOf({ project: projectId }, 'allocated')).map((r) => r.amount);

  it('follows the planned budget by its difference through the setup, the update and the cancel', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const setup = (cost: string, target: number) =>
      at(pm, 'patch', `/projects/${id}/fund-sources`).send({
        costPerBeneficiary: cost,
        targetBeneficiaries: target,
        fundSources: [{ source: 'sadaqah', amount: fromPaisa(toPaisa(cost) * BigInt(target)) }],
      });
    expect((await setup('1000.00', 100)).status).toBe(200);
    expect(await allocated(id)).toEqual(['100000.00']);
    expect((await setup('1000.00', 120)).status).toBe(200);
    expect(await allocated(id)).toEqual(['100000.00', '20000.00']);
    // the same budget again writes nothing
    expect((await setup('1000.00', 120)).status).toBe(200);
    expect(await allocated(id)).toHaveLength(2);

    const read = await at(pm, 'get', `/projects/${id}`);
    const updated = await at(pm, 'patch', `/projects/${id}`)
      .set('If-Match', String(read.headers.etag))
      .send({ costPerBeneficiary: '900.00' });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(await allocated(id)).toEqual(['100000.00', '20000.00', '-12000.00']);

    const cancelled = await at(pm, 'post', `/projects/${id}/cancel`).send({
      reason: 'বাজেট হয়নি',
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(await allocated(id)).toEqual(['100000.00', '20000.00', '-12000.00', '-108000.00']);
  });

  // every shipped workflow: the money spent is used, except where the work books the actual expense
  it.each([
    ['distribution', '29269.50'],
    ['construction', '29269.50'],
    ['advance_voucher', '25820.00'],
    ['implementation_evidence', '25820.00'],
    ['open_application_visit', '29269.50'],
    ['qurbani', '29269.50'],
  ])('reads the same account as the database view on a %s project', async (key, remaining) => {
    const pm = await as(world.users.pm);
    const id = await draft(key);
    await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      costPerBeneficiary: '750.50',
      targetBeneficiaries: 40,
      fundSources: [{ source: 'zakat', amount: '30020.00' }],
    });
    for (const [bucket, amount] of [
      ['spent', '750.50'],
      ['expense_claimed', '320.00'],
      ['expense_paid', '320.00'],
      ['advance', '5000.00'],
      ['actual_expense', '4200.00'],
      ['returned', '800.00'],
    ] as const)
      await h.db.query(
        `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
         VALUES ($1, $2, $3, $4, 'payment', $5)`,
        [randomUUID(), id, bucket, amount, randomUUID()],
      );
    const rows = await h.db.query<{ bucket: string; amount: string }>(
      'SELECT bucket, amount::text FROM budget_ledger WHERE project_id = $1',
      [id],
    );
    // the used bucket as the project's template names it, the field the view reads too
    const account = accountOf(rows.rows, await usedBucketOfProject(h.container.prisma, id));
    const view = await h.db.query<Record<string, string>>(
      'SELECT * FROM project_budget_summary WHERE project_id = $1',
      [id],
    );
    const summary = view.rows[0]!;
    for (const [field, column] of [
      ['allocated', 'allocated'],
      ['spent', 'spent'],
      ['expense_claimed', 'expense_claimed'],
      ['expense_paid', 'expense_paid'],
      ['advance', 'advance'],
      ['actual_expense', 'actual_expense'],
      ['returned', 'returned'],
      ['used', 'used'],
      ['remaining', 'remaining'],
      ['remainingAfterApproved', 'remaining_after_approved'],
    ] as const)
      expect(fromPaisa(account[field]), field).toBe(Number(summary[column]).toFixed(2));
    // the advance is never used: a safe water project has used its actual expense alone
    expect(fromPaisa(account.remaining)).toBe(remaining);
    // the account tab (whose card the dashboard shows) and the Finance Team's list read the same,
    // with the advance and the volunteers' expenses each in their own figure
    const tab = await at(pm, 'get', `/projects/${id}/account`);
    expect(tab.status, JSON.stringify(tab.body)).toBe(200);
    expect(tab.body.data).toMatchObject({
      used: fromPaisa(account.used),
      remaining,
      buckets: { advance: '5000.00', expense_claimed: '320.00', expense_paid: '320.00' },
    });
    const list = await at(pm, 'get', `/finance/projects?projectId=${id}`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({
        used: fromPaisa(account.used),
        remaining,
        expenseClaimed: '320.00',
        expensePaid: '320.00',
      }),
    ]);
  });

  it('makes the view again, and its down gives back the first one', async () => {
    const dir = join(import.meta.dirname, '../../prisma/migrations/20261230200000_budget_used');
    const columns = async () =>
      (
        await h.db.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_name = 'project_budget_summary' ORDER BY ordinal_position`,
        )
      ).rows.map((r) => r.column_name);
    expect(await columns()).toContain('used');
    await h.db.query(readFileSync(join(dir, 'down.sql'), 'utf8'));
    expect(await columns()).not.toContain('used');
    await h.db.query(readFileSync(join(dir, 'migration.sql'), 'utf8'));
    expect(await columns()).toContain('used');
  });

  it('reads the used bucket of several projects at once, each from its own template', async () => {
    const water = await draft('advance_voucher');
    const winter = await draft('distribution');
    const used = await usedBucketsOf(h.container.prisma, [water, winter, randomUUID()]);
    expect(Object.fromEntries(used)).toEqual({ [water]: 'actual_expense', [winter]: 'spent' });
    expect((await usedBucketsOf(h.container.prisma, [])).size).toBe(0);
  });

  it('reads the used money from the template, and a definition stored before keeps its figure', async () => {
    const dir = join(
      import.meta.dirname,
      '../../prisma/migrations/20261231100000_budget_used_from_template',
    );
    const pm = await as(world.users.pm);
    const id = await draft('advance_voucher');
    await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      costPerBeneficiary: '1000.00',
      targetBeneficiaries: 10,
      fundSources: [{ source: 'sadaqah', amount: '10000.00' }],
    });
    for (const [bucket, amount] of [
      ['advance', '5000.00'],
      ['actual_expense', '4200.00'],
      ['spent', '750.50'],
    ] as const)
      await h.db.query(
        `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
         VALUES ($1, $2, $3, $4, 'payment', $5)`,
        [randomUUID(), id, bucket, amount, randomUUID()],
      );
    // the project made from a safe water definition stored before the template named its money
    const old = randomUUID();
    await h.db.query(
      `INSERT INTO workflow_definitions (id, key, version, title_bn, title_en, definition, schema_version)
       SELECT $1, key, 1, title_bn, title_en, definition - 'money', schema_version
         FROM workflow_definitions w
        WHERE w.id = (SELECT workflow_definition_id FROM projects WHERE id = $2)`,
      [old, id],
    );
    await h.db.query('UPDATE projects SET workflow_definition_id = $1 WHERE id = $2', [old, id]);
    const used = async () =>
      (
        await h.db.query<{ used: string }>(
          'SELECT used::text FROM project_budget_summary WHERE project_id = $1',
          [id],
        )
      ).rows[0]!.used;
    const money = async () =>
      (
        await h.db.query<{ money: unknown }>(
          `SELECT definition->'money' AS money FROM workflow_definitions WHERE id = $1`,
          [old],
        )
      ).rows[0]!.money;

    // before the migration the key chose the actual expense
    await h.db.query(readFileSync(join(dir, 'down.sql'), 'utf8'));
    expect(await money()).toBeNull();
    expect(await used()).toBe('4200.00');

    // after it the stored definition names it, and the view, the account and the list agree
    await h.db.query(readFileSync(join(dir, 'migration.sql'), 'utf8'));
    expect(await money()).toEqual({ used: 'actual_expense' });
    expect(await used()).toBe('4200.00');
    const tab = await at(pm, 'get', `/projects/${id}/account`);
    expect(tab.body.data).toMatchObject({ usedBucket: 'actual_expense', used: '4200.00' });
    const list = await at(pm, 'get', `/finance/projects?projectId=${id}`);
    expect(list.body.data).toEqual([expect.objectContaining({ used: '4200.00' })]);

    // a distribution definition is left as it was: the money spent counts there
    const distribution = await h.db.query<{ money: unknown }>(
      `SELECT definition->'money' AS money FROM workflow_definitions WHERE key = 'distribution'`,
    );
    expect(distribution.rows.map((r) => r.money)).toEqual(distribution.rows.map(() => null));
  });
});

describe('the opening rows', () => {
  const MIGRATION = join(
    import.meta.dirname,
    '../../prisma/migrations/20261205120000_money_opening_rows',
  );

  it('write what a running project already holds, and the down removes exactly those', async () => {
    const own = await runningProject();
    await h.db.query('UPDATE projects SET target_beneficiaries = 10 WHERE id = $1', [own.id]);
    // an application in implementation with no Approved row, as the migration finds it
    const old = await reviewed(own);
    const standing = await reviewed(own);
    await h.db.query(`UPDATE applications SET status = 'implementation' WHERE id = ANY($1)`, [
      [old, standing],
    ]);
    const waiting = await reviewed(own);
    const kept = await approved(own);

    await h.db.query(readFileSync(join(MIGRATION, 'migration.sql'), 'utf8'));
    expect(await ledgerOf({ project: own.id }, 'allocated')).toEqual([
      { amount: '15000.00', reference_type: 'opening', reverses_id: null },
    ]);
    expect(await ledgerOf({ application: old }, 'approved')).toEqual([
      { amount: COST, reference_type: 'opening', reverses_id: null },
    ]);
    expect(await net(waiting)).toBe('0.00');
    // the one the ledger already held gets nothing more
    expect(await ledgerOf({ application: kept }, 'approved')).toHaveLength(1);
    // a second run finds everything written
    await h.db.query(readFileSync(join(MIGRATION, 'migration.sql'), 'utf8'));
    expect(await ledgerOf({ application: old }, 'approved')).toHaveLength(1);

    // an opening row reversed later goes with its reversal; one still standing is written again
    // under the writers' own reference, so the account reads as before
    await move(world.users.general, old, SHORTAGE);
    expect(await ledgerOf({ application: old }, 'approved')).toHaveLength(2);
    await h.db.query(readFileSync(join(MIGRATION, 'down.sql'), 'utf8'));
    expect(await ledgerOf({ project: own.id }, 'allocated')).toEqual([
      { amount: '15000.00', reference_type: 'project', reverses_id: null },
    ]);
    expect(await ledgerOf({ application: old }, 'approved')).toEqual([]);
    expect(await ledgerOf({ application: standing }, 'approved')).toEqual([
      { amount: COST, reference_type: 'application', reverses_id: null },
    ]);
    expect(await ledgerOf({ application: kept }, 'approved')).toEqual([
      { amount: COST, reference_type: 'application', reverses_id: null },
    ]);
    // the append-only rule is back on
    await expect(
      h.db.query('DELETE FROM budget_ledger WHERE project_id = $1', [own.id]),
    ).rejects.toThrow();
  });
});
