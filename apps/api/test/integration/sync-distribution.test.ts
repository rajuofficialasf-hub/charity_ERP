import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Effective from '../../src/access/effective.js';
import { authHarness, type AuthHarness } from './support/auth-app.js';
import * as f from './support/fixtures.js';
import { syncWorld } from './support/sync.js';

// the reads of a person's grants, counted where they reach the database
const grantReads = vi.hoisted(() => ({ users: [] as string[] }));
vi.mock('../../src/access/effective.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Effective>();
  return {
    ...actual,
    loadAccessFacts: (...args: Parameters<typeof actual.loadAccessFacts>) => {
      grantReads.users.push(args[1]);
      return actual.loadAccessFacts(...args);
    },
  };
});

// Today's distribution taken on the phone: the rows the outbox sends in a batch, and the data set
// that carries what the distribution screen needs offline.
let h: AuthHarness;
let s: Awaited<ReturnType<typeof syncWorld>>;

const PACKAGE = [
  { code: 'rice', label: { bn: 'চাল', en: 'Rice' } },
  { code: 'oil', label: { bn: 'তেল', en: 'Oil' } },
];
const DAY = '2026-11-20';

beforeAll(async () => {
  h = await authHarness();
  s = await syncWorld(h);
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, $3)
     ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true, settings = $3`,
    [randomUUID(), s.project, JSON.stringify({ package_items: PACKAGE })],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'distribution', true, $3)
     ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true, settings = $3`,
    [randomUUID(), s.project, JSON.stringify({ rule: 'group' })],
  );
  // both volunteers hold a confirmed dispatch of ten packages
  for (const [volunteerId, userId] of [
    [s.generalVolunteer, s.world.users.general],
    [s.rangpurVolunteer, s.world.users.rangpurVolunteer],
  ] as const) {
    await h.db.query(
      `INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on, courier_address,
         dispatched_by, received_quantity, received_on, planned_on, received_by, received_at)
       VALUES ($1, $2, $3, 10, '2026-11-10', $4, $5, 10, '2026-11-11', '2026-11-20', $6, now())`,
      [
        randomUUID(),
        s.project,
        volunteerId,
        JSON.stringify({ name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' }),
        s.world.users.rpmDhaka,
        userId,
      ],
    );
    await h.db.query(
      `INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity)
       VALUES ($1, $2, $3, 'package', 'received', 10)`,
      [randomUUID(), s.project, volunteerId],
    );
  }
});
afterAll(async () => h.close());

/** An approved application of a volunteer, waiting for its package. */
async function waiting(volunteerId = s.generalVolunteer, village = 'চরপাড়া') {
  const loc = volunteerId === s.generalVolunteer ? s.world.dhaka : s.world.rangpur;
  const beneficiaryId = (await f.beneficiary(h.db, loc, {
    name: 'রহিমা খাতুন',
    village,
  })) as string;
  return (await f.application(
    h.db,
    { project: { id: s.project, formVersion: s.versionId } as never, loc },
    {
      beneficiary_id: beneficiaryId,
      owner_volunteer_id: volunteerId,
      status: 'implementation',
      approved_at: new Date('2026-11-05T06:00:00Z'),
      app_no: `IFT-${randomUUID().slice(0, 6)}`,
    },
  )) as string;
}

/** One distribution row as the outbox sends it. */
const row = (applicationId: string, payload: Record<string, unknown> = {}) => ({
  clientUuid: randomUUID(),
  kind: 'distribution_row' as const,
  target: applicationId,
  projectId: s.project,
  clientCreatedAt: s.minutesAgo(30),
  clientUpdatedAt: s.minutesAgo(30),
  payload: { outcome: 'distributed', on: DAY, photoCount: 1, ...payload },
});

async function rowsOf(applicationId: string) {
  const { rows } = await h.db.query<{ client_uuid: string; outcome: string }>(
    `SELECT a.client_uuid, a.outcome FROM distributions d JOIN activities a ON a.id = d.activity_id
      WHERE a.application_id = $1`,
    [applicationId],
  );
  return rows;
}
async function distributedOf(volunteerId: string) {
  const { rows } = await h.db.query<{ n: number }>(
    `SELECT coalesce(sum(quantity), 0)::int AS n FROM stock_movements
      WHERE project_id = $1 AND volunteer_id = $2 AND kind = 'distributed'`,
    [s.project, volunteerId],
  );
  return rows[0]!.n;
}

describe('distribution rows in a sync batch', () => {
  it('applies two rows once, and a replay applies neither again', async () => {
    const volunteer = await s.as(s.world.users.general);
    const [first, second] = [await waiting(), await waiting()];
    const records = [row(first), row(second, { outcome: 'absent', reason: 'বাড়িতে ছিলেন না' })];
    const before = await distributedOf(s.generalVolunteer);
    const key = randomUUID();

    const sent = await s.batch(volunteer, records, { key });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    for (const record of records) {
      const result = s.resultOf(sent, record.clientUuid);
      expect(result).toMatchObject({ result: 'synced', status: 'implementation' });
      expect(result.serverId).toEqual(expect.any(String));
    }
    // the gathered rule: the handed-over row names the day's group activity for the group photo
    const group = s.resultOf(sent, records[0]!.clientUuid).groupActivityId;
    expect(group).toEqual(expect.any(String));
    expect(group).not.toBe(s.resultOf(sent, records[0]!.clientUuid).serverId);
    expect(s.resultOf(sent, records[1]!.clientUuid).groupActivityId ?? null).toBeNull();
    expect(await rowsOf(first)).toEqual([
      { client_uuid: records[0]!.clientUuid, outcome: 'distributed' },
    ]);
    expect(await rowsOf(second)).toEqual([
      { client_uuid: records[1]!.clientUuid, outcome: 'absent' },
    ]);
    expect(await distributedOf(s.generalVolunteer)).toBe(before + 1);

    // the same batch again answers what it answered, and so do its rows in a new batch
    const replay = await s.batch(volunteer, records, { key });
    expect(replay.status).toBe(200);
    expect(replay.body.data.results).toEqual(sent.body.data.results);
    const again = await s.batch(volunteer, records);
    expect(s.resultOf(again, records[0]!.clientUuid)).toMatchObject({
      result: 'synced',
      serverId: s.resultOf(sent, records[0]!.clientUuid).serverId,
    });
    expect(await rowsOf(first)).toHaveLength(1);
    expect(await rowsOf(second)).toHaveLength(1);
    expect(await distributedOf(s.generalVolunteer)).toBe(before + 1);
  });

  it("refuses a row for another volunteer's application, for that record only", async () => {
    const volunteer = await s.as(s.world.users.general);
    const own = await waiting();
    const foreign = await waiting(s.rangpurVolunteer);
    const records = [row(foreign), row(own)];

    const res = await s.batch(volunteer, records);
    expect(res.status).toBe(200);
    expect(s.resultOf(res, records[0]!.clientUuid)).toMatchObject({
      result: 'failed',
      code: 'sync.not_permitted',
    });
    expect(s.resultOf(res, records[1]!.clientUuid).result).toBe('synced');
    expect(await rowsOf(foreign)).toEqual([]);
  });

  it("reads the volunteer's grants once for the whole batch, however many rows it carries", async () => {
    const volunteer = await s.as(s.world.users.general);
    const readsFor = async (records: ReturnType<typeof row>[]) => {
      grantReads.users = [];
      const res = await s.batch(volunteer, records);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      for (const record of records)
        expect(s.resultOf(res, record.clientUuid).result).toBe('synced');
      return grantReads.users.filter((userId) => userId === s.world.users.general).length;
    };
    const one = await readsFor([row(await waiting())]);
    const three = await readsFor([
      row(await waiting()),
      row(await waiting()),
      row(await waiting()),
    ]);
    expect(three).toBe(one);
  });

  it('refuses a row whose phone id another volunteer used, saying nothing of that row', async () => {
    const taken = row(await waiting());
    expect(
      s.resultOf(await s.batch(await s.as(s.world.users.general), [taken]), taken.clientUuid)
        .result,
    ).toBe('synced');
    const theirs = await waiting(s.rangpurVolunteer);
    const reused = { ...row(theirs), clientUuid: taken.clientUuid };

    const res = await s.batch(await s.as(s.world.users.rangpurVolunteer), [reused]);
    expect(s.resultOf(res, reused.clientUuid)).toMatchObject({
      result: 'failed',
      code: 'sync.not_permitted',
    });
    expect(s.resultOf(res, reused.clientUuid).serverId ?? null).toBeNull();
    expect(await rowsOf(theirs)).toEqual([]);
  });

  it("refuses a row that breaks the row's own rules, naming the field", async () => {
    const record = row(await waiting(), { outcome: 'absent' });
    const res = await s.batch(await s.as(s.world.users.general), [record]);
    expect(s.resultOf(res, record.clientUuid)).toMatchObject({
      result: 'failed',
      code: 'validation.failed',
    });
  });

  it('takes a row only with the application it acts on', async () => {
    const { target: _target, ...record } = row(await waiting());
    const res = await s.batch(await s.as(s.world.users.general), [record]);
    expect(s.resultOf(res, record.clientUuid)).toMatchObject({
      result: 'failed',
      code: 'sync.target_unknown',
    });
  });

  it('still needs the form version on an application record', async () => {
    const { formVersionId: _version, ...draft } = s.draft();
    const res = await s.batch(await s.as(s.world.users.general), [draft as never]);
    expect(res.status).toBe(422);
  });
});

describe('the distribution data set on the phone', () => {
  it("carries the project's rule, package and photo source, the waiting applications and the dispatches", async () => {
    const own = await waiting(s.generalVolunteer, 'উত্তরপাড়া');
    const done = await waiting();
    await h.db.query(`UPDATE applications SET outcome = 'distributed' WHERE id = $1`, [done]);
    const foreign = await waiting(s.rangpurVolunteer);

    const res = await s.at(await s.as(s.world.users.general), 'get', '/sync/snapshot');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const distribution = res.body.data.distribution as {
      projectId: string;
      photoRule: string;
      photoSource: string;
      packageItems: unknown[];
      waiting: { applicationId: string; beneficiaryName: string; village: string }[];
      dispatches: { quantity: number; receipt: unknown }[];
    }[];
    const project = distribution.find((d) => d.projectId === s.project)!;
    expect(project).toMatchObject({
      countsUnits: false,
      photoRule: 'group',
      photoSource: 'camera_only',
      packageItems: PACKAGE,
    });
    const ids = project.waiting.map((w) => w.applicationId);
    expect(ids).toContain(own);
    expect(ids).not.toContain(done);
    expect(ids).not.toContain(foreign);
    expect(project.waiting.find((w) => w.applicationId === own)).toMatchObject({
      beneficiaryName: 'রহিমা খাতুন',
      village: 'উত্তরপাড়া',
      appNo: expect.any(String),
    });
    expect(project.dispatches).toEqual([
      expect.objectContaining({
        quantity: 10,
        receipt: expect.objectContaining({ receivedQuantity: 10 }),
      }),
    ]);
  });

  it('carries the photo source the project chose for the proof photos', async () => {
    const setRule = (settings: object) =>
      h.db.query(
        `UPDATE project_components SET settings = $2
          WHERE project_id = $1 AND component_key = 'distribution'`,
        [s.project, JSON.stringify(settings)],
      );
    await setRule({ rule: 'individual', source: { distribution_proof: 'camera_or_gallery' } });
    try {
      const res = await s.at(await s.as(s.world.users.general), 'get', '/sync/snapshot');
      expect(res.status).toBe(200);
      const project = (
        res.body.data.distribution as {
          projectId: string;
          photoRule: string;
          photoSource: string;
        }[]
      ).find((d) => d.projectId === s.project);
      expect(project).toMatchObject({ photoRule: 'individual', photoSource: 'camera_or_gallery' });
    } finally {
      await setRule({ rule: 'group' });
    }
  });

  it('gives a volunteer whose row permission was taken away no distribution data', async () => {
    await waiting();
    const id = randomUUID();
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, reason, granted_by)
       VALUES ($1, $2, 'distribution.update', 'revoke', 'GLOBAL', 'Test override', $3)`,
      [id, s.world.users.general, s.world.users.head],
    );
    try {
      const res = await s.at(await s.as(s.world.users.general), 'get', '/sync/snapshot');
      expect(res.status).toBe(200);
      expect(res.body.data.distribution).toEqual([]);
    } finally {
      await h.db.query(`UPDATE user_permissions SET revoked_at = now() WHERE id = $1`, [id]);
    }
  });

  it('gives an official no distribution data', async () => {
    const res = await s.at(await s.as(s.world.users.rpmDhaka), 'get', '/sync/snapshot');
    expect(res.status).toBe(200);
    expect(res.body.data.distribution).toEqual([]);
  });
});
