import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { picture } from '../support/photos.js';
import { accessWorld } from './support/access-fixtures.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
} from './support/auth-app.js';

// The problem reports of the pilot: anyone sends one from the app with one photo at most; the
// central team reads and handles every report, an RPM those of the volunteers in their reach;
// the status moves under If-Match with the audit of each move; the notices carry no text.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
let finance: string;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = async (userId: string) => bearer(await login(h, accounts.get(userId)!));

interface ReportRow {
  id: string;
  status: string;
  description: string;
  pagePath: string | null;
  appVersion: string | null;
  userAgent: string | null;
  language: string;
  reporter: { id: string; name: string; kind: string; roles: string[] };
  photo: { fileId: string } | null;
  resolution: { comment: string; by: { id: string; name: string }; at: string } | null;
  mayManage: boolean;
  version: string;
}

const PHONE = 'Mozilla/5.0 (Linux; Android 10; SM-A105F) Chrome/120.0 Mobile';

const send = async (userId: string, body: Record<string, unknown> = {}, agent = PHONE) =>
  api()
    .post('/api/v1/problem-reports')
    .set(await as(userId))
    .set('User-Agent', agent)
    .send({ description: 'ছবি পাঠানো যাচ্ছে না', language: 'bn', ...body });

/** A new report of the person, answered as it was stored. */
const report = async (userId: string, body: Record<string, unknown> = {}) => {
  const res = await send(userId, body);
  expect(res.status).toBe(201);
  return res.body.data as ReportRow;
};

const get = async (userId: string, path: string) =>
  api()
    .get(`/api/v1${path}`)
    .set(await as(userId));

const move = async (userId: string, row: { id: string; version: string }, body: object) =>
  api()
    .post(`/api/v1/problem-reports/${row.id}/status`)
    .set(await as(userId))
    .set('If-Match', row.version)
    .send(body);

const photo = async (userId: string, reportId: string, bytes: Buffer, type = 'image/jpeg') =>
  api()
    .put(`/api/v1/problem-reports/${reportId}/photo`)
    .set(await as(userId))
    .set('Content-Type', type)
    .send(bytes);

const ids = (rows: ReportRow[]) => rows.map((r) => r.id);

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
  finance = await make('staff')('finance_team');
});

afterAll(() => h.close());

describe('sending a report', () => {
  it('lets a volunteer whose registration still waits send a report, its photo and read it', async () => {
    const pending = await account(h.db, {
      kind: 'volunteer',
      role: 'volunteer_general',
      state: 'pending',
    });
    accounts.set(pending.id, pending);
    const sent = await report(pending.id, { description: 'নিবন্ধনের পর অ্যাপ খুলছে না' });
    const shot = await photo(pending.id, sent.id, await picture());
    expect(shot.status).toBe(201);
    const mine = await get(pending.id, '/me/problem-reports');
    expect(mine.status).toBe(200);
    expect(ids(mine.body.data)).toEqual([sent.id]);
    const central = await get(world.users.monitoring, '/problem-reports?status=new');
    expect(ids(central.body.data)).toContain(sent.id);
  });

  it('keeps the page, the app version, the phone and the language a volunteer sends it with', async () => {
    const row = await report(world.users.general, {
      pagePath: '/my-projects',
      appVersion: '1.4.0',
    });
    expect(row).toMatchObject({
      status: 'new',
      description: 'ছবি পাঠানো যাচ্ছে না',
      pagePath: '/my-projects',
      appVersion: '1.4.0',
      userAgent: PHONE,
      language: 'bn',
      reporter: { id: world.users.general, kind: 'volunteer' },
      photo: null,
      resolution: null,
    });
    const stored = await h.db.query(
      'SELECT reporter_id, user_agent, status, created_by FROM problem_reports WHERE id = $1',
      [row.id],
    );
    expect(stored.rows[0]).toEqual({
      reporter_id: world.users.general,
      user_agent: PHONE,
      status: 'new',
      created_by: world.users.general,
    });
  });

  it('takes the phone from the request header only, cut to 300 characters', async () => {
    const long = `${PHONE} ${'x'.repeat(400)}`;
    const res = await send(world.users.general, {}, long);
    expect(res.status).toBe(201);
    expect(res.body.data.userAgent).toBe(long.slice(0, 300));
    // a client never names its own phone
    expect((await send(world.users.general, { userAgent: 'forged' })).status).toBe(422);
  });

  it('refuses a page with its query, an unknown language, a long version or no description', async () => {
    for (const body of [
      { pagePath: '/admin/volunteers?q=01712345678' },
      { pagePath: '//evil.example/login' },
      { language: 'fr' },
      { appVersion: '1.4.0'.repeat(10) },
      { description: '   ' },
    ])
      expect((await send(world.users.general, body)).status, JSON.stringify(body)).toBe(422);
  });

  it('takes one photo from its reporter while the report is new', async () => {
    const row = await report(world.users.general);
    const bytes = await picture({ width: 320 });
    const first = await photo(world.users.general, row.id, bytes);
    expect(first.status).toBe(201);
    const fileId = first.body.data.fileId as string;
    // the same photo sent again is the same file
    const again = await photo(world.users.general, row.id, bytes);
    expect(again.status).toBe(200);
    expect(again.body.data.fileId).toBe(fileId);
    // a second photo is refused
    const other = await photo(world.users.general, row.id, await picture({ variant: 3 }));
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('problem_report.photo_exists');
    const file = await h.db.query(
      `SELECT f.kind, f.bucket, f.project_id, f.uploaded_by, l.entity_type, l.slot
         FROM files f JOIN file_links l ON l.file_id = f.id WHERE f.id = $1`,
      [fileId],
    );
    expect(file.rows).toEqual([
      {
        kind: 'problem_report_photo',
        bucket: 'photos',
        project_id: null,
        uploaded_by: world.users.general,
        entity_type: 'problem_report',
        slot: 'photo',
      },
    ]);
    const audit = await h.db.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'file.uploaded' AND entity_id = $1`,
      [fileId],
    );
    expect(audit.rows[0].n).toBe(1);
    const view = await get(world.users.monitoring, `/problem-reports/${row.id}`);
    expect(view.body.data.photo).toEqual({ fileId });
  });

  it('takes no photo once the report has moved, from anyone else, or of another type', async () => {
    const moved = await report(world.users.general);
    expect((await move(world.users.monitoring, moved, { status: 'in_progress' })).status).toBe(200);
    const late = await photo(world.users.general, moved.id, await picture({ variant: 1 }));
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('problem_report.not_new');
    const row = await report(world.users.general);
    expect((await photo(world.users.daee, row.id, await picture({ variant: 2 }))).status).toBe(404);
    expect((await photo(world.users.general, randomUUID(), await picture())).status).toBe(404);
    expect(
      (await photo(world.users.general, row.id, Buffer.from('%PDF-1.4 not a photo'), 'image/png'))
        .status,
    ).toBe(415);
    // a photo past the 5 MB of the kind is refused before it is read whole
    const big = Buffer.concat([await picture(), Buffer.alloc(5 * 1024 * 1024)]);
    const tooBig = await photo(world.users.general, row.id, big);
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error.code).toBe('file.too_large');
  });
});

describe('reading the reports', () => {
  let dhaka: ReportRow;
  let rangpur: ReportRow;
  let official: ReportRow;

  beforeAll(async () => {
    dhaka = await report(world.users.daee, { description: 'তালিকা খুলছে না' });
    rangpur = await report(world.users.rangpurVolunteer, { description: 'বিতরণ জমা হয় না' });
    official = await report(world.users.executive, { description: 'রিভিউ পাতা ধীর' });
  });

  it('lists the reporter’s own reports with the comment that resolved one', async () => {
    const res = await move(world.users.monitoring, dhaka, {
      status: 'resolved',
      comment: 'অ্যাপ হালনাগাদ করুন, ঠিক হয়ে যাবে',
    });
    expect(res.status).toBe(200);
    dhaka = res.body.data;
    const own = await get(world.users.daee, '/me/problem-reports');
    expect(own.status).toBe(200);
    expect(ids(own.body.data)).toEqual([dhaka.id]);
    expect(own.body.data[0].resolution).toMatchObject({
      comment: 'অ্যাপ হালনাগাদ করুন, ঠিক হয়ে যাবে',
      by: { id: world.users.monitoring },
    });
    expect(own.body.meta).toMatchObject({ total: 1 });
    const resolved = await get(world.users.daee, '/me/problem-reports?status=new');
    expect(resolved.body.data).toEqual([]);
  });

  it('shows the central team every report, by status', async () => {
    for (const reader of [world.users.admin, world.users.head, world.users.monitoring]) {
      const all = await get(reader, '/problem-reports?limit=100');
      expect(all.status).toBe(200);
      expect(ids(all.body.data)).toEqual(expect.arrayContaining([rangpur.id, official.id]));
      const done = await get(reader, '/problem-reports?status=resolved&limit=100');
      expect(ids(done.body.data)).toContain(dhaka.id);
      expect(done.body.data.every((r: ReportRow) => r.status === 'resolved')).toBe(true);
      const one = await get(reader, `/problem-reports/${official.id}`);
      expect(one.status).toBe(200);
      expect(one.body.data).toMatchObject({
        reporter: { id: world.users.executive, kind: 'staff', roles: ['project_executive'] },
        mayManage: true,
      });
    }
  });

  it('shows the Dhaka RPM the reports of Dhaka’s volunteers, never Rangpur’s or an official’s', async () => {
    const list = await get(world.users.rpmDhaka, '/problem-reports?status=resolved&limit=100');
    expect(ids(list.body.data)).toEqual([dhaka.id]);
    const open = await get(world.users.rpmDhaka, '/problem-reports?limit=100');
    expect(ids(open.body.data)).not.toContain(rangpur.id);
    expect(ids(open.body.data)).not.toContain(official.id);
    for (const other of [rangpur, official])
      expect((await get(world.users.rpmDhaka, `/problem-reports/${other.id}`)).status).toBe(404);
    expect((await get(world.users.rpmRangpur, `/problem-reports/${rangpur.id}`)).status).toBe(200);
  });

  it('never shows a volunteer, a PM or the Finance Team another person’s report', async () => {
    for (const reader of [world.users.general, world.users.pm, finance]) {
      expect((await get(reader, `/problem-reports/${rangpur.id}`)).status).toBe(404);
      expect((await get(reader, '/problem-reports')).status).toBe(403);
    }
    const own = await get(world.users.rangpurVolunteer, `/problem-reports/${rangpur.id}`);
    expect(own.status).toBe(200);
    expect(own.body.data.mayManage).toBe(false);
  });
});

describe('moving a report', () => {
  it('goes from new to in progress to resolved, with the audit of each move', async () => {
    const row = await report(world.users.general);
    const started = await move(world.users.monitoring, row, { status: 'in_progress' });
    expect(started.status).toBe(200);
    expect(started.body.data.status).toBe('in_progress');
    const done = await move(world.users.monitoring, started.body.data, {
      status: 'resolved',
      comment: 'ঠিক করা হয়েছে',
    });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({
      status: 'resolved',
      mayManage: false,
      resolution: { comment: 'ঠিক করা হয়েছে', by: { id: world.users.monitoring } },
    });
    const audit = await h.db.query(
      `SELECT actor_user_id, old, new, reason FROM audit_log
        WHERE action = 'problem_report.status_changed' AND entity_id = $1 ORDER BY id`,
      [row.id],
    );
    expect(audit.rows).toEqual([
      {
        actor_user_id: world.users.monitoring,
        old: { status: 'new' },
        new: { status: 'in_progress' },
        reason: null,
      },
      {
        actor_user_id: world.users.monitoring,
        old: { status: 'in_progress' },
        new: { status: 'resolved' },
        reason: 'ঠিক করা হয়েছে',
      },
    ]);
    // a resolved report moves no more
    const again = await move(world.users.monitoring, done.body.data, { status: 'in_progress' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('problem_report.move_refused');
  });

  it('resolves a new report at once with a comment, and never without one', async () => {
    const row = await report(world.users.general);
    expect((await move(world.users.head, row, { status: 'resolved' })).status).toBe(422);
    expect((await move(world.users.head, row, { status: 'resolved', comment: ' ' })).status).toBe(
      422,
    );
    const done = await move(world.users.head, row, { status: 'resolved', comment: 'দেখা হয়েছে' });
    expect(done.status).toBe(200);
    const audit = await h.db.query(
      `SELECT count(*)::int AS n FROM audit_log
        WHERE action = 'problem_report.status_changed' AND entity_id = $1`,
      [row.id],
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('refuses a move of a version read before another move', async () => {
    const row = await report(world.users.general);
    expect((await move(world.users.monitoring, row, { status: 'in_progress' })).status).toBe(200);
    const stale = await move(world.users.admin, row, { status: 'resolved', comment: 'ঠিক' });
    expect(stale.status).toBe(412);
    const none = await api()
      .post(`/api/v1/problem-reports/${row.id}/status`)
      .set(await as(world.users.admin))
      .send({ status: 'resolved', comment: 'ঠিক' });
    expect(none.status).toBe(412);
  });

  it('lets the Dhaka RPM move a Dhaka volunteer’s report, never a Rangpur volunteer’s or an official’s', async () => {
    const mine = await report(world.users.general);
    expect((await move(world.users.rpmDhaka, mine, { status: 'in_progress' })).status).toBe(200);
    for (const reporter of [world.users.rangpurVolunteer, world.users.executive]) {
      const other = await report(reporter);
      expect((await move(world.users.rpmDhaka, other, { status: 'in_progress' })).status).toBe(404);
    }
  });

  it('lets no volunteer, PM or Finance Team member move a report, their own included', async () => {
    for (const mover of [world.users.general, world.users.pm, finance]) {
      const own = await report(mover);
      expect((await move(mover, own, { status: 'in_progress' })).status).toBe(403);
    }
  });
});

describe('the photo of a report', () => {
  it('opens to its reporter and the readers who reach the report, and to nobody else', async () => {
    const row = await report(world.users.general);
    const up = await photo(world.users.general, row.id, await picture({ variant: 4 }));
    expect(up.status).toBe(201);
    const fileId = up.body.data.fileId as string;
    await h.db.query(`UPDATE files SET virus_scan = 'skipped' WHERE id = $1`, [fileId]);
    for (const reader of [world.users.general, world.users.monitoring, world.users.rpmDhaka]) {
      const res = await get(reader, `/files/${fileId}/content`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }
    for (const outsider of [world.users.rpmRangpur, world.users.pm, finance, world.users.daee])
      expect((await get(outsider, `/files/${fileId}/content`)).status).toBe(404);
  });
});

describe('the notices of a report', () => {
  const notices = async (key: string, about?: string) =>
    (
      await h.db.query<{ user_id: string; count: number; params: Record<string, unknown> }>(
        `SELECT user_id, count, params FROM notifications
          WHERE template_key = $1 AND ($2::text IS NULL OR coalesce_key = $2)`,
        [key, about ? `${key}:${about}` : null],
      )
    ).rows;
  /** Each person's count of the key's notices, to tell who a step reached. */
  const counts = async (key: string) => {
    const by = new Map<string, number>();
    for (const n of await notices(key))
      by.set(n.user_id, (by.get(n.user_id) ?? 0) + Number(n.count));
    return by;
  };
  const countOf = async (key: string, userId: string) => (await counts(key)).get(userId) ?? 0;
  const reached = (before: Map<string, number>, after: Map<string, number>) =>
    new Set([...after].filter(([id, n]) => n > (before.get(id) ?? 0)).map(([id]) => id));

  it('tells the central team and the volunteer’s RPM of a new report, counted, without its text', async () => {
    // a window of its own: the reports of the tests above are counted in another one
    h.clock.advance(16 * 60_000);
    const before = await counts('problem_report_new');
    await report(world.users.general, { description: 'নতুন সমস্যা এক' });
    await report(world.users.general, { description: 'নতুন সমস্যা দুই' });
    const after = await counts('problem_report_new');
    expect(after.get(world.users.monitoring)).toBe((before.get(world.users.monitoring) ?? 0) + 2);
    const rows = await notices('problem_report_new');
    const told = reached(before, after);
    for (const reader of [world.users.admin, world.users.head, world.users.monitoring])
      expect(told.has(reader), reader).toBe(true);
    expect(told.has(world.users.rpmDhaka)).toBe(true);
    expect(told.has(world.users.rpmRangpur)).toBe(false);
    expect(told.has(world.users.general)).toBe(false);
    for (const n of rows) expect(JSON.stringify(n.params)).not.toMatch(/সমস্যা/);
  });

  it('tells the central team alone of an official’s report', async () => {
    h.clock.advance(16 * 60_000);
    const rpm = await countOf('problem_report_new', world.users.rpmDhaka);
    const central = await countOf('problem_report_new', world.users.head);
    await report(world.users.executive);
    expect(await countOf('problem_report_new', world.users.head)).toBe(central + 1);
    expect(await countOf('problem_report_new', world.users.rpmDhaka)).toBe(rpm);
  });

  it('tells the reporter their report was resolved, with no comment in the notice', async () => {
    const row = await report(world.users.daee);
    const done = await move(world.users.monitoring, row, {
      status: 'resolved',
      comment: 'গোপন মন্তব্য',
    });
    expect(done.status).toBe(200);
    const rows = await notices('problem_report_resolved', row.id);
    expect(rows.map((n) => n.user_id)).toEqual([world.users.daee]);
    expect(JSON.stringify(rows[0]!.params)).not.toMatch(/গোপন/);
    const inbox = await get(world.users.daee, '/notifications');
    expect(inbox.status).toBe(200);
    expect(
      inbox.body.data.find(
        (n: { templateKey: string }) => n.templateKey === 'problem_report_resolved',
      ),
    ).toMatchObject({ link: '/account/problem-reports' });
  });
});

describe('a list read the database cannot answer in time', () => {
  it('answers server.busy when the table stays locked past the list time limit', async () => {
    const auth = await as(world.users.monitoring);
    // another connection holds the table, as a heavy write or a loaded machine would
    await h.db.query('BEGIN');
    await h.db.query('LOCK TABLE problem_reports IN ACCESS EXCLUSIVE MODE');
    // the lock goes in any case, so a read that waits for it still ends
    const release = setTimeout(() => void h.db.query('ROLLBACK'), 9_000);
    try {
      const res = await api().get('/api/v1/problem-reports').set(auth);
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('server.busy');
    } finally {
      clearTimeout(release);
      await h.db.query('ROLLBACK');
    }
  }, 20_000);
});

describe('the limit on sending', () => {
  let real: AuthHarness;
  afterAll(() => real?.close());

  it('refuses the eleventh report of a person within an hour', async () => {
    real = await authHarness({ realRateLimits: true });
    const person = await account(real.db, { kind: 'staff', role: 'program_manager' });
    const auth = bearer(await login(real, person));
    const one = () =>
      request(real.server())
        .post('/api/v1/problem-reports')
        .set(auth)
        .send({ description: 'আবার একই সমস্যা', language: 'bn' });
    for (let i = 0; i < 10; i += 1) expect((await one()).status).toBe(201);
    const refused = await one();
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('rate_limit.exceeded');
  });
});
