import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueWorld, type IssueWorld, TUBE_WELLS } from './support/issues.js';
import { tubeWellKit } from './support/tube-wells.js';

// The money a settled tube well returns: each amount that came back is recorded by an official
// who records payments, up to what is still out, and moves no bucket of the ledger. The Program
// Manager cancels a wrong record with a reason; it is kept and no longer counts.
let w: IssueWorld;
let users: IssueWorld['world']['users'];
let finance: string;

beforeAll(async () => {
  w = await issueWorld(TUBE_WELLS);
  users = w.world.users;
  finance = await w.staff('finance_team');
});
afterAll(async () => w.h.close());

const { as, at, pay, advance, tubeWell, stage, ledger, audits, completed, notInstalled } =
  tubeWellKit(() => w);

interface Returns {
  items: {
    id: string;
    amount: string;
    recordedByName: string | null;
    cancelled: { byName: string | null; reason: string | null; at: string } | null;
  }[];
  returned: string;
  received: string;
  outstanding: string;
  mayRecord: boolean;
  mayCancel: boolean;
}
/** The returned money of an application as its record shows it to this person. */
const returnsOf = async (userId: string, id: string) =>
  (await at(await as(userId), 'get', `/applications/${id}`)).body.data.advances.returns as Returns;
const cancel = async (
  userId: string,
  paymentId: string,
  reason: string | null = 'ভুল অঙ্ক লেখা হয়েছিল',
) =>
  at(await as(userId), 'post', `/payments/${paymentId}/cancel`).send(
    reason === null ? {} : { reason },
  );
const nameOf = async (userId: string) =>
  (
    await w.h.db.query<{ display_name: string }>('SELECT display_name FROM users WHERE id = $1', [
      userId,
    ])
  ).rows[0]!.display_name;

describe('the money a tube well returns', () => {
  it('is recorded as it comes back, up to what is still out, and moves no bucket', async () => {
    const { id, owner } = await completed(['20000.00'], ['12000.00']);
    expect(await returnsOf(users.rpmDhaka, id)).toMatchObject({
      items: [],
      returned: '8000.00',
      received: '0.00',
      outstanding: '8000.00',
      mayRecord: true,
      mayCancel: false,
    });
    const above = await pay('advance_return', id, '8000.01');
    expect(above.status, JSON.stringify(above.body)).toBe(422);
    expect(above.body.error).toMatchObject({
      code: 'payment.return_above_due',
      params: { due: '8000.00' },
    });
    const first = await pay('advance_return', id, '3000.00', users.executive, {
      transactionId: 'ret 77a',
    });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.data).toMatchObject({
      type: 'advance_return',
      applicationId: id,
      amount: '3000.00',
      transactionId: 'RET77A',
      recordedByName: await nameOf(users.executive),
      cancelled: null,
    });
    // a transaction id is used once, whatever the payment
    const repeated = await pay('advance_return', id, '100.00', users.rpmDhaka, {
      transactionId: 'RET77A',
    });
    expect(repeated.status).toBe(409);
    expect(repeated.body.error.code).toBe('payment.transaction_id_exists');
    // cash that came back needs no transaction id
    const cash = await pay('advance_return', id, '5000.00', users.rpmDhaka, {
      methodCode: 'cash',
      transactionId: undefined,
    });
    expect(cash.status, JSON.stringify(cash.body)).toBe(201);
    expect(await returnsOf(users.rpmDhaka, id)).toMatchObject({
      returned: '8000.00',
      received: '8000.00',
      outstanding: '0.00',
      mayRecord: false,
    });
    const more = await pay('advance_return', id, '1.00');
    expect(more.status).toBe(422);
    expect(more.body.error.params).toEqual({ due: '0.00' });
    // the ledger keeps what was to return; what came back is read from the records
    expect(await ledger(id, 'returned')).toBe('8000.00');
    const rows = await w.h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM budget_ledger WHERE reference_type = 'payment' AND reference_id = $1`,
      [first.body.data.id],
    );
    expect(rows.rows[0]!.n).toBe(0);
    expect((await audits(first.body.data.id, 'payment.record'))[0]!.new).toMatchObject({
      type: 'advance_return',
      applicationId: id,
      amount: '3000.00',
    });
    // the volunteer who holds the tube well reads what came back, without the officials' names
    const own = await returnsOf(owner.userId, id);
    expect(own).toMatchObject({ received: '8000.00', outstanding: '0.00', mayRecord: false });
    expect(own.items.map((i) => i.recordedByName)).toEqual([null, null]);
  });

  it('is not recorded before the tube well is settled, nor on another kind of payment', async () => {
    const { id, s } = await tubeWell(['10000.00']);
    await stage(s, id, 'work_started');
    const early = await pay('advance_return', id, '500.00');
    expect(early.status).toBe(422);
    expect(early.body.error).toMatchObject({
      code: 'payment.return_above_due',
      params: { due: '0.00' },
    });
    expect((await returnsOf(users.rpmDhaka, id)).mayRecord).toBe(false);
  });

  it('is recorded only by an official who records payments and reaches the tube well', async () => {
    const { id, owner } = await completed(['9000.00'], ['4000.00']);
    // a volunteer and the Finance Team record nothing
    for (const without of [owner.userId, finance])
      expect((await pay('advance_return', id, '100.00', without)).status).toBe(403);
    // an RPM of another region does not reach it, and reads none of its rows
    expect((await pay('advance_return', id, '100.00', users.rpmRangpur)).status).toBe(404);
    const recorded = await pay('advance_return', id, '2000.00');
    expect(recorded.status).toBe(201);
    const listOf = async (userId: string) =>
      (
        await at(
          await as(userId),
          'get',
          `/projects/${w.project}/payments?type=advance_return&limit=100`,
        )
      ).body.data as { id: string; recordedByName: string }[];
    expect((await listOf(users.rpmRangpur)).map((p) => p.id)).not.toContain(recorded.body.data.id);
    // the Finance Team reads the record with who wrote it, in the session and across the sessions
    const read = (await listOf(finance)).find((p) => p.id === recorded.body.data.id);
    expect(read).toMatchObject({ recordedByName: await nameOf(users.rpmDhaka) });
    const across = await at(
      await as(finance),
      'get',
      '/finance/payments?type=advance_return&limit=100',
    );
    expect(across.status, JSON.stringify(across.body)).toBe(200);
    expect(across.body.data.map((p: { id: string }) => p.id)).toContain(recorded.body.data.id);
  });

  it('is cancelled by the Program Manager alone, once, with a reason, and then no longer counts', async () => {
    const { id, owner } = await completed(['9000.00'], ['4000.00']);
    const wrong = await pay('advance_return', id, '5000.00', users.rpmDhaka, {
      transactionId: 'RETWRONG1',
    });
    expect(wrong.status).toBe(201);
    const paymentId = wrong.body.data.id as string;
    expect((await returnsOf(users.pm, id)).mayCancel).toBe(true);
    expect((await cancel(users.rpmDhaka, paymentId)).status).toBe(403);
    expect((await cancel(users.pm, paymentId, null)).status).toBe(422);
    const cancelled = await cancel(users.pm, paymentId);
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.data.cancelled).toMatchObject({
      byName: await nameOf(users.pm),
      reason: 'ভুল অঙ্ক লেখা হয়েছিল',
    });
    const [entry] = await audits(paymentId, 'payment.return_cancelled');
    expect(entry).toMatchObject({
      reason: 'ভুল অঙ্ক লেখা হয়েছিল',
      new: { applicationId: id, amount: '5000.00' },
    });
    const again = await cancel(users.pm, paymentId);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('payment.return_already_cancelled');
    // the record stays, marked, and the money is out again
    const after = await returnsOf(users.rpmDhaka, id);
    expect(after).toMatchObject({ received: '0.00', outstanding: '5000.00', mayRecord: true });
    expect(after.items).toHaveLength(1);
    expect(after.items[0]!.cancelled).toMatchObject({ reason: 'ভুল অঙ্ক লেখা হয়েছিল' });
    // the volunteer reads that the record was cancelled, not by whom nor the office's reason
    const own = await returnsOf(owner.userId, id);
    expect(own.outstanding).toBe('5000.00');
    expect(own.items[0]!.cancelled).toMatchObject({ byName: null, reason: null });
    // the record that corrects it carries the same transaction id, which then is used again
    const corrected = await pay('advance_return', id, '3000.00', users.rpmDhaka, {
      transactionId: 'RETWRONG1',
    });
    expect(corrected.status).toBe(201);
    const twice = await pay('advance_return', id, '2000.00', users.rpmDhaka, {
      transactionId: 'RETWRONG1',
    });
    expect(twice.body.error.code).toBe('payment.transaction_id_exists');
    expect((await pay('advance_return', id, '2000.00')).status).toBe(201);
    expect(await returnsOf(users.rpmDhaka, id)).toMatchObject({
      received: '5000.00',
      outstanding: '0.00',
    });
    // an advance is no record of returned money
    const other = await tubeWell(['1000.00']);
    const sentAdvance = await w.h.db.query<{ id: string }>(
      `SELECT id FROM payments WHERE application_id = $1 AND type = 'advance'`,
      [other.id],
    );
    const refused = await cancel(users.pm, sentAdvance.rows[0]!.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('payment.not_return');
    expect((await cancel(users.pm, randomUUID())).status).toBe(404);
  });

  it('keeps a tube well closed as not installed on the phone of its volunteer until its money is back', async () => {
    const { id, s } = await tubeWell(['8000.00']);
    await stage(s, id, 'work_started');
    expect((await notInstalled(await as(users.rpmDhaka), id)).status).toBe(200);
    const onPhone = async () =>
      (await w.snapshot(s)).construction
        .flatMap((c: { houses: { applicationId: string }[] }) => c.houses)
        .find((h: { applicationId: string }) => h.applicationId === id);
    expect(await onPhone()).toMatchObject({
      status: 'closed',
      mayRecord: false,
      money: { advances: '8000.00', vouchers: '0.00', outstanding: '8000.00', returned: false },
    });
    expect((await pay('advance_return', id, '8000.00')).status).toBe(201);
    expect(await onPhone()).toBeUndefined();
  });

  it('shows in the account of the session, in total and per tube well', async () => {
    const accountOf = async (userId: string) =>
      (await at(await as(userId), 'get', `/projects/${w.project}/account`)).body.data
        .paidAhead as Record<string, string>;
    const before = await accountOf(finance);
    const { id, s } = await completed(['20000.00', '5000.00'], ['12000.00', '3000.50']);
    await advance((await tubeWell([])).id, '700.00');
    expect((await pay('advance_return', id, '4000.00')).status).toBe(201);
    // its volunteer's phone holds the same money, with what is still to give back
    const phone = (await w.snapshot(s)).construction.flatMap(
      (c: { houses: { applicationId: string }[] }) => c.houses,
    );
    expect(phone.find((h: { applicationId: string }) => h.applicationId === id)).toMatchObject({
      status: 'completed',
      money: {
        advances: '25000.00',
        vouchers: '15000.50',
        outstanding: '5999.50',
        returned: false,
      },
    });
    const after = await accountOf(finance);
    const grew = (key: string) => (Number(after[key]) - Number(before[key])).toFixed(2);
    expect({
      advances: grew('advances'),
      vouchersVerified: grew('vouchersVerified'),
      actualExpense: grew('actualExpense'),
      returned: grew('returned'),
      received: grew('received'),
      outstanding: grew('outstanding'),
    }).toEqual({
      advances: '25700.00',
      vouchersVerified: '15000.50',
      actualExpense: '15000.50',
      returned: '9999.50',
      received: '4000.00',
      outstanding: '5999.50',
    });
    const rowsOf = async (userId: string) =>
      at(await as(userId), 'get', `/projects/${w.project}/account/applications?limit=100`);
    const rows = await rowsOf(finance);
    expect(rows.status, JSON.stringify(rows.body)).toBe(200);
    expect(
      rows.body.data.find((r: { applicationId: string }) => r.applicationId === id),
    ).toMatchObject({
      status: 'completed',
      outcome: 'installed',
      advances: '25000.00',
      vouchersVerified: '15000.50',
      actualExpense: '15000.50',
      returned: '9999.50',
      received: '4000.00',
      outstanding: '5999.50',
    });
    // an RPM reads the tube wells of the own region only; a volunteer reads no account
    const elsewhere = await rowsOf(users.rpmRangpur);
    expect(elsewhere.status).toBe(200);
    expect(
      elsewhere.body.data.map((r: { applicationId: string }) => r.applicationId),
    ).not.toContain(id);
    expect((await rowsOf(users.general)).status).toBe(403);
  });
});
