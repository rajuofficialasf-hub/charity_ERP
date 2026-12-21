import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { dhakaDate } from '../../../src/core/dhaka-day.js';
import { bearer, type Session } from './auth-app.js';
import type { IssueWorld } from './issues.js';

/**
 * What the tests of a tube well's money share: its advances, its stages with their photos, its
 * vouchers and their decisions, its completion and its close as not installed, and reads of the
 * rows they leave. The world is read when a helper runs, so the helpers may be taken at the top
 * of a test file.
 */
export function tubeWellKit(world: () => IssueWorld) {
  const users = () => world().world.users;
  /** One session per person: a new sign-in on the same account would end the earlier one. */
  const sessions = new Map<string, Promise<Session>>();
  const as = (userId: string): Promise<Session> => {
    if (!sessions.has(userId)) sessions.set(userId, world().as(userId));
    return sessions.get(userId)!;
  };
  const today = () => dhakaDate(world().h.clock.now());
  const at = (s: Session, method: 'get' | 'post' | 'put', path: string) =>
    world().api()[method](`/api/v1${path}`).set(bearer(s));

  let sent = 0;
  /** A payment on an application of the project, by the Dhaka RPM unless another person is named. */
  const pay = async (
    type: 'advance' | 'advance_return',
    applicationId: string,
    amount: string,
    by?: string,
    over: Record<string, unknown> = {},
  ) =>
    at(await as(by ?? users().rpmDhaka), 'post', `/projects/${world().project}/payments`)
      .set('Idempotency-Key', randomUUID())
      .send({
        type,
        applicationId,
        paidOn: today(),
        amount,
        methodCode: 'bkash',
        transactionId: `WTS${String((sent += 1)).padStart(4, '0')}`,
        ...over,
      });
  const advance = (applicationId: string, amount = '10000.00') =>
    pay('advance', applicationId, amount);
  /** An approved tube well in the hands of a general volunteer, with its advances sent. */
  const tubeWell = async (advances: string[] = ['10000.00']) => {
    const owner = await world().worker('general');
    const { id } = await world().house({ owner: owner.volunteerId });
    for (const amount of advances) {
      const res = await advance(id, amount);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    return { id, owner, s: await as(owner.userId) };
  };
  /** Marks a stage done; its photo is sent unless told not to. */
  const stage = async (s: Session, id: string, key: string, photo = true) => {
    const res = await at(s, 'put', `/applications/${id}/construction`).send({
      clientUuid: randomUUID(),
      stage: key,
      outcome: 'stage_done',
      on: today(),
      photoCount: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    if (!photo) return;
    const update = res.body.data.updates[0].id as string;
    const stored = await world().uploadPhoto(s, update, 'construction_proof', {
      kind: 'construction_proof',
      entityType: 'activity',
    });
    expect(stored.status, JSON.stringify(stored.body)).toBe(201);
  };
  const finishWork = async (s: Session, id: string) => {
    await stage(s, id, 'work_started');
    await stage(s, id, 'work_completed');
  };
  /** A voucher with its photo, added by this person. */
  const voucher = async (s: Session, id: string, amount: string) => {
    const v = await at(s, 'post', `/projects/${world().project}/vouchers`).send({
      applicationId: id,
      kind: 'purchase',
      amount,
      clientUuid: randomUUID(),
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const p = await world().uploadPhoto(s, v.body.data.id, 'voucher', {
      kind: 'voucher',
      entityType: 'voucher',
    });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    return v.body.data.id as string;
  };
  const evidence = (s: Session, id: string) => at(s, 'get', `/applications/${id}/evidence`);
  const etagOf = async (id: string) =>
    (await at(await as(users().monitoring), 'get', `/applications/${id}`)).headers.etag as string;
  const verify = async (id: string, voucherId: string, by?: string) => {
    const res = await at(
      await as(by ?? users().rpmDhaka),
      'post',
      `/applications/${id}/evidence/${voucherId}/verify`,
    )
      .set('If-Match', await etagOf(id))
      .send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  const complete = async (s: Session, id: string) =>
    at(s, 'post', `/applications/${id}/evidence/complete`)
      .set('If-Match', await etagOf(id))
      .send({});
  const notInstalled = async (s: Session, id: string, reason: string | null = 'মাটির নিচে পাথর') =>
    at(s, 'post', `/applications/${id}/evidence/not-installed`)
      .set('If-Match', await etagOf(id))
      .send(reason === null ? {} : { reason });
  const row = async (id: string) =>
    (
      await world().h.db.query<{ status: string; stage: string | null; outcome: string | null }>(
        'SELECT status, stage, outcome FROM applications WHERE id = $1',
        [id],
      )
    ).rows[0]!;
  const ledger = async (id: string, bucket: string) =>
    (
      await world().h.db.query<{ total: string }>(
        `SELECT coalesce(sum(amount), 0)::text AS total FROM budget_ledger
          WHERE application_id = $1 AND bucket = $2`,
        [id, bucket],
      )
    ).rows[0]!.total;
  /** The audit entries of an action about a record, oldest first. */
  const audits = async (id: string, action: string) =>
    (
      await world().h.db.query<{ new: Record<string, unknown>; reason: string | null }>(
        `SELECT new, reason FROM audit_log
          WHERE entity_id = $1 AND action = $2 ORDER BY created_at`,
        [id, action],
      )
    ).rows;
  /** A tube well with its work done and photographed and its vouchers verified by the RPM. */
  const ready = async (advances: string[], vouchers: string[]) => {
    const t = await tubeWell(advances);
    const ids: string[] = [];
    for (const amount of vouchers) ids.push(await voucher(t.s, t.id, amount));
    await finishWork(t.s, t.id);
    for (const voucherId of ids) await verify(t.id, voucherId);
    return { ...t, vouchers: ids };
  };
  /** A tube well completed by the RPM, with what its advances leave to return. */
  const completed = async (advances: string[], vouchers: string[]) => {
    const t = await ready(advances, vouchers);
    const done = await complete(await as(users().rpmDhaka), t.id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return t;
  };
  return {
    as,
    at,
    today,
    pay,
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
    completed,
  };
}
