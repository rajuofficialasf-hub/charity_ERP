// pnpm --filter @css/api load:seed [--fresh]: builds the load database css_erp_perf_load
// (docs/testing/LOAD_TEST.md, "Machine and data set"): the measurement data set of
// docs/testing/PERFORMANCE.md built by perf:seed under its own name, the job queue's schema, then a
// distribution day in the demo iftar session for 2,000 of its volunteers, who can sign in with
// LOAD_PASSWORD. Each of them holds an accepted assignment, approved applications waiting for
// their package and a dispatch of as many packages, received. The ids the k6 scenarios need and
// one photo of the size a phone sends go to tests/load/.data/ (ignored by git). Only the load
// database on this machine, never under NODE_ENV=production (scripts/load-db.ts); no password is
// printed or written to a file. --fresh rebuilds the database from nothing.
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from '@node-rs/argon2';
import sharp from 'sharp';
import { uuidv7 } from '@css/shared';
import { PACKAGE_ITEM } from '@css/shared/distribution';
import { ARGON2_OPTIONS } from '../src/auth/password-hasher.js';
import { prismaClientFor, type Tx } from '../src/core/prisma.service.js';
import { installJobs } from '../src/jobs/install.js';
import { nameFormOnComponent, readDefinition, writeDefinitionRows } from '../src/services/forms.js';
import { Prisma, type PrismaClient } from '../src/generated/prisma/client.js';
import { loadDatabase, loadPassword } from './load-db.js';

/** The volunteers of the day. */
const VOLUNTEERS = 2_000;
/**
 * The packages each of them hands over on the day: an iftar volunteer serves the families of one
 * union, and the phone saves the rows in batches of up to 50 (docs/architecture/OFFLINE_SYNC.md).
 */
const ROWS_PER_VOLUNTEER = 20;
/** The session the day belongs to: the demo iftar session, at work on the distribution workflow. */
const SESSION = { code: 'IFT', year: 2026 } as const;
/** The settings row written last: without it the day is not complete. */
const MARKER = 'load.data_set';
/** A photo near the 300 KB and 1,600 px a phone sends after its compression. */
const PHOTO = { width: 1600, height: 1200, low: 240_000, high: 300_000 } as const;
/** The courier office a dispatch names, as the office's dispatch dialog asks for one. */
const COURIER = { name: 'Load Courier', address: 'Upazila office branch' } as const;
/** The demo's ready application form, placed on the session as the office places one. */
const READY_FORM = 'demo_beneficiary_application';
const FORM_KEY = 'load_application';

const DATA = resolve(import.meta.dirname, '../../../tests/load/.data');
const fresh = process.argv.includes('--fresh');
const { url, database } = loadDatabase('load:seed');
const password = loadPassword('load:seed');

function step(label: string, args: string[]): void {
  console.warn(`load:seed: ${label}`);
  const result = spawnSync('pnpm', args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, DATABASE_URL: url, PERF_DATABASE_URL: url },
  });
  if (result.status !== 0) {
    console.error(`load:seed: ${label} failed.`);
    process.exit(result.status ?? 1);
  }
}

async function one<T>(db: Tx, sql: Prisma.Sql): Promise<T> {
  const [row] = await db.$queryRaw<T[]>(sql);
  if (!row) throw new Error('load:seed: a row the demo seed should have written is missing');
  return row;
}

/**
 * The session's application form: the demo session holds only an empty draft, so the ready form
 * of the demo is placed on it and published, through the form service's own writers, as the
 * office's placement does. Returns the published version.
 */
async function applicationForm(db: Tx, projectId: string, actor: string): Promise<string> {
  const placed = await db.form.findFirst({
    where: { projectId, key: FORM_KEY },
    select: { formVersionsForm: { where: { status: 'published' }, select: { id: true } } },
  });
  const kept = placed?.formVersionsForm[0];
  if (kept) return kept.id;
  const ready = await db.form.findFirst({
    where: { projectId: null, key: READY_FORM },
    select: {
      id: true,
      titleBn: true,
      titleEn: true,
      formVersionsForm: {
        where: { status: 'published' },
        select: { id: true, versionNo: true },
      },
    },
  });
  const source = ready?.formVersionsForm[0];
  if (!ready || !source) throw new Error('load:seed: the demo ready form is not published');
  const formId = uuidv7();
  const versionId = uuidv7();
  await db.form.create({
    data: {
      id: formId,
      projectId,
      key: FORM_KEY,
      titleBn: ready.titleBn,
      titleEn: ready.titleEn,
      kind: 'beneficiary_application',
      sourceFormId: ready.id,
      sourceVersionNo: source.versionNo,
      createdBy: actor,
      updatedBy: actor,
    },
  });
  await db.formVersion.create({
    data: { id: versionId, formId, versionNo: 1, createdBy: actor, updatedBy: actor },
  });
  await writeDefinitionRows(db, versionId, await readDefinition(db, source.id, 'official'), actor);
  await db.formVersion.update({
    where: { id: versionId },
    data: { status: 'published', publishedAt: new Date(), publishedBy: actor, updatedBy: actor },
  });
  await nameFormOnComponent(db, projectId, formId, actor);
  return versionId;
}

/**
 * The day: the volunteers, their assignments, their applications and their packages, in one
 * transaction on one connection, so the temporary tables live through it.
 */
async function day(db: Tx): Promise<void> {
  const project = await one<{ id: string }>(
    db,
    Prisma.sql`
      SELECT id FROM projects
      WHERE code = ${SESSION.code} AND year = ${SESSION.year} AND status = 'active'`,
  );
  const head = await one<{ id: string }>(
    db,
    Prisma.sql`SELECT id FROM users WHERE email = 'head@example.org'`,
  );
  const session = {
    id: project.id,
    form_version_id: await applicationForm(db, project.id, head.id),
  };

  // the volunteers of the measurement data set who could work today, one union each, so no two
  // of them reach for the same families
  await db.$executeRaw`
    CREATE TEMP TABLE load_vol AS
    SELECT v.id AS volunteer_id, v.user_id, v.division_id, v.district_id, v.union_id,
           row_number() OVER (ORDER BY u.mobile)::int AS k
    FROM (SELECT DISTINCT ON (v.union_id) v.*
          FROM volunteers v
          JOIN users u ON u.id = v.user_id
          WHERE u.state = 'active' AND u.kind = 'volunteer' AND u.mobile LIKE '016%'
            AND v.type IN ('general', 'both') AND NOT v.inactive_flag AND v.approved_at IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM blocklist b
                            WHERE b.subject_type = 'volunteer' AND b.subject_id = v.id AND b.active)
          ORDER BY v.union_id, u.mobile) v
    JOIN users u ON u.id = v.user_id
    ORDER BY u.mobile
    LIMIT ${VOLUNTEERS}`;
  const found = await one<{ c: number }>(db, Prisma.sql`SELECT count(*)::int AS c FROM load_vol`);
  if (found.c < VOLUNTEERS) throw new Error(`load:seed: only ${found.c} volunteers could work`);

  // the families each volunteer serves: active, not blocked, with an NID, in the volunteer's union
  await db.$executeRaw`
    CREATE TEMP TABLE load_ben AS
    SELECT lv.k, lv.volunteer_id, lv.user_id, b.id AS beneficiary_id, b.name,
           b.division_id, b.district_id, b.union_id
    FROM load_vol lv
    CROSS JOIN LATERAL (
      SELECT b.id, b.name, b.division_id, b.district_id, b.union_id
      FROM beneficiaries b
      WHERE b.union_id = lv.union_id AND b.status = 'active' AND b.nid IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM blocklist x
                        WHERE x.subject_type = 'beneficiary' AND x.subject_id = b.id AND x.active)
        AND NOT EXISTS (SELECT 1 FROM applications a
                        WHERE a.project_id = ${session.id}::uuid AND a.beneficiary_id = b.id)
      ORDER BY b.id
      LIMIT ${ROWS_PER_VOLUNTEER}) b`;
  const families = await one<{ c: number }>(
    db,
    Prisma.sql`SELECT count(*)::int AS c FROM load_ben`,
  );
  if (families.c < VOLUNTEERS * ROWS_PER_VOLUNTEER)
    throw new Error(`load:seed: only ${families.c} families were found`);

  await db.$executeRaw`
    INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id,
      permission_set, consent_status, consent_at, assigned_by, created_at, created_by)
    SELECT pg_temp.uuid7(now() - interval '10 days'), ${session.id}::uuid, volunteer_id,
           division_id, 'application_distribution', 'accepted', now() - interval '9 days',
           ${head.id}::uuid, now() - interval '10 days', ${head.id}::uuid
    FROM load_vol`;
  // approved and handed to the distribution, as the office's decisions leave them
  await db.$executeRaw`
    INSERT INTO applications (id, project_id, form_version_id, beneficiary_id, owner_volunteer_id,
      created_by_user_id, status, region_location_id, district_id, union_id, identity_kind,
      applicant_name, submitted_at, submitted_by, reviewed_at, reviewed_by, approved_at,
      approved_by, created_at, created_by, updated_at, updated_by)
    SELECT pg_temp.uuid7(now() - interval '8 days'), ${session.id}::uuid,
           ${session.form_version_id}::uuid, beneficiary_id, volunteer_id, user_id,
           'implementation', division_id, district_id, union_id, 'nid', name,
           now() - interval '8 days', user_id, now() - interval '6 days', ${head.id}::uuid,
           now() - interval '5 days', ${head.id}::uuid, now() - interval '8 days', user_id,
           now() - interval '5 days', ${head.id}::uuid
    FROM load_ben`;
  // one dispatch each, received in full two days ago, with the movements a receipt writes
  await db.$executeRaw`
    INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on,
      courier_address, dispatched_by, received_quantity, received_on, planned_on, received_by,
      received_at, created_by, updated_by)
    SELECT pg_temp.uuid7(now() - interval '3 days'), ${session.id}::uuid, volunteer_id,
           ${ROWS_PER_VOLUNTEER}::int, current_date - 3, ${JSON.stringify(COURIER)}::jsonb, ${head.id}::uuid,
           ${ROWS_PER_VOLUNTEER}::int, current_date - 2, current_date, user_id,
           now() - interval '2 days', ${head.id}::uuid, user_id
    FROM load_vol`;
  await db.$executeRaw`
    INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity, created_at,
      created_by)
    SELECT pg_temp.uuid7(m.at), ${session.id}::uuid, lv.volunteer_id, ${PACKAGE_ITEM}, m.kind,
           ${ROWS_PER_VOLUNTEER}::int, m.at, CASE m.kind WHEN 'sent' THEN ${head.id}::uuid ELSE lv.user_id END
    FROM load_vol lv
    CROSS JOIN (VALUES ('sent', now() - interval '3 days'),
                       ('received', now() - interval '2 days')) AS m(kind, at)`;
  await db.$executeRaw`ANALYZE applications, project_volunteers, stock_dispatches, stock_movements`;
  await db.$executeRaw`
    INSERT INTO settings (key, value)
    SELECT ${MARKER}, jsonb_build_object(
      'volunteers', ${VOLUNTEERS}::int, 'rowsPerVolunteer', ${ROWS_PER_VOLUNTEER}::int,
      'sessionId', ${session.id}::text, 'at', now(),
      'users', (SELECT jsonb_agg(user_id ORDER BY k) FROM load_vol))`;
}

/** A time-ordered id for the rows written here, as the app writes its own (the one connection's). */
async function uuid7Function(db: PrismaClient): Promise<void> {
  await db.$executeRaw`
    CREATE OR REPLACE FUNCTION pg_temp.uuid7(ts timestamptz) RETURNS uuid LANGUAGE sql VOLATILE AS $$
      SELECT encode(set_bit(set_bit(overlay(uuid_send(gen_random_uuid())
        PLACING substring(int8send(floor(extract(epoch FROM ts) * 1000)::bigint) FROM 3)
        FROM 1 FOR 6), 52, 1), 53, 1), 'hex')::uuid
    $$`;
}

/**
 * The users of the load accounts as the marker row lists them, so no other account of the data
 * set ever gets the password.
 */
const LOAD_USERS = Prisma.sql`
  SELECT jsonb_array_elements_text(value -> 'users')::uuid FROM settings WHERE key = ${MARKER}`;

/** The ids the scenarios read: each volunteer's sign-in, session, union and families of the day. */
async function writeAccounts(db: PrismaClient): Promise<number> {
  const rows = await db.$queryRaw<
    {
      mobile: string;
      project_id: string;
      form_version_id: string;
      division_id: string;
      district_id: string;
      upazila_id: string;
      union_id: string;
      applications: { id: string; nid: string }[];
    }[]
  >`
    SELECT u.mobile, a.project_id, a.form_version_id,
           v.division_id, v.district_id, v.upazila_id, v.union_id,
           json_agg(json_build_object('id', a.id, 'nid', b.nid) ORDER BY a.id) AS applications
    FROM applications a
    JOIN volunteers v ON v.id = a.owner_volunteer_id
    JOIN users u ON u.id = v.user_id
    JOIN beneficiaries b ON b.id = a.beneficiary_id
    WHERE a.project_id = (SELECT (value ->> 'sessionId')::uuid FROM settings WHERE key = ${MARKER})
      AND u.id IN (${LOAD_USERS})
    GROUP BY u.mobile, a.project_id, a.form_version_id,
             v.division_id, v.district_id, v.upazila_id, v.union_id
    ORDER BY u.mobile`;
  const accounts = rows.map((r) => ({
    loginId: r.mobile,
    projectId: r.project_id,
    formVersionId: r.form_version_id,
    // the volunteer's own union: where the new applications of the day are
    address: {
      divisionId: r.division_id,
      districtId: r.district_id,
      upazilaId: r.upazila_id,
      unionId: r.union_id,
    },
    applications: r.applications,
  }));
  writeFileSync(resolve(DATA, 'accounts.json'), JSON.stringify(accounts));
  return accounts.length;
}

/** A photo whose size lands between the bounds, from a gradient with a little grain. */
async function writePhoto(): Promise<number> {
  const target = resolve(DATA, 'photo.jpg');
  const { width, height, low, high } = PHOTO;
  const pixels = Buffer.alloc(width * height * 3);
  for (const grain of [6, 10, 14, 18, 24]) {
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 3;
        const noise = () => randomInt(-grain, grain + 1);
        pixels[i] = Math.max(0, Math.min(255, (x * 255) / width + noise()));
        pixels[i + 1] = Math.max(0, Math.min(255, (y * 255) / height + noise()));
        pixels[i + 2] = Math.max(0, Math.min(255, 128 + noise()));
      }
    for (const quality of [82, 75, 70, 60, 50]) {
      const jpeg = await sharp(pixels, { raw: { width, height, channels: 3 } })
        .jpeg({ quality })
        .toBuffer();
      if (jpeg.length >= low && jpeg.length <= high) {
        writeFileSync(target, jpeg);
        return jpeg.length;
      }
    }
  }
  throw new Error('load:seed: no photo of the wanted size could be made');
}

async function main(): Promise<void> {
  step('the measurement data set', [
    'exec',
    'tsx',
    '--conditions=@css/source',
    'scripts/perf-seed.ts',
    ...(fresh ? ['--fresh'] : []),
  ]);
  console.warn('load:seed: the job queue');
  await installJobs(url);
  const db = prismaClientFor(url, { max: 1, idleTimeoutMillis: 0 });
  try {
    await uuid7Function(db);
    const marker = await db.$queryRaw<unknown[]>`SELECT 1 FROM settings WHERE key = ${MARKER}`;
    if (marker.length) console.warn(`load:seed: ${database} already holds the day.`);
    else {
      const start = Date.now();
      await db.$transaction((tx) => day(tx), { maxWait: 10_000, timeout: 600_000 });
      console.warn(`load:seed: the day written in ${Math.round((Date.now() - start) / 1000)} s.`);
    }
    // the password of this build: one hash, shared by every load account
    const updated = await db.$executeRaw`
      UPDATE users u SET password_hash = ${await hash(password, ARGON2_OPTIONS)},
                         password_change_required = false, failed_login_count = 0,
                         locked_until = NULL
      WHERE u.id IN (${LOAD_USERS})`;
    // the role an approval gives a volunteer of their type, which the measurement data set's
    // volunteers lack: without it a volunteer holds no permission of the project's set
    const roles = await db.$executeRaw`
      INSERT INTO user_roles (id, user_id, role_key, granted_by, granted_at)
      SELECT pg_temp.uuid7(now() - interval '30 days'), v.user_id, 'volunteer_' || v.type,
             (SELECT id FROM users WHERE email = 'head@example.org'), now() - interval '30 days'
      FROM volunteers v
      WHERE v.user_id IN (${LOAD_USERS})
        AND NOT EXISTS (SELECT 1 FROM user_roles r
                        WHERE r.user_id = v.user_id AND r.role_key = 'volunteer_' || v.type
                          AND r.revoked_at IS NULL)`;
    if (roles) console.warn(`load:seed: ${roles} volunteers given the role of their type`);
    // a data set built before the dispatches named their courier office
    await db.$executeRaw`
      UPDATE stock_dispatches SET courier_address = ${JSON.stringify(COURIER)}::jsonb
      WHERE courier_address = '{}'::jsonb
        AND project_id = (SELECT (value ->> 'sessionId')::uuid FROM settings WHERE key = ${MARKER})`;
    mkdirSync(DATA, { recursive: true });
    const accounts = await writeAccounts(db);
    const photo = existsSync(resolve(DATA, 'photo.jpg')) ? null : await writePhoto();
    console.warn(
      `load:seed: ${updated} accounts signed in by LOAD_PASSWORD, ${accounts} written to tests/load/.data/accounts.json` +
        (photo ? `, a photo of ${photo} bytes` : ''),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
