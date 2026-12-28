import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../seed/run.js';
import { prismaClientFor } from '../../src/core/prisma.service.js';
import { expectSqlError, SQLSTATE } from './support/expect-sql.js';
import {
  application,
  beneficiary,
  fakeMobile,
  fakeNid,
  locationTree,
  project,
  projectRow,
  user,
  volunteer,
} from './support/fixtures.js';
import {
  createDatabase,
  dropDatabase,
  migrationDirs,
  MIGRATIONS_DIR,
  newClient,
  runMigrations,
  uniqueName,
  urlFor,
} from './support/db.js';

// Reversible migrations (docs/testing/TEST_STRATEGY.md, "Data integrity"). The round trip runs on a
// database holding the base and demo seed, so down.sql is proven to work with data.
const created: string[] = [];
afterAll(async () => {
  for (const name of created) await dropDatabase(name);
});

async function freshDatabase(prefix: string): Promise<string> {
  const name = uniqueName(prefix);
  await createDatabase(name);
  created.push(name);
  return name;
}

/** Catalog snapshot of the public schema: everything a migration can create. */
async function snapshot(database: string): Promise<Record<string, string[]>> {
  const client = newClient(urlFor(database));
  await client.connect();
  try {
    const q = async (sql: string) =>
      (await client.query(sql)).rows.map((r) => Object.values(r).join(' | ')).sort();
    return {
      relations: await q(
        `SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S')`,
      ),
      columns: await q(
        `SELECT table_name, column_name, data_type, is_nullable, coalesce(column_default, ''), coalesce(generation_expression, '') FROM information_schema.columns WHERE table_schema = 'public'`,
      ),
      constraints: await q(
        `SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace`,
      ),
      indexes: await q(
        `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'`,
      ),
      triggers: await q(
        `SELECT tgrelid::regclass::text, tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal`,
      ),
      functions: await q(
        `SELECT p.proname, md5(p.prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'`,
      ),
      extensions: await q(`SELECT extname FROM pg_extension WHERE extname <> 'plpgsql'`),
    };
  } finally {
    await client.end();
  }
}

describe('migrations', () => {
  it('every migration folder has a migration.sql and a non-empty hand-written down.sql', () => {
    const dirs = migrationDirs();
    expect(dirs.length).toBeGreaterThan(0);
    for (const dir of dirs) {
      expect(existsSync(join(MIGRATIONS_DIR, dir, 'migration.sql')), `${dir}/migration.sql`).toBe(
        true,
      );
      const down = join(MIGRATIONS_DIR, dir, 'down.sql');
      expect(existsSync(down), `${dir}/down.sql`).toBe(true);
      expect(
        readFileSync(down, 'utf8').replace(/--.*$/gm, '').trim().length,
        `${dir}/down.sql is empty`,
      ).toBeGreaterThan(0);
    }
  });

  it('up, down and up again leave the identical schema; down removes everything, also with seed data', async () => {
    const db = await freshDatabase('rt');
    const empty = await snapshot(db);
    await runMigrations(db, 'up');
    const first = await snapshot(db);
    expect((first.relations ?? []).length).toBeGreaterThan(91);
    const prisma = prismaClientFor(urlFor(db));
    try {
      const report = await runSeed(prisma, ['base', 'demo'], {
        NODE_ENV: 'test',
        DATABASE_URL: urlFor(db),
      });
      expect(report.totals.inserted).toBeGreaterThan(700);
    } finally {
      await prisma.$disconnect();
    }
    // the demo's winter series has a second session, and the series' reverse stops while two
    // sessions share a code (docs/database/DATABASE_SCHEMA.md, the project series migration):
    // the earlier session is first given a code of its own, the step that reverse names
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      await client.query(`UPDATE projects SET code = 'WNTA' WHERE code = 'WNT' AND year = 2025`);
      // two demo sessions of the Dhaka division open the same kind of alert on the division, and
      // the alerts' reverse stops while two open alerts share a kind and a subject across
      // sessions: the later of each pair is resolved first, the step that reverse names
      await client.query(
        `UPDATE alerts a SET status = 'resolved'
          WHERE a.status <> 'resolved' AND EXISTS (
            SELECT 1 FROM alerts b
             WHERE b.status <> 'resolved' AND b.kind = a.kind AND b.subject_type = a.subject_type
               AND b.subject_id IS NOT DISTINCT FROM a.subject_id AND b.id < a.id)`,
      );
      // the demo's ready form: the ready forms' reverse stops while one exists, so it is taken
      // away first, the step it names; its published rows are guarded against change, so the
      // guards rest for the delete only
      const guarded = ['form_versions', 'form_sections', 'form_fields', 'field_options'];
      const ready = `SELECT id FROM forms WHERE project_id IS NULL AND kind <> 'library'`;
      const versions = `SELECT id FROM form_versions WHERE form_id IN (${ready})`;
      const sections = `SELECT id FROM form_sections WHERE form_version_id IN (${versions})`;
      for (const table of guarded) await client.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
      await client.query(
        `DELETE FROM field_options WHERE form_field_id IN
           (SELECT id FROM form_fields WHERE form_section_id IN (${sections}))`,
      );
      await client.query(`DELETE FROM form_fields WHERE form_section_id IN (${sections})`);
      await client.query(`DELETE FROM form_sections WHERE form_version_id IN (${versions})`);
      await client.query(`DELETE FROM form_versions WHERE form_id IN (${ready})`);
      await client.query(`DELETE FROM forms WHERE id IN (${ready})`);
      for (const table of guarded) await client.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
      // the demo's money holds a draft and a sent-back claim and ledger rows of the new references,
      // which the money ledger's reverse refuses once its checks are back: they go first, the step
      // that reverse names; the ledger is append-only, so its guard rests for the delete only
      const unsent = `SELECT id FROM expense_claims WHERE status IN ('draft', 'returned')`;
      await client.query(`DELETE FROM expense_items WHERE expense_claim_id IN (${unsent})`);
      await client.query(`DELETE FROM expense_claims WHERE id IN (${unsent})`);
      // the demo's Qurbani donors were placed in animals and come from the cash form, which the
      // donors' reverse refuses (a re-apply would place a donor twice): the donors, their animals and
      // their messages go first, the step that reverse names
      await client.query(`DELETE FROM donor_messages`);
      await client.query(`DELETE FROM animal_shares`);
      await client.query(`DELETE FROM animals`);
      await client.query(`DELETE FROM donors`);
      await client.query(`ALTER TABLE budget_ledger DISABLE TRIGGER USER`);
      await client.query(`DELETE FROM budget_ledger`);
      await client.query(`ALTER TABLE budget_ledger ENABLE TRIGGER USER`);
    } finally {
      await client.end();
    }
    await runMigrations(db, 'down');
    expect(await snapshot(db)).toEqual(empty);
    await runMigrations(db, 'up');
    expect(await snapshot(db)).toEqual(first);
  });

  it('each later migration down.sql restores the schema of the migration before it', async () => {
    const dirs = migrationDirs();
    const db = await freshDatabase('step');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      await apply(dirs[0]!, 'migration.sql');
      for (const dir of dirs.slice(1)) {
        const before = await snapshot(db);
        await apply(dir, 'migration.sql');
        // a migration marked as data only must leave the schema exactly as it was
        const dataOnly = readFileSync(
          join(MIGRATIONS_DIR, dir, 'migration.sql'),
          'utf8',
        ).startsWith('-- Data only:');
        if (dataOnly) expect(await snapshot(db), `${dir} is data only`).toEqual(before);
        else expect(await snapshot(db), `${dir} changes the schema`).not.toEqual(before);
        await apply(dir, 'down.sql');
        expect(await snapshot(db), `${dir}/down.sql`).toEqual(before);
        await apply(dir, 'migration.sql');
      }
    } finally {
      await client.end();
    }
    // every migration up, down and up again with a snapshot each time: the time grows with each
    // new migration (about 45 s alone with 57 of them), more on a loaded machine
  }, 240_000);

  it('the registration drafts down.sql removes contact-change codes and staff photo links and keeps the rest', async () => {
    const db = await freshDatabase('regdown');
    await runMigrations(db, 'up');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const otp = (purpose: string) =>
        client.query(
          `INSERT INTO otp_codes (id, purpose, channel, address_hash, code_hash, expires_at) VALUES (gen_random_uuid(), $1, 'sms', 'h', 'c', now())`,
          [purpose],
        );
      await otp('contact_change');
      await otp('registration');
      const file = (
        await client.query(
          `INSERT INTO files (id, bucket, storage_driver, object_key, kind, mime, size_bytes, sha256, source) VALUES (gen_random_uuid(), 'profiles', 'nas', 'k/1.jpg', 'profile_photo', 'image/jpeg', 10, $1, 'gallery') RETURNING id`,
          ['a'.repeat(64)],
        )
      ).rows[0].id as string;
      for (const entity of ['user', 'volunteer'])
        await client.query(
          `INSERT INTO file_links (id, file_id, entity_type, entity_id, slot) VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 'photo')`,
          [file, entity],
        );
      // the later migration first, as a rollback would
      for (const dir of [
        '20261013000000_registration_draft_channels',
        '20261012000000_registration_drafts',
      ])
        await client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'down.sql'), 'utf8'));
      const rows = async (sql: string) => (await client.query(sql)).rows.map((r) => r.v as string);
      expect(await rows('SELECT purpose AS v FROM otp_codes')).toEqual(['registration']);
      expect(await rows('SELECT entity_type AS v FROM file_links')).toEqual(['volunteer']);
      expect(await rows('SELECT id AS v FROM files')).toEqual([file]);
    } finally {
      await client.end();
    }
  });

  it('the down.sql of the kept prior state gives the applications a project close closed their states back', async () => {
    const db = await freshDatabase('closedfrom');
    await runMigrations(db, 'up');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const loc = await locationTree(client);
      const ctx = { project: await project(client), loc };
      const draft = await application(client, ctx, {
        status: 'closed',
        closed_from_status: 'draft',
      });
      const running = await application(client, ctx, {
        beneficiary_id: await beneficiary(client, loc),
        status: 'closed',
        outcome: 'not_distributed',
        closed_from_status: 'implementation',
      });
      await client.query(
        readFileSync(
          join(MIGRATIONS_DIR, '20261117160000_application_closed_from', 'down.sql'),
          'utf8',
        ),
      );
      const { rows } = await client.query<{ id: string; status: string; outcome: string | null }>(
        'SELECT id, status, outcome FROM applications WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[draft, running]],
      );
      expect(Object.fromEntries(rows.map((r) => [r.id, [r.status, r.outcome]]))).toEqual({
        [draft]: ['draft', null],
        [running]: ['implementation', null],
      });
    } finally {
      await client.end();
    }
  });

  it('the beneficiary master migration numbers existing profiles in the order they were created', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261020160000_beneficiary_master');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('benno');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql' = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      // created out of id order, so the numbers must follow the creation time
      const late = await beneficiary(client, loc, { created_at: '2026-10-03T00:00:00Z' });
      const early = await beneficiary(client, loc, { created_at: '2026-10-01T00:00:00Z' });
      const middle = await beneficiary(client, loc, { created_at: '2026-10-02T00:00:00Z' });
      const before = (await client.query('SELECT id, updated_at FROM beneficiaries ORDER BY id'))
        .rows;
      await apply(dirs[at]!);
      const numbers = async () =>
        Object.fromEntries(
          (await client.query('SELECT id, ben_no FROM beneficiaries')).rows.map((r) => [
            r.id as string,
            r.ben_no as number,
          ]),
        );
      expect(await numbers()).toEqual({ [early]: 1, [middle]: 2, [late]: 3 });
      // numbering is not an edit of the profile
      expect(
        (await client.query('SELECT id, updated_at FROM beneficiaries ORDER BY id')).rows,
      ).toEqual(before);
      const next = await beneficiary(client, loc);
      expect((await numbers())[next]).toBe(4);
      const indexes = async () =>
        (
          await client.query(
            `SELECT indexname AS v FROM pg_indexes WHERE tablename = 'beneficiaries' AND indexname LIKE 'beneficiaries_dup_%'`,
          )
        ).rows
          .map((r) => r.v as string)
          .sort();
      expect(await indexes()).toEqual([
        'beneficiaries_dup_name_dob_union_idx',
        'beneficiaries_dup_name_father_mobile_idx',
      ]);
      await apply(dirs[at]!, 'down.sql');
      expect(await indexes()).toEqual([]);
      expect(
        (await client.query(`SELECT to_regclass('beneficiary_merge_dismissals') AS t`)).rows[0].t,
      ).toBeNull();
    } finally {
      await client.end();
    }
  });

  it('the help counters migration counts everyone by the shared rule, merges included, without stamping a profile', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261115120000_beneficiary_help_counters');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('help');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql' = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const y2025 = [await project(client, { year: 2025 }), await project(client, { year: 2025 })];
      const y2026 = [await project(client, { year: 2026 }), await project(client, { year: 2026 })];
      const approvedAt = new Date().toISOString();
      const apply_ = (
        p: Awaited<ReturnType<typeof project>>,
        beneficiaryId: string,
        over: Record<string, unknown> = {},
      ) =>
        application(
          client,
          { project: p, loc },
          { beneficiary_id: beneficiaryId, status: 'approved', approved_at: approvedAt, ...over },
        );
      const twice = await beneficiary(client, loc);
      await apply_(y2025[0]!, twice);
      await apply_(y2025[1]!, twice, { status: 'completed', outcome: 'distributed' });
      await apply_(y2026[0]!, twice);
      // closed: counted only when approved before the close and delivered
      await apply_(y2026[1]!, twice, { status: 'closed', outcome: 'not_distributed' });
      const never = await beneficiary(client, loc);
      await apply_(y2025[0]!, never, { status: 'rejected', approved_at: null });
      await apply_(y2026[0]!, never, { status: 'closed', approved_at: null });
      // a merge left one application on the retired profile; it counts for the kept one too
      const keptOne = await beneficiary(client, loc);
      const retired = await beneficiary(client, loc);
      await apply_(y2026[1]!, keptOne);
      const left = await apply_(y2026[1]!, retired, { status: 'closed', outcome: null });
      const proposer = await user(client);
      await client.query(
        `INSERT INTO profile_merges (id, kept_id, merged_id, status, reason, proposed_by, merged_by, merged_at, snapshot)
         VALUES (gen_random_uuid(), $1, $2, 'merged', 'একই মানুষ', $3, $3, now(), $4)`,
        [keptOne, retired, proposer, JSON.stringify({ moved: {}, leftBehind: [left] })],
      );
      await client.query('UPDATE beneficiaries SET merged_into_id = $1 WHERE id = $2', [
        keptOne,
        retired,
      ]);
      const stamps = async () =>
        (await client.query('SELECT id, updated_at FROM beneficiaries ORDER BY id')).rows;
      const before = await stamps();
      await apply(dirs[at]!);
      const counters = Object.fromEntries(
        (
          await client.query('SELECT id, help_count, max_helps_in_year FROM beneficiaries')
        ).rows.map((r) => [
          r.id as string,
          [r.help_count as number, r.max_helps_in_year as number],
        ]),
      );
      expect(counters[twice]).toEqual([3, 2]);
      expect(counters[never]).toEqual([0, 0]);
      expect(counters[keptOne]).toEqual([2, 2]);
      expect(counters[retired]).toEqual([1, 1]);
      // counting is not an edit of the profile
      expect(await stamps()).toEqual(before);
      await apply(dirs[at]!, 'down.sql');
      const columns = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'beneficiaries' AND column_name IN ('help_count', 'max_helps_in_year')`,
      );
      expect(columns.rows).toEqual([]);
      // the update stamp follows every edit again after the rollback
      await client.query(`UPDATE beneficiaries SET village = 'অন্য গ্রাম' WHERE id = $1`, [never]);
      const after = (
        await client.query('SELECT updated_at FROM beneficiaries WHERE id = $1', [never])
      ).rows[0].updated_at as Date;
      const old = before.find((r) => r.id === never)!.updated_at as Date;
      expect(after.getTime()).toBeGreaterThan(old.getTime());
    } finally {
      await client.end();
    }
  });

  it('the project series migration makes every existing project the one session of its own series, and down gives the projects back', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261116120000_project_series');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('series');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql' = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const maker = await user(client);
      // every state a project can be in, three years, and two projects of one program
      const draft = await project(client, { year: 2027, created_by: maker, updated_by: maker });
      const active = await project(client, {
        year: 2026,
        status: 'active',
        name_bn: 'শীতবস্ত্র বিতরণ 2026',
        name_en: 'Winter Clothing 2026',
        created_at: '2026-01-05T00:00:00Z',
      });
      const closing = await project(client, { year: 2026, status: 'closing' });
      const closed = await project(client, {
        year: 2025,
        status: 'closed',
        program_id: active.program,
      });
      const cancelled = await project(client, {
        year: 2026,
        status: 'cancelled',
        cancelled_at: '2026-02-01T00:00:00Z',
      });
      const all = [draft, active, closing, closed, cancelled].map((p) => p.id);
      // an application keeps its project and its number
      const loc = await locationTree(client);
      const entry = await application(
        client,
        { project: active, loc },
        { app_no: 'TST-2026-00001', beneficiary_id: await beneficiary(client, loc) },
      );
      const PROJECT =
        'id, program_id, code, year, name_bn, name_en, status, created_at, created_by, updated_at, updated_by';
      const projects = async () =>
        (await client.query(`SELECT ${PROJECT} FROM projects ORDER BY id`)).rows;
      const seriesCount = async () =>
        (await client.query('SELECT count(*)::int AS n FROM project_series')).rows[0].n as number;
      const before = await projects();
      expect(before).toHaveLength(5);

      await apply(dirs[at]!);
      // nothing a project held has changed, its update stamp included
      expect(await projects()).toEqual(before);
      const sessions = (
        await client.query(
          `SELECT p.id, p.series_id, p.period_from::text, p.period_to::text,
                  s.description_bn, s.description_en
             FROM projects p JOIN project_series s ON s.id = p.series_id ORDER BY p.id`,
        )
      ).rows;
      expect(sessions).toHaveLength(5);
      for (const row of sessions) {
        const p = before.find((b) => b.id === row.id)!;
        // the series is the project's own: its id, program, code, names and audit columns
        expect(row.series_id).toBe(p.id);
        expect(row.period_from).toBe(`${p.year}-01-01`);
        expect(row.period_to).toBe(`${p.year}-12-31`);
        expect([row.description_bn, row.description_en]).toEqual([null, null]);
        const series = (
          await client.query(
            `SELECT id, program_id, code, name_bn, name_en, created_at, created_by, updated_at, updated_by FROM project_series WHERE id = $1`,
            [row.series_id],
          )
        ).rows[0];
        expect(series).toEqual({
          id: p.id,
          program_id: p.program_id,
          code: p.code,
          name_bn: p.name_bn,
          name_en: p.name_en,
          created_at: p.created_at,
          created_by: p.created_by,
          updated_at: p.updated_at,
          updated_by: p.updated_by,
        });
      }
      expect(await seriesCount()).toBe(5);
      expect(
        (await client.query('SELECT project_id, app_no FROM applications WHERE id = $1', [entry]))
          .rows,
      ).toEqual([{ project_id: active.id, app_no: 'TST-2026-00001' }]);
      expect(
        (await client.query('SELECT description_bn, description_en FROM programs')).rows.every(
          (r) => r.description_bn === null && r.description_en === null,
        ),
      ).toBe(true);

      // the next year of the same project: a second session of the series, with its code
      const code = before.find((b) => b.id === active.id)!.code as string;
      const next = await projectRow(client, {
        id: randomUUID(),
        program_id: active.program,
        series_id: active.id,
        code,
        year: 2027,
        period_from: '2027-06-01',
        period_to: '2028-07-31',
        name_bn: 'শীতবস্ত্র বিতরণ 2026',
        name_en: 'Winter Clothing 2026',
        workflow_definition_id: active.workflow,
        workflow_version: 1,
      });

      // two sessions now share a code, which no two projects could before: down stops, whole
      await expectSqlError(
        apply(dirs[at]!, 'down.sql'),
        SQLSTATE.uniqueViolation,
        new RegExp(`project_series_in_use.*${code}`),
      );
      expect(await seriesCount()).toBe(5);
      expect(
        (await client.query('SELECT series_id FROM projects WHERE id = $1', [next])).rows,
      ).toEqual([{ series_id: active.id }]);
      // cancelling the later session frees nothing, since a cancelled session keeps its code
      await client.query(
        `UPDATE projects SET status = 'cancelled', cancelled_at = now() WHERE id = $1`,
        [next],
      );
      await expectSqlError(apply(dirs[at]!, 'down.sql'), SQLSTATE.uniqueViolation);
      // with a code of its own it is a project like the others again
      await client.query(`UPDATE projects SET code = 'TSTNEXT' WHERE id = $1`, [next]);
      const stamps = async () =>
        (await client.query('SELECT id, updated_at FROM projects ORDER BY id')).rows;
      const stamped = await stamps();
      await apply(dirs[at]!, 'down.sql');
      expect(
        (await client.query(`SELECT to_regclass('project_series') AS t`)).rows[0].t,
      ).toBeNull();
      const columns = await client.query(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE (table_name = 'projects' AND column_name IN ('series_id', 'period_from', 'period_to'))
             OR (table_name = 'programs' AND column_name IN ('description_bn', 'description_en'))`,
      );
      expect(columns.rows).toEqual([]);
      // the five projects are as they were before the migration, and the sixth stays a project
      expect((await projects()).filter((p) => all.includes(p.id as string))).toEqual(before);
      expect(await stamps()).toEqual(stamped);
      expect((await projects()).map((p) => p.id)).toContain(next);
      // a code is unique across all projects again
      await expectSqlError(
        client.query(`UPDATE projects SET code = $1 WHERE id = $2`, [code, next]),
        SQLSTATE.uniqueViolation,
        /projects_code_key/,
      );

      // the migration applies again on what the reverse left: six projects, six series
      await apply(dirs[at]!);
      expect(
        (
          await client.query(
            `SELECT count(*)::int AS n,
                    count(*) FILTER (WHERE p.series_id = p.id AND s.code = p.code AND s.program_id = p.program_id)::int AS own
               FROM projects p JOIN project_series s ON s.id = p.series_id`,
          )
        ).rows,
      ).toEqual([{ n: 6, own: 6 }]);
      expect(await stamps()).toEqual(stamped);
    } finally {
      await client.end();
    }
  });

  it('the cancelled session year migration frees the year of a cancelled session, and down refuses while such a year is shared', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261116130000_cancelled_session_year');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('cancelyear');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql' = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const first = await project(client, { year: 2027 });
      const { rows } = await client.query('SELECT series_id, code FROM projects WHERE id = $1', [
        first.id,
      ]);
      const { series_id: seriesId, code } = rows[0] as { series_id: string; code: string };
      const session = (year: number) =>
        projectRow(client, {
          id: randomUUID(),
          program_id: first.program,
          series_id: seriesId,
          code,
          year,
          name_bn: 'প্রকল্প',
          name_en: 'Project',
          workflow_definition_id: first.workflow,
          workflow_version: 1,
        });
      const indexes = async () =>
        (
          await client.query<{ indexdef: string }>(
            `SELECT indexdef FROM pg_indexes
              WHERE indexname IN ('projects_series_id_year_key', 'projects_code_year_key')
              ORDER BY indexname`,
          )
        ).rows.map((r) => /WHERE/.test(r.indexdef));
      await client.query(
        `UPDATE projects SET status = 'cancelled', cancelled_at = now() WHERE id = $1`,
        [first.id],
      );
      // before the migration a cancelled session holds its year
      expect(await indexes()).toEqual([false, false]);
      await expectSqlError(session(2027), SQLSTATE.uniqueViolation);

      await apply(dirs[at]!);
      expect(await indexes()).toEqual([true, true]);
      const live = await session(2027);
      await expectSqlError(session(2027), SQLSTATE.uniqueViolation);

      // a cancelled session shares its year with a live one: down stops, whole
      await expectSqlError(
        apply(dirs[at]!, 'down.sql'),
        SQLSTATE.uniqueViolation,
        new RegExp(`cancelled_session_year_in_use.*${code} 2027`),
      );
      expect(await indexes()).toEqual([true, true]);
      // once the two no longer share a year, the full uniques come back
      await client.query(
        `UPDATE projects SET year = 2031, period_from = '2031-01-01', period_to = '2031-12-31' WHERE id = $1`,
        [first.id],
      );
      await apply(dirs[at]!, 'down.sql');
      expect(await indexes()).toEqual([false, false]);
      await expectSqlError(session(2031), SQLSTATE.uniqueViolation, /projects_.*_year_key/);
      expect(
        (
          await client.query('SELECT id FROM projects WHERE id = ANY($1::uuid[])', [
            [first.id, live],
          ])
        ).rows,
      ).toHaveLength(2);
      // and the migration applies again on what the reverse left
      await apply(dirs[at]!);
      expect(await indexes()).toEqual([true, true]);
      await session(2031);
    } finally {
      await client.end();
    }
  });

  it('the cover photos down.sql removes the cover links and keeps the photos as files', async () => {
    const db = await freshDatabase('coverdown');
    await runMigrations(db, 'up');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const made = await project(client);
      const { rows } = await client.query('SELECT series_id FROM projects WHERE id = $1', [
        made.id,
      ]);
      const seriesId = rows[0].series_id as string;
      const file = async (kind: string, key: string) =>
        (
          await client.query(
            `INSERT INTO files (id, bucket, storage_driver, object_key, kind, mime, size_bytes, sha256, source)
             VALUES (gen_random_uuid(), 'photos', 'nas', $2, $1, 'image/jpeg', 10, $3, 'gallery') RETURNING id`,
            [kind, key, 'c'.repeat(64)],
          )
        ).rows[0].id as string;
      const link = (fileId: string, entity: string, id: string, slot: string) =>
        client.query(
          `INSERT INTO file_links (id, file_id, entity_type, entity_id, slot) VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
          [fileId, entity, id, slot],
        );
      const cover = await file('cover_photo', 'covers/program/a/1.jpg');
      await link(cover, 'program', made.program, 'cover_upload');
      await link(cover, 'program', made.program, 'cover');
      const second = await file('cover_photo', 'covers/project_series/b/2.jpg');
      await link(second, 'project_series', seriesId, 'cover_upload');
      const other = await file('profile_photo', 'k/3.jpg');
      await link(other, 'user', made.program, 'photo');
      const dir = '20261116140000_cover_photos';
      await client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'down.sql'), 'utf8'));
      const list = async (sql: string) => (await client.query(sql)).rows.map((r) => r.v as string);
      // the links of the covers are gone, every other link stays, and no file row is removed
      expect(await list('SELECT entity_type AS v FROM file_links')).toEqual(['user']);
      expect(await list('SELECT kind AS v FROM files ORDER BY object_key')).toEqual([
        'evidence',
        'evidence',
        'profile_photo',
      ]);
      // the older schema takes neither the kind nor the two record types
      await expectSqlError(file('cover_photo', 'covers/program/a/4.jpg'), SQLSTATE.checkViolation);
      await expectSqlError(link(other, 'program', made.program, 'cover'), SQLSTATE.checkViolation);
      // and the migration applies again on what the reverse left
      await client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8'));
      await link(cover, 'program', made.program, 'cover');
    } finally {
      await client.end();
    }
  });

  it('the draft channels migration keeps existing verified and submitted drafts (backfill)', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261013000000_registration_draft_channels');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('chan');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string) =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const user = (
        await client.query(
          `INSERT INTO users (id, kind, mobile, state, display_name) VALUES (gen_random_uuid(), 'volunteer', '01700009901', 'pending', 'নমুনা') RETURNING id`,
        )
      ).rows[0].id as string;
      // a draft verified the earlier way and a submitted one
      await client.query(
        `INSERT INTO registration_drafts (id, mobile, email, token_hash, verified_at, expires_at) VALUES (gen_random_uuid(), '01700009902', 'v@example.org', 'h', now(), now() + interval '1 day')`,
      );
      await client.query(
        `INSERT INTO registration_drafts (id, mobile, email, verified_at, expires_at, submitted_user_id, submitted_at) VALUES (gen_random_uuid(), '01700009901', 's@example.org', now(), now(), $1, now())`,
        [user],
      );
      await apply(dirs[at]!);
      const rows = (
        await client.query(
          'SELECT verified_at = mobile_verified_at AND verified_at = email_verified_at AS same FROM registration_drafts',
        )
      ).rows;
      expect(rows).toEqual([{ same: true }, { same: true }]);
    } finally {
      await client.end();
    }
  });

  it('the change requests of officials keep every earlier request with its person', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261102180000_change_requests_of_officials');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('chreq');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string) =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const person = await user(client, { kind: 'volunteer', email: null, mobile: '01700009911' });
      const volunteerId = await volunteer(client, await locationTree(client), person);
      await client.query(
        `INSERT INTO volunteer_change_requests (id, volunteer_id, kind, field, requested_by, status)
         VALUES (gen_random_uuid(), $1, 'profile_edit', 'education', $2, 'submitted')`,
        [volunteerId, person],
      );
      await apply(dirs[at]!);
      const rows = (
        await client.query('SELECT user_id, volunteer_id FROM volunteer_change_requests')
      ).rows;
      expect(rows).toEqual([{ user_id: person, volunteer_id: volunteerId }]);
    } finally {
      await client.end();
    }
  });

  it('retiring the Implementer ends its grants and project access with an audit, and down gives them back', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261108120000_retire_implementer_role');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('impl');
    const client = newClient(urlFor(db));
    await client.connect();
    const file = (dir: string, name: string) =>
      client.query(readFileSync(join(MIGRATIONS_DIR, dir, name), 'utf8'));
    try {
      for (const dir of dirs.slice(0, at)) await file(dir, 'migration.sql');
      for (const key of ['implementer', 'project_executive'])
        await client.query(
          `INSERT INTO roles (key, name_bn, name_en, kind, global_scope) VALUES ($1, $1, $1, 'official', false)`,
          [key],
        );
      const active = await user(client);
      const former = await user(client);
      const executive = await user(client);
      const grant = (userId: string, role: string, revoked: string | null) =>
        client.query(
          `INSERT INTO user_roles (id, user_id, role_key, granted_by, revoked_at)
           VALUES (gen_random_uuid(), $1, $2, $1, $3) RETURNING id`,
          [userId, role, revoked],
        );
      await grant(active, 'implementer', null);
      await grant(former, 'implementer', '2026-10-01T00:00:00Z');
      await grant(executive, 'project_executive', null);
      const { id: projectId } = await project(client);
      await client.query(
        `INSERT INTO project_staff (id, project_id, user_id, role_key, can_view, can_edit, can_delete, granted_by)
         VALUES (gen_random_uuid(), $1, $2, 'implementer', true, true, false, $2)`,
        [projectId, active],
      );
      const state = async () => ({
        roles: (
          await client.query(
            `SELECT user_id, role_key, revoked_at IS NULL AS active FROM user_roles ORDER BY user_id, role_key`,
          )
        ).rows,
        staff: (await client.query('SELECT ended_at IS NULL AS active FROM project_staff')).rows,
        versions: Object.fromEntries(
          (await client.query('SELECT id, permission_version FROM users')).rows.map((r) => [
            r.id,
            r.permission_version,
          ]),
        ),
        audit: (
          await client.query(
            `SELECT entity_id FROM audit_log WHERE action = 'permission_change' AND reason LIKE 'D-162:%'`,
          )
        ).rows,
      });
      const before = await state();

      await file(dirs[at]!, 'migration.sql');
      const after = await state();
      expect(after.roles.find((r) => r.user_id === active)?.active).toBe(false);
      expect(after.roles.find((r) => r.user_id === executive)?.active).toBe(true);
      expect(after.staff).toEqual([{ active: false }]);
      expect(after.versions[active]).toBe(before.versions[active] + 1);
      expect(after.versions[former]).toBe(before.versions[former]);
      expect(after.versions[executive]).toBe(before.versions[executive]);
      expect(after.audit).toEqual([{ entity_id: active }]);

      await file(dirs[at]!, 'down.sql');
      const back = await state();
      expect(back.roles).toEqual(before.roles);
      expect(back.staff).toEqual([{ active: true }]);
      expect(back.versions[active]).toBe(before.versions[active] + 2);
      // the audit log is append-only: the retirement stays on record beside its reversal
      expect(back.audit).toEqual([{ entity_id: active }]);
      const reverted = await client.query(
        `SELECT entity_id FROM audit_log WHERE reason LIKE 'Reverted D-162:%'`,
      );
      expect(reverted.rows).toEqual([{ entity_id: active }]);
    } finally {
      await client.end();
    }
  });

  it('the admin role migration makes the Main Admin an Admin, keeps one live Department Head, and down gives the role back', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261119120000_admin_role');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('admin');
    const client = newClient(urlFor(db));
    await client.connect();
    const file = (dir: string, name: string) =>
      client.query(readFileSync(join(MIGRATIONS_DIR, dir, name), 'utf8'));
    try {
      for (const dir of dirs.slice(0, at)) await file(dir, 'migration.sql');
      for (const key of ['department_head', 'project_executive'])
        await client.query(
          `INSERT INTO roles (key, name_bn, name_en, kind, global_scope) VALUES ($1, $1, $1, 'official', $2)`,
          [key, key === 'department_head'],
        );
      const owner = await user(client);
      const executive = await user(client);
      await client.query('UPDATE users SET is_system_owner = true WHERE id = $1', [owner]);
      const grant = (userId: string, role: string) =>
        client.query(
          `INSERT INTO user_roles (id, user_id, role_key, granted_by) VALUES (gen_random_uuid(), $1, $2, $1)`,
          [userId, role],
        );
      await grant(owner, 'department_head');
      await grant(executive, 'project_executive');
      // nothing limited the Heads before: two more hold the role, the first of them the longest
      const longest = await user(client);
      const later = await user(client);
      await client.query(
        `INSERT INTO user_roles (id, user_id, role_key, granted_by, granted_at) VALUES
           (gen_random_uuid(), $1, 'department_head', $1, '2026-01-01T00:00:00Z'),
           (gen_random_uuid(), $2, 'department_head', $2, '2026-06-01T00:00:00Z')`,
        [longest, later],
      );
      const live = async (userId: string) =>
        (
          await client.query(
            `SELECT role_key FROM user_roles WHERE user_id = $1 AND revoked_at IS NULL ORDER BY role_key`,
            [userId],
          )
        ).rows.map((r) => r.role_key as string);
      const version = async (userId: string) =>
        (await client.query('SELECT permission_version FROM users WHERE id = $1', [userId])).rows[0]
          .permission_version as number;
      const before = await version(owner);

      await file(dirs[at]!, 'migration.sql');
      expect(await live(owner)).toEqual(['admin']);
      expect(await live(executive)).toEqual(['project_executive']);
      expect(await version(owner)).toBe(before + 1);
      // of the other Heads the one who held the role longest keeps it; the second one's ends, audited
      expect(await live(longest)).toEqual(['department_head']);
      expect(await live(later)).toEqual([]);
      const surplus = await client.query(
        `SELECT entity_id FROM audit_log WHERE action = 'user.role_changed' AND reason LIKE 'One Department Head%'`,
      );
      expect(surplus.rows).toEqual([{ entity_id: later }]);
      const role = await client.query(`SELECT kind, global_scope FROM roles WHERE key = 'admin'`);
      expect(role.rows).toEqual([{ kind: 'official', global_scope: true }]);
      const audit = await client.query(
        `SELECT entity_id FROM audit_log WHERE action = 'user.role_changed' AND entity_id = $1`,
        [owner],
      );
      expect(audit.rows).toHaveLength(1);
      // one live Department Head at a time: a second one is refused by the database
      const second = await user(client);
      await expectSqlError(grant(second, 'department_head'), SQLSTATE.uniqueViolation);

      // the reverse refuses what it cannot undo: the Main Admin as a second Head, another Admin
      await expect(file(dirs[at]!, 'down.sql')).rejects.toThrow(/second Department Head/);
      await client.query(
        `UPDATE user_roles SET revoked_at = now() WHERE user_id = $1 AND role_key = 'department_head'`,
        [longest],
      );
      await grant(second, 'admin');
      await expect(file(dirs[at]!, 'down.sql')).rejects.toThrow(/hold the admin role/);
      await client.query(
        `UPDATE user_roles SET revoked_at = now() WHERE user_id = $1 AND role_key = 'admin'`,
        [second],
      );

      await file(dirs[at]!, 'down.sql');
      expect(await live(owner)).toEqual(['department_head']);
      expect(await version(owner)).toBe(before + 2);
      // the migration applies again on what the reverse left
      await file(dirs[at]!, 'migration.sql');
      expect(await live(owner)).toEqual(['admin']);
    } finally {
      await client.end();
    }
  });

  describe('the optional identity migration and its down.sql', () => {
    const OPTIONAL_IDENTITY = '20261112160000_beneficiary_optional_identity';
    type Db = ReturnType<typeof newClient>;

    /** A database migrated up to the migration before it, with the warnings its scripts raise. */
    async function upToOptionalIdentity(prefix: string) {
      const dirs = migrationDirs();
      const at = dirs.indexOf(OPTIONAL_IDENTITY);
      expect(at).toBeGreaterThan(0);
      const client = newClient(urlFor(await freshDatabase(prefix)));
      await client.connect();
      const warnings: string[] = [];
      client.on('notice', (notice) => {
        if (notice.severity === 'WARNING') warnings.push(notice.message ?? '');
      });
      for (const dir of dirs.slice(0, at))
        await client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8'));
      const apply = async (file: 'migration.sql' | 'down.sql') => {
        warnings.length = 0;
        await client.query(readFileSync(join(MIGRATIONS_DIR, OPTIONAL_IDENTITY, file), 'utf8'));
      };
      return { client, apply, warnings };
    }

    /** What the migration changes: the three rules and everything it adds for the number's owner. */
    async function schemaOf(client: Db) {
      const names = async (sql: string) =>
        (await client.query(sql)).rows.map((r) => r.v as string).sort();
      return {
        mobileNullable: (
          await client.query(
            `SELECT is_nullable FROM information_schema.columns
              WHERE table_name = 'beneficiaries' AND column_name = 'mobile'`,
          )
        ).rows[0].is_nullable as string,
        // each rule's constraint, and whether it holds for the rows already there
        checks: Object.fromEntries(
          (
            await client.query(
              `SELECT conname, convalidated FROM pg_constraint
                WHERE conname IN ('beneficiaries_identity_check', 'beneficiaries_mobile_required',
                                  'applications_identity_kind_check')`,
            )
          ).rows.map((r) => [r.conname as string, r.convalidated as boolean]),
        ),
        ownerColumns: await names(
          `SELECT column_name AS v FROM information_schema.columns
            WHERE table_name = 'beneficiaries' AND column_name LIKE 'mobile_owner%'`,
        ),
        ownerConstraints: await names(
          `SELECT conname AS v FROM pg_constraint
            WHERE conrelid = 'beneficiaries'::regclass AND conname LIKE 'beneficiaries_mobile_owner%'`,
        ),
        ownerIndexes: await names(
          `SELECT indexname AS v FROM pg_indexes
            WHERE tablename = 'beneficiaries' AND indexname LIKE 'beneficiaries_mobile_owner%'`,
        ),
      };
    }

    const NO_OWNER = { ownerColumns: [], ownerConstraints: [], ownerIndexes: [] };
    const BEFORE = {
      mobileNullable: 'NO',
      checks: { beneficiaries_identity_check: true, applications_identity_kind_check: true },
      ...NO_OWNER,
    };
    const AFTER = {
      mobileNullable: 'YES',
      checks: { applications_identity_kind_check: true },
      ownerColumns: ['mobile_owner_code', 'mobile_owner_list', 'mobile_owner_name'],
      ownerConstraints: [
        'beneficiaries_mobile_owner_list_mobile_owner_code_fkey',
        'beneficiaries_mobile_owner_name_check',
      ],
      ownerIndexes: ['beneficiaries_mobile_owner_code_idx'],
    };
    const BARE = { nid: null, birth_reg: null, mobile: null };
    const numbersOf = async (client: Db, id: string) =>
      (await client.query('SELECT nid, birth_reg, mobile FROM beneficiaries WHERE id = $1', [id]))
        .rows;

    it('keeps a profile without a document and a mobile, refuses a new one, and the migration applies again', async () => {
      const { client, apply, warnings } = await upToOptionalIdentity('light');
      try {
        expect(await schemaOf(client)).toEqual(BEFORE);
        await apply('migration.sql');
        expect(await schemaOf(client)).toEqual(AFTER);

        // while every profile has a document and a mobile, the reverse is exact and warns of nothing
        const loc = await locationTree(client);
        const full = await beneficiary(client, loc);
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual(BEFORE);
        expect(warnings).toEqual([]);
        await expectSqlError(beneficiary(client, loc, BARE), SQLSTATE.notNullViolation);
        // a second run in a row changes nothing
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual(BEFORE);
        expect(warnings).toEqual([]);
        await apply('migration.sql');
        expect(await schemaOf(client)).toEqual(AFTER);

        // with a profile that has neither, and its application, the reverse keeps both rows
        const light = await beneficiary(client, loc, BARE);
        const p = await project(client);
        const entry = await application(
          client,
          { project: p, loc },
          { beneficiary_id: light, identity_kind: 'none' },
        );
        const other = await application(
          client,
          { project: p, loc },
          { beneficiary_id: full, identity_kind: 'nid' },
        );
        await apply('down.sql');
        const KEPT = {
          mobileNullable: 'YES',
          checks: {
            beneficiaries_identity_check: false,
            beneficiaries_mobile_required: false,
            applications_identity_kind_check: false,
          },
          ...NO_OWNER,
        };
        expect(await schemaOf(client)).toEqual(KEPT);
        // the operator is told how many rows were kept, and which checks hold them
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(
          '1 profiles without a mobile, 1 profiles without a document, 1 applications of the kind none',
        );
        for (const name of [
          'beneficiaries_mobile_required',
          'beneficiaries_identity_check',
          'applications_identity_kind_check',
        ])
          expect(warnings[0]).toContain(name);
        const kept = async () => ({
          people: (
            await client.query(
              'SELECT id, nid IS NULL AND birth_reg IS NULL AND mobile IS NULL AS bare FROM beneficiaries ORDER BY ben_no',
            )
          ).rows,
          withoutDocument: (
            await client.query(`SELECT id FROM applications WHERE identity_kind = 'none'`)
          ).rows,
        });
        const rows = {
          people: [
            { id: full, bare: false },
            { id: light, bare: true },
          ],
          withoutDocument: [{ id: entry }],
        };
        expect(await kept()).toEqual(rows);
        // a new row must have its document, its mobile and a kind of the earlier two again
        await expectSqlError(
          beneficiary(client, loc, { mobile: null }),
          SQLSTATE.checkViolation,
          /beneficiaries_mobile_required/,
        );
        await expectSqlError(
          beneficiary(client, loc, { nid: null, birth_reg: null }),
          SQLSTATE.checkViolation,
          /beneficiaries_identity_check/,
        );
        await expectSqlError(
          client.query(`UPDATE applications SET identity_kind = 'none' WHERE id = $1`, [other]),
          SQLSTATE.checkViolation,
          /applications_identity_kind_check/,
        );
        // the kept rows are frozen: any change that leaves them as they are is refused
        await expectSqlError(
          client.query(`UPDATE beneficiaries SET village = 'অন্য গ্রাম' WHERE id = $1`, [light]),
          SQLSTATE.checkViolation,
        );
        await expectSqlError(
          client.query(`UPDATE applications SET status = 'under_review' WHERE id = $1`, [entry]),
          SQLSTATE.checkViolation,
          /applications_identity_kind_check/,
        );
        expect(await kept()).toEqual(rows);
        const later = await beneficiary(client, loc);

        // a second run in a row leaves the same rules and the same rows, and warns again
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual(KEPT);
        expect(warnings).toHaveLength(1);
        expect(await kept()).toEqual({
          ...rows,
          people: [...rows.people, { id: later, bare: false }],
        });

        // the migration applies again on what the reverse left
        await apply('migration.sql');
        expect(await schemaOf(client)).toEqual(AFTER);
        expect(await kept()).toEqual({
          ...rows,
          people: [...rows.people, { id: later, bare: false }],
        });
        expect(await numbersOf(client, await beneficiary(client, loc, BARE))).toEqual([BARE]);
      } finally {
        await client.end();
      }
    });

    it('brings each rule back on its own: only the rule a kept row breaks stays unvalidated', async () => {
      const { client, apply, warnings } = await upToOptionalIdentity('mixed');
      try {
        await apply('migration.sql');
        const loc = await locationTree(client);
        const p = await project(client);
        await beneficiary(client, loc);

        // a document and no mobile: only the stand-in for NOT NULL appears
        const person = await beneficiary(client, loc, { mobile: null });
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual({
          mobileNullable: 'YES',
          checks: {
            beneficiaries_identity_check: true,
            beneficiaries_mobile_required: false,
            applications_identity_kind_check: true,
          },
          ...NO_OWNER,
        });
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(
          '1 profiles without a mobile, 0 profiles without a document, 0 applications of the kind none',
        );
        // frozen until it is given its mobile; the same change then passes
        await expectSqlError(
          client.query(`UPDATE beneficiaries SET is_blocked = true WHERE id = $1`, [person]),
          SQLSTATE.checkViolation,
          /beneficiaries_mobile_required/,
        );
        const mobile = fakeMobile();
        await client.query(
          `UPDATE beneficiaries SET is_blocked = true, mobile = $2 WHERE id = $1`,
          [person, mobile],
        );
        expect(
          (
            await client.query('SELECT is_blocked, mobile FROM beneficiaries WHERE id = $1', [
              person,
            ])
          ).rows,
        ).toEqual([{ is_blocked: true, mobile }]);

        // a mobile and no document: the column is NOT NULL again, the identity check waits
        await apply('migration.sql');
        expect(await schemaOf(client)).toEqual(AFTER);
        const undocumented = await beneficiary(client, loc, { nid: null, birth_reg: null });
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual({
          mobileNullable: 'NO',
          checks: { beneficiaries_identity_check: false, applications_identity_kind_check: true },
          ...NO_OWNER,
        });
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(
          '0 profiles without a mobile, 1 profiles without a document, 0 applications of the kind none',
        );
        await expectSqlError(beneficiary(client, loc, { mobile: null }), SQLSTATE.notNullViolation);
        await expectSqlError(
          beneficiary(client, loc, { nid: null, birth_reg: null }),
          SQLSTATE.checkViolation,
          /beneficiaries_identity_check/,
        );
        // the other way out: the check dropped by hand frees the kept row
        await expectSqlError(
          client.query(`UPDATE beneficiaries SET village = 'অন্য গ্রাম' WHERE id = $1`, [
            undocumented,
          ]),
          SQLSTATE.checkViolation,
          /beneficiaries_identity_check/,
        );
        await client.query(
          `ALTER TABLE "beneficiaries" DROP CONSTRAINT "beneficiaries_identity_check"`,
        );
        await client.query(`UPDATE beneficiaries SET village = 'অন্য গ্রাম' WHERE id = $1`, [
          undocumented,
        ]);
        expect(
          (await client.query('SELECT village FROM beneficiaries WHERE id = $1', [undocumented]))
            .rows,
        ).toEqual([{ village: 'অন্য গ্রাম' }]);

        // the migration applies again without the checks an operator dropped
        await client.query(
          `ALTER TABLE "applications" DROP CONSTRAINT "applications_identity_kind_check"`,
        );
        await apply('migration.sql');
        expect(await schemaOf(client)).toEqual(AFTER);

        // only an application of the kind none, and every profile whole: the kind check waits
        await client.query('UPDATE beneficiaries SET nid = $2 WHERE id = $1', [
          undocumented,
          fakeNid(),
        ]);
        const entry = await application(
          client,
          { project: p, loc },
          { beneficiary_id: person, identity_kind: 'none' },
        );
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual({
          mobileNullable: 'NO',
          checks: { beneficiaries_identity_check: true, applications_identity_kind_check: false },
          ...NO_OWNER,
        });
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(
          '0 profiles without a mobile, 0 profiles without a document, 1 applications of the kind none',
        );
        // the application moves on once it names a kind of the earlier two
        await expectSqlError(
          client.query(`UPDATE applications SET status = 'under_review' WHERE id = $1`, [entry]),
          SQLSTATE.checkViolation,
          /applications_identity_kind_check/,
        );
        await client.query(
          `UPDATE applications SET status = 'under_review', identity_kind = 'nid' WHERE id = $1`,
          [entry],
        );
        expect(
          (
            await client.query('SELECT status, identity_kind FROM applications WHERE id = $1', [
              entry,
            ])
          ).rows,
        ).toEqual([{ status: 'under_review', identity_kind: 'nid' }]);

        // with every row whole again, the next run restores the earlier schema exactly
        await apply('down.sql');
        expect(await schemaOf(client)).toEqual(BEFORE);
        expect(warnings).toEqual([]);
      } finally {
        await client.end();
      }
    });
  });

  it('the extra-area source migration links an area passed on to its source, ends one whose source ended with an audit, and down drops the link', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261123180000_user_extra_area_source');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('xsrc');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql' = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const other = await locationTree(client);
      const [head, rpm, executive, executive2, rpm2] = [
        await user(client),
        await user(client),
        await user(client),
        await user(client),
        await user(client),
      ];
      const area = async (
        userId: string,
        locationId: string,
        grantedBy: string,
        grantedAt: string,
        ended: { at: string; by: string } | null = null,
      ) => {
        const id = randomUUID();
        await client.query(
          `INSERT INTO user_extra_areas (id, user_id, location_id, reason, granted_by, granted_at, ended_at, ended_by)
           VALUES ($1, $2, $3, 'দায়িত্ব', $4, $5, $6, $7)`,
          [id, userId, locationId, grantedBy, grantedAt, ended?.at ?? null, ended?.by ?? null],
        );
        return id;
      };
      // a live source and the area passed on from it
      const source = await area(rpm, loc.division, head, '2026-11-01T00:00:00Z');
      const passedOn = await area(executive, loc.district, rpm, '2026-11-02T00:00:00Z');
      // a source ended after it was passed on: the area given from it ends now
      const endedSource = await area(rpm, other.district, head, '2026-11-01T00:00:00Z', {
        at: '2026-11-05T00:00:00Z',
        by: head,
      });
      const orphan = await area(executive2, other.district, rpm, '2026-11-03T00:00:00Z');
      // and an area given on from that one: the whole chain ends
      const grandchild = await area(rpm2, other.district, executive2, '2026-11-04T00:00:00Z');
      // given by someone holding no extra area there: no source
      const own = await area(executive2, loc.district, head, '2026-11-02T00:00:00Z');
      const versionOf = async (id: string) =>
        (await client.query('SELECT permission_version FROM users WHERE id = $1', [id])).rows[0]
          .permission_version as number;
      const before = await versionOf(executive2);

      await apply(dirs[at]!);
      const state = async (id: string) =>
        (
          await client.query(
            'SELECT source_area_id, ended_at IS NOT NULL AS ended, ended_by, end_reason FROM user_extra_areas WHERE id = $1',
            [id],
          )
        ).rows[0];
      expect(await state(passedOn)).toMatchObject({ source_area_id: source, ended: false });
      expect(await state(orphan)).toMatchObject({
        source_area_id: endedSource,
        ended: true,
        ended_by: head,
        end_reason: 'উৎস শেষ',
      });
      expect(await state(grandchild)).toMatchObject({
        source_area_id: orphan,
        ended: true,
        ended_by: head,
        end_reason: 'উৎস শেষ',
      });
      expect(await state(own)).toMatchObject({ source_area_id: null, ended: false });
      expect(await versionOf(executive2)).toBe(before + 1);
      const audited = await client.query(
        `SELECT old, reason FROM audit_log WHERE action = 'user.extra_area_ended' AND entity_id = $1`,
        [executive2],
      );
      expect(audited.rows).toEqual([
        {
          old: { id: orphan, locationId: other.district, wholeCountry: false },
          reason: 'উৎস শেষ',
        },
      ]);
      const audited2 = await client.query(
        `SELECT actor_user_id, reason FROM audit_log WHERE action = 'user.extra_area_ended' AND entity_id = $1`,
        [rpm2],
      );
      expect(audited2.rows).toEqual([{ actor_user_id: head, reason: 'উৎস শেষ' }]);

      await apply(dirs[at]!, 'down.sql');
      const columns = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'user_extra_areas' AND column_name = 'source_area_id'`,
      );
      expect(columns.rows).toEqual([]);
    } finally {
      await client.end();
    }
  });

  it('the alert subjects migration gives an earlier alert its area and keeps its time, adds the two figures to edited thresholds, and down takes them back', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261206120000_alert_subjects');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('alertsub');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file: 'migration.sql' | 'down.sql' = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const [one, two] = [await project(client), await project(client)];
      const by = await user(client);
      const app = await application(
        client,
        { project: one, loc },
        { beneficiary_id: await beneficiary(client, loc) },
      );
      const row = randomUUID();
      await client.query(
        `INSERT INTO activities (id, project_id, application_id, type, done_by, done_at)
         VALUES ($1, $2, $3, 'distribution', $4, now())`,
        [row, one.id, app, by],
      );
      const raised = '2026-11-20T06:00:00.000Z';
      const alert = async (projectId: string, kind: string, type: string, subject: string) => {
        const id = randomUUID();
        await client.query(
          `INSERT INTO alerts (id, kind, severity, project_id, subject_type, subject_id, raised_at)
           VALUES ($1, $2, 'warning', $3, $4, $5, $6)`,
          [id, kind, projectId, type, subject, raised],
        );
        return id;
      };
      const damaged = await alert(one.id, 'damaged_goods', 'activity', row);
      const unbalanced = await alert(one.id, 'stock_unbalanced', 'project', one.id);
      // an admin changed one figure before the two new ones existed
      const edited = {
        reviewPendingDays: 10,
        approvalPendingDays: 5,
        noUpdateDays: 7,
        inactiveVolunteerDays: 14,
        budgetAlertPercent: 90,
      };
      await client.query(`INSERT INTO settings (key, value) VALUES ('monitoring.thresholds', $1)`, [
        JSON.stringify(edited),
      ]);

      await apply(dirs[at]!);
      const state = async (id: string) =>
        (
          await client.query(
            'SELECT location_id, updated_at = raised_at AS kept_time FROM alerts WHERE id = $1',
            [id],
          )
        ).rows[0];
      expect(await state(damaged)).toEqual({ location_id: loc.division, kept_time: true });
      expect(await state(unbalanced)).toEqual({ location_id: null, kept_time: true });
      const thresholds = async () =>
        (await client.query(`SELECT value FROM settings WHERE key = 'monitoring.thresholds'`))
          .rows[0].value;
      expect(await thresholds()).toEqual({
        ...edited,
        identityAttemptCount: 3,
        photoGraceHours: 24,
      });

      // the same area is a subject on two sessions now; the earlier index could not hold both,
      // so the reverse stops until one of them is resolved
      const area = async (projectId: string) => {
        const id = randomUUID();
        await client.query(
          `INSERT INTO alerts (id, kind, severity, project_id, subject_type, subject_id, location_id)
           VALUES ($1, 'review_waiting', 'warning', $2, 'area', $3, $3)`,
          [id, projectId, loc.division],
        );
        return id;
      };
      await area(one.id);
      const second = await area(two.id);
      await expectSqlError(
        apply(dirs[at]!, 'down.sql'),
        SQLSTATE.uniqueViolation,
        /alerts_kind_subject_type_subject_id_key/,
      );
      expect(await thresholds()).toHaveProperty('photoGraceHours', 24);
      await client.query(
        `UPDATE alerts SET status = 'resolved', resolved_at = now() WHERE id = $1`,
        [second],
      );
      await apply(dirs[at]!, 'down.sql');
      expect(await thresholds()).toEqual(edited);
      const left = await client.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'alerts' AND column_name IN ('location_id', 'updated_at')`,
      );
      expect(left.rows).toEqual([]);
      const kept = await client.query('SELECT count(*)::int AS n FROM alerts');
      expect(kept.rows[0].n).toBe(4);
    } finally {
      await client.end();
    }
  });

  it('the rate-limit counters and the locks of unknown login ids are unlogged, with their sweep indexes', async () => {
    const db = await freshDatabase('unlogged');
    await runMigrations(db, 'up');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const tables = await client.query(
        `SELECT relname, relpersistence FROM pg_class
          WHERE relname IN ('rate_limit_counters', 'login_unknown_locks') ORDER BY relname`,
      );
      expect(tables.rows).toEqual([
        { relname: 'login_unknown_locks', relpersistence: 'u' },
        { relname: 'rate_limit_counters', relpersistence: 'u' },
      ]);
      const indexes = await client.query(
        `SELECT indexname FROM pg_indexes
          WHERE tablename IN ('rate_limit_counters', 'login_unknown_locks') ORDER BY indexname`,
      );
      expect(indexes.rows.map((r) => r.indexname)).toEqual([
        'login_unknown_locks_locked_until_idx',
        'login_unknown_locks_pkey',
        'login_unknown_locks_updated_at_idx',
        'rate_limit_counters_pkey',
        'rate_limit_counters_reset_at_idx',
      ]);
    } finally {
      await client.end();
    }
  });

  it('a problem report keeps a description, a clean page path and a whole resolution, and a photo of its own', async () => {
    const db = await freshDatabase('reports');
    await runMigrations(db, 'up');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const reporter = await user(client);
      const insert = (values: Record<string, unknown>) => {
        const row = {
          id: randomUUID(),
          reporter_id: reporter,
          description: 'ছবি পাঠানো যাচ্ছে না',
          language: 'bn',
          ...values,
        };
        const columns = Object.keys(row);
        return client.query(
          `INSERT INTO problem_reports (${columns.join(', ')})
           VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING status`,
          Object.values(row),
        );
      };
      expect((await insert({ page_path: '/sync', app_version: '1.4.0' })).rows[0].status).toBe(
        'new',
      );
      for (const bad of [
        { description: '' },
        { description: 'ক'.repeat(2001) },
        { page_path: '/admin/volunteers?q=01712345678' },
        { page_path: '/sync#photos' },
        { page_path: '//evil.example/login' },
        { app_version: '<b>' },
        { language: 'fr' },
        { status: 'closed' },
        // resolved without who, when or a comment, and a comment on an open report
        { status: 'resolved' },
        { status: 'resolved', resolved_by: reporter, resolved_at: new Date() },
        { status: 'new', resolution_comment: 'done' },
      ])
        await expectSqlError(insert(bad), SQLSTATE.checkViolation);
      await insert({
        status: 'resolved',
        resolved_by: reporter,
        resolved_at: new Date(),
        resolution_comment: 'ঠিক করা হয়েছে',
      });
      // the photo is a file of its own kind, linked to the report
      const kinds = await client.query(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conname IN ('files_kind_check', 'file_links_entity_type_check') ORDER BY conname`,
      );
      expect(kinds.rows[0].def).toContain(`'problem_report'`);
      expect(kinds.rows[1].def).toContain(`'problem_report_photo'`);
    } finally {
      await client.end();
    }
  });

  it('the beneficiary-only exams migration refuses a family member’s result and changes nothing', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261212150000_exam_beneficiary_only');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('exambo');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string) =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const person = await beneficiary(client, loc);
      const daee = await user(client);
      const { id: projectId } = await project(client);
      const member = randomUUID();
      await client.query(
        `INSERT INTO beneficiary_family_members (id, beneficiary_id, name) VALUES ($1, $2, 'স্ত্রী')`,
        [member, person],
      );
      const exam = randomUUID();
      await client.query(
        `INSERT INTO exams (id, project_id, type, held_on, conducted_by) VALUES ($1, $2, 'initial', '2026-12-01', $3)`,
        [exam, projectId, daee],
      );
      await client.query(
        `INSERT INTO exam_results (id, exam_id, beneficiary_id, passed) VALUES ($1, $2, $3, true)`,
        [randomUUID(), exam, person],
      );
      const theirs = randomUUID();
      await client.query(
        `INSERT INTO exam_results (id, exam_id, beneficiary_id, family_member_id, passed) VALUES ($1, $2, $3, $4, false)`,
        [theirs, exam, person, member],
      );
      const column = async () =>
        (
          await client.query(
            `SELECT count(*)::int AS n FROM information_schema.columns
              WHERE table_name = 'exam_results' AND column_name = 'family_member_id'`,
          )
        ).rows[0].n as number;

      await expectSqlError(apply(dirs[at]!), 'P0001', /only the beneficiary sits the exams/);
      expect(await column()).toBe(1);
      expect((await client.query('SELECT count(*)::int AS n FROM exam_results')).rows[0].n).toBe(2);

      // once the member's result is gone, the column goes and one sitting keeps one result
      await client.query('DELETE FROM exam_results WHERE id = $1', [theirs]);
      await apply(dirs[at]!);
      expect(await column()).toBe(0);
      await expectSqlError(
        client.query(
          `INSERT INTO exam_results (id, exam_id, beneficiary_id, passed) VALUES ($1, $2, $3, false)`,
          [randomUUID(), exam, person],
        ),
        SQLSTATE.uniqueViolation,
      );
    } finally {
      await client.end();
    }
  });

  it('the evidence reviews migration gives the evidence verified as a whole its decisions, and down gives a follow-up its method back', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261215130000_evidence_reviews');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('evrev');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const p = await project(client);
      const official = await user(client);
      const sender = await user(client);
      const evidence = async (verified: boolean) => {
        const person = await beneficiary(client, loc);
        const app = await application(client, { project: p, loc }, { beneficiary_id: person });
        const placard = randomUUID();
        await client.query(
          `INSERT INTO activities (id, project_id, application_id, type, done_by, done_at)
           VALUES ($1, $2, $3, 'purchase', $4, now())`,
          [placard, p.id, app, sender],
        );
        const voucher = randomUUID();
        await client.query(
          `INSERT INTO vouchers (id, project_id, application_id, kind, amount, submitted_by)
           VALUES ($1, $2, $3, 'purchase', 400, $4)`,
          [voucher, p.id, app, sender],
        );
        if (verified) {
          await client.query(
            `UPDATE vouchers SET status = 'verified', verified_by = $2,
                    verified_at = '2026-12-14T10:00:00Z', locked_at = now() WHERE id = $1`,
            [voucher, official],
          );
          await client.query(`UPDATE applications SET stage = 'verified' WHERE id = $1`, [app]);
        }
        return { app, placard, voucher, person };
      };
      const done = await evidence(true);
      await evidence(false);

      await apply(dirs[at]!);
      const { rows } = await client.query(
        `SELECT application_id, activity_id, voucher_id, decision, decided_by, decided_at
           FROM evidence_reviews ORDER BY voucher_id NULLS FIRST`,
      );
      const decision = {
        application_id: done.app,
        decision: 'verified',
        decided_by: official,
        decided_at: new Date('2026-12-14T10:00:00Z'),
      };
      expect(rows).toEqual([
        { ...decision, activity_id: done.placard, voucher_id: null },
        { ...decision, activity_id: null, voucher_id: done.voucher },
      ]);

      // a follow-up recorded without a method is given one again by the reverse
      const followUp = randomUUID();
      await client.query(
        `INSERT INTO followup_evaluations (id, beneficiary_id, evaluated_by, evaluated_at, remarks)
         VALUES ($1, $2, $3, now(), 'ভালো আছেন')`,
        [followUp, done.person, official],
      );
      await apply(dirs[at]!, 'down.sql');
      const back = await client.query('SELECT method FROM followup_evaluations WHERE id = $1', [
        followUp,
      ]);
      expect(back.rows).toEqual([{ method: 'visit' }]);
      await apply(dirs[at]!);
      const again = await client.query('SELECT count(*)::int AS n FROM evidence_reviews');
      expect(again.rows[0].n).toBe(2);
    } finally {
      await client.end();
    }
  });

  it('the construction progress migration lets an update be taken back only by somebody, and goes both ways', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261216150000_construction_progress');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('conprg');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const p = await project(client);
      const writer = await user(client);
      const id = randomUUID();
      await client.query(
        `INSERT INTO activities (id, project_id, type, done_by, done_at)
         VALUES ($1, $2, 'construction', $3, now())`,
        [id, p.id, writer],
      );
      await apply(dirs[at]!);
      const set = (columns: string, ...values: unknown[]) =>
        client.query(`UPDATE activities SET ${columns} WHERE id = $1`, [id, ...values]);
      await expect(set('withdrawn_at = now()')).rejects.toThrow('activities_withdrawn_check');
      await expect(set(`withdrawn_reason = 'ভুল'`)).rejects.toThrow('activities_withdrawn_check');
      await expect(set('photos_expected = 11')).rejects.toThrow('activities_photos_expected_check');
      await set('withdrawn_at = now(), withdrawn_by = $2, photos_expected = 2', writer);
      await apply(dirs[at]!, 'down.sql');
      const kept = await client.query('SELECT count(*)::int AS n FROM activities');
      expect(kept.rows[0].n).toBe(1);
      await apply(dirs[at]!);
    } finally {
      await client.end();
    }
  });

  it('the house succession migration keeps a receiver with a name and none with a house not built, and goes both ways', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261217090000_construction_successions');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('consuc');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const house = await application(
        client,
        { project: await project(client), loc },
        { beneficiary_id: await beneficiary(client, loc) },
      );
      const decider = await user(client);
      await apply(dirs[at]!);
      const decide = (outcome: string, name: string | null, reason = 'কারণ') =>
        client.query(
          `INSERT INTO construction_successions
             (id, application_id, status, outcome, receiver_name, reason, decided_at, decided_by)
           VALUES ($1, $2, 'deceased', $3, $4, $5, now(), $6)`,
          [randomUUID(), house, outcome, name, reason, decider],
        );
      await expect(decide('family_member', null)).rejects.toThrow(
        'construction_successions_receiver_check',
      );
      await expect(decide('not_built', 'রহিম')).rejects.toThrow(
        'construction_successions_receiver_check',
      );
      await expect(decide('not_built', null, ' ')).rejects.toThrow(
        'construction_successions_reason_check',
      );
      await decide('family_member', 'রহিম');
      await decide('not_built', null);
      await apply(dirs[at]!, 'down.sql');
      await apply(dirs[at]!);
    } finally {
      await client.end();
    }
  });

  it('the payment returns migration lets only a record of returned money be cancelled, by somebody with a reason, frees its transaction id, and down refuses while such a record is kept', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261221180000_payment_returns');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('payret');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const loc = await locationTree(client);
      const session = await project(client);
      const tubeWell = await application(
        client,
        { project: session, loc },
        { beneficiary_id: await beneficiary(client, loc) },
      );
      const official = await user(client);
      await client.query(
        `INSERT INTO reference_lists (id, list_key, code, label_bn, label_en)
         VALUES ($1, 'payment_method', 'cash', 'নগদ', 'Cash') ON CONFLICT DO NOTHING`,
        [randomUUID()],
      );
      const pay = async (type: string) => {
        const id = randomUUID();
        await client.query(
          `INSERT INTO payments (id, project_id, application_id, type, paid_on, amount,
                                 method_code, recorded_by, created_by, updated_by)
           VALUES ($1, $2, $3, $4, current_date, 100, 'cash', $5, $5, $5)`,
          [id, session.id, tubeWell, type, official],
        );
        return id;
      };
      await expect(pay('advance_return')).rejects.toThrow('payments_type_check');
      const sent = await pay('advance');
      await apply(dirs[at]!);
      const back = await pay('advance_return');
      const again = await pay('advance_return');
      const withId = (id: string) =>
        client.query(`UPDATE payments SET transaction_id = 'RET1' WHERE id = $1`, [id]);
      await withId(back);
      await expect(withId(again)).rejects.toThrow('payments_transaction_id_key');
      const cancel = (id: string, by: string | null, reason: string | null) =>
        client.query(
          `UPDATE payments SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3
            WHERE id = $1`,
          [id, by, reason],
        );
      await expect(cancel(sent, official, 'ভুল অঙ্ক')).rejects.toThrow('payments_cancel_check');
      await expect(cancel(back, null, 'ভুল অঙ্ক')).rejects.toThrow('payments_cancel_check');
      await expect(cancel(back, official, ' ')).rejects.toThrow('payments_cancel_check');
      await expect(
        client.query('UPDATE payments SET cancel_reason = $2 WHERE id = $1', [back, 'ভুল অঙ্ক']),
      ).rejects.toThrow('payments_cancel_check');
      await cancel(back, official, 'ভুল অঙ্ক');
      // the cancelled record gives its transaction id to the one that corrects it, and to no other
      await withId(again);
      await expect(withId(sent)).rejects.toThrow('payments_transaction_id_key');
      // the way back keeps every record: it refuses while one of returned money is there
      await expect(apply(dirs[at]!, 'down.sql')).rejects.toThrow('payments_type_check');
      const kept = await client.query<{ cancel_reason: string }>(
        'SELECT cancel_reason FROM payments WHERE id = $1',
        [back],
      );
      expect(kept.rows[0]!.cancel_reason).toBe('ভুল অঙ্ক');
    } finally {
      await client.end();
    }
  });

  it('the Qurbani donors migration takes the two sheets, a donor without contact and an unsent message, keeps an import only with its rows while it waits, and down refuses while such a donor is kept', async () => {
    const dirs = migrationDirs();
    const at = dirs.indexOf('20261228100000_qurbani_donors');
    expect(at).toBeGreaterThan(0);
    const db = await freshDatabase('qurbani');
    const client = newClient(urlFor(db));
    await client.connect();
    try {
      const apply = (dir: string, file = 'migration.sql') =>
        client.query(readFileSync(join(MIGRATIONS_DIR, dir, file), 'utf8'));
      for (const dir of dirs.slice(0, at)) await apply(dir);
      const session = await project(client);
      const official = await user(client);
      const donor = (source: string, contact: string | null = '01712345678') =>
        client.query(
          `INSERT INTO donors (id, project_id, source, name, mobile, amount, cow_shares)
           VALUES ($1, $2, $3, 'Test Donor', $4, 14000, 1) RETURNING id`,
          [randomUUID(), session.id, source, contact],
        );
      await donor('ssl');
      await expect(donor('cash_form')).rejects.toThrow('donors_source_check');
      await expect(donor('manual', null)).rejects.toThrow('donors_contact_check');
      await apply(dirs[at]!);
      const kept = await client.query<{ source: string }>('SELECT source FROM donors');
      expect(kept.rows.map((r) => r.source)).toEqual(['ssl_sheet']);
      await expect(donor('ssl')).rejects.toThrow('donors_source_check');
      await donor('ssl_sheet');
      const cash = (await donor('cash_form', null)).rows[0]!.id as string;
      // a cancel names who cancelled and why
      const cancel = (by: string | null, reason: string | null) =>
        client.query(
          'UPDATE donors SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1',
          [cash, by, reason],
        );
      await expect(cancel(null, 'paid twice')).rejects.toThrow('donors_cancel_check');
      await expect(cancel(official, ' ')).rejects.toThrow('donors_cancel_check');
      await cancel(official, 'paid twice');
      // an import keeps its rows only while it waits, and a confirm names who confirmed
      const importId = randomUUID();
      const addImport = (state: string, rows: string | null) =>
        client.query(
          `INSERT INTO donor_imports (id, project_id, kind, file_name, file_sha256, state, rows, expires_at)
           VALUES ($1, $2, 'ssl_sheet', 'donors.xlsx', $3, $4, $5::jsonb, now() + interval '7 days')`,
          [randomUUID(), session.id, 'a'.repeat(64), state, rows],
        );
      await expect(addImport('preview', null)).rejects.toThrow('donor_imports_rows_check');
      await expect(addImport('expired', '[]')).rejects.toThrow('donor_imports_rows_check');
      await expect(addImport('confirmed', null)).rejects.toThrow('donor_imports_confirmed_check');
      await client.query(
        `INSERT INTO donor_imports (id, project_id, kind, file_name, file_sha256, rows, expires_at)
         VALUES ($1, $2, 'cash_form', 'cash.csv', $3, '[]', now() + interval '7 days')`,
        [importId, session.id, 'b'.repeat(64)],
      );
      await expect(
        client.query(`UPDATE donor_imports SET file_sha256 = 'nope' WHERE id = $1`, [importId]),
      ).rejects.toThrow('donor_imports_sha256_check');
      await client.query(
        `UPDATE donor_imports SET state = 'confirmed', rows = NULL, confirmed_at = now(),
                confirmed_by = $2 WHERE id = $1`,
        [importId, official],
      );
      await client.query('UPDATE donors SET import_batch = $2 WHERE id = $1', [cash, importId]);
      // one message row per donor, animal, kind and channel; "no address" is a status of its own
      const animal = randomUUID();
      await client.query(
        `INSERT INTO animals (id, project_id, type, number, total_shares) VALUES ($1, $2, 'cow', 1, 7)`,
        [animal, session.id],
      );
      const message = (status: string) =>
        client.query(
          `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status)
           VALUES ($1, $2, $3, 'pre_notification', 'email', $4)`,
          [randomUUID(), cash, animal, status],
        );
      await message('no_address');
      await expect(message('queued')).rejects.toThrow(
        'donor_messages_donor_id_animal_id_kind_channel_key',
      );
      // the way back deletes nothing: it refuses while a donor of the cash form is kept
      await expect(apply(dirs[at]!, 'down.sql')).rejects.toThrow('qurbani_donors down');
      await client.query('DELETE FROM donor_messages');
      await client.query(`DELETE FROM donors WHERE source = 'cash_form'`);
      await expect(apply(dirs[at]!, 'down.sql')).rejects.toThrow('qurbani_donors down');
      await client.query('DELETE FROM donor_imports');
      // a donor without contact still stops the way back, by the old check
      const plain = (await donor('manual', null)).rows[0]!.id as string;
      await expect(apply(dirs[at]!, 'down.sql')).rejects.toThrow('donors_contact_check');
      await client.query('DELETE FROM donors WHERE id = $1', [plain]);
      await apply(dirs[at]!, 'down.sql');
      const back = await client.query<{ source: string }>('SELECT DISTINCT source FROM donors');
      expect(back.rows.map((r) => r.source)).toEqual(['ssl']);
      // the three old checks are back
      await expect(donor('cash_form')).rejects.toThrow('donors_source_check');
      await expect(donor('manual', null)).rejects.toThrow('donors_contact_check');
      const kept2 = (await donor('manual')).rows[0]!.id as string;
      await expect(
        client.query(
          `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status)
           VALUES ($1, $2, $3, 'pre_notification', 'email', 'no_address')`,
          [randomUUID(), kept2, animal],
        ),
      ).rejects.toThrow('donor_messages_status_check');
      await apply(dirs[at]!);
    } finally {
      await client.end();
    }
  });

  it('schema.prisma and the migrations do not drift apart', async () => {
    const shadow = await freshDatabase('shadow');
    const apiDir = join(import.meta.dirname, '../..');
    const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
    const result = spawnSync(
      process.execPath,
      [
        prismaCli,
        'migrate',
        'diff',
        '--from-migrations',
        'prisma/migrations',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      {
        cwd: apiDir,
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: urlFor(shadow), SHADOW_DATABASE_URL: urlFor(shadow) },
      },
    );
    expect(result.stdout + result.stderr).toContain('No difference detected');
    expect(result.status).toBe(0);
  }, 180_000);
});
