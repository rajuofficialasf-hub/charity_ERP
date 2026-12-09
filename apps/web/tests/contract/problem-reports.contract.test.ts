import { describe, expect, it } from 'vitest';
import {
  problemReportPageSchema,
  problemReportSchema,
  storedFileSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { call, contractBase, signIn } from './support/session';
import { MONITORING, PNG } from './support/world';

// The problem reports as their reporter and their readers meet them: a volunteer sends one with
// its photo and reads their own, the Monitoring Team lists the new ones, takes it up and resolves
// it with a comment the volunteer then reads.
/** A volunteer whose account no case changes; a report changes nothing on it. */
const VOLUNTEER = '01700000103';

describe.skipIf(!contractBase())('the problem reports', () => {
  it('sends a report with its photo, and the central team takes it up and resolves it', async () => {
    const volunteer = await signIn(VOLUNTEER);
    const sent = expectContract(
      await call(volunteer, 'POST', '/problem-reports', {
        description: 'চুক্তিপরীক্ষা: পাঠান চাপলে কিছু হয় না',
        pagePath: '/my-projects',
        appVersion: '1.0.0',
        language: 'bn',
      }),
      201,
      problemReportSchema,
    );
    expect(sent).toMatchObject({ status: 'new', pagePath: '/my-projects', photo: null });
    expectContract(
      await call(volunteer, 'PUT', `/problem-reports/${sent.id}/photo`, PNG, {
        'Content-Type': 'image/png',
      }),
      201,
      storedFileSchema,
    );
    const mine = expectEnvelope(
      await call(volunteer, 'GET', '/me/problem-reports?page=1&limit=25'),
      200,
      problemReportPageSchema,
    );
    expect(mine.data.find((r) => r.id === sent.id)?.photo).not.toBeNull();

    const monitoring = await signIn(MONITORING);
    const fresh = expectEnvelope(
      await call(monitoring, 'GET', '/problem-reports?status=new&page=1&limit=100'),
      200,
      problemReportPageSchema,
    ).data.find((r) => r.id === sent.id);
    expect(fresh).toMatchObject({ mayManage: true, reporter: { kind: 'volunteer' } });
    const started = expectContract(
      await call(
        monitoring,
        'POST',
        `/problem-reports/${sent.id}/status`,
        { status: 'in_progress' },
        { 'If-Match': fresh!.version },
      ),
      200,
      problemReportSchema,
    );
    const resolved = expectContract(
      await call(
        monitoring,
        'POST',
        `/problem-reports/${sent.id}/status`,
        { status: 'resolved', comment: 'ঠিক করা হয়েছে' },
        { 'If-Match': started.version },
      ),
      200,
      problemReportSchema,
    );
    expect(resolved.resolution?.comment).toBe('ঠিক করা হয়েছে');
  });
});
