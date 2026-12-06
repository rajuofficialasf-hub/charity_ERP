import { randomUUID } from 'node:crypto';
import { isoDateInDhaka } from '@css/shared/format';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  alertPageSchema,
  alertSchema,
  dispatchSchema,
  myProjectSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope, expectStatus } from './support/expect';
import { call, contractBase, signIn } from './support/session';
import {
  activeProject,
  approvedApplication,
  assign,
  consent,
  must,
  PM_HUM,
  RPM_DHAKA,
  unread,
  volunteerIdOf,
} from './support/world';

// The monitoring alerts as their readers meet them: the alerts of a session on its summary, the
// list across the sessions with its filters, and the close by hand with a comment. A volunteer's
// report of damaged goods, on a package the RPM sent and the volunteer received, opens the alert
// these cases read.
/** A volunteer of the Dhaka division whose account no case changes. */
const VOLUNTEER = '01700000103';

describe.skipIf(!contractBase())('the monitoring alerts', () => {
  let projectId: string;

  beforeAll(async () => {
    const project = await activeProject();
    projectId = project.projectId;
    const volunteer = await assign(projectId, VOLUNTEER);
    must(await consent(volunteer, projectId), 200, 'consent', myProjectSchema);
    const applicationId = await approvedApplication(project, volunteer);
    const today = isoDateInDhaka(new Date());
    const rpm = await signIn(RPM_DHAKA);
    const sent = must(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/dispatches`,
        {
          volunteerId: await volunteerIdOf(rpm, VOLUNTEER),
          quantity: 1,
          dispatchedOn: today,
          courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'বাজার রোড, সাভার' },
        },
        { 'Idempotency-Key': randomUUID() },
      ),
      201,
      'dispatch',
      dispatchSchema,
    ).data;
    must(
      await call(
        volunteer,
        'POST',
        `/dispatches/${sent.id}/receive`,
        { receivedQuantity: 1, receivedOn: today, plannedOn: today },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      'receipt',
      dispatchSchema,
    );
    must(
      await call(volunteer, 'PUT', `/applications/${applicationId}/distribution`, {
        clientUuid: randomUUID(),
        outcome: 'damaged',
        reason: 'বৃষ্টিতে ভিজে গেছে',
        on: today,
        photoCount: 1,
      }),
      200,
      'damaged goods',
      unread,
    );
  });

  it('lists the alerts of a session and of every session, and closes one with a comment', async () => {
    const pm = await signIn(PM_HUM);
    const session = expectEnvelope(
      await call(pm, 'GET', `/projects/${projectId}/alerts?status=open&page=1&limit=25`),
      200,
      alertPageSchema,
    );
    expect(session.meta.total).toBe(1);
    const damaged = session.data[0]!;
    expect(damaged).toMatchObject({
      kind: 'damaged_goods',
      status: 'open',
      byHand: true,
      mayClose: true,
    });
    expect(damaged.project.id).toBe(projectId);

    // the list across the sessions, narrowed as the page's filters ask
    const narrowed = `kind=damaged_goods&projectId=${projectId}`;
    const everywhere = expectEnvelope(
      await call(pm, 'GET', `/alerts?${narrowed}&status=open&page=1&limit=25`),
      200,
      alertPageSchema,
    );
    expect(everywhere.data.map((a) => a.id)).toEqual([damaged.id]);

    // the RPM of the area reads the alert and may not close it
    const rpm = await signIn(RPM_DHAKA);
    const forRpm = expectEnvelope(
      await call(rpm, 'GET', `/alerts?${narrowed}&status=open&page=1&limit=25`),
      200,
      alertPageSchema,
    );
    expect(forRpm.data.map((a) => [a.id, a.mayClose])).toEqual([[damaged.id, false]]);
    expectStatus(
      await call(
        rpm,
        'POST',
        `/alerts/${damaged.id}/close`,
        { comment: 'দেখা হয়েছে' },
        { 'If-Match': damaged.version },
      ),
      403,
    );
    // a volunteer reads no alerts, of the own session either
    const volunteer = await signIn(VOLUNTEER);
    expectStatus(await call(volunteer, 'GET', `/projects/${projectId}/alerts?status=open`), 403);
    expectStatus(await call(volunteer, 'GET', '/alerts?status=open'), 403);

    const closed = expectContract(
      await call(
        pm,
        'POST',
        `/alerts/${damaged.id}/close`,
        { comment: 'নতুন মাল পাঠানো হয়েছে' },
        { 'If-Match': damaged.version },
      ),
      200,
      alertSchema,
    );
    expect(closed).toMatchObject({
      status: 'resolved',
      resolutionNote: 'নতুন মাল পাঠানো হয়েছে',
      mayClose: false,
    });
    expect(closed.resolvedBy?.id).toBe(pm.me.id);

    const resolved = expectEnvelope(
      await call(pm, 'GET', `/alerts?${narrowed}&status=resolved&page=1&limit=25`),
      200,
      alertPageSchema,
    );
    expect(resolved.data.map((a) => a.id)).toEqual([damaged.id]);
    expect(
      expectEnvelope(
        await call(pm, 'GET', `/projects/${projectId}/alerts?status=open&page=1&limit=25`),
        200,
        alertPageSchema,
      ).data,
    ).toEqual([]);
  });
});
