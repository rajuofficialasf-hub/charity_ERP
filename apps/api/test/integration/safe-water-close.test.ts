import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld, TUBE_WELLS } from './support/issues.js';
import { notificationsOf } from './support/notifications.js';
import { tubeWellKit } from './support/tube-wells.js';

// The close of a safe water session: not while a tube well in work holds an advance, and with
// returned money still out only with the Program Manager's written reason, which raises an alert
// that ends when the last of the money is recorded and opens again when such a record is
// cancelled. The steps follow each other on one session.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld(TUBE_WELLS);
  users = w.world.users;
});
afterAll(async () => w.h.close());

const { as, at, pay, tubeWell, stage, notInstalled, row, completed } = tubeWellKit(() => w);

const projectEtag = async (s: Session) =>
  (await at(s, 'get', `/projects/${w.project}`)).headers.etag as string;
const move = async (
  step: 'start-closing' | 'close' | 'reopen',
  body: Record<string, unknown> = {},
) => {
  const pm = await as(users.pm);
  return at(pm, 'post', `/projects/${w.project}/${step}`)
    .set('If-Match', await projectEtag(pm))
    .send({ reason: 'মৌসুমের কাজ শেষ', ...body });
};
const alerts = async () =>
  (
    await w.h.db.query<{ id: string; status: string; details: Record<string, unknown> }>(
      `SELECT id, status, details FROM alerts
        WHERE kind = 'return_outstanding' AND project_id = $1 ORDER BY raised_at, id`,
      [w.project],
    )
  ).rows;
const projectAudits = async (action: string) =>
  (
    await w.h.db.query<{ new: Record<string, unknown>; reason: string | null }>(
      `SELECT new, reason FROM audit_log
        WHERE entity_id = $1 AND action = $2 ORDER BY created_at`,
      [w.project, action],
    )
  ).rows;

describe('the close of a safe water session', () => {
  let settled: string;
  let stopped: string;
  let untouched: string;
  let firstReturn: string;

  it('is refused while a tube well in work holds an advance', async () => {
    settled = (await completed(['20000.00'], ['15000.00'])).id;
    const working = await tubeWell(['10000.00']);
    stopped = working.id;
    await stage(working.s, stopped, 'work_started');
    // a tube well nobody sent money for closes with the session
    untouched = (await tubeWell([])).id;
    expect((await move('start-closing')).status).toBe(200);
    const refused = await move('close');
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('workflow.guard.template_project_close_guards');
    expect(refused.body.error.details).toEqual([
      expect.objectContaining({
        path: 'advances.settled',
        code: 'workflow.guard.advances_settled',
      }),
    ]);
    // the work that stopped is settled on the running session
    expect((await move('reopen')).status).toBe(200);
    expect((await notInstalled(await as(users.rpmDhaka), stopped)).status).toBe(200);
    expect((await move('start-closing')).status).toBe(200);
  });

  it('with returned money still out passes only with the written reason, which raises the alert', async () => {
    const refused = await move('close');
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({
      code: 'payment.returns_outstanding',
      params: { amount: '15000.00' },
    });
    expect(await alerts()).toEqual([]);
    const closed = await move('close', {
      returnOutstandingReason: 'স্বেচ্ছাসেবক সামনের মাসে ফেরত দেবেন',
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(await alerts()).toMatchObject([
      { status: 'open', details: { amount: '15000.00', count: 2 } },
    ]);
    expect(await projectAudits('payment.returns_outstanding_accepted')).toMatchObject([
      {
        reason: 'স্বেচ্ছাসেবক সামনের মাসে ফেরত দেবেন',
        new: { amount: '15000.00', applications: 2 },
      },
    ]);
    expect(
      (await notificationsOf(w.h.db, 'return_outstanding', users.monitoring)).length,
    ).toBeGreaterThan(0);
    // every tube well closes with the session, the settled ones keeping how they ended
    expect(await row(settled)).toMatchObject({ status: 'closed', outcome: 'installed' });
    expect(await row(stopped)).toMatchObject({ status: 'closed', outcome: 'not_installed' });
    expect((await row(untouched)).status).toBe('closed');
    // the list counts the installed one as completed, the other two as not installed
    const summary = await at(await as(users.pm), 'get', `/projects/${w.project}/houses/summary`);
    expect(summary.status, JSON.stringify(summary.body)).toBe(200);
    expect(summary.body.data).toMatchObject({ total: 3, completed: 1, notBuilt: 2 });
  });

  it('still takes the money that comes back, and the last of it ends the alert', async () => {
    const first = await pay('advance_return', settled, '5000.00');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    firstReturn = first.body.data.id as string;
    expect(await alerts()).toMatchObject([
      { status: 'open', details: { amount: '10000.00', count: 1 } },
    ]);
    // nothing else is paid on a closed session
    expect((await pay('advance', untouched, '100.00')).status).toBe(409);
    expect((await pay('advance_return', stopped, '10000.00')).status).toBe(201);
    expect(await alerts()).toMatchObject([{ status: 'resolved' }]);
  });

  it('opens the alert again when a record of that money is cancelled, and no person closes it', async () => {
    const cancelled = await at(await as(users.pm), 'post', `/payments/${firstReturn}/cancel`).send({
      reason: 'টাকা আসলে জমা পড়েনি',
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    const [, open] = await alerts();
    expect(open).toMatchObject({ status: 'open', details: { amount: '5000.00', count: 1 } });
    const listed = await at(
      await as(users.monitoring),
      'get',
      `/alerts?kind=return_outstanding&projectId=${w.project}`,
    );
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    expect(listed.body.data).toMatchObject([{ id: open!.id, byHand: false, mayClose: false }]);
    expect((await pay('advance_return', settled, '5000.00')).status).toBe(201);
    expect((await alerts()).map((a) => a.status)).toEqual(['resolved', 'resolved']);
  });
});
