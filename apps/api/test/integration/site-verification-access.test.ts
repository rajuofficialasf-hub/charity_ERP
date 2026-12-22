import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationWhere } from '../../src/access/scope.js';
import { bearer } from './support/auth-app.js';
import { principalOf } from './support/applications.js';
import { issueWorld, type IssueWorld, TUBE_WELLS } from './support/issues.js';

// Who records the site visit of a tree planting application, and who decides from it: the
// volunteer the office gave the application, on that application alone; a direct decision only
// where the RPM gave it on the project. On a safe water project no volunteer records a visit.
const TREES = {
  workflow: 'open_application_visit',
  code: 'TRP',
  name: { bn: 'বৃক্ষরোপণ', en: 'Tree planting' },
};

/** Which of these applications the person reaches with the permission, by its scope. */
async function reached(w: IssueWorld, userId: string, permission: string, ids: string[]) {
  const access = w.h.container.access;
  const principal = await principalOf(w.h.db, userId);
  const loaded = await access.load(userId);
  if (!loaded.grants.some((g) => g.permission === permission)) return [];
  const scope = await access.scopeFor(principal, loaded, permission, 'application');
  const rows = await w.h.container.prisma.application.findMany({
    where: { AND: [{ id: { in: ids } }, applicationWhere(scope)] },
    select: { id: true },
  });
  return rows.map((r) => r.id).sort();
}

describe('the site visit of a tree planting application', () => {
  let w: IssueWorld;
  beforeAll(async () => {
    w = await issueWorld(TREES);
  });
  afterAll(async () => w.h.close());

  it('is recorded by the volunteer the application was given to, and by no other volunteer', async () => {
    const mine = await w.worker('general');
    const other = await w.worker('general');
    const both = await w.worker('both');
    const own = await w.house({ owner: mine.volunteerId, status: 'under_review' });
    const theirs = await w.house({ owner: other.volunteerId, status: 'submitted' });
    const bothOwn = await w.house({ owner: both.volunteerId, status: 'under_review' });
    const nobody = await w.house({ status: 'submitted' });
    const ids = [own.id, theirs.id, bothOwn.id, nobody.id];
    expect(await reached(w, mine.userId, 'site_verification.record', ids)).toEqual([own.id]);
    expect(await reached(w, other.userId, 'site_verification.record', ids)).toEqual([theirs.id]);
    expect(await reached(w, both.userId, 'site_verification.record', ids)).toEqual([bothOwn.id]);
    // the officials of the area reach them all
    expect(await reached(w, w.world.users.rpmDhaka, 'site_verification.record', ids)).toHaveLength(
      4,
    );
    // once the volunteer stops working on the project, their own is out of reach
    await w.h.db.query(
      'UPDATE project_volunteers SET ended_at = now() WHERE volunteer_id = $1 AND project_id = $2',
      [mine.volunteerId, w.project],
    );
    expect(await reached(w, mine.userId, 'site_verification.record', ids)).toEqual([]);
  });

  it('is decided by a volunteer only where the RPM gave the direct decision on the project', async () => {
    const decider = await w.worker('general');
    const own = await w.house({ owner: decider.volunteerId, status: 'under_review' });
    const ids = [own.id];
    // no default: before the RPM gives it, the volunteer holds no such grant at all
    const before = await w.h.container.access.load(decider.userId);
    expect(before.grants.some((g) => g.permission === 'site_verification.decide')).toBe(false);
    const granted = await w
      .api()
      .post(`/api/v1/projects/${w.project}/grants`)
      .set(bearer(await w.as(w.world.users.rpmDhaka)))
      .send({
        userId: decider.userId,
        permissions: ['site_verification.decide'],
        reason: 'Decides the visits of this session',
      });
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    expect(await reached(w, decider.userId, 'site_verification.decide', ids)).toEqual([own.id]);
    // the decision reaches the volunteer's own applications, not another volunteer's
    const other = await w.worker('general');
    const theirs = await w.house({ owner: other.volunteerId, status: 'under_review' });
    expect(
      await reached(w, decider.userId, 'site_verification.decide', [own.id, theirs.id]),
    ).toEqual([own.id]);
  });
});

describe('the site visit on a safe water project', () => {
  let w: IssueWorld;
  beforeAll(async () => {
    w = await issueWorld(TUBE_WELLS);
  });
  afterAll(async () => w.h.close());

  it('is recorded by no volunteer, not even on their own tube well', async () => {
    const holder = await w.worker('general');
    const tubeWell = await w.house({ owner: holder.volunteerId, status: 'under_review' });
    expect(await reached(w, holder.userId, 'site_verification.record', [tubeWell.id])).toEqual([]);
  });
});
