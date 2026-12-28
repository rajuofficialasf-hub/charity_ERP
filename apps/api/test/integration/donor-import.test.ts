import { randomUUID } from 'node:crypto';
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
import {
  CASH_HEADERS,
  csv,
  SSL_HEADERS,
  editedWorkbook,
  endRecordOf,
  workbook,
  XLSX,
  zip,
  zipOfZeros,
} from './support/donor-sheets.js';
import * as f from './support/fixtures.js';

// The donor sheets of a Qurbani session: upload, preview, column choice and confirm.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let finance: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

/** A Qurbani session of its own per test, so the donors of one never meet another's. */
async function session(prices = { cow_share_price: '14000', goat_price: '16000' }) {
  const { id } = await f.project(h.db, { status: 'active' });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'donors_animals', true, $3)`,
    [randomUUID(), id, JSON.stringify(prices)],
  );
  return id;
}

const upload = (
  s: Session,
  projectId: string,
  kind: 'ssl_sheet' | 'cash_form',
  body: Buffer,
  type = kind === 'ssl_sheet' ? XLSX : 'text/csv',
) =>
  api()
    .post(`/api/v1/projects/${projectId}/donor-imports`)
    .query({ kind, fileName: kind === 'ssl_sheet' ? 'ssl.xlsx' : 'cash.csv' })
    .set(bearer(s))
    .set('Content-Type', type)
    .send(body);
const confirm = (s: Session, importId: string, body: object = {}, key = randomUUID()) =>
  api()
    .post(`/api/v1/donor-imports/${importId}/confirm`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send(body);
const columns = (s: Session, importId: string, chosen: object) =>
  api().put(`/api/v1/donor-imports/${importId}/columns`).set(bearer(s)).send({ columns: chosen });

async function donorsOf(projectId: string) {
  const { rows } = await h.db.query<{
    source: string;
    transaction_id: string | null;
    name: string;
    mobile: string | null;
    mobile_unreadable: boolean;
    email: string | null;
    email_unreadable: boolean;
    amount: string;
    cow_shares: number;
    goat_count: number;
    shares_proposed: boolean;
    approval_status: string;
    approved_by_name: string | null;
    comment: string | null;
    import_batch: string | null;
  }>(
    `SELECT source, transaction_id, name, mobile, mobile_unreadable, email, email_unreadable,
            amount::text, cow_shares, goat_count, shares_proposed, approval_status,
            approved_by_name, comment, import_batch
       FROM donors WHERE project_id = $1 ORDER BY created_at, name`,
    [projectId],
  );
  return rows;
}

const SSL_ROWS = [
  ['TX-1001', 'Abdul Karim', 1712345678, 'karim@example.org', 14000, 1, null],
  ['TX-1002', 'Honorable Donor', '8801812345678', null, 98000, 7, null],
  ['TX-1003', 'Rahima Begum', null, 'rahima@example.org', 16000, null, 1],
  ['TX-1004', 'Test Traveller', '491701234567', null, 28000, 2, null],
  ['TX-1005', 'Nasir Uddin', '+8801912345678', 'NASIR@example.org', 14000, null, null],
];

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

describe('the SSL sheet', () => {
  it('previews five rows, saves five donors in one form, and adds none when imported again', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const file = await workbook(SSL_HEADERS, SSL_ROWS);
    const first = await upload(rpm, projectId, 'ssl_sheet', file);
    expect(first.status).toBe(201);
    expect(first.body.data.missing).toEqual([]);
    expect(first.body.data.summary).toMatchObject({ taken: 5, refused: 0, already: 0 });
    // an empty count is proposed from the amount at the session's price
    const nasir = first.body.data.rows.find((r: { line: number }) => r.line === 6);
    expect(nasir).toMatchObject({ cowShares: 1, goats: 0, proposed: true });
    // nothing is a donor before the confirm
    expect(await donorsOf(projectId)).toEqual([]);

    const saved = await confirm(rpm, first.body.data.id);
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ taken: 5, already: 0, refused: 0 });
    const donors = await donorsOf(projectId);
    expect(donors.map((d) => [d.transaction_id, d.mobile, d.email])).toEqual(
      expect.arrayContaining([
        ['TX-1001', '01712345678', 'karim@example.org'],
        ['TX-1002', '01812345678', null],
        ['TX-1003', null, 'rahima@example.org'],
        ['TX-1004', '+491701234567', null],
        ['TX-1005', '01912345678', 'nasir@example.org'],
      ]),
    );
    expect(
      donors.every((d) => d.source === 'ssl_sheet' && d.import_batch === first.body.data.id),
    ).toBe(true);
    // the donors keep the sheet's order, which the placement follows
    const { rows: ordered } = await h.db.query<{ transaction_id: string }>(
      `SELECT transaction_id FROM donors WHERE project_id = $1 ORDER BY created_at, id`,
      [projectId],
    );
    expect(ordered.map((d) => d.transaction_id)).toEqual([
      'TX-1001',
      'TX-1002',
      'TX-1003',
      'TX-1004',
      'TX-1005',
    ]);
    expect(donors.find((d) => d.name === 'Honorable Donor')).toMatchObject({ cow_shares: 7 });
    expect(donors.find((d) => d.transaction_id === 'TX-1005')).toMatchObject({
      cow_shares: 1,
      shares_proposed: true,
    });

    // the same sheet again: every row is already in
    const again = await upload(rpm, projectId, 'ssl_sheet', file);
    expect(again.body.data.summary).toMatchObject({ taken: 0, already: 5 });
    const none = await confirm(rpm, again.body.data.id);
    expect(none.body.data).toMatchObject({ taken: 0, already: 5, donorIds: [] });
    expect(await donorsOf(projectId)).toHaveLength(5);

    // the import keeps its counts, the file's hash and the donor ids, never a donor's details
    const { rows } = await h.db.query<{ rows: unknown; report: unknown; state: string }>(
      'SELECT rows, report, state FROM donor_imports WHERE id = $1',
      [first.body.data.id],
    );
    expect(rows[0]!.state).toBe('confirmed');
    expect(rows[0]!.rows).toBeNull();
    const kept = JSON.stringify(rows[0]!.report);
    for (const secret of ['Abdul Karim', '01712345678', 'karim@example.org', 'TX-1001'])
      expect(kept).not.toContain(secret);
  });

  it('answers a confirm replayed with its key from the first time and writes nothing more', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const preview = await upload(
      rpm,
      projectId,
      'ssl_sheet',
      await workbook(SSL_HEADERS, SSL_ROWS),
    );
    const key = randomUUID();
    const first = await confirm(rpm, preview.body.data.id, {}, key);
    const replay = await confirm(rpm, preview.body.data.id, {}, key);
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data).toEqual(first.body.data);
    expect(await donorsOf(projectId)).toHaveLength(5);
    // a new key on a saved import is refused
    const late = await confirm(rpm, preview.body.data.id);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('donor.import_confirmed');
  });

  it('keeps an email cell that is not exactly one address as written, marked, and gives no address', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cells = [
      'a@example.org, b@example.org',
      'a@example.org; b@example.org',
      'Kamal <k@example.org>',
    ];
    const rows = cells.map((email, i) => [`TX-20${i}`, `Donor ${i}`, null, email, 14000, 1, null]);
    const preview = await upload(rpm, projectId, 'ssl_sheet', await workbook(SSL_HEADERS, rows));
    expect(preview.body.data.summary.taken).toBe(3);
    await confirm(rpm, preview.body.data.id);
    const donors = await donorsOf(projectId);
    expect(donors.map((d) => [d.email, d.email_unreadable]).sort()).toEqual(
      cells.map((c) => [c, true]).sort(),
    );
  });
});

describe('the cash form', () => {
  const cashRow = (
    name: string,
    status: string,
    extra: { mobile?: string; amount?: number; purpose?: string; shares?: number | null } = {},
  ) => [
    '2026-05-20 10:00:00',
    name,
    extra.mobile ?? '01711000000',
    `${name.split(' ')[0]!.toLowerCase()}@example.org`,
    extra.amount ?? 14000,
    extra.purpose ?? 'গরুর ভাগ',
    status,
    'Office Clerk',
    status === 'Rejected' ? 'paid by mistake' : 'ok',
    extra.shares ?? null,
    null,
  ];

  it('keeps the decision, the approver as written and the comment; a rejected row gets no shares', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const file = csv(CASH_HEADERS, [
      cashRow('Salma Akter', 'Approved', { amount: 98000, purpose: 'পূর্ণ গরু' }),
      cashRow('Jamal Hossain', 'Rejected', { shares: 2 }),
    ]);
    const preview = await upload(rpm, projectId, 'cash_form', file);
    expect(preview.status).toBe(201);
    expect(preview.body.data.summary).toMatchObject({ taken: 2, cowShares: 7 });
    await confirm(rpm, preview.body.data.id);
    const donors = await donorsOf(projectId);
    expect(donors.find((d) => d.name === 'Salma Akter')).toMatchObject({
      source: 'cash_form',
      approval_status: 'approved',
      approved_by_name: 'Office Clerk',
      cow_shares: 7,
      shares_proposed: true,
    });
    expect(donors.find((d) => d.name === 'Jamal Hossain')).toMatchObject({
      approval_status: 'rejected',
      comment: 'paid by mistake',
      cow_shares: 0,
      goat_count: 0,
    });
  });

  it('reports a renamed needed column missing and reads the rows once it is chosen', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const renamed = CASH_HEADERS.map((c) => (c === 'Approved Status' ? 'অনুমোদন' : c));
    const preview = await upload(
      rpm,
      projectId,
      'cash_form',
      csv(renamed, [cashRow('Rafiq Islam', 'Approved')]),
    );
    expect(preview.body.data.missing).toEqual(['approvalStatus']);
    expect(preview.body.data.rows).toEqual([]);
    const early = await confirm(rpm, preview.body.data.id);
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('donor.import_columns_missing');

    const chosen = await columns(rpm, preview.body.data.id, { approvalStatus: 6 });
    expect(chosen.status).toBe(200);
    expect(chosen.body.data.missing).toEqual([]);
    expect(chosen.body.data.summary.taken).toBe(1);
    // a column past the sheet's last is refused
    const beyond = await columns(rpm, preview.body.data.id, { comment: 40 });
    expect(beyond.status).toBe(422);
  });

  it('skips a row equal to a cash donor already in, unless the confirm marks it as new', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const row = cashRow('Habib Rahman', 'Approved');
    const first = await upload(rpm, projectId, 'cash_form', csv(CASH_HEADERS, [row]));
    await confirm(rpm, first.body.data.id);

    const second = await upload(rpm, projectId, 'cash_form', csv(CASH_HEADERS, [row]));
    expect(second.body.data.rows[0]).toMatchObject({ line: 2, status: 'probably' });
    const skipped = await confirm(rpm, second.body.data.id);
    expect(skipped.body.data).toMatchObject({ taken: 0, probablySkipped: 1 });
    expect(await donorsOf(projectId)).toHaveLength(1);

    const third = await upload(rpm, projectId, 'cash_form', csv(CASH_HEADERS, [row]));
    const marked = await confirm(rpm, third.body.data.id, { newLines: [2] });
    expect(marked.body.data).toMatchObject({ takenAsNew: 1, probablySkipped: 0 });
    expect(await donorsOf(projectId)).toHaveLength(2);
  });
});

describe('what the import refuses', () => {
  it('refuses a body over 2 MB, a workbook that is not a zip, and a sheet of over 5000 rows', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const big = await upload(rpm, projectId, 'ssl_sheet', Buffer.alloc(2 * 1024 * 1024 + 10, 1));
    expect(big.status).toBe(413);
    const notZip = await upload(rpm, projectId, 'ssl_sheet', Buffer.from('not a workbook at all'));
    expect(notZip.status).toBe(400);
    expect(notZip.body.error.code).toBe('donor.import_unreadable');
    const many = Array.from({ length: 5001 }, (_, i) => cashRow(`Donor ${i}`));
    const tooMany = await upload(rpm, projectId, 'cash_form', csv(CASH_HEADERS, many));
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.code).toBe('donor.import_too_many_rows');
    const otherType = await upload(rpm, projectId, 'ssl_sheet', Buffer.from('x'), 'image/png');
    expect(otherType.status).toBe(415);

    function cashRow(name: string) {
      return ['', name, '', '', 14000, 'গরুর ভাগ', 'Approved', '', '', 1, ''];
    }
  });

  it('refuses a workbook whose zip expands past 20 MB, or expands past what its directory names, before reading it', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const bomb = await upload(rpm, projectId, 'ssl_sheet', zipOfZeros(21 * 1024 * 1024));
    expect(bomb.status).toBe(400);
    expect(bomb.body.error.code).toBe('donor.import_unreadable');
    const liar = await upload(rpm, projectId, 'ssl_sheet', zipOfZeros(5 * 1024 * 1024, 100));
    expect(liar.status).toBe(400);
    expect(liar.body.error.code).toBe('donor.import_unreadable');
  });

  it('refuses the Finance Team, and an RPM of another region on that session and its import', async () => {
    const projectId = await session();
    const file = await workbook(SSL_HEADERS, SSL_ROWS);
    const byFinance = await upload(await as(finance), projectId, 'ssl_sheet', file);
    expect(byFinance.status).toBe(403);

    const rangpur = await as(world.users.rpmRangpur);
    const outside = await upload(rangpur, projectId, 'ssl_sheet', file);
    expect(outside.status).toBe(404);
    const preview = await upload(await as(world.users.rpmDhaka), projectId, 'ssl_sheet', file);
    expect((await columns(rangpur, preview.body.data.id, { email: 3 })).status).toBe(404);
    expect((await confirm(rangpur, preview.body.data.id)).status).toBe(404);
    expect(await donorsOf(projectId)).toEqual([]);
  });

  it('refuses a session without the donors and animals component', async () => {
    const projectId = await session();
    await h.db.query(`UPDATE project_components SET enabled = false WHERE project_id = $1`, [
      projectId,
    ]);
    const res = await upload(
      await as(world.users.rpmDhaka),
      projectId,
      'ssl_sheet',
      await workbook(SSL_HEADERS, SSL_ROWS),
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('donor.not_donor_project');
  });

  it('answers 410 to a preview past its week, and the sweep clears its rows', async () => {
    const projectId = await session();
    const preview = await upload(
      await as(world.users.rpmDhaka),
      projectId,
      'ssl_sheet',
      await workbook(SSL_HEADERS, SSL_ROWS),
    );
    h.clock.advance(8 * 86_400_000);
    const rpm = await as(world.users.rpmDhaka);
    const late = await confirm(rpm, preview.body.data.id);
    expect(late.status).toBe(410);
    expect(late.body.error.code).toBe('donor.import_expired');
    await h.container.donorImportSweep.run();
    const { rows } = await h.db.query<{ rows: unknown; state: string }>(
      'SELECT rows, state FROM donor_imports WHERE id = $1',
      [preview.body.data.id],
    );
    expect(rows[0]).toEqual({ rows: null, state: 'expired' });
    expect(await donorsOf(projectId)).toEqual([]);
  });
});

describe('crafted files and the edges of the import', () => {
  const plain = (names: string[]) =>
    zip(names.map((name) => ({ name, data: Buffer.from('<x/>') })));

  it('refuses a zip whose directory lists more entries than its end record, a shifted directory, and a split zip', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const send = (body: Buffer) => upload(rpm, projectId, 'ssl_sheet', body);
    // the end record names one entry while the directory holds two
    const hidden = plain(['a.xml', 'b.xml']);
    const end = endRecordOf(hidden);
    hidden.writeUInt16LE(1, end + 8);
    hidden.writeUInt16LE(1, end + 10);
    // the directory starts later than the end record says, so it ends before the record
    const shifted = plain(['a.xml']);
    const at = endRecordOf(shifted);
    shifted.writeUInt32LE(shifted.readUInt32LE(at + 12) - 4, at + 12);
    // a disk number other than 0 sends some readers to another directory
    const split = plain(['a.xml']);
    split.writeUInt16LE(0xffff, endRecordOf(split) + 4);
    for (const body of [hidden, shifted, split]) {
      const res = await send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('donor.import_unreadable');
    }
  });

  it('reads a small workbook whose sheet names a validation and a merge over the whole sheet without building them', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const file = await editedWorkbook(SSL_HEADERS, SSL_ROWS.slice(0, 2), (xml) =>
      xml.replace(
        '</worksheet>',
        '<mergeCells count="1"><mergeCell ref="J5:XFD1048576"/></mergeCells>' +
          '<dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="A1:XFD1048576">' +
          '<formula1>"a,b"</formula1></dataValidation></dataValidations></worksheet>',
      ),
    );
    const res = await upload(rpm, projectId, 'ssl_sheet', file);
    expect(res.status).toBe(201);
    expect(res.body.data.summary.taken).toBe(2);
  });

  it('does not count styled empty rows below the donors, and drops a NUL character', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const styled = await editedWorkbook(SSL_HEADERS, SSL_ROWS.slice(0, 2), (xml) =>
      xml.replace('</sheetData>', '<row r="12000" s="1" customFormat="1"/></sheetData>'),
    );
    const res = await upload(rpm, projectId, 'ssl_sheet', styled);
    expect(res.status).toBe(201);
    expect(res.body.data.summary.taken).toBe(2);

    const withNul = csv(CASH_HEADERS, [
      ['', 'Mina\u0000 Akter', '', '', 14000, 'গরুর ভাগ', 'Approved', '', '', 1, ''],
    ]);
    const nul = await upload(rpm, projectId, 'cash_form', withNul);
    expect(nul.status).toBe(201);
    expect(nul.body.data.rows[0].name).toBe('Mina Akter');
  });

  it('refuses a confirm after the session changed its prices, until the preview is read again', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const preview = await upload(
      rpm,
      projectId,
      'ssl_sheet',
      await workbook(SSL_HEADERS, SSL_ROWS),
    );
    await h.db.query(
      `UPDATE project_components SET settings = '{"cow_share_price":"15000","goat_price":"16000"}'
        WHERE project_id = $1`,
      [projectId],
    );
    const refused = await confirm(rpm, preview.body.data.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('donor.import_prices_changed');
    const again = await columns(rpm, preview.body.data.id, {});
    expect(again.body.data.prices.cowShare).toBe('15000');
    expect((await confirm(rpm, preview.body.data.id)).status).toBe(200);
  });

  it('asks for a token, an Idempotency-Key on the confirm, and a session that is not closed', async () => {
    const projectId = await session();
    const file = await workbook(SSL_HEADERS, SSL_ROWS);
    const anonymous = await api()
      .post(`/api/v1/projects/${projectId}/donor-imports`)
      .query({ kind: 'ssl_sheet', fileName: 'ssl.xlsx' })
      .set('Content-Type', XLSX)
      .send(file);
    expect(anonymous.status).toBe(401);
    const rpm = await as(world.users.rpmDhaka);
    const preview = await upload(rpm, projectId, 'ssl_sheet', file);
    const keyless = await api()
      .post(`/api/v1/donor-imports/${preview.body.data.id}/confirm`)
      .set(bearer(rpm))
      .send({});
    expect(keyless.status).toBe(422);
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [projectId]);
    const closed = await upload(rpm, projectId, 'ssl_sheet', file);
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('project.read_only');
  });

  it('saves a sheet of 5000 donors in one confirm', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const rows = Array.from({ length: 5000 }, (_, i) => [
      `TX-${i}`,
      `Donor ${i}`,
      null,
      null,
      14000,
      1,
      null,
    ]);
    const preview = await upload(rpm, projectId, 'ssl_sheet', csv(SSL_HEADERS, rows), 'text/csv');
    expect(preview.body.data.summary.taken).toBe(5000);
    const saved = await confirm(rpm, preview.body.data.id);
    expect(saved.status).toBe(200);
    expect(saved.body.data.donorIds).toHaveLength(5000);
  }, 120_000);
});
