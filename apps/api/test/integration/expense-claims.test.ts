import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { syncReferenceLists } from '../../src/services/reference-lists-sync.js';
import { accessWorld } from './support/access-fixtures.js';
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

// A volunteer's expense claim through its whole cycle: a draft filled and sent, the office's
// verification with an item lowered, a send-back and a correction, a rejection; each step with its
// Volunteer Expense Claimed rows, its audit entry and its notice, and the reach of each reader.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const as = (userId: string) => login(h, accounts.get(userId)!);
const api = () => request(h.server());
const at = (s: Session, method: 'get' | 'post' | 'put', path: string) =>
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
  await h.db.query(
    `UPDATE volunteers SET bank_name = 'Sonali Bank', bank_account_name = 'General',
            bank_account_number = '0011223344' WHERE id = $1`,
    [generalVolunteer],
  );
});
afterAll(async () => h.close());

/** A running project of the PM's program with the Dhaka RPM and executive and the general volunteer at work. */
async function runningProject(status = 'active') {
  codes += 1;
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: `EC${String.fromCharCode(64 + codes)}`,
    year: 2026,
    name: { bn: 'খরচ', en: 'Expenses' },
    source: { kind: 'workflow', workflowKey: 'distribution' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = made.body.data.id as string;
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
  await h.db.query(`UPDATE projects SET status = $2 WHERE id = $1`, [id, status]);
  return id;
}

/** A voucher photo uploaded onto the claim. */
async function voucher(claimId: string, projectId: string): Promise<string> {
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO files (id, bucket, storage_driver, object_key, kind, mime, size_bytes, sha256, project_id, uploaded_by, source, virus_scan)
     VALUES ($1, 'vouchers', 'nas', $2, 'voucher', 'image/jpeg', 10, $3, $4, $5, 'camera', 'skipped')`,
    [
      id,
      `vouchers/${id}.jpg`,
      createHash('sha256').update(id).digest('hex'),
      projectId,
      world.users.general,
    ],
  );
  await h.db.query(
    `INSERT INTO file_links (id, file_id, entity_type, entity_id, slot) VALUES ($1, $2, 'expense_claim', $3, 'voucher')`,
    [randomUUID(), id, claimId],
  );
  return id;
}

/** The net of the project's Volunteer Expense Claimed bucket, as text. */
async function claimed(projectId: string): Promise<string> {
  const { rows } = await h.db.query<{ net: string }>(
    `SELECT coalesce(sum(amount), 0)::numeric(14,2)::text AS net FROM budget_ledger
      WHERE project_id = $1 AND bucket = 'expense_claimed'`,
    [projectId],
  );
  return rows[0]!.net;
}

async function audits(entityId: string): Promise<string[]> {
  const { rows } = await h.db.query<{ action: string }>(
    `SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id`,
    [entityId],
  );
  return rows.map((r) => r.action);
}

async function notices(userId: string, key: string): Promise<number> {
  const { rows } = await h.db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND template_key = $2`,
    [userId, key],
  );
  return rows[0]!.n;
}

/** A draft with a voucher item and an item described instead, sent; answers the claim and its ETag. */
async function sentClaim(projectId: string) {
  const v = await as(world.users.general);
  const draft = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({});
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  const claimId = draft.body.data.id as string;
  const file = await voucher(claimId, projectId);
  const filled = await at(v, 'put', `/expense-claims/${claimId}`)
    .set('If-Match', draft.headers.etag!)
    .send({
      items: [
        { categoryCode: 'vehicle_hire', amount: '300.00', voucherFileId: file },
        { categoryCode: 'food', amount: '200.50', description: 'Lunch for the team' },
      ],
    });
  expect(filled.status, JSON.stringify(filled.body)).toBe(200);
  const sent = await at(v, 'post', `/expense-claims/${claimId}/submit`).send({});
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  return { claimId, etag: sent.headers.etag!, items: sent.body.data.items as { id: string }[] };
}

describe('a volunteer sends a claim', () => {
  it('raises Claimed by the total and tells the officials of the area', async () => {
    const projectId = await runningProject();
    const { claimId } = await sentClaim(projectId);
    expect(await claimed(projectId)).toBe('500.50');
    const own = await at(await as(world.users.general), 'get', `/me/expense-claims/${claimId}`);
    expect(own.status).toBe(200);
    expect(own.body.data).toMatchObject({ status: 'submitted', total: '500.50' });
    expect(own.body.data.items).toHaveLength(2);
    expect(await audits(claimId)).toEqual([
      'expense.claim_created',
      'expense.claim_updated',
      'expense.claim_submitted',
    ]);
    expect(await notices(world.users.rpmDhaka, 'expense_claim_submitted')).toBeGreaterThan(0);
    expect(await notices(world.users.executive, 'expense_claim_submitted')).toBeGreaterThan(0);
    expect(await notices(world.users.rpmRangpur, 'expense_claim_submitted')).toBe(0);
    const mine = await at(await as(world.users.general), 'get', '/me/expense-claims');
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((c: { id: string }) => c.id)).toContain(claimId);
  });

  it('asks a description of an item without a voucher, and starts a claim with described items', async () => {
    const projectId = await runningProject();
    const v = await as(world.users.general);
    const draft = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({});
    const res = await at(v, 'put', `/expense-claims/${draft.body.data.id}`)
      .set('If-Match', draft.headers.etag!)
      .send({ items: [{ categoryCode: 'food', amount: '50.00' }] });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('validation.voucher_or_description');
    // a voucher is uploaded onto a claim that exists, so a new claim takes none
    const early = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({
      items: [
        {
          categoryCode: 'food',
          amount: '50.00',
          description: 'Tea',
          voucherFileId: draft.body.data.id,
        },
      ],
    });
    expect(early.status).toBe(422);
    const described = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({
      items: [{ categoryCode: 'food', amount: '50.00', description: 'Tea' }],
    });
    expect(described.status, JSON.stringify(described.body)).toBe(201);
    expect(described.body.data).toMatchObject({ status: 'draft', total: '50.00' });
  });

  it('refuses a category outside the list and a voucher of another record', async () => {
    const projectId = await runningProject();
    const v = await as(world.users.general);
    const unknown = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({
      items: [{ categoryCode: 'jewellery', amount: '50.00', description: 'x' }],
    });
    expect(unknown.status).toBe(422);
    expect(JSON.stringify(unknown.body)).toContain('validation.category_unknown');
    const other = await sentClaim(projectId);
    const stray = await voucher(other.claimId, projectId);
    const draft = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({});
    const res = await at(v, 'put', `/expense-claims/${draft.body.data.id}`)
      .set('If-Match', draft.headers.etag!)
      .send({ items: [{ categoryCode: 'food', amount: '10.00', voucherFileId: stray }] });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('validation.voucher_unknown');
  });

  it('offers only the categories the project ticked, as codes of the admin list', async () => {
    const projectId = await runningProject();
    // a running project changes its settings only with its setup whole, so the tick is stored here
    await h.db.query(
      `UPDATE project_components SET settings = '{"categories": ["food"]}'
        WHERE project_id = $1 AND component_key = 'volunteer_expenses'`,
      [projectId],
    );
    const v = await as(world.users.general);
    const food = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({
      items: [{ categoryCode: 'food', amount: '40.00', description: 'Tea' }],
    });
    expect(food.status, JSON.stringify(food.body)).toBe(201);
    const bus = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({
      items: [{ categoryCode: 'vehicle_hire', amount: '40.00', description: 'Bus' }],
    });
    expect(bus.status).toBe(422);
    expect(JSON.stringify(bus.body)).toContain('validation.category_unknown');
  });

  it("tells the volunteer the categories on the project's page, and none with the expenses part off", async () => {
    const projectId = await runningProject();
    await h.db.query(
      `UPDATE project_components SET enabled = true, settings = '{"categories": ["banner", "food"]}'
        WHERE project_id = $1 AND component_key = 'volunteer_expenses'`,
      [projectId],
    );
    const v = await as(world.users.general);
    const on = await at(v, 'get', `/me/projects/${projectId}`);
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    // in the order of the admin's list, not of the tick
    expect(on.body.data.expenseCategories).toEqual(['food', 'banner']);

    await h.db.query(
      `UPDATE project_components SET enabled = false
        WHERE project_id = $1 AND component_key = 'volunteer_expenses'`,
      [projectId],
    );
    const off = await at(v, 'get', `/me/projects/${projectId}`);
    expect(off.body.data.expenseCategories).toBeNull();
  });

  it('holds several claims of one volunteer in one session, verified and paid in two separate calls', async () => {
    const projectId = await runningProject();
    const first = await sentClaim(projectId);
    const second = await sentClaim(projectId);
    expect(second.claimId).not.toBe(first.claimId);
    const v = await as(world.users.general);
    const own = await at(v, 'get', `/me/expense-claims?projectId=${projectId}`);
    expect(own.status).toBe(200);
    expect(own.body.data.map((c: { id: string }) => c.id).sort()).toEqual(
      [first.claimId, second.claimId].sort(),
    );
    for (const claim of own.body.data as { items: { categoryCode: string }[] }[]) {
      expect(claim.items.map((i) => i.categoryCode)).toEqual(['vehicle_hire', 'food']);
    }
    expect(await claimed(projectId)).toBe('1001.00');

    const rpm = await as(world.users.rpmDhaka);
    const verified = await at(rpm, 'post', `/expense-claims/${first.claimId}/decision`)
      .set('If-Match', first.etag)
      .send({
        decision: 'verify',
        items: [
          { itemId: first.items[0]!.id, verifiedAmount: '300.00' },
          { itemId: first.items[1]!.id, verifiedAmount: '200.50' },
        ],
      });
    expect(verified.status, JSON.stringify(verified.body)).toBe(200);
    // the verification records no payment: the claim waits for its own call
    expect(verified.body.data.status).toBe('verified');
    const { rows: before } = await h.db.query(
      `SELECT 1 FROM payments WHERE expense_claim_id = $1`,
      [first.claimId],
    );
    expect(before).toHaveLength(0);
    const paid = await at(
      await as(world.users.executive),
      'post',
      `/expense-claims/${first.claimId}/payment`,
    )
      .set('Idempotency-Key', randomUUID())
      .send({
        paidOn: '2026-12-05',
        amount: '500.50',
        methodCode: 'bkash',
        transactionId: 'SEVERAL01',
      });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const after = await at(v, 'get', `/me/expense-claims?projectId=${projectId}`);
    const states = Object.fromEntries(
      after.body.data.map((c: { id: string; status: string }) => [c.id, c.status]),
    );
    expect(states).toEqual({ [first.claimId]: 'paid', [second.claimId]: 'submitted' });
  });

  it('refuses an empty claim and a project that is not running', async () => {
    const projectId = await runningProject();
    const v = await as(world.users.general);
    const draft = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({});
    const empty = await at(v, 'post', `/expense-claims/${draft.body.data.id}/submit`).send({});
    expect(empty.status).toBe(409);
    expect(empty.body.error.code).toBe('expense_claim.empty');
    const closed = await runningProject('closed');
    const res = await at(v, 'post', `/projects/${closed}/expense-claims`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('workflow.guard.project_active');
  });

  it('keeps a sent claim from changing and asks the current version', async () => {
    const projectId = await runningProject();
    const v = await as(world.users.general);
    const draft = await at(v, 'post', `/projects/${projectId}/expense-claims`).send({});
    const stale = await at(v, 'put', `/expense-claims/${draft.body.data.id}`)
      .set('If-Match', '"stale"')
      .send({ items: [] });
    expect(stale.status).toBe(412);
    const { claimId, etag } = await sentClaim(projectId);
    const locked = await at(v, 'put', `/expense-claims/${claimId}`)
      .set('If-Match', etag)
      .send({ items: [] });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('expense_claim.not_editable');
  });
});

describe('the office decides a claim', () => {
  it('verifies with an item lowered, which lowers Claimed by the difference', async () => {
    const projectId = await runningProject();
    const { claimId, etag, items } = await sentClaim(projectId);
    const rpm = await as(world.users.rpmDhaka);
    const read = await at(rpm, 'get', `/expense-claims/${claimId}`);
    expect(read.status).toBe(200);
    // the claimant's bank details go to the officials who pay
    expect(read.body.data.claimant.bank).toMatchObject({ accountNumber: '0011223344' });
    // the project's list names the claim and leaves the claimant's mobile and bank to its page
    const listed = await at(rpm, 'get', `/projects/${projectId}/expense-claims`);
    expect(listed.status).toBe(200);
    const row = listed.body.data.find((c: { id: string }) => c.id === claimId);
    expect(row).toMatchObject({ id: claimId, volunteerName: expect.any(String) });
    expect(row.claimant).toBeUndefined();
    const lowered = await at(rpm, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({
        decision: 'verify',
        items: [
          { itemId: items[0]!.id, verifiedAmount: '300.00' },
          { itemId: items[1]!.id, verifiedAmount: '150.00' },
        ],
      });
    expect(lowered.status).toBe(422);
    expect(JSON.stringify(lowered.body)).toContain('validation.lowered_needs_reason');
    // a claim allowed nothing is rejected instead, so it never waits for a payment
    const nothing = await at(rpm, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({
        decision: 'verify',
        items: items.map((i) => ({ itemId: i.id, verifiedAmount: '0.00', reason: 'No proof' })),
      });
    expect(nothing.status).toBe(422);
    expect(JSON.stringify(nothing.body)).toContain('validation.verified_zero');
    const res = await at(rpm, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({
        decision: 'verify',
        items: [
          { itemId: items[0]!.id, verifiedAmount: '300.00' },
          { itemId: items[1]!.id, verifiedAmount: '150.00', reason: 'Lunch for four only' },
        ],
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'verified', verifiedTotal: '450.00' });
    expect(await claimed(projectId)).toBe('450.00');
    expect(await audits(claimId)).toContain('expense.claim_decided');
    expect(await notices(world.users.general, 'expense_claim_verified')).toBeGreaterThan(0);
    const again = await at(rpm, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', res.headers.etag!)
      .send({ decision: 'reject', reason: 'late' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('expense_claim.already_decided');
  });

  it('sends a claim back, which the volunteer corrects and sends again', async () => {
    const projectId = await runningProject();
    const { claimId, etag } = await sentClaim(projectId);
    const exec = await as(world.users.executive);
    const back = await at(exec, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({ decision: 'return', reason: 'The bus fare has no voucher' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data).toMatchObject({ status: 'returned' });
    expect(await claimed(projectId)).toBe('0.00');
    expect(await notices(world.users.general, 'expense_claim_returned')).toBeGreaterThan(0);
    const v = await as(world.users.general);
    const own = await at(v, 'get', `/me/expense-claims/${claimId}`);
    expect(own.body.data.returnedReason).toBe('The bus fare has no voucher');
    const fixed = await at(v, 'put', `/expense-claims/${claimId}`)
      .set('If-Match', own.headers.etag!)
      .send({ items: [{ categoryCode: 'food', amount: '120.00', description: 'Lunch' }] });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    const resent = await at(v, 'post', `/expense-claims/${claimId}/submit`).send({});
    expect(resent.status).toBe(200);
    // the earlier send-back stays in the audit log, not on the claim sent again
    expect(resent.body.data).toMatchObject({
      status: 'submitted',
      returnedReason: null,
      decidedAt: null,
      decidedByName: null,
    });
    expect(await claimed(projectId)).toBe('120.00');
  });

  it('rejects a claim, which reverses Claimed', async () => {
    const projectId = await runningProject();
    const { claimId, etag } = await sentClaim(projectId);
    const res = await at(
      await as(world.users.rpmDhaka),
      'post',
      `/expense-claims/${claimId}/decision`,
    )
      .set('If-Match', etag)
      .send({ decision: 'reject', reason: 'Not project work' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'rejected', rejectedReason: 'Not project work' });
    expect(await claimed(projectId)).toBe('0.00');
    expect(await audits(claimId)).toContain('expense.claim_decided');
    expect(await notices(world.users.general, 'expense_claim_rejected')).toBeGreaterThan(0);
  });

  it('lists the sent claims of the area to the office and the Finance Team', async () => {
    const projectId = await runningProject();
    const { claimId } = await sentClaim(projectId);
    const v = await as(world.users.general);
    await at(v, 'post', `/projects/${projectId}/expense-claims`).send({});
    for (const userId of [world.users.rpmDhaka, finance]) {
      const res = await at(await as(userId), 'get', `/projects/${projectId}/expense-claims`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      // a draft stays the volunteer's own until it is sent
      expect(res.body.data.map((c: { id: string }) => c.id)).toEqual([claimId]);
    }
  });
});

describe('who reaches a claim', () => {
  it('hides a claim from another volunteer and from an RPM of another region', async () => {
    const projectId = await runningProject();
    const { claimId, etag } = await sentClaim(projectId);
    const other = await as(world.users.rangpurVolunteer);
    expect((await at(other, 'get', `/me/expense-claims/${claimId}`)).status).toBe(404);
    expect(
      (
        await at(other, 'put', `/expense-claims/${claimId}`)
          .set('If-Match', '"x"')
          .send({ items: [] })
      ).status,
    ).toBe(404);
    expect((await at(other, 'post', `/expense-claims/${claimId}/submit`).send({})).status).toBe(
      404,
    );
    // a volunteer never decides a claim
    const decided = await at(other, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({ decision: 'reject', reason: 'x' });
    expect(decided.status).toBe(403);
    const rangpur = await as(world.users.rpmRangpur);
    expect((await at(rangpur, 'get', `/expense-claims/${claimId}`)).status).toBe(404);
    const own = await at(await as(world.users.general), 'get', `/me/expense-claims/${claimId}`);
    expect(own.body.data.status).toBe('submitted');
    expect(await claimed(projectId)).toBe('500.50');
  });

  it('keeps a claim, its items, its payment and its voucher photo from another volunteer of the same session', async () => {
    const projectId = await runningProject();
    const daee = (
      await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
        world.users.daee,
      ])
    ).rows[0]!.id;
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
      [randomUUID(), projectId, daee, world.dhaka.division, world.users.rpmDhaka],
    );
    const { claimId, etag, items } = await sentClaim(projectId);
    const rpm = await as(world.users.rpmDhaka);
    const verified = await at(rpm, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({
        decision: 'verify',
        items: [
          { itemId: items[0]!.id, verifiedAmount: '300.00' },
          { itemId: items[1]!.id, verifiedAmount: '200.50' },
        ],
      });
    expect(verified.status, JSON.stringify(verified.body)).toBe(200);
    const paid = await at(
      await as(world.users.executive),
      'post',
      `/expense-claims/${claimId}/payment`,
    )
      .set('Idempotency-Key', randomUUID())
      .send({
        paidOn: '2026-12-05',
        amount: '500.50',
        methodCode: 'bkash',
        transactionId: 'OTHERV01',
      });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const { rows } = await h.db.query<{ file_id: string; object_key: string }>(
      `SELECT l.file_id, f.object_key FROM file_links l JOIN files f ON f.id = l.file_id
        WHERE l.entity_type = 'expense_claim' AND l.entity_id = $1`,
      [claimId],
    );
    const voucherFile = rows[0]!;

    // the claimant reads the claim with its voucher named by id only, never by where it is stored
    const owner = await as(world.users.general);
    const own = await at(owner, 'get', `/me/expense-claims/${claimId}`);
    expect(own.status).toBe(200);
    expect(own.body.data.items[0].voucherFileId).toBe(voucherFile.file_id);
    expect(JSON.stringify(own.body)).not.toContain(voucherFile.object_key);
    expect((await at(owner, 'get', `/files/${voucherFile.file_id}`)).status).toBe(200);

    const other = await as(world.users.daee);
    expect((await at(other, 'get', `/me/expense-claims/${claimId}`)).status).toBe(404);
    const list = await at(other, 'get', `/me/expense-claims?projectId=${projectId}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);
    expect((await at(other, 'get', `/expense-claims/${claimId}`)).status).toBe(403);
    expect(
      (
        await at(other, 'put', `/expense-claims/${claimId}`)
          .set('If-Match', own.headers.etag!)
          .send({ items: [{ categoryCode: 'food', amount: '1.00', description: 'Tea' }] })
      ).status,
    ).toBe(404);
    expect((await at(other, 'post', `/expense-claims/${claimId}/submit`).send({})).status).toBe(
      404,
    );
    expect((await at(other, 'get', `/projects/${projectId}/payments`)).status).toBe(403);
    expect((await at(other, 'get', `/files/${voucherFile.file_id}`)).status).toBe(404);
    expect((await at(other, 'get', `/files/${voucherFile.file_id}/content`)).status).toBe(404);
    // a voucher of another volunteer's claim never goes on the own claim either
    const draft = await at(other, 'post', `/projects/${projectId}/expense-claims`).send({});
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    const borrowed = await at(other, 'put', `/expense-claims/${draft.body.data.id}`)
      .set('If-Match', draft.headers.etag!)
      .send({
        items: [{ categoryCode: 'food', amount: '1.00', voucherFileId: voucherFile.file_id }],
      });
    expect(borrowed.status).toBe(422);
    const after = await at(owner, 'get', `/me/expense-claims/${claimId}`);
    expect(after.body.data).toMatchObject({ status: 'paid', total: '500.50' });
  });

  it('takes a claim only from a volunteer of the project, and keeps its list and decision in the area', async () => {
    const projectId = await runningProject();
    const { claimId, etag } = await sentClaim(projectId);
    // the Rangpur volunteer is not on this project, and the Finance Team claims nothing
    const outside = await as(world.users.rangpurVolunteer);
    expect(
      (await at(outside, 'post', `/projects/${projectId}/expense-claims`).send({})).status,
    ).toBe(404);
    const fin = await as(finance);
    expect((await at(fin, 'post', `/projects/${projectId}/expense-claims`).send({})).status).toBe(
      403,
    );
    expect(
      (await at(fin, 'put', `/expense-claims/${claimId}`).set('If-Match', etag).send({ items: [] }))
        .status,
    ).toBe(403);
    expect((await at(fin, 'post', `/expense-claims/${claimId}/submit`).send({})).status).toBe(403);
    // the office's list of the project is not a volunteer's, and not another region's
    const volunteer = await as(world.users.general);
    expect((await at(volunteer, 'get', `/projects/${projectId}/expense-claims`)).status).toBe(403);
    const rangpur = await as(world.users.rpmRangpur);
    expect((await at(rangpur, 'get', `/projects/${projectId}/expense-claims`)).status).toBe(404);
    expect((await at(rangpur, 'get', `/projects/${projectId}/payments`)).status).toBe(404);
    const decided = await at(rangpur, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({ decision: 'reject', reason: 'x' });
    expect(decided.status).toBe(404);
    const own = await at(volunteer, 'get', `/me/expense-claims/${claimId}`);
    expect(own.status).toBe(200);
    expect(own.body.data.status).toBe('submitted');
    expect(await claimed(projectId)).toBe('500.50');
  });

  it('lets the Finance Team read but never decide, and keeps the bank details from the volunteer', async () => {
    const projectId = await runningProject();
    const { claimId, etag } = await sentClaim(projectId);
    const f = await as(finance);
    expect((await at(f, 'get', `/expense-claims/${claimId}`)).status).toBe(200);
    const decide = await at(f, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', etag)
      .send({ decision: 'reject', reason: 'x' });
    expect(decide.status).toBe(403);
    const own = await at(await as(world.users.general), 'get', `/me/expense-claims/${claimId}`);
    expect(own.body.data.claimant).toBeUndefined();
  });

  it('refuses an official deciding a claim of their own', async () => {
    const projectId = await runningProject();
    const own = await volunteer(h.db, world.dhaka, world.users.executive);
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
      [randomUUID(), projectId, own, world.dhaka.division, world.users.rpmDhaka],
    );
    const claimId = randomUUID();
    await h.db.query(
      `INSERT INTO expense_claims (id, project_id, volunteer_id, status, submitted_at, total)
       VALUES ($1, $2, $3, 'submitted', now(), 80)`,
      [claimId, projectId, own],
    );
    await h.db.query(
      `INSERT INTO expense_items (id, expense_claim_id, category_code, amount, description)
       VALUES ($1, $2, 'food', 80, 'Tea')`,
      [randomUUID(), claimId],
    );
    const exec = await as(world.users.executive);
    const read = await at(exec, 'get', `/expense-claims/${claimId}`);
    expect(read.status).toBe(200);
    const res = await at(exec, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', read.headers.etag!)
      .send({ decision: 'reject', reason: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('expense_claim.own_claim');
  });

  it('asks a login', async () => {
    expect((await api().get('/api/v1/me/expense-claims')).status).toBe(401);
  });
});
