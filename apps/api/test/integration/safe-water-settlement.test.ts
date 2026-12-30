import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueWorld, type IssueWorld, TUBE_WELLS } from './support/issues.js';
import { tubeWellKit } from './support/tube-wells.js';

// The settlement of a tube well: an official who verifies completes it once its work, its photos
// and its vouchers are in order, and the final approver closes one whose work stopped as not
// installed. Either way the verified vouchers are booked as spent and the rest of the advances as
// to return, once, and never while the vouchers pass the advances.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld(TUBE_WELLS);
  users = w.world.users;
});
afterAll(async () => w.h.close());

const {
  as,
  at,
  advance,
  tubeWell,
  stage,
  finishWork,
  voucher,
  evidence,
  etagOf,
  verify,
  complete,
  notInstalled,
  row,
  ledger,
  audits,
  ready,
} = tubeWellKit(() => w);
/** How many advances of the application are settled, and how many are not. */
const advancesOf = async (id: string) =>
  (
    await w.h.db.query<{ settled: number; open: number }>(
      `SELECT count(*) FILTER (WHERE reconciled_at IS NOT NULL)::int AS settled,
              count(*) FILTER (WHERE reconciled_at IS NULL)::int AS open
         FROM payments WHERE application_id = $1 AND type = 'advance'`,
      [id],
    )
  ).rows[0]!;

describe('the completion of a tube well', () => {
  it('books the verified vouchers as spent and the rest of the advances as to return, once', async () => {
    const { id, s } = await ready(['20000.00', '10000.00'], ['14000.50', '12499.50']);
    const exec = await as(users.executive);
    expect((await evidence(exec, id)).body.data).toMatchObject({
      stage: 'voucher_submitted',
      mayComplete: true,
      settlement: {
        advances: '30000.00',
        verified: '26500.00',
        actualExpense: '26500.00',
        returned: '3500.00',
        short: '0.00',
        settled: false,
      },
    });
    const done = await complete(exec, id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data).toMatchObject({
      stage: 'verified',
      locked: true,
      maySubmit: false,
      mayComplete: false,
      mayCloseNotInstalled: false,
      settlement: { actualExpense: '26500.00', returned: '3500.00', settled: true },
    });
    expect(done.body.data.completed.by).toBeTruthy();
    expect(await row(id)).toEqual({ status: 'completed', stage: 'verified', outcome: 'installed' });
    expect(await ledger(id, 'actual_expense')).toBe('26500.00');
    expect(await ledger(id, 'returned')).toBe('3500.00');
    expect(await ledger(id, 'advance')).toBe('30000.00');
    expect(await advancesOf(id)).toEqual({ settled: 2, open: 0 });
    // the account counts the verified vouchers as used, never the advances paid out
    const sums = await w.h.db.query<{ actual: string; spent: string }>(
      `SELECT COALESCE(sum(amount) FILTER (WHERE bucket = 'actual_expense'), 0)::numeric(14,2)::text AS actual,
              COALESCE(sum(amount) FILTER (WHERE bucket = 'spent'), 0)::numeric(14,2)::text AS spent
         FROM budget_ledger WHERE project_id = $1`,
      [w.project],
    );
    const account = await at(await as(users.pm), 'get', `/projects/${w.project}/account`);
    expect(account.status, JSON.stringify(account.body)).toBe(200);
    expect(account.body.data.used).toBe(sums.rows[0]!.actual);
    expect(account.body.data.beneficiaryCost.spent).toBe(sums.rows[0]!.spent);
    expect((await audits(id, 'advance.settled'))[0]!.new).toMatchObject({
      advances: '30000.00',
      verified: '26500.00',
      actualExpense: '26500.00',
      returned: '3500.00',
    });
    // the volunteer reads how it was settled, and nothing of the work can change any more
    expect((await evidence(s, id)).body.data.settlement).toMatchObject({ returned: '3500.00' });
    const locked = await w.h.db.query<{ open: number }>(
      `SELECT count(*)::int AS open FROM files f JOIN file_links l ON l.file_id = f.id
        WHERE f.locked_at IS NULL
          AND (l.entity_id IN (SELECT id FROM vouchers WHERE application_id = $1)
            OR l.entity_id IN (SELECT id FROM activities WHERE application_id = $1))`,
      [id],
    );
    expect(locked.rows[0]!.open).toBe(0);

    // a second completion, a later advance and a close change nothing
    const again = await complete(exec, id);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('evidence.locked');
    expect((await advance(id)).status).toBe(409);
    expect((await notInstalled(await as(users.rpmDhaka), id)).status).toBe(409);
    expect(await ledger(id, 'actual_expense')).toBe('26500.00');
    expect(await ledger(id, 'returned')).toBe('3500.00');
  });

  it("stays on the office's list at the last stage while it waits to be completed", async () => {
    const rpm = await as(users.rpmDhaka);
    const summary = async () =>
      (await at(rpm, 'get', `/projects/${w.project}/houses/summary`)).body.data as {
        completed: number;
        stages: { key: string; count: number }[];
      };
    const finished = async () => (await summary()).stages.find((s) => s.key === 'work_completed')!;
    const before = await summary();
    const { id } = await ready(['5000.00'], ['5000.00']);
    expect((await finished()).count).toBe(
      before.stages.find((s) => s.key === 'work_completed')!.count + 1,
    );
    const listed = await at(
      rpm,
      'get',
      `/projects/${w.project}/houses?limit=50&stage=work_completed`,
    );
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    expect(listed.body.data.map((r: { id: string }) => r.id)).toContain(id);
    expect((await complete(rpm, id)).status).toBe(200);
    const after = await summary();
    expect(after.completed).toBe(before.completed + 1);
    expect(after.stages.find((s) => s.key === 'work_completed')!.count).toBe(
      before.stages.find((s) => s.key === 'work_completed')!.count,
    );
  });

  it('returns nothing when the vouchers come to the advances', async () => {
    const { id } = await ready(['8000.00'], ['8000.00']);
    expect((await complete(await as(users.rpmDhaka), id)).status).toBe(200);
    expect(await ledger(id, 'actual_expense')).toBe('8000.00');
    expect(await ledger(id, 'returned')).toBe('0');
    expect(await row(id)).toMatchObject({ status: 'completed', outcome: 'installed' });
  });

  it('is refused while the verified vouchers pass the advances, and passes after one more advance', async () => {
    const { id } = await ready(['10000.00'], ['11250.75']);
    const rpm = await as(users.rpmDhaka);
    const before = (await evidence(rpm, id)).body.data;
    expect(before.settlement).toMatchObject({ short: '1250.75', returned: '0.00' });
    // the completion is not offered while the advances fall short
    expect(before.mayComplete).toBe(false);
    const short = await complete(rpm, id);
    expect(short.status, JSON.stringify(short.body)).toBe(409);
    expect(short.body.error).toMatchObject({
      code: 'payment.advance_short',
      params: { amount: '1250.75' },
    });
    expect(await row(id)).toMatchObject({ status: 'implementation', stage: 'voucher_submitted' });
    expect(await ledger(id, 'actual_expense')).toBe('0');
    // the work stopped: the close as not installed waits for the same money
    const closed = await notInstalled(rpm, id);
    expect(closed.status).toBe(409);
    expect(closed.body.error).toMatchObject({
      code: 'payment.advance_short',
      params: { amount: '1250.75' },
    });

    // the rest is sent as one more advance, which moves no stage
    expect((await advance(id, '2000.00')).status).toBe(201);
    expect(await row(id)).toMatchObject({ stage: 'voucher_submitted' });
    expect((await evidence(rpm, id)).body.data.mayComplete).toBe(true);
    expect((await complete(rpm, id)).status).toBe(200);
    expect(await ledger(id, 'actual_expense')).toBe('11250.75');
    expect(await ledger(id, 'returned')).toBe('749.25');
    expect(await advancesOf(id)).toEqual({ settled: 2, open: 0 });
  });

  it('is refused, each time with its own word, while something of the work is missing', async () => {
    const rpm = await as(users.rpmDhaka);
    const refused = async (id: string, code: string) => {
      const res = await complete(rpm, id);
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.error.code).toBe(code);
      expect(await row(id)).toMatchObject({ status: 'implementation' });
      expect(await ledger(id, 'actual_expense')).toBe('0');
    };
    // a stage is still open
    const open = await tubeWell();
    const early = await voucher(open.s, open.id, '3000.00');
    await stage(open.s, open.id, 'work_started');
    await verify(open.id, early);
    await refused(open.id, 'evidence.statement_not_sent');

    // a voucher waits for its decision
    const waiting = await tubeWell();
    await voucher(waiting.s, waiting.id, '3000.00');
    await finishWork(waiting.s, waiting.id);
    expect((await evidence(rpm, waiting.id)).body.data.mayComplete).toBe(false);
    await refused(waiting.id, 'evidence.not_all_verified');

    // the photo of a finished stage is still on the phone
    const unsent = await tubeWell();
    const v = await voucher(unsent.s, unsent.id, '3000.00');
    await stage(unsent.s, unsent.id, 'work_started');
    await stage(unsent.s, unsent.id, 'work_completed', false);
    await verify(unsent.id, v);
    await refused(unsent.id, 'workflow.guard.evidence_photo_present');

    // an issue of the tube well is open
    const stuck = await ready(['10000.00'], ['3000.00']);
    await w.raised(stuck.owner.userId, { applicationId: stuck.id });
    await refused(stuck.id, 'workflow.guard.issues_all_resolved');
  });

  it('is made by nobody who added a voucher, by no volunteer, and by nobody outside its area', async () => {
    const t = await tubeWell();
    const own = await voucher(await as(users.executive), t.id, '2000.00');
    await voucher(t.s, t.id, '1000.00');
    await finishWork(t.s, t.id);
    await verify(t.id, own);
    const byAdder = await complete(await as(users.executive), t.id);
    expect(byAdder.status).toBe(403);
    expect(byAdder.body.error.code).toBe('evidence.own_evidence');
    expect((await complete(t.s, t.id)).status).toBe(403);
    for (const outside of [users.rpmRangpur, users.outsider])
      expect((await complete(await as(outside), t.id)).status).toBe(404);
    expect(await row(t.id)).toMatchObject({ status: 'implementation' });
  });
});

describe('a tube well closed as not installed', () => {
  it('returns every advance when nothing was spent', async () => {
    const { id, s } = await tubeWell(['10000.00', '5000.00']);
    const before = await etagOf(id);
    await stage(s, id, 'work_started');
    const rpm = await as(users.rpmDhaka);
    expect((await evidence(rpm, id)).body.data).toMatchObject({
      mayCloseNotInstalled: true,
      mayComplete: false,
    });
    const noReason = await notInstalled(rpm, id, null);
    expect(noReason.status).toBe(422);
    // a version read before the last change of the tube well is refused
    const stale = await at(rpm, 'post', `/applications/${id}/evidence/not-installed`)
      .set('If-Match', before)
      .send({ reason: 'মাটির নিচে পাথর' });
    expect(stale.status, JSON.stringify(stale.body)).toBe(412);
    const closed = await notInstalled(rpm, id);
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(closed.body.data).toMatchObject({
      maySubmit: false,
      mayCloseNotInstalled: false,
      settlement: {
        advances: '15000.00',
        actualExpense: '0.00',
        returned: '15000.00',
        settled: true,
      },
    });
    expect(await row(id)).toMatchObject({ status: 'closed', outcome: 'not_installed' });
    expect(await ledger(id, 'actual_expense')).toBe('0');
    expect(await ledger(id, 'returned')).toBe('15000.00');
    expect(await advancesOf(id)).toEqual({ settled: 2, open: 0 });
    expect((await audits(id, 'tube_well.not_installed'))[0]!.reason).toBe('মাটির নিচে পাথর');
    // nothing more is written on it
    expect((await advance(id)).status).toBe(409);
    expect((await notInstalled(rpm, id)).status).toBe(409);
    expect(await ledger(id, 'returned')).toBe('15000.00');
  });

  it('books its verified vouchers as spent and returns the rest, once no voucher waits', async () => {
    const { id, s } = await tubeWell(['10000.00']);
    await stage(s, id, 'work_started');
    const kept = await voucher(s, id, '3200.00');
    const bad = await voucher(s, id, '900.00');
    const rpm = await as(users.rpmDhaka);
    const waiting = await notInstalled(rpm, id);
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.code).toBe('workflow.guard.vouchers_decided');
    // the vouchers of work that stopped are decided where it stands
    await verify(id, kept);
    const back = await at(rpm, 'post', `/applications/${id}/evidence/${bad}/return`)
      .set('If-Match', await etagOf(id))
      .send({ reason: 'এই খরচ কলের নয়' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await notInstalled(rpm, id)).status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'closed', outcome: 'not_installed' });
    expect(await ledger(id, 'actual_expense')).toBe('3200.00');
    expect(await ledger(id, 'returned')).toBe('6800.00');
    expect((await audits(id, 'advance.settled'))[0]!.new).toMatchObject({
      advances: '10000.00',
      verified: '3200.00',
      returned: '6800.00',
    });
  });

  it('is closed by the final approver alone', async () => {
    const { id, s } = await tubeWell();
    // a volunteer holds no approval, nor does an Executive an RPM gave none
    for (const without of [s, await as(users.outsider)])
      expect((await notInstalled(without, id)).status).toBe(403);
    // the Executive holds it on another project alone, the RPM of another region in that region
    for (const elsewhere of [users.executive, users.rpmRangpur])
      expect((await notInstalled(await as(elsewhere), id)).status).toBe(404);
    expect((await evidence(await as(users.executive), id)).body.data.mayCloseNotInstalled).toBe(
      false,
    );
    expect(await row(id)).toMatchObject({ status: 'implementation' });
    expect(await ledger(id, 'returned')).toBe('0');
  });
});
