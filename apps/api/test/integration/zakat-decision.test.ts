import { randomUUID } from 'node:crypto';
import { isoDateInDhaka } from '@css/shared/format';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { accessWorld } from './support/access-fixtures.js';
import { applicationProject, applicationRow, IDENTITY_ANSWERS } from './support/applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import { question } from './support/forms.js';
import { beneficiary, fakeMobile, fakeNid } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The zakat decision of an application: the Official দায়ী of the project's area decides whether
// the person may receive zakat, the application keeps the nisab of that moment for good, only the
// office ever sees the proposal or the decision, and a zakat-funded project approves only a
// person decided eligible.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'post' | 'put' | 'patch', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let project: string;
let versionId: string;
let generalVolunteer: string;
let daeeDhaka: string;
let daeeRangpur: string;
let daeeElsewhere: string;
/** Today as the server counts it: the date in Dhaka, which runs six hours ahead of UTC. */
const today = () => isoDateInDhaka(new Date());

const calc = (key: string, expr: unknown) =>
  question(key, 'calculation', { calculation: { expr } });
const ZAKAT_FIELDS = [
  question('zakat_cash', 'money'),
  question('zakat_debts', 'money'),
  calc('zakat_total_assets', { field: 'zakat_cash' }),
  calc('zakat_total_debts', { field: 'zakat_debts' }),
  calc('zakat_net_assets', {
    op: 'sub',
    args: [{ field: 'zakat_total_assets' }, { field: 'zakat_total_debts' }],
  }),
  calc('zakat_status_suggestion', {
    op: 'compare_gte',
    args: [{ field: 'zakat_net_assets' }, { setting: 'nisab_value' }],
  }),
];
/** The answers of a person with 50,000 in cash and 8,000 of debts: 42,000 net. */
const ZAKAT_ANSWERS = {
  zakat_cash: { t: 'money', v: '50000.00' },
  zakat_debts: { t: 'money', v: '8000.00' },
  zakat_total_assets: { t: 'calculation', v: 50000 },
  zakat_total_debts: { t: 'calculation', v: 8000 },
  zakat_net_assets: { t: 'calculation', v: 42000 },
  zakat_status_suggestion: { t: 'calculation', v: false },
};

/** An application of the general volunteer for a new person in Dhaka, in the given state. */
const application = async (status = 'submitted') => {
  const person = await beneficiary(h.db, world.dhaka, {});
  return applicationRow(h.db, {
    projectId: project,
    versionId,
    loc: world.dhaka,
    status,
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: { ...IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka), ...ZAKAT_ANSWERS },
    over: {
      submitted_at: new Date(),
      ...(status === 'reviewed' ? { reviewed_at: new Date() } : {}),
    },
  });
};
const etagOf = async (s: Session, id: string) =>
  (await at(s, 'get', `/applications/${id}`)).headers.etag as string | undefined;
const decide = async (s: Session, id: string, body: Record<string, unknown>, etag?: string) =>
  at(s, 'put', `/applications/${id}/zakat-decision`)
    .set('If-Match', etag ?? (await etagOf(s, id)) ?? '"none"')
    .send(body);
/** A version that took effect a month ago, as one set before this test ran would have. */
const earlierNisab = async (value: string) => {
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO nisab_versions (id, value, effective_from, set_by)
     VALUES ($1, $2, CURRENT_DATE - 30, $3)`,
    [id, value, world.users.pm],
  );
  return id;
};
const addNisab = async (value: string, effectiveFrom = today()) => {
  const res = await at(await as(world.users.pm), 'post', '/nisab-versions').send({
    value,
    effectiveFrom,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.id as string;
};
/** The nisab in force, set a month back when a test runs on its own before any was set. */
const nisabInForce = async () => {
  const pm = await as(world.users.pm);
  let res = await at(pm, 'get', `/nisab-versions/in-force?date=${today()}`);
  if (res.status === 404) {
    await earlierNisab('60000.00');
    res = await at(pm, 'get', `/nisab-versions/in-force?date=${today()}`);
  }
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data as { id: string; value: string };
};
const auditOf = async (id: string) =>
  (
    await h.db.query<{ action: string; new: Record<string, unknown> | null }>(
      `SELECT action, new FROM audit_log
        WHERE entity_type = 'application' AND entity_id = $1 AND action = 'application.zakat_decided'
        ORDER BY created_at, id`,
      [id],
    )
  ).rows;
/** A new official account with the role. */
const accountId = async (role: string) => {
  const a = await account(h.db, { kind: 'staff', role });
  accounts.set(a.id, a);
  return a.id;
};
const staff = (userId: string, projectId: string, roleKey: string, area: string) =>
  h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
     VALUES ($1, $2, $3, $4, $5, '{}', $6)`,
    [randomUUID(), projectId, userId, roleKey, area, world.users.rpmDhaka],
  );

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  const ctx = new SeedContext(h.container.prisma);
  await seedWorkflows(ctx);
  await seedReferenceLists(ctx);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'ZKT',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
    form: { fields: ZAKAT_FIELDS },
  }));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), project, world.dhaka.division, world.users.rpmDhaka],
  );
  await staff(world.users.executive, project, 'project_executive', world.dhaka.division);
  daeeDhaka = await make('staff')('official_daee');
  daeeRangpur = await make('staff')('official_daee');
  daeeElsewhere = await make('staff')('official_daee');
  await staff(daeeDhaka, project, 'official_daee', world.dhaka.division);
  await staff(daeeRangpur, project, 'official_daee', world.rangpur.division);
  // the third sits on another project of the same area, not on this one
  await staff(daeeElsewhere, world.a1.id, 'official_daee', world.dhaka.division);
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

describe('the zakat decision of an application', () => {
  // this case needs a database with no nisab yet, so it runs first; every later case sets or
  // reads the nisab it measures against itself
  it('is refused while no nisab is set, and shows the totals without a proposal', async () => {
    const versions = await h.db.query('SELECT 1 FROM nisab_versions');
    expect(versions.rowCount).toBe(0);
    const daee = await as(daeeDhaka);
    const id = await application();
    const read = await at(daee, 'get', `/applications/${id}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.data.zakat).toMatchObject({
      totalAssets: '50000.00',
      totalDebts: '8000.00',
      netAssets: '42000.00',
      nisab: null,
      proposal: null,
      decision: null,
    });
    const refused = await decide(daee, id, { decision: 'eligible' });
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error.code).toBe('nisab.not_set');
  });

  it('keeps the nisab in force at the decision, whatever version comes later', async () => {
    const first = await earlierNisab('60000.00');
    const daee = await as(daeeDhaka);
    const id = await application();
    const before = await at(daee, 'get', `/applications/${id}`);
    expect(before.body.data.zakat).toMatchObject({
      nisab: { versionId: first, value: '60000.00' },
      proposal: 'eligible',
      decision: null,
      decidedBy: null,
    });
    const decided = await decide(daee, id, { decision: 'eligible', comment: 'ঋণ বেশি' });
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    expect(decided.body.data.zakat).toMatchObject({
      nisab: { versionId: first, value: '60000.00' },
      proposal: 'eligible',
      decision: 'eligible',
      decidedBy: { id: daeeDhaka },
      comment: 'ঋণ বেশি',
    });
    expect(decided.body.data.zakat.decidedAt).toEqual(expect.any(String));
    // a new nisab changes what an undecided application is measured against, never a decided one
    const second = await addNisab('40000.00');
    const after = await at(daee, 'get', `/applications/${id}`);
    expect(after.body.data.zakat).toMatchObject({
      nisab: { versionId: first, value: '60000.00' },
      proposal: 'eligible',
    });
    const fresh = await application();
    const undecided = await at(daee, 'get', `/applications/${fresh}`);
    expect(undecided.body.data.zakat).toMatchObject({
      nisab: { versionId: second, value: '40000.00' },
      proposal: 'not_eligible',
    });
    const stored = await h.db.query<{ nisab_version_id: string; nisab_value: string }>(
      'SELECT nisab_version_id, nisab_value FROM applications WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]).toEqual({ nisab_version_id: first, nisab_value: '60000.00' });
  });

  it('lets a later decision before approval replace the earlier one, each audited', async () => {
    const nisab = await nisabInForce();
    const daee = await as(daeeDhaka);
    const id = await application('under_review');
    expect((await decide(daee, id, { decision: 'eligible' })).status).toBe(200);
    const again = await decide(daee, id, { decision: 'not_eligible', comment: 'জমি আছে' });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.data.zakat).toMatchObject({ decision: 'not_eligible', comment: 'জমি আছে' });
    const audits = await auditOf(id);
    expect(audits.map((a) => a.new?.decision)).toEqual(['eligible', 'not_eligible']);
    expect(audits[1]!.new).toMatchObject({
      comment: 'জমি আছে',
      nisabVersionId: nisab.id,
      nisabValue: nisab.value,
    });
  });

  it('refuses a stale version, a draft, a refused one and any decision after the approval', async () => {
    await nisabInForce();
    const daee = await as(daeeDhaka);
    const id = await application('reviewed');
    const stale = await decide(daee, id, { decision: 'eligible' }, '"stale"');
    expect(stale.status).toBe(412);
    const approvedId = await application('approved');
    const closed = await decide(daee, approvedId, { decision: 'eligible' });
    expect(closed.status, JSON.stringify(closed.body)).toBe(409);
    expect(closed.body.error.code).toBe('zakat.decision_closed');
    for (const state of ['draft', 'rejected']) {
      const other = await application(state);
      const refused = await decide(daee, other, { decision: 'eligible' });
      expect(refused.status, `${state}: ${JSON.stringify(refused.body)}`).toBe(409);
      expect(refused.body.error.code).toBe('application.not_editable');
    }
  });

  it('refuses a decision it does not know, and a decision sent with a workflow action', async () => {
    await nisabInForce();
    const daee = await as(daeeDhaka);
    const id = await application('reviewed');
    const unknown = await decide(daee, id, { decision: 'maybe' });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('validation.failed');
    const rpm = await as(world.users.rpmDhaka);
    const viaAction = await at(rpm, 'post', `/applications/${id}/actions/approve`)
      .set('If-Match', (await etagOf(rpm, id)) ?? '"none"')
      .send({ zakatDecision: 'eligible' });
    expect(viaAction.status).toBe(422);
    expect(viaAction.body.error.details).toEqual([
      expect.objectContaining({ path: 'zakatDecision' }),
    ]);
    expect(await auditOf(id)).toEqual([]);
  });

  it('is the Official দায়ী’s alone, inside the area they serve on the project', async () => {
    await nisabInForce();
    const id = await application();
    // the Project Executive reads the record but decides no zakat
    const executive = await decide(await as(world.users.executive), id, { decision: 'eligible' });
    expect(executive.status).toBe(403);
    // nor does the Department Head, who reaches every application but is not its approving আলেম
    const head = await decide(await as(world.users.head), id, { decision: 'eligible' });
    expect(head.status).toBe(403);
    // an Official দায়ী of another area of the project, or of another project, never reaches it
    const rangpur = await decide(await as(daeeRangpur), id, { decision: 'eligible' }, '"x"');
    expect(rangpur.status).toBe(404);
    const elsewhere = await decide(await as(daeeElsewhere), id, { decision: 'eligible' }, '"x"');
    expect(elsewhere.status).toBe(404);
    // a Local দায়ী, whose reach on applications is also by assignment, reaches none of them
    const local = await at(await as(world.users.daee), 'get', `/applications/${id}`);
    expect(local.status).toBe(404);
    expect(await auditOf(id)).toEqual([]);
  });

  it('names the implementing officer from the area and the আলেম from the decision', async () => {
    await nisabInForce();
    const id = await application();
    const executive = await as(world.users.executive);
    const before = await at(executive, 'get', `/applications/${id}`);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    // the Project Executive holding the division is the officer while no one holds a nearer area
    expect(before.body.data.implementingOfficer).toMatchObject({ id: world.users.executive });
    expect(before.body.data.implementingOfficer.name).toEqual(expect.any(String));
    expect(before.body.data.approvingAlem).toBeNull();
    // only the project's own Official দায়ী of the area may decide, and the record says so
    expect(before.body.data.zakat.mayDecide).toBe(false);
    const alemRead = await at(await as(daeeDhaka), 'get', `/applications/${id}`);
    expect(alemRead.body.data.zakat.mayDecide).toBe(true);
    // one who holds the application's district is nearer, and named instead
    const nearer = await accountId('project_executive');
    await staff(nearer, project, 'project_executive', world.dhaka.district);
    const officer = await at(executive, 'get', `/applications/${id}`);
    expect(officer.body.data.implementingOfficer).toMatchObject({ id: nearer });
    // an Official দায়ী on the area is no implementing officer, and an ended assignment names nobody
    await h.db.query(
      `UPDATE project_staff SET ended_at = now() WHERE user_id = $1 AND project_id = $2`,
      [nearer, project],
    );
    expect((await decide(await as(daeeDhaka), id, { decision: 'eligible' })).status).toBe(200);
    const after = await at(executive, 'get', `/applications/${id}`);
    expect(after.body.data.implementingOfficer).toMatchObject({ id: world.users.executive });
    expect(after.body.data.approvingAlem).toMatchObject({ id: daeeDhaka });
    expect(after.body.data.approvingAlem).toHaveProperty('mobile');
    const approved = await application('approved');
    const closed = await at(await as(daeeDhaka), 'get', `/applications/${approved}`);
    expect(closed.body.data.zakat.mayDecide).toBe(false);
    const own = await at(await as(world.users.general), 'get', `/applications/${id}`);
    expect(own.body.data.implementingOfficer ?? null).toBeNull();
    expect(own.body.data.approvingAlem ?? null).toBeNull();
  });

  it('asks the decision again once an answer it rests on changes, and keeps it on any other edit', async () => {
    await nisabInForce();
    const id = await application('under_review');
    // the person as the application names them, so an edit passes the locked identity
    const answer = async (key: string) =>
      (
        await h.db.query<{ v: string }>(
          `SELECT a.value->>'v' AS v FROM application_answers a
             JOIN form_fields f ON f.id = a.field_id
            WHERE a.application_id = $1 AND f.field_key = $2`,
          [id, key],
        )
      ).rows[0]!.v;
    await h.db.query(
      `UPDATE beneficiaries SET nid = $2, name = $3, father_or_husband_name = $4, mobile = $5,
              gender_code = 'male'
        WHERE id = (SELECT beneficiary_id FROM applications WHERE id = $1)`,
      [
        id,
        await answer('q_id'),
        await answer('q_name'),
        await answer('q_father'),
        await answer('q_mobile'),
      ],
    );
    expect((await decide(await as(daeeDhaka), id, { decision: 'eligible' })).status).toBe(200);
    const executive = await as(world.users.executive);
    const edit = async (change: (a: { fieldKey: string; value: unknown }) => unknown) => {
      const read = await at(executive, 'get', `/applications/${id}`);
      const answers = (read.body.data.answers as { fieldKey: string; value: unknown }[]).map(
        (a) => ({ fieldKey: a.fieldKey, value: change(a) ?? a.value }),
      );
      return at(executive, 'patch', `/applications/${id}`)
        .set('If-Match', read.headers.etag as string)
        .send({ answers });
    };
    // an edit that leaves the totals as they stood keeps the decision
    const same = await edit(() => undefined);
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    const kept = await at(executive, 'get', `/applications/${id}`);
    expect(kept.body.data.zakat).toMatchObject({ decision: 'eligible' });

    const changed = await edit((a) =>
      a.fieldKey === 'zakat_cash' ? { t: 'money', v: '90000.00' } : undefined,
    );
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const after = await at(executive, 'get', `/applications/${id}`);
    expect(after.body.data.zakat).toMatchObject({ decision: null, decidedBy: null });
    const stored = await h.db.query(
      'SELECT zakat_decision, nisab_version_id, nisab_value FROM applications WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]).toEqual({
      zakat_decision: null,
      nisab_version_id: null,
      nisab_value: null,
    });
    const update = await h.db.query<{ new: Record<string, unknown> }>(
      `SELECT new FROM audit_log WHERE entity_id = $1 AND action = 'application.update'
        ORDER BY id DESC LIMIT 1`,
      [id],
    );
    expect(update.rows[0]!.new).toMatchObject({ zakatDecisionCleared: 'eligible' });
  });

  it('never shows the volunteer the proposal or the decision', async () => {
    const id = await application();
    expect((await decide(await as(daeeDhaka), id, { decision: 'eligible' })).status).toBe(200);
    const volunteer = await as(world.users.general);
    const refused = await decide(volunteer, id, { decision: 'not_eligible' });
    expect(refused.status).toBe(403);
    const own = await at(volunteer, 'get', `/applications/${id}`);
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body.data.zakat ?? null).toBeNull();
    const keys = (own.body.data.answers as { fieldKey: string }[]).map((a) => a.fieldKey);
    expect(keys).toEqual(expect.arrayContaining(['zakat_cash', 'zakat_net_assets']));
    expect(keys).not.toContain('zakat_status_suggestion');
    const timeline = await at(volunteer, 'get', `/applications/${id}/timeline`);
    expect(timeline.status).toBe(200);
    expect(
      (timeline.body.data as { action: string }[]).some((e) => e.action.includes('zakat')),
    ).toBe(false);
  });

  it('approves a zakat-funded application only after it is decided eligible', async () => {
    const fund = await at(
      await as(world.users.pm),
      'patch',
      `/projects/${project}/fund-sources`,
    ).send({
      costPerBeneficiary: '1000.00',
      targetBeneficiaries: 10,
      fundSources: [{ source: 'zakat', amount: '10000.00' }],
    });
    expect(fund.status, JSON.stringify(fund.body)).toBe(200);
    const rpm = await as(world.users.rpmDhaka);
    const approve = async (id: string) =>
      at(rpm, 'post', `/applications/${id}/actions/approve`)
        .set('If-Match', (await etagOf(rpm, id)) ?? '"none"')
        .send({});
    const id = await application('reviewed');
    const refused = await approve(id);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error.code).toBe('workflow.guard.zakat_eligible_if_zakat_fund');
    expect((await decide(await as(daeeDhaka), id, { decision: 'eligible' })).status).toBe(200);
    const approved = await approve(id);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  });
});
