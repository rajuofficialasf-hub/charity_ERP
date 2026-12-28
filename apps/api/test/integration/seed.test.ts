import {
  isDemoName,
  isFakeBirthReg,
  isFakeEmail,
  isFakeMobile,
  isFakeNid,
  mergeWorkflowTemplates,
  NOTIFICATION_TEMPLATES,
  workflowDefinitionSchema,
} from '@css/shared';
import { SETTING_DEFAULTS } from '@css/shared/settings';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { json, SeedContext, seedId } from '../../seed/context.js';
import { readPermissionsFile } from '../../seed/sets/base/access.js';
import { deriveTransitions, readWorkflowTemplates } from '../../seed/sets/base/workflows.js';
import { DEMO_ALERT_KINDS, DEMO_ALERT_WORK } from '../../seed/sets/demo/alerts.js';
import {
  DEMO_DUPLICATE_PAIRS,
  DEMO_DISTRIBUTOR,
  DEMO_HELPED_BENEFICIARY,
  DEMO_STAFF,
} from '../../seed/sets/demo/index.js';
import { DEMO_CLAIMS, DEMO_FUND, DEMO_PAYMENT } from '../../seed/sets/demo/money.js';
import { DEMO_CONSTRUCTION } from '../../seed/sets/demo/construction.js';
import { DEMO_SAFE_WATER, DEMO_TUBE_WELLS } from '../../seed/sets/demo/safe-water.js';
import { DEMO_ANIMALS, DEMO_DONORS, DEMO_QURBANI } from '../../seed/sets/demo/qurbani.js';
import { DEMO_PLANTINGS, DEMO_TREE_PLANTING } from '../../seed/sets/demo/tree-planting.js';
import { runSeed, type SeedReport } from '../../seed/run.js';
import { prismaClientFor } from '../../src/core/prisma.service.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { cloneTemplate } from './support/db.js';

// Seed framework: deterministic, idempotent, fake data only, never outside dev/test. The seed
// writes through Prisma; the checks read through the test's own client.
let db: Client;
let prisma: PrismaClient;
let url: string;
let drop: () => Promise<void>;
let first: SeedReport;

const SEEDED_TABLES = [
  'users',
  'locations',
  'reference_lists',
  'roles',
  'permissions',
  'workflow_definitions',
  'workflow_transitions',
  'notification_templates',
  'form_library_fields',
  'form_library_sections',
  'project_templates',
  'settings',
  'programs',
  'user_roles',
  'volunteers',
  'beneficiaries',
  'blocklist',
  'project_series',
  'projects',
  'id_sequences',
  'project_areas',
  'project_components',
  'forms',
  'form_versions',
  'applications',
  'beneficiary_merge_candidates',
  'fund_sources',
  'expense_claims',
  'expense_items',
  'payments',
  'budget_ledger',
  'project_volunteers',
  'stock_dispatches',
  'stock_movements',
  'stock_remainders',
  'activities',
  'distributions',
  'identity_attempts',
  'alerts',
  'notifications',
];

async function contentHash(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of SEEDED_TABLES) {
    const { rows } = await db.query(
      `SELECT md5(coalesce(string_agg(row_to_json(t)::text, '|' ORDER BY row_to_json(t)::text), '')) AS h, count(*)::int AS n FROM "${table}" t`,
    );
    out[table] = `${rows[0].n}:${rows[0].h}`;
  }
  return out;
}

beforeAll(async () => {
  ({ client: db, url, drop } = await cloneTemplate(inject('templateDb')));
  prisma = prismaClientFor(url);
  first = await runSeed(prisma, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });
}, 180_000);
afterAll(async () => {
  await prisma.$disconnect();
  await drop();
});

describe('seed runner', () => {
  it('is idempotent: a second run changes nothing, not even updated_at', async () => {
    expect(first.totals.inserted).toBeGreaterThan(700);
    const before = await contentHash();
    const second = await runSeed(prisma, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });
    expect({ inserted: second.totals.inserted, updated: second.totals.updated }).toEqual({
      inserted: 0,
      updated: 0,
    });
    expect(await contentHash()).toEqual(before);
  });

  it('leaves a notification text the sync moved to a newer version as it is', async () => {
    // `notifications:sync` keeps the first version and makes a second, active one, for a text
    // that changed after the database was made
    const { rows } = await db.query(
      `SELECT key, channel FROM notification_templates WHERE version = 1 AND locale = 'bn' ORDER BY key, channel LIMIT 1`,
    );
    const { key, channel } = rows[0] as { key: string; channel: string };
    await db.query(
      `UPDATE notification_templates SET active = false WHERE key = $1 AND channel = $2 AND version = 1`,
      [key, channel],
    );
    await db.query(
      `INSERT INTO notification_templates (id, key, channel, locale, subject, title, body, variables, version, active)
       SELECT gen_random_uuid(), key, channel, locale, subject, title, 'the newer text', variables, 2, true
         FROM notification_templates WHERE key = $1 AND channel = $2 AND version = 1`,
      [key, channel],
    );
    await runSeed(prisma, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });
    const after = await db.query(
      `SELECT version, active, body FROM notification_templates WHERE key = $1 AND channel = $2 AND locale = 'bn' ORDER BY version`,
      [key, channel],
    );
    expect(after.rows.map((r) => [r.version, r.active])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(after.rows[1].body).toBe('the newer text');
  });

  it('refuses production and databases outside the dev/test pattern', async () => {
    await expect(
      runSeed(prisma, ['base'], { NODE_ENV: 'production', DATABASE_URL: url }),
    ).rejects.toThrow(/NODE_ENV is production/);
    await expect(
      runSeed(prisma, ['base'], {
        NODE_ENV: 'test',
        DATABASE_URL: url.replace(/\/[^/]+$/, '/postgres'),
      }),
    ).rejects.toThrow(/not a css_erp_dev, css_erp_test or css_erp_perf database/);
  });

  it('writes inside a transaction that a failure rolls back whole', async () => {
    const ctx = new SeedContext(prisma);
    await expect(
      ctx.transaction(async () => {
        await ctx.upsert('settings', { key: 'seed.probe', value: json({}) }, { key: ['key'] });
        throw new Error('stopped after the first row');
      }),
    ).rejects.toThrow('stopped after the first row');
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM settings WHERE key = 'seed.probe'`,
    );
    expect(rows[0].n).toBe(0);
  });

  it('refuses a table or column name that is not a plain lower-case name', async () => {
    const ctx = new SeedContext(prisma);
    await expect(ctx.upsert('settings"; DROP TABLE users; --', { key: 'x' })).rejects.toThrow(
      /is not a table or column name/,
    );
    await expect(ctx.upsert('settings', { 'key" = 1; --': 'x' }, { key: ['key'] })).rejects.toThrow(
      /is not a table or column name/,
    );
  });

  it('leaves the seed markers the production guard looks for', async () => {
    const { rows } = await db.query(
      `SELECT key FROM settings WHERE key LIKE 'seed.marker.%' ORDER BY key`,
    );
    expect(rows.map((r) => r.key)).toEqual(['seed.marker.base', 'seed.marker.demo']);
  });
});

describe('base set', () => {
  it('roles and permissions match permissions.yaml exactly', async () => {
    const file = readPermissionsFile();
    const roles = (
      await db.query('SELECT key, name_bn, name_en, kind, global_scope FROM roles ORDER BY key')
    ).rows;
    expect(roles).toEqual(
      Object.entries(file.roles)
        .map(([key, r]) => ({
          key,
          name_bn: r.name_bn,
          name_en: r.name_en,
          kind: r.kind,
          global_scope: r.global_scope,
        }))
        .sort((a, b) => a.key.localeCompare(b.key)),
    );
    const permissions = (
      await db.query(
        'SELECT name, module, sensitive, description FROM permissions ORDER BY name COLLATE "C"',
      )
    ).rows;
    expect(permissions).toEqual(
      file.permissions
        .map((p) => ({
          name: p.name,
          module: p.module,
          sensitive: p.sensitive,
          description: p.description,
        }))
        // the code-point order of the database's "C" collation, so '.' and '_' sort alike on both sides
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    );
    expect(roles).toHaveLength(17);
    expect(permissions).toHaveLength(170);
  });

  it('stores every workflow template merged and valid, with all its transitions', async () => {
    const templates = readWorkflowTemplates();
    const { rows } = await db.query(
      `SELECT d.key, d.definition, count(t.id)::int AS transitions FROM workflow_definitions d LEFT JOIN workflow_transitions t ON t.workflow_definition_id = d.id GROUP BY d.id ORDER BY d.key COLLATE "C"`,
    );
    // Code-point order on both sides: the database's default collation differs per platform.
    expect(rows.map((r) => r.key)).toEqual(templates.map((t) => t.template).sort());
    for (const r of rows) {
      expect(workflowDefinitionSchema.safeParse(r.definition).success).toBe(true);
      expect(r.transitions).toBe(
        deriveTransitions(mergeWorkflowTemplates(r.key, templates)).length,
      );
    }
  });

  it('seeds the reference lists and notification templates, and no form library or form template', async () => {
    const lists = (
      await db.query(
        'SELECT list_key, count(*)::int AS n FROM reference_lists GROUP BY list_key ORDER BY list_key',
      )
    ).rows;
    expect(Object.fromEntries(lists.map((l) => [l.list_key, l.n]))).toEqual({
      application_kind_default: 2,
      beneficiary_class_default: 8,
      consent_channel: 5,
      education_level: 6,
      expense_category_default: 5,
      gender: 2,
      guardian_relation: 2,
      issue_type_default: 6,
      marital_status: 6,
      media_platform: 4,
      media_role: 6,
      media_stage: 13,
      mobile_owner: 4,
      payment_method: 5,
      relationship: 17,
    });
    // the media stages the rules need are system entries; each platform names its kind
    const media = (
      await db.query<{
        list_key: string;
        code: string;
        is_system: boolean;
        channel: string | null;
      }>(
        `SELECT list_key, code, is_system, attributes ->> 'kind' AS channel FROM reference_lists
          WHERE list_key IN ('media_stage', 'media_platform') AND (is_system OR list_key = 'media_platform')
          ORDER BY list_key, code`,
      )
    ).rows;
    expect(media.map((m) => [m.list_key, m.code, m.is_system, m.channel])).toEqual([
      ['media_platform', 'ahmadullah_facebook', false, 'facebook'],
      ['media_platform', 'ahmadullah_youtube', false, 'youtube'],
      ['media_platform', 'asf_facebook', false, 'facebook'],
      ['media_platform', 'asf_youtube', false, 'youtube'],
      ['media_stage', 'accepted', true, null],
      ['media_stage', 'cancelled', true, null],
      ['media_stage', 'done', true, null],
      ['media_stage', 'in_review', true, null],
      ['media_stage', 'on_hold', true, null],
      ['media_stage', 'published', true, null],
      ['media_stage', 'ready_to_publish', true, null],
    ]);
    const notif = (
      await db.query(
        `SELECT count(DISTINCT key)::int AS keys, count(*) FILTER (WHERE locale = 'bn')::int AS bn, count(*) FILTER (WHERE locale = 'en')::int AS en FROM notification_templates`,
      )
    ).rows[0];
    expect(notif.bn).toBe(notif.en);
    expect(notif.keys).toBe(NOTIFICATION_TEMPLATES.length);
    // the Monitoring Team builds the library and every form: the seed writes neither
    const templates = await db.query(
      `SELECT key FROM project_templates WHERE definition->>'kind' = 'form_template'`,
    );
    expect(templates.rows).toEqual([]);
    for (const table of ['form_library_sections', 'form_library_fields'])
      expect((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, table).toBe(0);
    // the library form the migration made stays empty, with its one draft
    const library = await db.query(
      `SELECT v.status, (SELECT count(*)::int FROM form_sections s WHERE s.form_version_id = v.id) AS sections
         FROM forms f JOIN form_versions v ON v.form_id = f.id WHERE f.kind = 'library'`,
    );
    expect(library.rows).toEqual([{ status: 'draft', sections: 0 }]);
  });

  it('seeds every setting with its decided default, once', async () => {
    const rows = (
      await db.query("SELECT key, value FROM settings WHERE key NOT LIKE 'seed.%' ORDER BY key")
    ).rows;
    expect(Object.fromEntries(rows.map((r) => [r.key, r.value]))).toEqual(SETTING_DEFAULTS);
    expect(SETTING_DEFAULTS['monitoring.thresholds']).toMatchObject({
      reviewPendingDays: 7,
      approvalPendingDays: 5,
      noUpdateDays: 7,
      inactiveVolunteerDays: 14,
      budgetAlertPercent: 90,
    });
    // a value the admin changed stays when the seed runs again
    const setReview = (days: number) =>
      db.query(
        `UPDATE settings SET value = jsonb_set(value, '{reviewPendingDays}', $1::jsonb) WHERE key = 'monitoring.thresholds'`,
        [String(days)],
      );
    await setReview(9);
    try {
      await runSeed(prisma, ['base'], { NODE_ENV: 'test', DATABASE_URL: url });
      const kept = (
        await db.query(`SELECT value FROM settings WHERE key = 'monitoring.thresholds'`)
      ).rows[0].value;
      expect(kept.reviewPendingDays).toBe(9);
    } finally {
      await setReview(7);
    }
  });
});

describe('demo set', () => {
  it('makes the demo Admin the Main Admin and leaves the Head a Head', async () => {
    const rows = (
      await db.query(
        `SELECT u.email, u.is_system_owner, r.role_key FROM users u JOIN user_roles r ON r.user_id = u.id AND r.revoked_at IS NULL
         WHERE u.email IN ('admin@example.org', 'head@example.org') ORDER BY u.email`,
      )
    ).rows;
    expect(rows).toEqual([
      { email: 'admin@example.org', is_system_owner: true, role_key: 'admin' },
      { email: 'head@example.org', is_system_owner: false, role_key: 'department_head' },
    ]);
  });

  it('moves the Main Admin of a database seeded before the Admin role to the demo Admin, once', async () => {
    const cloned = await cloneTemplate(inject('templateDb'));
    const client = cloned.client;
    const older = prismaClientFor(cloned.url);
    const url = cloned.url;
    try {
      await runSeed(older, ['base'], { NODE_ENV: 'test', DATABASE_URL: url });
      // the demo Head as the admin role migration leaves an older database: the Main Admin,
      // holding the admin role, the Head role ended
      const head = seedId('user:department_head');
      await client.query(
        `INSERT INTO users (id, kind, email, mobile, password_hash, state, display_name, is_system_owner)
         VALUES ($1, 'staff', 'head@example.org', '01700000001', 'x', 'active', 'ডিপার্টমেন্ট হেড', true)`,
        [head],
      );
      await client.query(
        `INSERT INTO user_roles (id, user_id, role_key, granted_by, revoked_at) VALUES
           ($1, $2, 'department_head', $2, now()), (gen_random_uuid(), $2, 'admin', $2, NULL)`,
        [seedId(`user-role:${head}:department_head`), head],
      );
      const state = async () =>
        (
          await client.query(
            `SELECT u.email, u.is_system_owner, array_agg(r.role_key ORDER BY r.role_key) FILTER (WHERE r.revoked_at IS NULL) AS roles
             FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
             WHERE u.email IN ('admin@example.org', 'head@example.org') GROUP BY u.email, u.is_system_owner ORDER BY u.email`,
          )
        ).rows;
      await runSeed(older, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });
      expect(await state()).toEqual([
        { email: 'admin@example.org', is_system_owner: true, roles: ['admin'] },
        { email: 'head@example.org', is_system_owner: false, roles: ['department_head'] },
      ]);
      // the Head's sessions reload their access after the handover
      const version = await client.query(
        `SELECT permission_version FROM users WHERE email = 'head@example.org'`,
      );
      expect(version.rows[0].permission_version).toBeGreaterThan(1);
      // a later seed leaves a role the owner changed since as it is
      await client.query(
        `UPDATE user_roles SET revoked_at = now() WHERE user_id = $1 AND role_key = 'department_head'`,
        [head],
      );
      await client.query(
        `INSERT INTO user_roles (id, user_id, role_key, granted_by) VALUES (gen_random_uuid(), $1, 'program_manager', $1)`,
        [head],
      );
      await runSeed(older, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });
      expect((await state())[1]).toEqual({
        email: 'head@example.org',
        is_system_owner: false,
        roles: ['program_manager'],
      });
    } finally {
      await older.$disconnect();
      await cloned.drop();
    }
  }, 180_000);

  it('leaves a Main Admin the owner chose where it is: the new demo Admin takes no flag', async () => {
    const cloned = await cloneTemplate(inject('templateDb'));
    const client = cloned.client;
    const other = prismaClientFor(cloned.url);
    try {
      await runSeed(other, ['base'], { NODE_ENV: 'test', DATABASE_URL: cloned.url });
      const chosen = seedId('user:someone-else');
      await client.query(
        `INSERT INTO users (id, kind, email, mobile, password_hash, state, display_name, is_system_owner)
         VALUES ($1, 'staff', 'chosen@example.org', '01700000999', 'x', 'active', 'x', true)`,
        [chosen],
      );
      await client.query(
        `INSERT INTO user_roles (id, user_id, role_key, granted_by) VALUES (gen_random_uuid(), $1, 'admin', $1)`,
        [chosen],
      );
      await runSeed(other, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: cloned.url });
      const owners = (
        await client.query(`SELECT email FROM users WHERE is_system_owner ORDER BY email`)
      ).rows;
      expect(owners).toEqual([{ email: 'chosen@example.org' }]);
      const head = (
        await client.query(
          `SELECT r.role_key FROM user_roles r JOIN users u ON u.id = r.user_id
           WHERE u.email = 'head@example.org' AND r.revoked_at IS NULL`,
        )
      ).rows;
      expect(head).toEqual([{ role_key: 'department_head' }]);
    } finally {
      await other.$disconnect();
      await cloned.drop();
    }
  }, 180_000);

  it('has one account per official role, the Main Admin and the volunteer mix', async () => {
    const byRole = Object.fromEntries(
      (
        await db.query(`SELECT role_key, count(*)::int AS n FROM user_roles GROUP BY role_key`)
      ).rows.map((r) => [r.role_key, r.n]),
    );
    expect(byRole).toEqual({
      admin: 1,
      department_head: 1,
      monitoring_team: 1,
      program_manager: 3,
      regional_program_manager: 3,
      project_executive: 1,
      official_daee: 1,
      procurement_team: 1,
      media_team: 1,
      media_director: 1,
      media_assistant_director: 1,
      finance_team: 1,
      volunteer_general: 17,
      volunteer_both: 1,
      volunteer_local_daee: 1,
      volunteer_team_member: 1,
      volunteer_paid: 1,
    });
    expect(
      (await db.query('SELECT count(*)::int AS n FROM users WHERE is_system_owner')).rows[0].n,
    ).toBe(1);
    expect(DEMO_STAFF).toHaveLength(16);
    // the dedicated official of the handover journey holds one project area of its own
    const areas = (
      await db.query(
        `SELECT a.location_id <> ALL (SELECT location_id FROM project_areas o WHERE o.rpm_user_id <> a.rpm_user_id) AS own_location FROM project_areas a JOIN users u ON u.id = a.rpm_user_id WHERE u.email = 'handover.rpm@example.org'`,
      )
    ).rows;
    expect(areas).toEqual([{ own_location: true }]);
    // a PM can place a published ready form for beneficiary applications in a test; its
    // questions carry the seven identity marks, and the officials' designations read in Bengali
    const ready = (
      await db.query(
        `SELECT f.kind, v.status, count(q.id)::int AS questions,
                count(q.standard_column)::int AS marked
           FROM forms f JOIN form_versions v ON v.form_id = f.id
           JOIN form_sections s ON s.form_version_id = v.id
           JOIN form_fields q ON q.form_section_id = s.id
          WHERE f.project_id IS NULL AND f.key = 'demo_beneficiary_application'
          GROUP BY f.kind, v.status`,
      )
    ).rows;
    expect(ready).toEqual([
      { kind: 'beneficiary_application', status: 'published', questions: 8, marked: 7 },
    ]);
    expect(
      (
        await db.query(
          `SELECT count(*)::int AS n FROM users WHERE kind = 'staff' AND designation ~ '[A-Za-z]'`,
        )
      ).rows[0].n,
    ).toBe(0);
    const team = (
      await db.query(
        `SELECT t.reference_nid, m.nid FROM volunteers t JOIN volunteers m ON m.id = t.reference_volunteer_id WHERE t.type = 'team_member'`,
      )
    ).rows;
    expect(team).toHaveLength(1);
    expect(team[0].reference_nid).toBe(team[0].nid);
  });

  it('builds five houses in Rangpur, each at its own step, with the issues of the work', async () => {
    const houses = (
      await db.query(
        `SELECT a.app_no, a.status, a.stage,
                (SELECT count(*)::int FROM work_assignments w WHERE w.target_id = a.id AND w.active_to IS NULL) AS people,
                (SELECT array_agg(s.stage_key || ':' || s.status ORDER BY s.started_at) FROM construction_stages s WHERE s.application_id = a.id) AS stages
           FROM applications a JOIN projects p ON p.id = a.project_id
          WHERE p.code = $1 ORDER BY a.app_no`,
        [DEMO_CONSTRUCTION.code],
      )
    ).rows;
    expect(houses.map((h) => [h.status, h.stage, h.people])).toEqual([
      ['implementation', 'wall', 2],
      ['implementation', 'foundation', 2],
      ['implementation', 'worker_assigned', 2],
      ['approved', null, 0],
      ['reviewed', null, 0],
    ]);
    expect(houses[0].app_no).toBe(`${DEMO_CONSTRUCTION.code}-2026-00001`);
    expect(houses[0].stages).toEqual([
      'materials_arrived:completed',
      'earth_filling:completed',
      'foundation:completed',
      'wall:in_progress',
    ]);
    expect(houses[1].stages.at(-1)).toBe('foundation:blocked');
    const issues = (
      await db.query(
        `SELECT i.status, u.email, EXISTS (SELECT 1 FROM activities a WHERE a.client_uuid = i.client_uuid) AS stuck
           FROM issues i LEFT JOIN users u ON u.id = i.assigned_to ORDER BY i.status`,
      )
    ).rows;
    expect(issues).toEqual([
      { status: 'in_progress', email: 'procurement@example.org', stuck: true },
      { status: 'new', email: null, stuck: false },
      { status: 'resolved', email: null, stuck: false },
    ]);
  });

  it('plants saplings in Dhaka: two applications wait for the visit, one for its saplings, one for the rest', async () => {
    const plantings = (
      await db.query(
        `SELECT a.app_no, a.status, a.stage, a.outcome, a.kind_code, a.requested_units,
                a.approved_units, a.owner_volunteer_id AS owner,
                (SELECT array_agg(v.recommended_units) FROM site_verifications v WHERE v.application_id = a.id) AS visits,
                (SELECT coalesce(sum(d.units), 0)::int FROM distributions d JOIN activities t ON t.id = d.activity_id WHERE t.application_id = a.id) AS given
           FROM applications a JOIN projects p ON p.id = a.project_id
          WHERE p.code = $1 ORDER BY a.app_no`,
        [DEMO_TREE_PLANTING.code],
      )
    ).rows;
    expect(
      plantings.map((a) => [
        a.status,
        a.stage,
        a.outcome,
        a.kind_code,
        a.requested_units,
        a.approved_units,
        a.visits,
        a.given,
      ]),
    ).toEqual([
      ['submitted', null, null, 'educational_institution', 40, null, null, 0],
      ['submitted', null, null, 'personal_garden', 20, null, null, 0],
      ['implementation', null, null, 'personal_garden', 30, 30, [30], 0],
      ['implementation', 'distributed', 'partial', 'educational_institution', 60, 50, [50], 20],
    ]);
    expect(new Set(plantings.map((a) => a.owner))).toEqual(
      new Set([seedId(`volunteer:${DEMO_TREE_PLANTING.volunteer}`)]),
    );
    // the budget is per sapling: the planned target and the approved saplings
    const ledger = (
      await db.query(
        `SELECT l.bucket, sum(l.amount)::text AS amount FROM budget_ledger l JOIN projects p ON p.id = l.project_id
          WHERE p.code = $1 GROUP BY l.bucket ORDER BY l.bucket`,
        [DEMO_TREE_PLANTING.code],
      )
    ).rows;
    const cost = Number(DEMO_TREE_PLANTING.costPerSapling);
    expect(ledger).toEqual([
      { bucket: 'allocated', amount: (DEMO_TREE_PLANTING.target * cost).toFixed(2) },
      { bucket: 'approved', amount: ((30 + 50) * cost).toFixed(2) },
    ]);
  });

  it('keeps a Qurbani session in Dhaka with donors of every source and an animal at each step', async () => {
    const donors = (
      await db.query(
        `SELECT d.source, d.approval_status, d.placed_at IS NOT NULL AS placed, d.email
           FROM donors d JOIN projects p ON p.id = d.project_id WHERE p.code = $1`,
        [DEMO_QURBANI.code],
      )
    ).rows;
    expect(donors).toHaveLength(DEMO_DONORS.length);
    expect(new Set(donors.map((d) => d.source))).toEqual(
      new Set(['ssl_sheet', 'cash_form', 'manual']),
    );
    // one approved donor waits for the next placement, one cash donor for the office's approval
    expect(
      donors
        .filter((d) => !d.placed)
        .map((d) => d.approval_status)
        .sort(),
    ).toEqual(['approved', 'pending']);
    // made-up donors only
    expect(donors.every((d) => String(d.email).endsWith('@example.org'))).toBe(true);
    const animals = (
      await db.query(
        `SELECT a.type, a.number, a.status, a.flow_state, a.assigned_volunteer_id AS holder,
                (SELECT coalesce(sum(s.shares), 0)::int FROM animal_shares s WHERE s.animal_id = a.id) AS taken,
                (SELECT count(*)::int FROM donor_messages m WHERE m.animal_id = a.id AND m.status = 'sent') AS told
           FROM animals a JOIN projects p ON p.id = a.project_id
          WHERE p.code = $1 ORDER BY a.type, a.number`,
        [DEMO_QURBANI.code],
      )
    ).rows;
    expect(animals).toHaveLength(DEMO_ANIMALS.length);
    const holder = seedId(`volunteer:${DEMO_QURBANI.volunteer}`);
    expect(
      animals.map((a) => [a.type, a.number, a.status, a.flow_state, a.holder, a.taken, a.told]),
    ).toEqual([
      ['cow', 1, 'empty', 'imported', null, 3, 0],
      ['cow', 2, 'allocated', 'animal_allocated', holder, 7, 0],
      ['goat', 1, 'allocated', 'notified', holder, 1, 2],
    ]);
  });

  it('builds four tube wells in Dhaka, each at its own step of the money and the work', async () => {
    const wells = (
      await db.query(
        `SELECT a.app_no, a.status, a.stage, a.owner_volunteer_id AS owner,
                (SELECT coalesce(sum(amount), 0)::text FROM payments m WHERE m.application_id = a.id AND m.type = 'advance') AS advances,
                (SELECT coalesce(sum(amount), 0)::text FROM vouchers x WHERE x.application_id = a.id) AS vouchers,
                (SELECT array_agg(s.stage_key || ':' || s.status ORDER BY s.started_at) FROM construction_stages s WHERE s.application_id = a.id) AS stages
           FROM applications a JOIN projects p ON p.id = a.project_id
          WHERE p.code = $1 ORDER BY a.app_no`,
        [DEMO_SAFE_WATER.code],
      )
    ).rows;
    expect(wells.map((w) => [w.status, w.stage, w.advances, w.vouchers, w.stages])).toEqual([
      ['implementation', null, '0', '0', null],
      ['implementation', 'fund_sent', '15000.00', '0', null],
      [
        'implementation',
        'work_completed',
        '20000.00',
        '8000.00',
        ['work_started:completed', 'work_completed:in_progress'],
      ],
      [
        'implementation',
        'work_completed',
        '30000.00',
        '27500.00',
        ['work_started:completed', 'work_completed:completed'],
      ],
    ]);
    expect(new Set(wells.map((w) => w.owner))).toEqual(
      new Set([seedId(`volunteer:${DEMO_SAFE_WATER.volunteer}`)]),
    );
    expect(wells[0].app_no).toBe(`${DEMO_SAFE_WATER.code}-2026-00001`);
    // the ledger holds what the rows say: each advance and each voucher once
    const ledger = (
      await db.query(
        `SELECT l.bucket, sum(l.amount)::text AS amount FROM budget_ledger l JOIN projects p ON p.id = l.project_id
          WHERE p.code = $1 AND l.bucket IN ('advance', 'voucher_submitted') GROUP BY l.bucket ORDER BY l.bucket`,
        [DEMO_SAFE_WATER.code],
      )
    ).rows;
    const total = (pick: (w: (typeof DEMO_TUBE_WELLS)[number]) => readonly string[]) =>
      DEMO_TUBE_WELLS.flatMap(pick)
        .reduce((sum, a) => sum + Number(a), 0)
        .toFixed(2);
    expect(ledger).toEqual([
      { bucket: 'advance', amount: total((w) => w.advances) },
      { bucket: 'voucher_submitted', amount: total((w) => w.vouchers) },
    ]);
  });

  it('has 68 beneficiaries in exactly two divisions, a draft winter project with components and its closed session of 2025', async () => {
    const divisions = (
      await db.query(
        `SELECT l.name_en, count(*)::int AS n FROM beneficiaries b JOIN locations l ON l.id = b.division_id GROUP BY l.name_en ORDER BY l.name_en`,
      )
    ).rows;
    // 25 per division, and in Dhaka the four profiles of the duplicate pairs, the person helped,
    // the five people of the volunteer the alerts are about, the four of the tube wells and the
    // four of the saplings
    expect(divisions).toEqual([
      {
        name_en: 'Dhaka',
        n: 30 + DEMO_ALERT_WORK.people.length + DEMO_TUBE_WELLS.length + DEMO_PLANTINGS.length,
      },
      { name_en: 'Rangpur', n: 25 },
    ]);
    const project = (
      await db.query(
        `SELECT p.code, p.status, w.key AS workflow, array_agg(c.component_key ORDER BY c.component_key) AS components FROM projects p JOIN workflow_definitions w ON w.id = p.workflow_definition_id JOIN project_components c ON c.project_id = p.id GROUP BY p.id, w.key ORDER BY p.code`,
      )
    ).rows;
    const components = [
      'application_form',
      'dispatch_receive',
      'distribution',
      'rating_criteria',
      'volunteer_assignment',
      'volunteer_expenses',
    ];
    // the houses' and the tube wells' sessions are checked on their own above
    const own: string[] = [
      DEMO_CONSTRUCTION.code,
      DEMO_SAFE_WATER.code,
      DEMO_TREE_PLANTING.code,
      DEMO_QURBANI.code,
    ];
    expect(project.filter((p) => !own.includes(p.code))).toEqual([
      { code: 'IFT', status: 'active', workflow: 'distribution', components },
      { code: 'WNT', status: 'draft', workflow: 'distribution', components },
    ]);
    // the project at work gives the regional officials their divisions, and runs on a snapshot
    const atWork = (
      await db.query(
        `SELECT p.workflow_snapshot IS NOT NULL AS snapshot, p.activated_at IS NOT NULL AS activated,
                (SELECT array_agg(u.email::text ORDER BY u.email) FROM project_areas a JOIN users u ON u.id = a.rpm_user_id WHERE a.project_id = p.id) AS rpms,
                (SELECT array_agg(s.role_key ORDER BY s.role_key) FROM project_staff s WHERE s.project_id = p.id AND s.ended_at IS NULL) AS staff
           FROM projects p WHERE p.code = 'IFT'`,
      )
    ).rows;
    expect(atWork).toEqual([
      {
        snapshot: true,
        activated: true,
        rpms: ['rpm.dhaka@example.org', 'rpm.rangpur@example.org'],
        staff: ['official_daee', 'project_executive'],
      },
    ]);
    // twenty demo people applied to it where they live, and the Executive holds one district
    const applicants = (
      await db.query(
        `SELECT l.name_en, count(*)::int AS n FROM applications a
           JOIN projects p ON p.id = a.project_id
           JOIN locations l ON l.id = a.region_location_id
          WHERE p.code = 'IFT' GROUP BY l.name_en ORDER BY l.name_en`,
      )
    ).rows;
    // four more in Dhaka wait for their iftar package, and five are the people of the volunteer
    // the alerts are about
    expect(applicants).toEqual([
      { name_en: 'Dhaka', n: 14 + DEMO_ALERT_WORK.people.length },
      { name_en: 'Rangpur', n: 10 },
    ]);
    const districts = (
      await db.query(
        `SELECT s.role_key, count(d.id)::int AS n FROM project_staff s
           JOIN projects p ON p.id = s.project_id
           LEFT JOIN project_staff_districts d ON d.project_staff_id = s.id AND d.ended_at IS NULL
          WHERE p.code = 'IFT' GROUP BY s.role_key ORDER BY s.role_key`,
      )
    ).rows;
    expect(districts).toEqual([
      { role_key: 'official_daee', n: 0 },
      { role_key: 'project_executive', n: 1 },
    ]);
    const sessions = (
      await db.query(`SELECT year, status FROM projects WHERE code = 'WNT' ORDER BY year`)
    ).rows;
    expect(sessions).toEqual([
      { year: 2025, status: 'closed' },
      { year: 2026, status: 'draft' },
    ]);
  });

  it('gives the iftar volunteer four approved applications and five packages not yet received', async () => {
    const work = (
      await db.query(
        `SELECT u.mobile, pv.consent_status, pv.permission_set,
                v.courier_address->>'name' AS courier,
                (SELECT array_agg(a.status ORDER BY a.status) FROM applications a
                  WHERE a.project_id = p.id AND a.owner_volunteer_id = v.id) AS applications,
                (SELECT json_agg(json_build_object('quantity', d.quantity, 'received', d.received_quantity))
                   FROM stock_dispatches d WHERE d.project_id = p.id AND d.volunteer_id = v.id) AS dispatches,
                (SELECT json_agg(json_build_object('kind', m.kind, 'quantity', m.quantity))
                   FROM stock_movements m WHERE m.project_id = p.id AND m.volunteer_id = v.id) AS movements
           FROM project_volunteers pv
           JOIN projects p ON p.id = pv.project_id
           JOIN volunteers v ON v.id = pv.volunteer_id
           JOIN users u ON u.id = v.user_id
          WHERE p.code = 'IFT' AND u.mobile = '01700000107'`,
      )
    ).rows;
    expect(work).toEqual([
      {
        mobile: '01700000107',
        consent_status: 'accepted',
        permission_set: 'application_distribution',
        courier: DEMO_DISTRIBUTOR.courierAddress.name,
        applications: ['implementation', 'implementation', 'implementation', 'implementation'],
        dispatches: [{ quantity: 5, received: null }],
        movements: [{ kind: 'sent', quantity: 5 }],
      },
    ]);
    const items = (
      await db.query(
        `SELECT jsonb_array_length(c.settings->'package_items')::int AS n FROM project_components c
           JOIN projects p ON p.id = c.project_id
          WHERE p.code = 'IFT' AND c.component_key = 'dispatch_receive'`,
      )
    ).rows;
    expect(items).toEqual([{ n: 4 }]);
  });

  it('gives the iftar session its fund, its ledger and a claim of the volunteer in each state', async () => {
    const claims = (
      await db.query(
        `SELECT c.status, c.total::text AS total, c.verified_total::text AS verified,
                (SELECT count(*)::int FROM expense_items i WHERE i.expense_claim_id = c.id) AS items,
                (SELECT p.transaction_id FROM payments p WHERE p.expense_claim_id = c.id) AS paid
           FROM expense_claims c JOIN projects p ON p.id = c.project_id
          WHERE p.code = 'IFT' ORDER BY c.status`,
      )
    ).rows;
    expect(claims).toEqual([
      { status: 'draft', total: '400.00', verified: null, items: 1, paid: null },
      {
        status: 'paid',
        total: '380.00',
        verified: '380.00',
        items: 2,
        paid: DEMO_PAYMENT.transactionId,
      },
      { status: 'rejected', total: '1500.00', verified: null, items: 1, paid: null },
      { status: 'returned', total: '120.00', verified: null, items: 1, paid: null },
      { status: 'submitted', total: '850.00', verified: null, items: 2, paid: null },
      { status: 'verified', total: '750.00', verified: '700.00', items: 2, paid: null },
    ]);
    const fund = (
      await db.query(
        `SELECT f.source, f.amount::text AS amount FROM fund_sources f
           JOIN projects p ON p.id = f.project_id WHERE p.code = 'IFT'`,
      )
    ).rows;
    expect(fund).toEqual([DEMO_FUND]);
    // the planned budget allocated, the seven approvals at 900 each (four of the distributing
    // volunteer, three of the volunteer the alerts are about), the three claims the office still
    // owes or paid at their allowed totals, and the one payment
    const buckets = (
      await db.query(
        `SELECT l.bucket, sum(l.amount)::text AS net FROM budget_ledger l
           JOIN projects p ON p.id = l.project_id WHERE p.code = 'IFT'
          GROUP BY l.bucket ORDER BY l.bucket`,
      )
    ).rows;
    expect(buckets).toEqual([
      { bucket: 'allocated', net: '900000.00' },
      { bucket: 'approved', net: '6300.00' },
      { bucket: 'expense_claimed', net: '1930.00' },
      { bucket: 'expense_paid', net: '380.00' },
    ]);
    expect(DEMO_CLAIMS.map((c) => c.status).sort()).toEqual(claims.map((c) => c.status));
  });

  it('gives a second iftar volunteer the overdue work the alerts are about, and opens those alerts', async () => {
    const work = (
      await db.query(
        `SELECT u.mobile,
                (SELECT array_agg(a.status ORDER BY a.status) FROM applications a
                  WHERE a.project_id = p.id AND a.owner_volunteer_id = v.id) AS applications,
                (SELECT count(*)::int FROM applications a
                  WHERE a.project_id = p.id AND a.owner_volunteer_id = v.id AND a.outcome = 'distributed') AS handed_over,
                (SELECT json_agg(json_build_object('kind', m.kind, 'quantity', m.quantity) ORDER BY m.kind)
                   FROM stock_movements m WHERE m.project_id = p.id AND m.volunteer_id = v.id) AS movements,
                (SELECT r.quantity FROM stock_remainders r
                  WHERE r.project_id = p.id AND r.volunteer_id = v.id AND r.verified_at IS NULL) AS remaining,
                (SELECT count(*)::int FROM identity_attempts t
                  WHERE t.project_id = p.id AND t.volunteer_id = v.id) AS attempts,
                (SELECT count(*)::int FROM file_links l JOIN activities t ON t.id = l.entity_id
                  WHERE t.project_id = p.id) AS photos
           FROM project_volunteers pv
           JOIN projects p ON p.id = pv.project_id
           JOIN volunteers v ON v.id = pv.volunteer_id
           JOIN users u ON u.id = v.user_id
          WHERE p.code = 'IFT' AND u.mobile <> '01700000107'`,
      )
    ).rows;
    expect(work).toEqual([
      {
        mobile: '01700000109',
        applications: [
          'implementation',
          'implementation',
          'implementation',
          'reviewed',
          'reviewed',
        ],
        handed_over: 1,
        movements: [
          { kind: 'distributed', quantity: 1 },
          { kind: 'received', quantity: DEMO_ALERT_WORK.packages },
          { kind: 'sent', quantity: DEMO_ALERT_WORK.packages },
        ],
        remaining: DEMO_ALERT_WORK.remaining,
        attempts: DEMO_ALERT_WORK.attemptsOn.length,
        photos: 0,
      },
    ]);
    // the scan the seed runs opened the alerts: one of each kind, and the review's in both divisions
    const alerts = (
      await db.query(
        `SELECT a.kind, count(*)::int AS n FROM alerts a JOIN projects p ON p.id = a.project_id
          WHERE p.code = 'IFT' AND a.status = 'open' GROUP BY a.kind ORDER BY a.kind`,
      )
    ).rows;
    expect(alerts).toEqual(
      DEMO_ALERT_KINDS.map((kind) => ({ kind, n: kind === 'review_waiting' ? 2 : 1 })),
    );
  });

  it('gives the Official দায়ী one live extra area, a Rangpur district from the Head, and the closed session its Dhaka RPM', async () => {
    const extra = (
      await db.query(
        `SELECT u.email::text AS holder, g.email::text AS giver, l.level, d.name_en AS division,
                x.whole_country, x.ended_at
           FROM user_extra_areas x
           JOIN users u ON u.id = x.user_id
           JOIN users g ON g.id = x.granted_by
           JOIN locations l ON l.id = x.location_id
           JOIN locations d ON d.id = l.parent_id`,
      )
    ).rows;
    expect(extra).toEqual([
      {
        holder: 'daee@example.org',
        giver: 'head@example.org',
        level: 'district',
        division: 'Rangpur',
        whole_country: false,
        ended_at: null,
      },
    ]);
    // the person the closed session helped stays with the RPM who worked on it
    const past = (
      await db.query(
        `SELECT u.email::text AS rpm, l.name_en AS area FROM project_areas a
           JOIN projects p ON p.id = a.project_id
           JOIN users u ON u.id = a.rpm_user_id
           JOIN locations l ON l.id = a.location_id
          WHERE p.code = 'WNT' AND p.year = 2025`,
      )
    ).rows;
    expect(past).toEqual([{ rpm: 'rpm.dhaka@example.org', area: 'Dhaka' }]);
  });

  it('keeps one person helped once, by the closed session of 2025, with the times helped kept', async () => {
    const { rows } = await db.query(
      `SELECT b.nid, b.help_count, a.status, a.closed_from_status, p.year
         FROM beneficiaries b
         JOIN applications a ON a.beneficiary_id = b.id
         JOIN projects p ON p.id = a.project_id
        WHERE b.nid = $1`,
      [DEMO_HELPED_BENEFICIARY.nid],
    );
    expect(rows).toEqual([
      {
        nid: DEMO_HELPED_BENEFICIARY.nid,
        help_count: 1,
        status: 'closed',
        closed_from_status: 'approved',
        year: 2025,
      },
    ]);
  });

  it('keeps two duplicate pairs the duplicate rules find, both people applied in program HUM', async () => {
    const pairs = (
      await db.query(
        `SELECT x.nid AS low_nid, y.nid AS high_nid, c.rules, c.level, c.active,
           x.name_key = y.name_key AND x.guardian_key = y.guardian_key
             AND x.village_key = y.village_key AND x.union_id = y.union_id
             AND x.mobile = y.mobile AS same_person_data
         FROM beneficiary_merge_candidates c
         JOIN beneficiaries x ON x.id = c.low_id
         JOIN beneficiaries y ON y.id = c.high_id
         ORDER BY least(x.nid, y.nid)`,
      )
    ).rows;
    expect(pairs).toHaveLength(DEMO_DUPLICATE_PAIRS.length);
    for (const [i, pair] of pairs.entries()) {
      expect([pair.low_nid, pair.high_nid].sort()).toEqual([...DEMO_DUPLICATE_PAIRS[i]!.nids]);
      expect(pair).toMatchObject({
        rules: ['name_father_mobile', 'name_father_village', 'same_mobile'],
        level: 'probable',
        active: true,
        same_person_data: true,
      });
    }
    const applications = (
      await db.query(
        `SELECT b.nid, a.status, p.code, g.code AS program
         FROM applications a
         JOIN beneficiaries b ON b.id = a.beneficiary_id
         JOIN projects p ON p.id = a.project_id
         JOIN programs g ON g.id = p.program_id
         WHERE b.nid = ANY($1::text[])
         ORDER BY b.nid`,
        [DEMO_DUPLICATE_PAIRS.flatMap((pair) => pair.nids)],
      )
    ).rows;
    expect(applications).toEqual(
      DEMO_DUPLICATE_PAIRS.flatMap((pair) =>
        pair.nids.map((nid) => ({
          nid,
          status: 'rejected',
          code: 'WNT',
          program: 'HUM',
        })),
      ),
    );
  });

  it('blocks exactly one Dhaka beneficiary, identified by NID, through an active blocklist row', async () => {
    const { rows } = await db.query(
      `SELECT b.nid, l.name_en AS division, bl.active, bl.reason
       FROM beneficiaries b
       JOIN locations l ON l.id = b.division_id
       LEFT JOIN blocklist bl ON bl.subject_type = 'beneficiary' AND bl.subject_id = b.id
       WHERE b.is_blocked`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ division: 'Dhaka', active: true });
    expect(isFakeNid(rows[0].nid)).toBe(true);
    expect(isDemoName(rows[0].reason)).toBe(true);
  });

  it('contains no real identities: every NID, birth registration, mobile, email and name is fake', async () => {
    const users = (
      await db.query(`SELECT mobile, email, display_name FROM users WHERE kind <> 'system'`)
    ).rows;
    const volunteers = (await db.query('SELECT nid, father_name FROM volunteers')).rows;
    const beneficiaries = (
      await db.query(
        'SELECT nid, birth_reg, mobile, name, father_or_husband_name FROM beneficiaries',
      )
    ).rows;
    for (const u of users) {
      if (u.mobile) expect(isFakeMobile(u.mobile), u.mobile).toBe(true);
      if (u.email) expect(isFakeEmail(u.email), u.email).toBe(true);
      expect(isDemoName(u.display_name), u.display_name).toBe(true);
    }
    for (const v of volunteers)
      expect([isFakeNid(v.nid), isDemoName(v.father_name)]).toEqual([true, true]);
    for (const b of beneficiaries) {
      expect(b.nid ? isFakeNid(b.nid) : isFakeBirthReg(b.birth_reg)).toBe(true);
      expect([
        isFakeMobile(b.mobile),
        isDemoName(b.name),
        isDemoName(b.father_or_husband_name),
      ]).toEqual([true, true, true]);
    }
  });

  it('stores Argon2id password hashes, never the password', async () => {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE password_hash LIKE '$argon2id$v=19$m=19456,t=2,p=1$%')::int AS argon FROM users WHERE kind <> 'system'`,
    );
    expect(rows[0].argon).toBe(rows[0].n);
    expect(rows[0].n).toBe(37);
  });
});

describe('a database seeded before the project series', () => {
  it('runs the demo set again on the series the migration gave the winter project, its own id', async () => {
    const { rows } = await db.query<{ id: string; series_id: string }>(
      `SELECT id, series_id FROM projects WHERE code = 'WNT' AND year = 2026`,
    );
    const project = rows[0]!;
    /** Moves the winter project onto a series of the given id, the old series left behind. */
    const moveSeries = async (from: string, to: string) => {
      await db.query(`UPDATE project_series SET code = 'WNTOLD' WHERE id = $1`, [from]);
      await db.query(
        `INSERT INTO project_series (id, program_id, code, name_bn, name_en, created_at, created_by, updated_at, updated_by)
         SELECT $1, program_id, 'WNT', name_bn, name_en, created_at, created_by, updated_at, updated_by
           FROM project_series WHERE id = $2`,
        [to, from],
      );
      await db.query(`UPDATE projects SET series_id = $1 WHERE series_id = $2`, [to, from]);
      await db.query(`DELETE FROM project_series WHERE id = $1`, [from]);
    };
    await moveSeries(project.series_id, project.id);
    try {
      await runSeed(prisma, ['base', 'demo'], { NODE_ENV: 'test', DATABASE_URL: url });
      const after = await db.query<{ series_id: string }>(
        `SELECT series_id FROM projects WHERE id = $1`,
        [project.id],
      );
      expect(after.rows[0]!.series_id).toBe(project.id);
      const series = await db.query(`SELECT id FROM project_series WHERE code = 'WNT'`);
      expect(series.rows).toEqual([{ id: project.id }]);
    } finally {
      // the other tests read the seed's own series again, whatever order they run in
      await moveSeries(project.id, project.series_id);
    }
  }, 180_000);
});
