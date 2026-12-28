import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessWorld } from './support/access-fixtures.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import * as f from './support/fixtures.js';

// The donor list of a Qurbani session as an Excel file: each donor with their animals, shares and
// the state of every message, for the officials who read the donors only, and a donor's own words
// never read as a formula. Made-up donors only.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let finance: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

const COLUMNS = ['name', 'source', 'amount', 'cow_shares', 'animals', 'messages', 'mobile'];

/** A Qurbani session of Dhaka with one hand-entered donor holding two shares of cow 1. */
async function session() {
  const { id } = await f.project(h.db, { status: 'active' });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'donors_animals', true, $3)`,
    [randomUUID(), id, JSON.stringify({ cow_share_price: '14000', goat_price: '16000' })],
  );
  const rpm = await as(world.users.rpmDhaka);
  const made = await api()
    .post(`/api/v1/projects/${id}/donors`)
    .set(bearer(rpm))
    .set('Idempotency-Key', randomUUID())
    .send({
      name: 'Jamila Khatun',
      mobile: '01712000111',
      email: 'jamila@example.org',
      amount: '28000',
      purpose: 'cow_share',
      cowShares: 2,
      goats: 0,
    });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const donorId = made.body.data.id as string;
  const animalId = randomUUID();
  await h.db.query(
    `INSERT INTO animals (id, project_id, type, number, total_shares, flow_state)
     VALUES ($1, $2, 'cow', 1, 7, 'notified')`,
    [animalId, id],
  );
  await h.db.query(
    `INSERT INTO animal_shares (id, animal_id, donor_id, shares) VALUES ($1, $2, $3, 2)`,
    [randomUUID(), animalId, donorId],
  );
  await h.db.query(
    `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status, sent_at)
     VALUES ($1, $2, $3, 'pre_notification', 'email', 'sent', now()),
            ($4, $2, $3, 'pre_notification', 'sms', 'failed', NULL)`,
    [randomUUID(), donorId, animalId, randomUUID()],
  );
  await h.db.query(`UPDATE donors SET placed_at = now() WHERE id = $1`, [donorId]);
  return { projectId: id, donorId };
}

const ask = (s: Session, projectId: string, columns = COLUMNS) =>
  api()
    .post('/api/v1/exports')
    .set(bearer(s))
    .send({ kind: 'donors', format: 'xlsx', columns, filters: {}, projectId });

/** The first sheet of a finished export, read back from storage. */
async function sheetOf(s: Session, jobId: string) {
  await h.container.exportRunner.run(jobId, 0);
  const done = await api().get(`/api/v1/exports/${jobId}`).set(bearer(s));
  expect(done.body.data.status, JSON.stringify(done.body.data)).toBe('done');
  const file = await h.db.query<{ object_key: string }>(
    'SELECT object_key FROM files WHERE id = $1',
    [done.body.data.fileId],
  );
  const body = await h.container.storage.get('exports', file.rows[0]!.object_key);
  const chunks: Buffer[] = [];
  for await (const chunk of body as Readable) chunks.push(chunk as Buffer);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.concat(chunks) as unknown as ArrayBuffer);
  return book.worksheets[0]!;
}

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
afterAll(async () => h.close());

describe('the donor list export', () => {
  it('gives the RPM the session’s donors with their animals, shares and message states', async () => {
    const { projectId } = await session();
    const rpm = await as(world.users.rpmDhaka);
    const columns = await api()
      .get(`/api/v1/exports/columns?list=donors&projectId=${projectId}`)
      .set(bearer(rpm));
    expect(columns.status, JSON.stringify(columns.body)).toBe(200);
    expect((columns.body.data.columns as { id: string }[]).map((c) => c.id)).toContain('mobile');
    const made = await ask(rpm, projectId);
    expect(made.status, JSON.stringify(made.body)).toBe(202);
    expect(made.body.data).toMatchObject({ kind: 'donors', rowsTotal: 1 });
    const sheet = await sheetOf(rpm, made.body.data.id);
    const header = (sheet.getRow(1).values as unknown[]).slice(1);
    expect(header).toEqual(['নাম', 'উৎস', 'টাকা', 'গরুর ভাগ', 'পশু ও ভাগ', 'বার্তা', 'মোবাইল']);
    const row = (sheet.getRow(2).values as unknown[]).slice(1);
    expect(row[0]).toBe('Jamila Khatun');
    expect(row[1]).toBe('হাতে লেখা');
    expect(row[2]).toBe(28000);
    expect(row[3]).toBe(2);
    expect(String(row[4])).toBe('গরু-1 (2 ভাগ)');
    expect(String(row[5])).toContain('গরু-1 · আগাম বার্তা (ইমেইল): পাঠানো হয়েছে');
    expect(String(row[5])).toContain('গরু-1 · আগাম বার্তা (SMS): পাঠানো যায়নি');
    expect(row[6]).toBe('01712000111');
  });

  it('is refused to the Finance Team, who do not read the donors', async () => {
    const { projectId } = await session();
    const res = await ask(await as(finance), projectId);
    expect(res.status).toBe(403);
    const columns = await api()
      .get(`/api/v1/exports/columns?list=donors&projectId=${projectId}`)
      .set(bearer(await as(finance)));
    expect(columns.status).toBe(403);
  });

  it('is refused to the RPM of another region, for whom the session does not exist', async () => {
    const { projectId } = await session();
    const res = await ask(await as(world.users.rpmRangpur), projectId);
    expect(res.status).toBe(404);
    const jobs = await h.db.query(
      `SELECT 1 FROM export_jobs WHERE requested_by = $1 AND kind = 'donors'`,
      [world.users.rpmRangpur],
    );
    expect(jobs.rowCount).toBe(0);
  });

  it('writes a donor name that starts with "=" as text, never as a formula', async () => {
    const { projectId, donorId } = await session();
    await h.db.query(`UPDATE donors SET name = $2 WHERE id = $1`, [
      donorId,
      '=HYPERLINK("http://x.example.org","click")',
    ]);
    const rpm = await as(world.users.rpmDhaka);
    const made = await ask(rpm, projectId, ['name']);
    expect(made.status, JSON.stringify(made.body)).toBe(202);
    const sheet = await sheetOf(rpm, made.body.data.id);
    const cell = sheet.getRow(2).getCell(1);
    expect(cell.type).toBe(ExcelJS.ValueType.String);
    expect(cell.formula).toBeUndefined();
    expect(cell.value).toBe('=HYPERLINK("http://x.example.org","click")');
  });
});
