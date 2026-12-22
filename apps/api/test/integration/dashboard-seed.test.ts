import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../seed/run.js';
import { SEED_AT } from '../../seed/context.js';
import { DEMO_ALERT_KINDS, DEMO_ALERT_WORK } from '../../seed/sets/demo/alerts.js';
import { DEMO_DISTRIBUTOR, DEMO_PASSWORD } from '../../seed/sets/demo/index.js';
import { DEMO_CLAIMS, DEMO_FUND } from '../../seed/sets/demo/money.js';
import { prismaClientFor } from '../../src/core/prisma.service.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { type AuthHarness, authHarness, bearer, login, type Session } from './support/auth-app.js';

// The demo iftar session (docs/testing/DEMO_ACCOUNTS.md) as its readers meet it: every figure of
// the summary, the dashboard, the account and the stock is compared with a count read straight
// from the seeded rows, for the Program Manager (the whole session) and for the RPM of Dhaka (the
// own division), and the alerts the seed's scan opened stand as they are after a second run.
let h: AuthHarness;
let prisma: PrismaClient;
let url: string;
let pm: Session;
let rpm: Session;
let iftar: string;
let dhaka: string;
let rangpur: string;

const seed = () => runSeed(prisma, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });

beforeAll(async () => {
  h = await authHarness();
  url = h.container.env.DATABASE_URL;
  prisma = prismaClientFor(url);
  await seed();
  pm = await login(h, 'pm.hum@example.org', { password: DEMO_PASSWORD });
  rpm = await login(h, 'rpm.dhaka@example.org', { password: DEMO_PASSWORD });
  iftar = await one<string>(`SELECT id AS v FROM projects WHERE code = 'IFT' AND year = 2026`);
  dhaka = await one<string>(
    `SELECT id AS v FROM locations WHERE level = 'division' AND name_en = 'Dhaka'`,
  );
  rangpur = await one<string>(
    `SELECT id AS v FROM locations WHERE level = 'division' AND name_en = 'Rangpur'`,
  );
}, 240_000);

afterAll(async () => {
  await prisma.$disconnect();
  await h.close();
});

/** The one value a statement answers, named `v`. */
async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.db.query(sql, params);
  expect(rows).toHaveLength(1);
  return rows[0].v as T;
}

/** A count of the session's applications, narrowed by a condition on `a`. */
const applications = (where = 'true', params: unknown[] = []) =>
  one<number>(
    `SELECT count(*)::int AS v FROM applications a WHERE a.project_id = $1 AND ${where}`,
    [iftar, ...params],
  );

async function read<T>(who: Session, path: string): Promise<{ data: T; meta: { total?: number } }> {
  const res = await request(h.server()).get(`/api/v1/projects/${iftar}${path}`).set(bearer(who));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { data: T; meta: { total?: number } };
}

const APPROVED = `a.status IN ('approved', 'implementation', 'completed')`;
const taka = (amount: number) => amount.toFixed(2);

interface Figures {
  reach: string;
  applications: number;
  approved: number;
  funnel: { state: string; count: number }[];
  waitlisted: number;
  rejected: number;
  distribution: {
    distributed: number;
    photosMissing: number;
    absentOrLater: number;
    notDistributed: number;
  };
  volunteers: { active: number; teams: number };
}

/** The dashboard's figures as the seeded rows give them, of the session or of a division of it. */
async function figuresOf(division?: string) {
  const inArea = division ? `a.region_location_id = '${division}'` : 'true';
  const { rows } = await h.db.query<{ status: string; n: number }>(
    `SELECT a.status, count(*)::int AS n FROM applications a
      WHERE a.project_id = $1 AND ${inArea} GROUP BY a.status`,
    [iftar],
  );
  return {
    byStatus: new Map(rows.map((r) => [r.status, r.n])),
    applications: await applications(inArea),
    approved: await applications(`${inArea} AND ${APPROVED}`),
    volunteers: await one<number>(
      `SELECT count(*)::int AS v FROM project_volunteers
        WHERE project_id = $1 AND ended_at IS NULL AND ($2::uuid IS NULL OR region_location_id = $2)`,
      [iftar, division ?? null],
    ),
  };
}

async function expectFigures(who: Session, reach: 'whole' | 'area', division?: string) {
  const { data } = await read<Figures>(who, '/dashboard');
  const seeded = await figuresOf(division);
  expect(data.reach).toBe(reach);
  expect(data.applications).toBe(seeded.applications);
  expect(data.approved).toBe(seeded.approved);
  expect(data.funnel.map((f) => [f.state, f.count])).toEqual(
    data.funnel.map((f) => [f.state, seeded.byStatus.get(f.state) ?? 0]),
  );
  // every seeded application stands in a state of the funnel
  expect(data.funnel.reduce((sum, f) => sum + f.count, 0)).toBe(seeded.applications);
  expect({ waitlisted: data.waitlisted, rejected: data.rejected }).toEqual({
    waitlisted: 0,
    rejected: 0,
  });
  // one package was handed over, and its photo never arrived, so nothing is complete yet
  expect(data.distribution).toEqual({
    distributed: 0,
    photosMissing: 1,
    absentOrLater: 0,
    notDistributed: 0,
  });
  expect(data.volunteers).toEqual({ active: seeded.volunteers, teams: 0 });
}

describe('the demo iftar session against its seeded rows', () => {
  it('counts the whole session on the summary for both readers', async () => {
    const seeded = {
      applications: await applications(),
      approved: await applications(APPROVED),
      completed: await applications(`a.status = 'completed'`),
      waiting: await applications(`a.status IN ('submitted', 'under_review', 'reviewed')`),
      waitlisted: await applications(`a.status = 'waitlisted'`),
      volunteers: await one<number>(
        `SELECT count(*)::int AS v FROM project_volunteers WHERE project_id = $1 AND ended_at IS NULL`,
        [iftar],
      ),
      // the session's areas are two whole divisions
      districts: await one<number>(
        `SELECT count(*)::int AS v FROM locations d
          WHERE d.level = 'district' AND d.parent_id IN
                (SELECT location_id FROM project_areas WHERE project_id = $1)`,
        [iftar],
      ),
      target: await one<number>(`SELECT target_beneficiaries AS v FROM projects WHERE id = $1`, [
        iftar,
      ]),
      daysLeft: null,
    };
    // twenty people under review, the four of the distributing volunteer and the five of the
    // volunteer the alerts are about
    expect(seeded.applications).toBe(
      20 + DEMO_DISTRIBUTOR.beneficiaries.length + DEMO_ALERT_WORK.people.length,
    );
    expect((await read(pm, '/summary')).data).toEqual(seeded);
    expect((await read(rpm, '/summary')).data).toEqual(seeded);
  });

  it('gives the Program Manager the figures of the whole session', async () => {
    await expectFigures(pm, 'whole');
  });

  it('gives the RPM of Dhaka the figures of the division alone', async () => {
    await expectFigures(rpm, 'area', dhaka);
    // the ten people of Rangpur are outside it
    expect(await applications(`a.region_location_id = $2`, [rangpur])).toBe(10);
  });

  it('lists the areas a reader holds with their counts', async () => {
    interface Area {
      locationId: string;
      applications: number;
      approved: number;
      distributed: number;
      volunteers: number;
    }
    const rowOf = async (division: string) => {
      const seeded = await figuresOf(division);
      return {
        locationId: division,
        applications: seeded.applications,
        approved: seeded.approved,
        distributed: 0,
        volunteers: seeded.volunteers,
      };
    };
    const pick = (rows: Area[]) =>
      rows.map(({ locationId, applications, approved, distributed, volunteers }) => ({
        locationId,
        applications,
        approved,
        distributed,
        volunteers,
      }));
    expect(pick((await read<Area[]>(pm, '/dashboard/areas')).data)).toEqual([
      await rowOf(dhaka),
      await rowOf(rangpur),
    ]);
    expect(pick((await read<Area[]>(rpm, '/dashboard/areas')).data)).toEqual([await rowOf(dhaka)]);
  });

  it('lists the volunteers with their own applications and their last work', async () => {
    interface Row {
      name: string;
      applications: number;
      approved: number;
      distributed: number;
      lastWorkAt: string | null;
    }
    const { rows: seeded } = await h.db.query(
      `SELECT u.display_name AS name,
              (SELECT count(*)::int FROM applications a
                WHERE a.project_id = pv.project_id AND a.owner_volunteer_id = v.id) AS applications,
              (SELECT count(*)::int FROM applications a
                WHERE a.project_id = pv.project_id AND a.owner_volunteer_id = v.id AND ${APPROVED}) AS approved
         FROM project_volunteers pv
         JOIN volunteers v ON v.id = pv.volunteer_id
         JOIN users u ON u.id = v.user_id
        WHERE pv.project_id = $1 ORDER BY u.display_name`,
      [iftar],
    );
    expect(seeded.map((r) => r.applications)).toEqual([
      DEMO_DISTRIBUTOR.beneficiaries.length,
      DEMO_ALERT_WORK.people.length,
    ]);
    for (const who of [pm, rpm]) {
      const { data, meta } = await read<Row[]>(who, '/dashboard/volunteers');
      expect(meta.total).toBe(seeded.length);
      expect(
        data.map(({ name, applications, approved, distributed }) => ({
          name,
          applications,
          approved,
          distributed,
        })),
      ).toEqual(seeded.map((r) => ({ ...r, distributed: 0 })));
      // the volunteer the alerts are about did nothing since the seed's day
      expect(data[1]!.lastWorkAt).toBe(SEED_AT);
    }
  });

  it('reads the account from the ledger for both readers', async () => {
    const approved = await applications(APPROVED);
    const cost = Number(
      await one<string>(`SELECT cost_per_beneficiary::text AS v FROM projects WHERE id = $1`, [
        iftar,
      ]),
    );
    const { rows: ledger } = await h.db.query<{ bucket: string; net: string }>(
      `SELECT bucket, sum(amount)::text AS net FROM budget_ledger WHERE project_id = $1 GROUP BY bucket`,
      [iftar],
    );
    const allowed = (statuses: string[]) =>
      DEMO_CLAIMS.filter((c) => statuses.includes(c.status))
        .flatMap((c) => c.items)
        .reduce((sum, i) => sum + Number(('verified' in i && i.verified) || i.amount), 0);
    interface Account {
      planned: string;
      used: string;
      remaining: string;
      beneficiaryCost: { approved: string; spent: string };
      operationalExpenses: { claimed: string; verified: string; paid: string };
      buckets: Record<string, string>;
      fund: { source: string; amount: string };
    }
    for (const who of [pm, rpm]) {
      const { data } = await read<Account>(who, '/account');
      expect(data.planned).toBe(DEMO_FUND.amount);
      // nothing is distributed in full, so nothing is spent
      expect({ used: data.used, remaining: data.remaining }).toEqual({
        used: taka(0),
        remaining: DEMO_FUND.amount,
      });
      expect(data.beneficiaryCost).toMatchObject({
        approved: taka(approved * cost),
        spent: taka(0),
      });
      expect(data.operationalExpenses).toEqual({
        claimed: taka(allowed(['submitted', 'verified', 'paid'])),
        verified: taka(allowed(['verified', 'paid'])),
        paid: taka(allowed(['paid'])),
      });
      for (const { bucket, net } of ledger) expect(data.buckets[bucket]).toBe(net);
      expect(data.fund).toMatchObject(DEMO_FUND);
    }
  });

  it('adds the stock of the two volunteers up as their movements say', async () => {
    interface Stock {
      total: Record<string, number | boolean>;
      volunteers: (Record<string, unknown> & { volunteerName: string })[];
    }
    const { rows: moved } = await h.db.query<{ kind: string; n: number }>(
      `SELECT kind, sum(quantity)::int AS n FROM stock_movements WHERE project_id = $1 GROUP BY kind`,
      [iftar],
    );
    const of = (kind: string) => moved.find((m) => m.kind === kind)?.n ?? 0;
    const work = DEMO_ALERT_WORK;
    for (const who of [pm, rpm]) {
      const { data } = await read<Stock>(who, '/stock');
      expect(data.total).toMatchObject({
        sent: of('sent'),
        received: of('received'),
        distributed: of('distributed'),
        remaining: work.remaining,
        damaged: 0,
        balanced: false,
      });
      expect(of('sent')).toBe(DEMO_DISTRIBUTOR.packages + work.packages);
      expect(data.volunteers).toHaveLength(2);
      // the distributing volunteer has not received the packages yet
      expect(data.volunteers[0]).toMatchObject({
        sent: DEMO_DISTRIBUTOR.packages,
        received: 0,
        distributed: 0,
        remainder: null,
      });
      // one of the other volunteer's four packages is unexplained
      expect(data.volunteers[1]).toMatchObject({
        sent: work.packages,
        received: work.packages,
        distributed: 1,
        remaining: work.remaining,
        difference: work.packages - 1 - work.remaining,
        balanced: false,
      });
    }
  });
});

describe('the alerts of the demo', () => {
  interface Alert {
    kind: string;
    status: string;
    area: { id: string } | null;
    figures: Record<string, number>;
    mayClose: boolean;
  }
  const kindsOf = (alerts: Alert[]) => alerts.map((a) => a.kind).sort();

  it('opens one alert of each kind the session’s rows cause, for the readers of their area', async () => {
    const whole = await read<Alert[]>(pm, '/alerts?status=open&limit=100');
    // the people under review wait in both divisions
    expect(kindsOf(whole.data)).toEqual([...DEMO_ALERT_KINDS, 'review_waiting'].sort());
    expect(whole.meta.total).toBe(DEMO_ALERT_KINDS.length + 1);
    const figures = (kind: string, area: string) =>
      whole.data.find((a) => a.kind === kind && a.area?.id === area)?.figures;
    expect(figures('review_waiting', dhaka)).toMatchObject({
      count: await applications(`a.status = 'under_review' AND a.region_location_id = $2`, [dhaka]),
    });
    expect(figures('review_waiting', rangpur)).toMatchObject({
      count: await applications(`a.status = 'under_review' AND a.region_location_id = $2`, [
        rangpur,
      ]),
    });
    expect(figures('approval_waiting', dhaka)).toMatchObject({
      count: await applications(`a.status = 'reviewed'`),
    });
    expect(figures('inactive_volunteers', dhaka)).toMatchObject({ count: 1 });
    expect(figures('photos_missing', dhaka)).toEqual({ count: 1 });
    expect(figures('stock_difference', dhaka)).toEqual({
      difference: DEMO_ALERT_WORK.packages - 1 - DEMO_ALERT_WORK.remaining,
    });
    expect(figures('identity_attempts', dhaka)).toEqual({
      count: DEMO_ALERT_WORK.attemptsOn.length,
    });

    // the RPM of Dhaka reads the division's alerts and closes none
    const own = await read<Alert[]>(rpm, '/alerts?status=open&limit=100');
    expect(kindsOf(own.data)).toEqual([...DEMO_ALERT_KINDS]);
    expect(own.data.every((a) => a.area?.id === dhaka && !a.mayClose)).toBe(true);
  });

  it('tells each reader of an alert once', async () => {
    const { rows } = await h.db.query<{ email: string; n: number }>(
      `SELECT u.email, count(*)::int AS n FROM notifications n JOIN users u ON u.id = n.user_id
        WHERE n.template_key = ANY($1::text[]) AND n.params->>'projectId' = $2 GROUP BY u.email`,
      [[...DEMO_ALERT_KINDS], iftar],
    );
    const told = new Map(rows.map((r) => [r.email, r.n]));
    // the Monitoring Team and the PM hear of both divisions, an RPM of the own one
    expect(told.get('monitoring@example.org')).toBe(DEMO_ALERT_KINDS.length + 1);
    expect(told.get('pm.hum@example.org')).toBe(DEMO_ALERT_KINDS.length + 1);
    expect(told.get('rpm.dhaka@example.org')).toBe(DEMO_ALERT_KINDS.length);
    expect(told.get('rpm.rangpur@example.org')).toBe(1);
  });

  it('leaves the alerts and their notices as they are when the seed runs again', async () => {
    const written = async () => ({
      alerts: (
        await h.db.query(
          `SELECT id, kind, status, subject_id, location_id, details, updated_at FROM alerts ORDER BY id`,
        )
      ).rows,
      notices: await one<number>(`SELECT count(*)::int AS v FROM notifications`),
    });
    const before = await written();
    // the iftar session's, the house that waits for its approval, and the tree planting's
    // applications waiting for review, its volunteer and the photo of the saplings given
    expect(before.alerts).toHaveLength(DEMO_ALERT_KINDS.length + 2 + 3);
    const second = await seed();
    expect({ inserted: second.totals.inserted, updated: second.totals.updated }).toEqual({
      inserted: 0,
      updated: 0,
    });
    expect(await written()).toEqual(before);
  });
});
