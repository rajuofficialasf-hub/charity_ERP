import { randomUUID } from 'node:crypto';
import { isoDateInDhaka } from '@css/shared/format';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  dispatchPageSchema,
  dispatchSchema,
  myProjectSchema,
  officeApplicationPageSchema,
  projectStockSchema,
  volunteerStockSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { type Caller, call, contractBase, signIn } from './support/session';
import {
  activeProject,
  approvedApplication,
  assign,
  consent,
  must,
  RPM_DHAKA,
  unread,
  volunteerIdOf,
} from './support/world';

// The distribution's screens: the RPM sends packages to a volunteer of the region, who confirms
// them and writes what is left; the RPM reads the project's account and dispatches, verifies the
// figure, and records an application's day for the volunteer.
/** A volunteer no other contract case signs in with. */
const VOLUNTEER = '01700000111';

describe.skipIf(!contractBase())('the distribution’s screens', () => {
  let rpm: Caller;
  let volunteer: Caller;
  let projectId: string;
  let volunteerId: string;
  let applicationId: string;

  beforeAll(async () => {
    const project = await activeProject();
    projectId = project.projectId;
    volunteer = await assign(projectId, VOLUNTEER);
    must(await consent(volunteer, projectId), 200, 'consent', myProjectSchema);
    applicationId = await approvedApplication(project, volunteer);
    rpm = await signIn(RPM_DHAKA);
    volunteerId = await volunteerIdOf(rpm, VOLUNTEER);
  });

  it('sends, receives, counts and verifies packages, and records a row for the volunteer', async () => {
    const today = isoDateInDhaka(new Date());
    const sent = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/dispatches`,
        {
          volunteerId,
          quantity: 3,
          dispatchedOn: today,
          courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'বাজার রোড, সাভার' },
        },
        { 'Idempotency-Key': randomUUID() },
      ),
      201,
      dispatchSchema,
    );
    expect(sent.receipt).toBeNull();
    const page = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/dispatches?limit=50`),
      200,
      dispatchPageSchema,
    );
    expect(page.data.map((d) => d.id)).toContain(sent.id);

    const own = expectContract(
      await call(volunteer, 'GET', `/me/projects/${projectId}/dispatches`),
      200,
      z.array(dispatchSchema),
    );
    expect(own.map((d) => d.id)).toEqual([sent.id]);
    const received = expectContract(
      await call(
        volunteer,
        'POST',
        `/dispatches/${sent.id}/receive`,
        { receivedQuantity: 3, receivedOn: today, plannedOn: today },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      dispatchSchema,
    );
    expect(received.receipt?.receivedQuantity).toBe(3);
    const account = expectContract(
      await call(volunteer, 'GET', `/me/projects/${projectId}/stock`),
      200,
      volunteerStockSchema,
    );
    expect(account).toMatchObject({ sent: 3, received: 3, remainder: null });
    const reported = expectContract(
      await call(volunteer, 'PUT', `/me/projects/${projectId}/remaining`, {
        quantity: 2,
        note: 'অফিসে ফেরত দিয়েছি',
      }),
      200,
      volunteerStockSchema,
    );
    expect(reported.remainder?.quantity).toBe(2);

    const stock = expectContract(
      await call(rpm, 'GET', `/projects/${projectId}/stock`),
      200,
      projectStockSchema,
    );
    const row = stock.volunteers.find((v) => v.volunteerId === volunteerId)!;
    expect(row.remainder?.verifiedAt).toBeNull();
    const verified = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/stock/${volunteerId}/verify`,
        {},
        {
          'If-Match': row.remainder!.version,
        },
      ),
      200,
      volunteerStockSchema,
    );
    expect(verified.remainder?.verifiedAt).not.toBeNull();

    const waiting = expectEnvelope(
      await call(
        rpm,
        'GET',
        `/projects/${projectId}/applications?status=implementation&ownerVolunteerId=${volunteerId}&limit=100`,
      ),
      200,
      officeApplicationPageSchema,
    );
    expect(waiting.data.map((a) => a.id)).toEqual([applicationId]);
    must(
      await call(rpm, 'PUT', `/applications/${applicationId}/distribution`, {
        clientUuid: randomUUID(),
        outcome: 'distributed',
        on: today,
        photoCount: 0,
      }),
      200,
      'row',
      unread,
    );
  });
});
