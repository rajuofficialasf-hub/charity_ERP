import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applicationEvidenceSchema,
  myProjectSchema,
  paidAheadPageSchema,
  paymentSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { approvedVolunteer } from './support/people';
import { type Caller, call, contractBase, signIn } from './support/session';
import {
  type ActiveProject,
  activeProject,
  approvedApplication,
  assign,
  consent,
  day,
  must,
  PM_HUM,
  RPM_DHAKA,
  unread,
} from './support/world';

// The money of a tube well on the office's screens: its advance, its close as not installed, the
// returned money recorded and a wrong record of it cancelled, and the session's money paid ahead
// per application. One tube well of this run, approved here.
describe.skipIf(!contractBase())('the money of a tube well', () => {
  let project: ActiveProject;
  let rpm: Caller;
  let pm: Caller;
  let id: string;

  const pay = (type: 'advance' | 'advance_return', amount: string) =>
    call(
      rpm,
      'POST',
      `/projects/${project.projectId}/payments`,
      {
        type,
        applicationId: id,
        paidOn: day(0),
        amount,
        methodCode: 'bkash',
        transactionId: `SWC${randomUUID().slice(0, 8)}`,
      },
      { 'Idempotency-Key': randomUUID() },
    );

  beforeAll(async () => {
    project = await activeProject({ workflow: 'advance_voucher' });
    rpm = await signIn(RPM_DHAKA);
    pm = await signIn(PM_HUM);
    const holder = await assign(project.projectId, (await approvedVolunteer()).mobile);
    must(await consent(holder, project.projectId), 200, 'consent', myProjectSchema);
    id = await approvedApplication(project, holder);
  });

  it('closes a stopped tube well as not installed, and records and cancels its returned money', async () => {
    expect(expectContract(await pay('advance', '5000.00'), 201, paymentSchema).type).toBe(
      'advance',
    );
    const etag =
      must(await call(rpm, 'GET', `/applications/${id}`), 200, 'application', unread).meta.etag ??
      '';
    const closed = expectContract(
      await call(
        rpm,
        'POST',
        `/applications/${id}/evidence/not-installed`,
        { reason: 'মাটির নিচে পাথর' },
        { 'If-Match': etag },
      ),
      200,
      applicationEvidenceSchema,
    );
    expect(closed.settlement?.returned).toBe('5000.00');
    const back = expectContract(await pay('advance_return', '2000.00'), 201, paymentSchema);
    const cancelled = expectContract(
      await call(pm, 'POST', `/payments/${back.id}/cancel`, { reason: 'ভুল অঙ্ক লেখা হয়েছিল' }),
      200,
      paymentSchema,
    );
    expect(cancelled).toMatchObject({
      id: back.id,
      cancelled: { reason: 'ভুল অঙ্ক লেখা হয়েছিল' },
    });
  });

  it('reads the money paid ahead per application of the session', async () => {
    const page = expectEnvelope(
      await call(pm, 'GET', `/projects/${project.projectId}/account/applications?limit=50`),
      200,
      paidAheadPageSchema,
    );
    expect(page.data.find((r) => r.applicationId === id)).toMatchObject({
      advances: '5000.00',
      outstanding: '5000.00',
    });
  });
});
