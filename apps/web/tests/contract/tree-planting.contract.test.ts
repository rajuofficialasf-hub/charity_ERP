import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  bulkReviewSchema,
  distributionDayPageSchema,
  officeApplicationPageSchema,
  officeApplicationRecordSchema,
  projectSeriesCardSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { type Caller, call, contractBase, signIn } from './support/session';
import { must, PM_HUM, RPM_DHAKA, unread } from './support/world';

// The office's tree planting screens on the demo session "বৃক্ষরোপণ 2026": the day list of the
// saplings given, an application given to a volunteer (here one already given, so its row is
// refused and nothing changes), and another visit asked of a garden still waiting for its visit
// (docs/testing/DEMO_ACCOUNTS.md).
describe.skipIf(!contractBase())('the tree planting screens', () => {
  let rpm: Caller;
  let projectId: string;
  let garden: { id: string };

  beforeAll(async () => {
    const pm = await signIn(PM_HUM);
    const series = expectContract(
      await call(pm, 'GET', '/project-series'),
      200,
      z.array(projectSeriesCardSchema),
    ).find((s) => s.name.bn === 'বৃক্ষরোপণ');
    expect(series?.current?.id, 'the tree planting session of the demo seed').toBeDefined();
    projectId = series!.current!.id;
    rpm = await signIn(RPM_DHAKA);
    const waiting = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/applications?status=submitted&limit=25`),
      200,
      officeApplicationPageSchema,
    ).data;
    const found = waiting.find((a) => a.appNo?.endsWith('-00002'));
    expect(found, 'the demo garden waiting for its visit').toBeDefined();
    garden = found!;
  });

  it('reads the days on which saplings were given, inside a span of days', async () => {
    const page = expectEnvelope(
      await call(
        rpm,
        'GET',
        `/projects/${projectId}/distribution-days?page=1&limit=20&from=2020-01-01&to=2099-12-31`,
      ),
      200,
      distributionDayPageSchema,
    );
    expect(page.data.some((d) => d.units === 20)).toBe(true);
  });

  it('refuses to give again an application that already has its volunteer', async () => {
    const [holder] = must(
      await call(rpm, 'GET', `/projects/${projectId}/volunteers?limit=100`),
      200,
      'volunteers',
      z.array(z.object({ userId: z.uuid() })),
    ).data;
    const etag =
      must(await call(rpm, 'GET', `/applications/${garden.id}`), 200, 'application', unread).meta
        .etag ?? '';
    const given = expectContract(
      await call(
        rpm,
        'PUT',
        `/projects/${projectId}/application-volunteers`,
        {
          volunteerUserId: holder!.userId,
          applications: [{ clientUuid: randomUUID(), applicationId: garden.id, ifMatch: etag }],
        },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      bulkReviewSchema,
    );
    expect(given.results).toHaveLength(1);
    expect(given.results[0]!.result).toBe('failed');
  });

  it('asks another visit of an application waiting for its visit', async () => {
    const etag =
      must(await call(rpm, 'GET', `/applications/${garden.id}`), 200, 'application', unread).meta
        .etag ?? '';
    const record = expectEnvelope(
      await call(
        rpm,
        'POST',
        `/applications/${garden.id}/revisit-request`,
        { comment: 'বাগানের জায়গাটা আবার দেখে আসুন।' },
        { 'If-Match': etag },
      ),
      200,
      officeApplicationRecordSchema,
    );
    expect(record.data.id).toBe(garden.id);
  });
});
