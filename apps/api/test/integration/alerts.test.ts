import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { accessWorld } from './support/access-fixtures.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
} from './support/auth-app.js';
import * as f from './support/fixtures.js';

// The monitoring alerts as their readers meet them: the list of one session and the list across
// the sessions, each inside what the reader reaches (an area's alert for the readers of that area,
// a session-wide one for every reader of the session, the budget's only with the budget), the
// close by hand with its comment, and the count of the My Work home.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
/** The PM of the other program, who reaches nothing of the first. */
let otherPm: string;
/** A Finance Team member given the alerts of the first session, and no beneficiary. */
let finance: string;
let general: string;
let people: { known: string; elsewhere: string; retired: string; kept: string };
const accounts = new Map<string, Account>();
const ids: Record<string, string> = {};
const api = () => request(h.server());
const as = async (userId: string) => bearer(await login(h, accounts.get(userId)!));

interface AlertRow {
  id: string;
  kind: string;
  status: string;
  version: string;
  byHand: boolean;
  mayClose: boolean;
  project: { id: string };
  area: { id: string } | null;
  volunteer: { id: string; name: string } | null;
  figures: Record<string, number>;
  people: { beneficiaryId: string; name: string; benNo: string }[] | null;
  resolvedAt: string | null;
  resolvedBy: { id: string; name: string } | null;
  resolutionNote: string | null;
}

let minute = 0;
/** An alert as the scan or an event wrote it; each a minute after the one before. */
async function alert(
  name: string,
  kind: string,
  subject: { type: string; id: string },
  over: Record<string, unknown> = {},
): Promise<string> {
  minute += 1;
  const id = (await f.insert(h.db, 'alerts', {
    id: randomUUID(),
    kind,
    severity: 'warning',
    project_id: world.a1.id,
    subject_type: subject.type,
    subject_id: subject.id,
    location_id: subject.type === 'area' ? subject.id : null,
    details: '{}',
    raised_at: new Date(Date.UTC(2026, 10, 20, 4, minute)),
    ...over,
  })) as string;
  ids[name] = id;
  return id;
}

const listOf = async (userId: string, path: string) =>
  api()
    .get(`/api/v1${path}`)
    .set(await as(userId));
const rowsOf = (res: { body: { data: AlertRow[] } }) => res.body.data;
const named = (rows: AlertRow[]) =>
  rows.map((r) => Object.keys(ids).find((name) => ids[name] === r.id) ?? r.id);
const session = (userId: string, query = '') =>
  listOf(userId, `/projects/${world.a1.id}/alerts${query}`);
const one = async (userId: string, name: string) =>
  rowsOf(await listOf(userId, '/alerts?limit=100')).find((r) => r.id === ids[name])!;
const close = async (userId: string, name: string, body: unknown, version?: string) => {
  const call = api()
    .post(`/api/v1/alerts/${ids[name]}/close`)
    .set(await as(userId));
  return (version === undefined ? call : call.set('If-Match', version)).send(body as object);
};
const attention = async (userId: string) => {
  const res = await listOf(userId, '/me/attention');
  expect(res.status).toBe(200);
  return (res.body.data as { kind: string; count: number; href: string }[]).find(
    (i) => i.kind === 'alerts_open',
  );
};
const override = (userId: string, permission: string, effect: 'grant' | 'revoke') => {
  const id = randomUUID();
  return h.db
    .query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
       VALUES ($1, $2, $3, $4, 'PROJECT', $5, 'Test override', $6)`,
      [id, userId, permission, effect, world.a1.id, world.users.admin],
    )
    .then(() => id);
};

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(
    h.db,
    { staff: make('staff'), volunteerUser: make('volunteer') },
    { atWork: true },
  );
  otherPm = await make('staff')('program_manager');
  await h.db.query('UPDATE programs SET pm_user_id = $1 WHERE id = $2', [
    otherPm,
    world.b1.program,
  ]);
  finance = await make('staff')('finance_team');
  await override(finance, 'monitoring.view', 'grant');
  general = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  const rangpur = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.rangpurVolunteer,
    ])
  ).rows[0]!.id;

  // the people of the attempts: one with an application on the session, one known only to the
  // other program, and one whose profile was merged into another since
  const person = async (project: typeof world.a1, over: Record<string, unknown> = {}) => {
    const id = (await f.beneficiary(h.db, world.dhaka, over)) as string;
    await f.application(
      h.db,
      { project, loc: world.dhaka },
      { beneficiary_id: id, status: 'submitted' },
    );
    return id;
  };
  const known = await person(world.a1, { name: 'রহিমা খাতুন' });
  const elsewhere = await person(world.b1, { name: 'অন্য প্রোগ্রামের মানুষ' });
  const kept = await person(world.a1, { name: 'করিম উদ্দিন' });
  const retired = (await f.beneficiary(h.db, world.dhaka, {
    name: 'করিম উদ্দীন',
    merged_into_id: kept,
  })) as string;
  people = { known, elsewhere, retired, kept };

  const a1 = { type: 'project', id: world.a1.id };
  await alert(
    'reviewDhaka',
    'review_waiting',
    { type: 'area', id: world.dhaka.division },
    {
      details: JSON.stringify({ count: 4, days: 7 }),
    },
  );
  await alert(
    'reviewRangpur',
    'review_waiting',
    { type: 'area', id: world.rangpur.division },
    {
      details: JSON.stringify({ count: 2, days: 7 }),
    },
  );
  await alert('shortageDistrict', 'stock_shortage', { type: 'area', id: world.dhaka.district });
  await alert('unbalanced', 'stock_unbalanced', a1, { details: JSON.stringify({ count: 1 }) });
  await alert('budget', 'budget_use', a1, { details: JSON.stringify({ percent: 93 }) });
  await alert(
    'attempts',
    'identity_attempts',
    { type: 'volunteer', id: general },
    {
      location_id: world.dhaka.division,
      details: JSON.stringify({ count: 3, beneficiaryIds: [known, elsewhere, retired] }),
    },
  );
  await alert(
    'photosRangpur',
    'photos_missing',
    { type: 'volunteer', id: rangpur },
    {
      location_id: world.rangpur.division,
      details: JSON.stringify({ count: 2 }),
    },
  );
  await alert(
    'damagedClosed',
    'damaged_goods',
    { type: 'area', id: world.dhaka.division },
    {
      status: 'resolved',
      resolved_at: new Date(Date.UTC(2026, 10, 21, 4)),
      resolved_by: world.users.monitoring,
      resolution_note: 'Replaced from the office stock',
    },
  );
  await alert(
    'otherProgram',
    'stock_shortage',
    { type: 'area', id: world.dhaka.division },
    {
      project_id: world.b1.id,
    },
  );
});

const OPEN_OF_SESSION = [
  'photosRangpur',
  'attempts',
  'budget',
  'unbalanced',
  'shortageDistrict',
  'reviewRangpur',
  'reviewDhaka',
];

describe('the alerts of a session', () => {
  it('lists every open alert for the PM, the newest first, with what each found', async () => {
    const res = await session(world.users.pm);
    expect(res.status).toBe(200);
    expect(named(rowsOf(res))).toEqual(OPEN_OF_SESSION);
    expect(res.body.meta).toMatchObject({ total: 7 });
    const review = rowsOf(res).find((r) => r.id === ids.reviewDhaka)!;
    expect(review).toMatchObject({
      kind: 'review_waiting',
      status: 'open',
      byHand: false,
      mayClose: false,
      project: { id: world.a1.id },
      area: { id: world.dhaka.division },
      volunteer: null,
      figures: { count: 4, days: 7 },
      people: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    });
    const photos = rowsOf(res).find((r) => r.id === ids.photosRangpur)!;
    expect(photos.volunteer).toMatchObject({ id: expect.any(String), name: expect.any(String) });
    expect(photos.area).toMatchObject({ id: world.rangpur.division });
    // a kind a person closes, for a holder of the close: the PM of the session's program
    expect(rowsOf(res).find((r) => r.id === ids.unbalanced)).toMatchObject({
      byHand: true,
      mayClose: true,
      area: null,
      figures: { count: 1 },
    });
  });

  it('lists the closed ones on their own, with who closed each and the comment', async () => {
    const res = await session(world.users.pm, '?status=resolved');
    expect(named(rowsOf(res))).toEqual(['damagedClosed']);
    expect(rowsOf(res)[0]).toMatchObject({
      status: 'resolved',
      mayClose: false,
      resolvedAt: '2026-11-21T04:00:00.000Z',
      resolvedBy: { id: world.users.monitoring },
      resolutionNote: 'Replaced from the office stock',
    });
  });

  it('narrows to a kind, by page', async () => {
    expect(named(rowsOf(await session(world.users.pm, '?kind=review_waiting')))).toEqual([
      'reviewRangpur',
      'reviewDhaka',
    ]);
    const second = await session(world.users.pm, '?limit=3&page=2');
    expect(named(rowsOf(second))).toEqual(OPEN_OF_SESSION.slice(3, 6));
    expect(second.body.meta).toMatchObject({ total: 7, limit: 3 });
    expect((await session(world.users.pm, '?kind=no_such_kind')).status).toBe(422);
    expect((await session(world.users.pm, '?limit=101')).status).toBe(422);
  });

  it('gives the Dhaka RPM the alerts of Dhaka and inside it and the session-wide ones, never Rangpur’s', async () => {
    const rows = rowsOf(await session(world.users.rpmDhaka));
    expect(named(rows)).toEqual([
      'attempts',
      'budget',
      'unbalanced',
      'shortageDistrict',
      'reviewDhaka',
    ]);
    // an RPM reads and does not close
    expect(rows.every((r) => !r.mayClose)).toBe(true);
    expect(named(rowsOf(await session(world.users.rpmRangpur)))).toEqual([
      'photosRangpur',
      'budget',
      'unbalanced',
      'reviewRangpur',
    ]);
  });

  it('gives the global roles every alert of the session', async () => {
    for (const who of [world.users.monitoring, world.users.head, world.users.admin])
      expect(named(rowsOf(await session(who)))).toEqual(OPEN_OF_SESSION);
  });

  it('refuses a Project Executive and a volunteer, and hides the session from another program’s PM', async () => {
    expect((await session(world.users.executive)).status).toBe(403);
    expect((await session(world.users.general)).status).toBe(403);
    expect((await session(otherPm)).status).toBe(404);
  });
});

describe('the alert about the budget', () => {
  it('is neither listed nor counted for a reader whose sight of the session’s budget was taken away', async () => {
    const before = (await attention(world.users.rpmDhaka))!.count;
    const revoke = await override(world.users.rpmDhaka, 'budget.view', 'revoke');
    try {
      expect(named(rowsOf(await session(world.users.rpmDhaka)))).not.toContain('budget');
      expect(named(rowsOf(await listOf(world.users.rpmDhaka, '/alerts?kind=budget_use')))).toEqual(
        [],
      );
      expect((await attention(world.users.rpmDhaka))!.count).toBe(before - 1);
    } finally {
      await h.db.query('DELETE FROM user_permissions WHERE id = $1', [revoke]);
    }
  });

  it('is not shown to a reader of the alerts who never held the budget of the session', async () => {
    const revoke = await override(finance, 'budget.view', 'revoke');
    try {
      expect(named(rowsOf(await session(finance)))).toEqual(
        OPEN_OF_SESSION.filter((name) => name !== 'budget'),
      );
    } finally {
      await h.db.query('DELETE FROM user_permissions WHERE id = $1', [revoke]);
    }
  });
});

describe('the alerts across the sessions', () => {
  it('lists the alerts of every session the reader reaches, each with its session', async () => {
    const mine = rowsOf(await listOf(world.users.pm, '/alerts?limit=100'));
    expect(named(mine)).toEqual(OPEN_OF_SESSION);
    const all = rowsOf(await listOf(world.users.monitoring, '/alerts?limit=100'));
    expect(named(all)).toEqual(['otherProgram', ...OPEN_OF_SESSION]);
    expect(all[0]!.project).toMatchObject({
      id: world.b1.id,
      code: expect.any(String),
      name: { bn: expect.any(String), en: expect.any(String) },
    });
  });

  it('narrows to a session and a kind', async () => {
    const res = await listOf(
      world.users.monitoring,
      `/alerts?projectId=${world.a1.id}&kind=stock_shortage`,
    );
    expect(named(rowsOf(res))).toEqual(['shortageDistrict']);
    expect(named(rowsOf(await listOf(world.users.monitoring, '/alerts?status=resolved')))).toEqual([
      'damagedClosed',
    ]);
  });

  it('answers the PM of another program none of this program’s alerts, by name of the session either', async () => {
    expect(named(rowsOf(await listOf(otherPm, '/alerts')))).toEqual(['otherProgram']);
    const res = await listOf(otherPm, `/alerts?projectId=${world.a1.id}`);
    expect(res.status).toBe(200);
    expect(rowsOf(res)).toEqual([]);
    expect(res.body.meta).toMatchObject({ total: 0 });
  });

  it('refuses a Project Executive and a volunteer', async () => {
    expect((await listOf(world.users.executive, '/alerts')).status).toBe(403);
    expect((await listOf(world.users.general, '/alerts')).status).toBe(403);
  });
});

describe('the people of an alert about repeated attempts', () => {
  it('are named for a reader who may open their profiles, a merged one through the kept profile', async () => {
    const mine = await one(world.users.pm, 'attempts');
    expect(mine.figures).toEqual({ count: 3 });
    expect(mine.volunteer).toMatchObject({ id: general });
    // the person known only to another program stays a number in the count
    expect(mine.people!.map((p) => p.beneficiaryId).sort()).toEqual(
      [people.known, people.kept].sort(),
    );
    expect(mine.people!.find((p) => p.beneficiaryId === people.kept)).toMatchObject({
      name: 'করিম উদ্দিন',
      benNo: expect.stringMatching(/^BEN-/),
    });
    const whole = await one(world.users.monitoring, 'attempts');
    expect(whole.people!.map((p) => p.beneficiaryId).sort()).toEqual(
      [people.known, people.elsewhere, people.kept].sort(),
    );
    expect(JSON.stringify(whole)).not.toContain(people.retired);
  });

  it('are a count alone for a reader of the alerts who opens no profile', async () => {
    const mine = rowsOf(await session(finance)).find((r) => r.id === ids.attempts)!;
    expect(mine.figures).toEqual({ count: 3 });
    expect(mine.people).toEqual([]);
    expect(JSON.stringify(mine)).not.toContain('রহিমা');
  });
});

describe('the count of the My Work home', () => {
  it('is the number of open alerts inside the reader’s reach, and opens their list', async () => {
    expect(await attention(world.users.pm)).toEqual({
      kind: 'alerts_open',
      count: 7,
      href: '/admin/alerts',
    });
    expect((await attention(world.users.monitoring))!.count).toBe(8);
    expect((await attention(world.users.rpmDhaka))!.count).toBe(5);
    expect((await attention(otherPm))!.count).toBe(1);
  });

  it('is absent for a person with no open alert and for one who reads none', async () => {
    await h.db.query(`UPDATE alerts SET status = 'resolved', resolved_at = now() WHERE id = $1`, [
      ids.otherProgram,
    ]);
    expect(await attention(otherPm)).toBeUndefined();
    expect(await attention(world.users.executive)).toBeUndefined();
    expect(await attention(world.users.general)).toBeUndefined();
  });
});

describe('the close by hand', () => {
  const comment = { comment: 'Counted again with the volunteer; the figure was a typing mistake' };

  it('needs the close permission: an RPM is refused, another program’s PM finds no alert', async () => {
    const { version } = await one(world.users.rpmDhaka, 'unbalanced');
    expect((await close(world.users.rpmDhaka, 'unbalanced', comment, version)).status).toBe(403);
    expect((await close(world.users.general, 'unbalanced', comment, version)).status).toBe(403);
    expect((await close(otherPm, 'unbalanced', comment, version)).status).toBe(404);
  });

  it('needs a comment, of a length the reason fields allow', async () => {
    const { version } = await one(world.users.monitoring, 'unbalanced');
    expect((await close(world.users.monitoring, 'unbalanced', {}, version)).status).toBe(422);
    expect(
      (await close(world.users.monitoring, 'unbalanced', { comment: '   ' }, version)).status,
    ).toBe(422);
    expect(
      (await close(world.users.monitoring, 'unbalanced', { comment: 'x'.repeat(501) }, version))
        .status,
    ).toBe(422);
  });

  it('needs the version the closer read', async () => {
    expect((await close(world.users.monitoring, 'unbalanced', comment)).status).toBe(412);
    expect((await close(world.users.monitoring, 'unbalanced', comment, '"stale"')).status).toBe(
      412,
    );
    expect((await one(world.users.monitoring, 'unbalanced')).status).toBe('open');
  });

  it('leaves a kind the system closes to the system', async () => {
    const { version } = await one(world.users.monitoring, 'reviewDhaka');
    const res = await close(world.users.monitoring, 'reviewDhaka', comment, version);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('alert.closes_itself');
  });

  it('closes an alert about something that happened, with the closer, the time and the comment, and is audited', async () => {
    const { version } = await one(world.users.monitoring, 'unbalanced');
    const res = await close(world.users.monitoring, 'unbalanced', comment, version);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: ids.unbalanced,
      status: 'resolved',
      mayClose: false,
      resolvedBy: { id: world.users.monitoring },
      resolutionNote: comment.comment,
    });
    expect(res.body.data.resolvedAt).toEqual(expect.any(String));
    expect(named(rowsOf(await session(world.users.pm)))).not.toContain('unbalanced');
    const audit = await h.db.query(
      `SELECT actor_user_id, reason, old, new FROM audit_log
        WHERE action = 'alert.closed' AND entity_type = 'alert' AND entity_id = $1`,
      [ids.unbalanced],
    );
    expect(audit.rows).toEqual([
      {
        actor_user_id: world.users.monitoring,
        reason: comment.comment,
        old: { status: 'open' },
        new: { status: 'resolved', kind: 'stock_unbalanced', projectId: world.a1.id },
      },
    ]);
  });

  it('answers a second close that the alert is closed already', async () => {
    const [row] = rowsOf(
      await listOf(world.users.monitoring, '/alerts?status=resolved&kind=stock_unbalanced'),
    );
    const res = await close(world.users.monitoring, 'unbalanced', comment, row!.version);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('alert.already_closed');
  });

  it('lets the PM of the session’s program close the repeated attempts, and the audit names no person', async () => {
    const { version } = await one(world.users.pm, 'attempts');
    const res = await close(
      world.users.pm,
      'attempts',
      { comment: 'Spoke to the volunteer' },
      version,
    );
    expect(res.status).toBe(200);
    const stored = await h.db.query(
      'SELECT status, resolved_by, resolved_at, resolution_note FROM alerts WHERE id = $1',
      [ids.attempts],
    );
    expect(stored.rows[0]).toMatchObject({
      status: 'resolved',
      resolved_by: world.users.pm,
      resolution_note: 'Spoke to the volunteer',
    });
    expect(stored.rows[0].resolved_at).toBeInstanceOf(Date);
    const audit = await h.db.query(
      `SELECT old, new, reason FROM audit_log WHERE action = 'alert.closed' AND entity_id = $1`,
      [ids.attempts],
    );
    expect(JSON.stringify(audit.rows)).not.toContain(people.known);
    expect(JSON.stringify(audit.rows)).not.toContain('রহিমা');
  });
});

describe('a list read the database cannot answer in time', () => {
  it('answers server.busy when the table stays locked past the list time limit', async () => {
    const auth = await as(world.users.pm);
    // another connection holds the table, as a heavy write or a loaded machine would
    await h.db.query('BEGIN');
    await h.db.query('LOCK TABLE alerts IN ACCESS EXCLUSIVE MODE');
    // the lock goes in any case, so a read that waits for it still ends
    const release = setTimeout(() => void h.db.query('ROLLBACK'), 9_000);
    try {
      const res = await api().get('/api/v1/alerts').set(auth);
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('server.busy');
    } finally {
      clearTimeout(release);
      await h.db.query('ROLLBACK');
    }
  }, 20_000);
});
