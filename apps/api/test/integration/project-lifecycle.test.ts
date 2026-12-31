import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedFormTemplates } from '../../seed/sets/base/forms.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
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
import { catalogueReadyWords, readySection } from '@css/shared/forms';
import { recountHelp } from '../../src/services/help-history.js';
import { application, beneficiary, volunteer } from './support/fixtures.js';
import {
  type FormExtras,
  option,
  publishedForm,
  publishedReadyForm,
  question,
} from './support/forms.js';
import { notificationsOf } from './support/notifications.js';
import { draftProject } from './support/projects.js';

// The life of a project: activation of a complete draft, the deadline extension, the two-step
// close with the workflow's close guards, and the reopen.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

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
  await seedFormTemplates(ctx);
});
afterAll(async () => h.close());

let n = 0;
const code = () => {
  n += 1;
  const letter = (v: number) => String.fromCharCode(65 + (Math.floor(v) % 26));
  return `L${letter(n / 676)}${letter(n / 26)}${letter(n)}`;
};
const at = (s: Session, path: string) => api().post(`/api/v1${path}`).set(bearer(s));
const etag = async (s: Session, id: string) =>
  String((await api().get(`/api/v1/projects/${id}`).set(bearer(s))).headers.etag);
async function audit(entityId: string, action: string) {
  const { rows } = await h.db.query<{ old: unknown; new: unknown; reason: string | null }>(
    'SELECT old, new, reason FROM audit_log WHERE entity_id = $1 AND action = $2 ORDER BY created_at',
    [entityId, action],
  );
  return rows;
}

/**
 * A draft of the PM's program, made through the API; `complete` fills every activation item.
 * A distribution project of general donations unless another workflow or fund is named, with the
 * questions a test adds to its form.
 */
async function draft(
  complete: boolean,
  fundTotal = '100000.00',
  opts: { workflow?: string; form?: FormExtras; fund?: string } = {},
) {
  const pm = await as(world.users.pm);
  const created = await draftProject(h, pm, {
    programId: world.a1.program,
    code: code(),
    year: 2026,
    name: { bn: 'শীতবস্ত্র', en: 'Winter' },
    source: { kind: 'workflow', workflowKey: opts.workflow ?? 'distribution' },
  });
  expect(created.status).toBe(201);
  const id = created.body.data.id as string;
  if (!complete) return id;
  const basics = await api()
    .patch(`/api/v1/projects/${id}`)
    .set(bearer(pm))
    .set('If-Match', String(created.headers.etag))
    .send({
      applyFrom: '2026-11-01',
      applyTo: '2026-12-31',
      perVolunteerLimit: 50,
      costPerBeneficiary: '1000.00',
      targetBeneficiaries: 100,
    });
  expect(basics.status).toBe(200);
  const funds = await api()
    .patch(`/api/v1/projects/${id}/fund-sources`)
    .set(bearer(pm))
    .send({ fundSources: [{ source: opts.fund ?? 'general', amount: fundTotal }] });
  expect(funds.status).toBe(200);
  const area = await at(pm, `/projects/${id}/areas`).send({
    locationId: world.dhaka.division,
    rpmUserId: world.users.rpmDhaka,
  });
  expect(area.status).toBe(201);
  const components = await api().get(`/api/v1/projects/${id}/components`).set(bearer(pm));
  const distribution = components.body.data.find(
    (c: { componentKey: string }) => c.componentKey === 'distribution',
  );
  const photo = await api()
    .patch(`/api/v1/projects/${id}/components/distribution`)
    .set(bearer(pm))
    .set('If-Match', distribution.etag)
    .send({ settings: { ...distribution.settings, rule: 'group' } });
  expect(photo.status).toBe(200);
  const text = (bn: string) => ({ bn, en: `${bn} (en)` });
  const rules = await api()
    .put(`/api/v1/projects/${id}/rules`)
    .set(bearer(pm))
    .send({
      volunteer_duties: text('দায়িত্ব'),
      implementation_process: text('প্রক্রিয়া'),
      misconduct: text('অনিয়ম'),
    });
  expect(rules.status).toBe(200);
  await publishedForm(h, await as(world.users.monitoring), id, opts.form);
  return id;
}
async function activated() {
  const id = await draft(true);
  const pm = await as(world.users.pm);
  const res = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
  expect(res.status).toBe(200);
  return id;
}

describe('activation', () => {
  it('refuses an incomplete draft with the list of what is missing', async () => {
    const pm = await as(world.users.pm);
    const id = await draft(false);
    const res = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('workflow.guard.project_setup_complete');
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining(['window', 'limit', 'cost', 'target', 'fund_sources', 'area']),
    );
    expect(paths).toContain('photo_rule');
  });

  it('needs a published application form before it activates', async () => {
    const pm = await as(world.users.pm);
    // everything but the form
    const id = await draft(false);
    const created = await api().get(`/api/v1/projects/${id}`).set(bearer(pm));
    await api()
      .patch(`/api/v1/projects/${id}`)
      .set(bearer(pm))
      .set('If-Match', String(created.headers.etag))
      .send({
        applyFrom: '2026-11-01',
        applyTo: '2026-12-31',
        perVolunteerLimit: 50,
        costPerBeneficiary: '1000.00',
        targetBeneficiaries: 100,
      });
    await api()
      .patch(`/api/v1/projects/${id}/fund-sources`)
      .set(bearer(pm))
      .send({ fundSources: [{ source: 'general', amount: '100000.00' }] });
    await at(pm, `/projects/${id}/areas`).send({
      locationId: world.dhaka.division,
      rpmUserId: world.users.rpmDhaka,
    });
    const components = await api().get(`/api/v1/projects/${id}/components`).set(bearer(pm));
    const distribution = components.body.data.find(
      (c: { componentKey: string }) => c.componentKey === 'distribution',
    );
    await api()
      .patch(`/api/v1/projects/${id}/components/distribution`)
      .set(bearer(pm))
      .set('If-Match', distribution.etag)
      .send({ settings: { ...distribution.settings, rule: 'group' } });
    const text = (bn: string) => ({ bn, en: `${bn} (en)` });
    await api()
      .put(`/api/v1/projects/${id}/rules`)
      .set(bearer(pm))
      .send({
        volunteer_duties: text('দায়িত্ব'),
        implementation_process: text('প্রক্রিয়া'),
        misconduct: text('অনিয়ম'),
      });
    const refused = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(refused.status).toBe(409);
    expect(refused.body.error.details).toEqual([
      expect.objectContaining({ path: 'form', code: 'validation.required' }),
    ]);
    // a published form of the kind other cannot take applications, so it is not enough
    const builder = await as(world.users.monitoring);
    await placedOtherForm(builder, id);
    const other = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(other.status).toBe(409);
    expect(other.body.error.details).toEqual([
      expect.objectContaining({ path: 'form', code: 'validation.required' }),
    ]);
    // a draft form is not enough; the published one is (the Monitoring Team builds it)
    const made = await at(builder, `/projects/${id}/forms`).send({
      key: 'default',
      title: { bn: 'আবেদন', en: 'Application' },
      source: { kind: 'template', templateKey: 'form_distribution' },
    });
    expect(made.status).toBe(201);
    const still = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(still.status).toBe(409);
    const read = await api()
      .get(`/api/v1/form-versions/${made.body.data.draftVersionId}`)
      .set(bearer(builder));
    const published = await at(
      builder,
      `/form-versions/${made.body.data.draftVersionId}/publish`,
    ).set('If-Match', read.headers.etag as string);
    expect(published.status).toBe(200);
    const res = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(res.status).toBe(200);
  });

  it('asks the form of a tree planting session for the kind of application and the saplings wanted', async () => {
    const pm = await as(world.users.pm);
    const tree = { workflow: 'open_application_visit' };
    const bare = await draft(true, '100000.00', tree);
    const refused = await at(pm, `/projects/${bare}/activate`).set(
      'If-Match',
      await etag(pm, bare),
    );
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect((refused.body.error.details as { path: string }[]).map((d) => d.path)).toEqual([
      'form_kind',
      'form_units',
    ]);
    const asked = await draft(true, '100000.00', {
      ...tree,
      form: {
        fields: [
          question('application_kind', 'radio', {
            options: [option('educational_institution'), option('personal_garden')],
          }),
          question('saplings_requested', 'number'),
        ],
      },
    });
    const res = await at(pm, `/projects/${asked}/activate`).set('If-Match', await etag(pm, asked));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('asks the form of a session funded by zakat for the three zakat totals', async () => {
    const pm = await as(world.users.pm);
    const bare = await draft(true, '100000.00', { fund: 'zakat' });
    const refused = await at(pm, `/projects/${bare}/activate`).set(
      'If-Match',
      await etag(pm, bare),
    );
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect((refused.body.error.details as { path: string }[]).map((d) => d.path)).toEqual([
      'form_zakat',
    ]);
    const asked = await draft(true, '100000.00', {
      fund: 'zakat',
      form: { fields: readySection('zakat_assessment', catalogueReadyWords).fields },
    });
    const res = await at(pm, `/projects/${asked}/activate`).set('If-Match', await etag(pm, asked));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('activates a complete draft and stores the workflow snapshot', async () => {
    const pm = await as(world.users.pm);
    const id = await draft(true);
    const res = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active');
    expect(res.body.data.activatedAt).not.toBeNull();
    const { rows } = await h.db.query<{ snapshot: { template: string } }>(
      'SELECT workflow_snapshot AS snapshot FROM projects WHERE id = $1',
      [id],
    );
    expect(rows[0]!.snapshot.template).toBe('distribution');
    const [entry] = await audit(id, 'project.activate');
    expect(entry).toMatchObject({ old: { status: 'draft' }, new: { status: 'active' } });
    // the RPMs of the areas are told, with the project to open
    const { rows: areaRpms } = await h.db.query<{ rpm_user_id: string }>(
      'SELECT rpm_user_id FROM project_areas WHERE project_id = $1',
      [id],
    );
    expect(areaRpms.length).toBeGreaterThan(0);
    for (const { rpm_user_id } of areaRpms)
      expect(
        (await notificationsOf(h.db, 'project_activated', rpm_user_id)).map(
          (n) => n.params.projectId,
        ),
      ).toContain(id);
    // a second activation finds the project active
    const again = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('workflow.transition_not_allowed');
  });

  it('blocks activation while the fund sources are one taka short of the budget', async () => {
    const pm = await as(world.users.pm);
    const id = await draft(true, '99999.00');
    const res = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(res.status).toBe(409);
    expect((res.body.error.details as { path: string }[]).map((d) => d.path)).toEqual([
      'fund_sources_total',
    ]);
  });

  it('lets one of two activations at the same moment win', async () => {
    const pm = await as(world.users.pm);
    const id = await draft(true);
    const tag = await etag(pm, id);
    const both = await Promise.all([
      at(pm, `/projects/${id}/activate`).set('If-Match', tag),
      at(pm, `/projects/${id}/activate`).set('If-Match', tag),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await audit(id, 'project.activate')).toHaveLength(1);
  });

  it('refuses a stale ETag', async () => {
    const pm = await as(world.users.pm);
    const id = await draft(true);
    const res = await at(pm, `/projects/${id}/activate`).set('If-Match', '"stale"');
    expect(res.status).toBe(412);
  });
});

describe('the volunteers of a draft', () => {
  it('hear of their assignment only when the project is activated, asked for their consent', async () => {
    const id = await draft(true);
    const a = await account(h.db, { kind: 'volunteer', role: 'volunteer_general' });
    accounts.set(a.id, a);
    const volunteerId = await volunteer(h.db, world.dhaka, a.id);
    const rpm = await as(world.users.rpmDhaka);
    const assigned = await at(rpm, `/projects/${id}/volunteers`).send({
      volunteers: [{ volunteerId }],
    });
    expect(assigned.status).toBe(201);
    // the draft is not theirs to see, so nothing points them to it yet
    expect(await notificationsOf(h.db, 'project_assignment', a.id)).toHaveLength(0);
    const own = () => api().get(`/api/v1/me/projects/${id}`);
    expect((await own().set(bearer(await as(a.id)))).status).toBe(404);
    const pm = await as(world.users.pm);
    const res = await at(pm, `/projects/${id}/activate`).set('If-Match', await etag(pm, id));
    expect(res.status).toBe(200);
    const told = await notificationsOf(h.db, 'project_assignment', a.id);
    expect(told.map((n) => n.params.projectId)).toEqual([id]);
    // one notice asks for the consent; the activation's own notice is for the officials
    expect(await notificationsOf(h.db, 'project_activated', a.id)).toHaveLength(0);
    expect(
      (await notificationsOf(h.db, 'project_activated', world.users.rpmDhaka)).map(
        (n) => n.params.projectId,
      ),
    ).toContain(id);
    const opened = await own().set(bearer(await as(a.id)));
    expect(opened.status).toBe(200);
    expect(opened.body.data).toMatchObject({ consentStatus: 'pending' });
  });
});

describe('the deadline extension', () => {
  it('moves the end date later with a reason, and refuses an earlier date, no reason and a draft', async () => {
    const pm = await as(world.users.pm);
    const id = await activated();
    const extend = async (body: Record<string, unknown>) =>
      at(pm, `/projects/${id}/extend-deadline`)
        .set('If-Match', await etag(pm, id))
        .send(body);
    const later = await extend({ newApplyTo: '2027-01-15', reason: 'শীত বেশি' });
    expect(later.status).toBe(200);
    expect(later.body.data.applyTo).toBe('2027-01-15');
    const { rows: areaRpms } = await h.db.query<{ rpm_user_id: string }>(
      'SELECT rpm_user_id FROM project_areas WHERE project_id = $1',
      [id],
    );
    expect(areaRpms.length).toBeGreaterThan(0);
    const told = await notificationsOf(h.db, 'deadline_extended', areaRpms[0]!.rpm_user_id);
    expect(told.find((n) => n.params.projectId === id)?.params.new_date).toBe('15-01-2027');
    const [entry] = await audit(id, 'project.deadline_extend');
    expect(entry).toMatchObject({
      old: { applyTo: '2026-12-31' },
      new: { applyTo: '2027-01-15' },
      reason: 'শীত বেশি',
    });
    const earlier = await extend({ newApplyTo: '2027-01-15', reason: 'আবার' });
    expect(earlier.status).toBe(409);
    expect(earlier.body.error.code).toBe('project.deadline_not_later');
    expect((await extend({ newApplyTo: '2027-02-01' })).status).toBe(422);
    // nor once the project is closing or closed
    for (const status of ['closing', 'closed']) {
      await h.db.query('UPDATE projects SET status = $1 WHERE id = $2', [status, id]);
      const refused = await extend({ newApplyTo: '2027-03-01', reason: 'আরও সময়' });
      expect(refused.status, status).toBe(409);
      expect(refused.body.error.code).toBe('workflow.transition_not_allowed');
    }
    const { rows } = await h.db.query<{ applyTo: string }>(
      'SELECT to_char(apply_to, \'YYYY-MM-DD\') AS "applyTo" FROM projects WHERE id = $1',
      [id],
    );
    expect(rows[0]!.applyTo).toBe('2027-01-15');
    const plain = await draft(false);
    const onDraft = await at(pm, `/projects/${plain}/extend-deadline`)
      .set('If-Match', await etag(pm, plain))
      .send({ newApplyTo: '2027-02-01', reason: 'খসড়া' });
    expect(onDraft.status).toBe(409);
  });
});

describe('closing and reopening', () => {
  it('closes in two steps with a reason each, and reopens from closing and from closed', async () => {
    const pm = await as(world.users.pm);
    const id = await activated();
    const act = async (path: string, body: Record<string, unknown> = { reason: 'কাজ শেষ' }) =>
      at(pm, `/projects/${id}/${path}`)
        .set('If-Match', await etag(pm, id))
        .send(body);
    // close straight from active skips closing
    expect((await act('close')).status).toBe(409);
    expect((await act('start-closing', {})).status).toBe(422);
    const closing = await act('start-closing');
    expect(closing.status).toBe(200);
    expect(closing.body.data.status).toBe('closing');
    const reopened = await act('reopen', { reason: 'আরও বিতরণ' });
    expect(reopened.body.data.status).toBe('active');
    await act('start-closing');
    expect((await act('close', {})).status).toBe(422);
    // the distribution workflow's stock guard belongs to a module not built yet, so it passes
    const closed = await act('close');
    expect(closed.status).toBe(200);
    expect(closed.body.data).toMatchObject({ status: 'closed' });
    expect(closed.body.data.closedAt).not.toBeNull();
    const back = await act('reopen', { reason: 'ভুল করে বন্ধ' });
    expect(back.status).toBe(200);
    expect(back.body.data).toMatchObject({ status: 'active', closedAt: null });
    expect((await audit(id, 'project.reopen')).map((e) => e.reason)).toEqual([
      'আরও বিতরণ',
      'ভুল করে বন্ধ',
    ]);
    expect(await audit(id, 'project.closing')).toHaveLength(2);
    expect(await audit(id, 'project.close')).toHaveLength(1);
  });

  it('hands the reason the close started with to its closers while it is closing', async () => {
    const pm = await as(world.users.pm);
    const rpm = await as(world.users.rpmDhaka);
    const id = await activated();
    const read = async (s: Session) =>
      (await api().get(`/api/v1/projects/${id}`).set(bearer(s))).body.data.closingReason;
    expect(await read(pm)).toBeNull();
    const move = async (path: string, reason: string) =>
      at(pm, `/projects/${id}/${path}`)
        .set('If-Match', await etag(pm, id))
        .send({ reason });
    expect((await move('start-closing', 'প্রথম কারণ')).status).toBe(200);
    expect((await move('reopen', 'আরও বিতরণ')).status).toBe(200);
    expect((await move('start-closing', 'বিতরণ শেষ')).status).toBe(200);
    // the latest start, for the one who may finish the close
    expect(await read(pm)).toBe('বিতরণ শেষ');
    // a reader of the project who may not close it never receives it
    expect(await read(rpm)).toBeNull();
    expect((await move('reopen', 'আরও কাজ')).status).toBe(200);
    expect(await read(pm)).toBeNull();
  });

  it('names in the close how far the approvals passed the budget', async () => {
    const pm = await as(world.users.pm);
    const id = await activated();
    const {
      rows: [allocated],
    } = await h.db.query<{ sum: string }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS sum FROM budget_ledger WHERE project_id = $1 AND bucket = 'allocated'`,
      [id],
    );
    expect(Number(allocated!.sum)).toBeGreaterThan(0);
    await h.db.query(
      `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
       VALUES ($1, $2, 'approved', $3::numeric + 500, 'payment', $4)`,
      [randomUUID(), id, allocated!.sum, randomUUID()],
    );
    for (const path of ['start-closing', 'close'])
      expect(
        (
          await at(pm, `/projects/${id}/${path}`)
            .set('If-Match', await etag(pm, id))
            .send({ reason: 'কাজ শেষ' })
        ).status,
      ).toBe(200);
    const [closed] = await audit(id, 'project.close');
    expect(closed!.new).toEqual({ status: 'closed', budgetExceededBy: '500.00' });
  });

  it("closes the project's unfinished applications and gives them back their states at the reopen", async () => {
    const pm = await as(world.users.pm);
    const id = await activated();
    const {
      rows: [version],
    } = await h.db.query<{ id: string }>(
      `SELECT v.id FROM form_versions v JOIN forms f ON f.id = v.form_id
        WHERE f.project_id = $1 AND v.status = 'published'`,
      [id],
    );
    const ctx = { project: { id, formVersion: version!.id }, loc: world.dhaka } as Parameters<
      typeof application
    >[1];
    const approvedAt = new Date('2026-11-01T06:00:00Z');
    const person = () => beneficiary(h.db, world.dhaka);
    const people = {
      submitted: await person(),
      approved: await person(),
      implementation: await person(),
      rejected: await person(),
    };
    const apps = {
      draft: await application(h.db, ctx, { status: 'draft' }),
      submitted: await application(h.db, ctx, { beneficiary_id: people.submitted }),
      approved: await application(h.db, ctx, {
        beneficiary_id: people.approved,
        status: 'approved',
        approved_at: approvedAt,
      }),
      implementation: await application(h.db, ctx, {
        beneficiary_id: people.implementation,
        status: 'implementation',
        approved_at: approvedAt,
      }),
      rejected: await application(h.db, ctx, {
        beneficiary_id: people.rejected,
        status: 'rejected',
      }),
    };
    await h.container.prisma.$transaction((tx) => recountHelp(tx, Object.values(people)));
    const helped = async () => {
      const { rows } = await h.db.query<{ id: string; help_count: number }>(
        'SELECT id, help_count FROM beneficiaries WHERE id = ANY($1::uuid[])',
        [Object.values(people)],
      );
      return Object.fromEntries(
        Object.entries(people).map(([k, pid]) => [k, rows.find((r) => r.id === pid)!.help_count]),
      );
    };
    const states = async () => {
      const { rows } = await h.db.query<{ id: string; status: string; outcome: string | null }>(
        'SELECT id, status, outcome FROM applications WHERE id = ANY($1::uuid[])',
        [Object.values(apps)],
      );
      return Object.fromEntries(
        Object.entries(apps).map(([k, aid]) => {
          const r = rows.find((x) => x.id === aid)!;
          return [k, { status: r.status, outcome: r.outcome }];
        }),
      );
    };
    const before = await states();
    const helpedBefore = await helped();
    expect(helpedBefore).toEqual({ submitted: 0, approved: 1, implementation: 1, rejected: 0 });

    const act = async (path: string, reason: string) =>
      at(pm, `/projects/${id}/${path}`)
        .set('If-Match', await etag(pm, id))
        .send({ reason });
    expect((await act('start-closing', 'কাজ শেষ')).status).toBe(200);
    // the closing step moves no application yet
    expect(await states()).toEqual(before);
    const closedRes = await act('close', 'কাজ শেষ');
    expect(closedRes.status, JSON.stringify(closedRes.body)).toBe(200);
    expect(await states()).toEqual({
      draft: { status: 'closed', outcome: null },
      submitted: { status: 'closed', outcome: null },
      approved: { status: 'closed', outcome: null },
      // never delivered: the distribution template's not-delivered outcome
      implementation: { status: 'closed', outcome: 'not_distributed' },
      rejected: { status: 'rejected', outcome: null },
    });
    // an application approved before the close still counts; one never delivered does not
    expect(await helped()).toEqual({ submitted: 0, approved: 1, implementation: 0, rejected: 0 });
    const closedAudit = await audit(apps.implementation, 'application.closed');
    expect(closedAudit).toHaveLength(1);
    expect(closedAudit[0]!.old).toEqual({ status: 'implementation', outcome: null });
    expect(closedAudit[0]!.new).toMatchObject({
      status: 'closed',
      outcome: 'not_distributed',
      automatic: true,
      locked: true,
    });
    expect(await audit(apps.rejected, 'application.closed')).toEqual([]);

    expect((await act('reopen', 'আরও বিতরণ')).status).toBe(200);
    expect(await states()).toEqual(before);
    expect(await helped()).toEqual(helpedBefore);
    const reopenedAudit = await audit(apps.implementation, 'application.reopened');
    expect(reopenedAudit).toHaveLength(1);
    expect(reopenedAudit[0]!.old).toEqual({ status: 'closed', outcome: 'not_distributed' });
    expect(reopenedAudit[0]!.new).toEqual({
      status: 'implementation',
      outcome: null,
      automatic: true,
    });
    const { rows: kept } = await h.db.query(
      `SELECT count(*)::int AS n FROM applications
        WHERE project_id = $1 AND (closed_from_status IS NOT NULL OR closed_from_outcome IS NOT NULL)`,
      [id],
    );
    expect(kept[0]).toEqual({ n: 0 });

    // a reopen from the closing step finds nothing closed and moves nothing
    expect((await act('start-closing', 'আবার শেষ')).status).toBe(200);
    expect((await act('reopen', 'আরও কাজ')).status).toBe(200);
    expect(await states()).toEqual(before);
  });

  it('refuses to reopen a draft', async () => {
    const pm = await as(world.users.pm);
    const id = await draft(false);
    const res = await at(pm, `/projects/${id}/reopen`)
      .set('If-Match', await etag(pm, id))
      .send({ reason: 'খসড়া' });
    expect(res.status).toBe(409);
  });

  it('fails the close on a guard it does not know', async () => {
    const pm = await as(world.users.pm);
    const id = await activated();
    await h.db.query(
      `UPDATE projects SET workflow_snapshot = jsonb_set(workflow_snapshot, '{project_close_guards}', '["stock.balanced", "unknown.guard"]')
       WHERE id = $1`,
      [id],
    );
    await at(pm, `/projects/${id}/start-closing`)
      .set('If-Match', await etag(pm, id))
      .send({ reason: 'কাজ শেষ' });
    const res = await at(pm, `/projects/${id}/close`)
      .set('If-Match', await etag(pm, id))
      .send({ reason: 'কাজ শেষ' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('workflow.guard.template_project_close_guards');
    expect(res.body.error.details).toMatchObject([
      { path: 'unknown.guard', code: 'workflow.guard.template_project_close_guards' },
    ]);
  });
});

describe('an inactive program', () => {
  it('takes no reopened or activated project, and a close without a snapshot fails', async () => {
    let pm = await as(world.users.pm);
    const id = await activated();
    const pending = await draft(true);
    for (const path of ['start-closing', 'close'])
      await at(pm, `/projects/${id}/${path}`)
        .set('If-Match', await etag(pm, id))
        .send({ reason: 'কাজ শেষ' });
    // the program is switched off directly; the API itself refuses that while a project is open
    await h.db.query('UPDATE programs SET active = false WHERE id = $1', [world.a1.program]);
    try {
      const reopen = await at(pm, `/projects/${id}/reopen`)
        .set('If-Match', await etag(pm, id))
        .send({ reason: 'আবার' });
      expect(reopen.status).toBe(409);
      expect(reopen.body.error.code).toBe('program.inactive');
      const activate = await at(pm, `/projects/${pending}/activate`).set(
        'If-Match',
        await etag(pm, pending),
      );
      expect(activate.status).toBe(409);
      expect(activate.body.error.code).toBe('program.inactive');
    } finally {
      await h.db.query('UPDATE programs SET active = true WHERE id = $1', [world.a1.program]);
    }

    const bare = await activated();
    await h.db.query('UPDATE projects SET workflow_snapshot = NULL WHERE id = $1', [bare]);
    // each helper signs in anew, which may retire an older session of the same account
    pm = await as(world.users.pm);
    await at(pm, `/projects/${bare}/start-closing`)
      .set('If-Match', await etag(pm, bare))
      .send({ reason: 'কাজ শেষ' });
    const close = await at(pm, `/projects/${bare}/close`)
      .set('If-Match', await etag(pm, bare))
      .send({ reason: 'কাজ শেষ' });
    expect(close.status).toBe(409);
    expect(close.body.error.code).toBe('workflow.guard.template_project_close_guards');
  });
});

describe('who may move a project', () => {
  it('refuses the PM of another program and an RPM, and lets the global roles act', async () => {
    const id = await activated();
    const other = await account(h.db, { role: 'program_manager' });
    const otherSession = await login(h, other);
    const rpm = await as(world.users.rpmDhaka);
    const pm = await as(world.users.pm);
    const tag = await etag(pm, id);
    for (const path of ['start-closing', 'close', 'reopen', 'extend-deadline']) {
      const body = { reason: 'চেষ্টা', newApplyTo: '2027-03-01' };
      const send = (s: Session) =>
        at(s, `/projects/${id}/${path}`)
          .set('If-Match', tag)
          .send(path === 'extend-deadline' ? body : { reason: body.reason });
      expect((await send(otherSession)).status, path).toBe(404);
      expect((await send(rpm)).status, path).toBe(403);
    }
    const draftId = await draft(true);
    expect(
      (await at(otherSession, `/projects/${draftId}/activate`).set('If-Match', tag)).status,
    ).toBe(404);
    expect((await at(rpm, `/projects/${draftId}/activate`).set('If-Match', tag)).status).toBe(403);
    const head = await as(world.users.head);
    const byHead = await at(head, `/projects/${id}/start-closing`)
      .set('If-Match', await etag(head, id))
      .send({ reason: 'প্রধানের সিদ্ধান্ত' });
    expect(byHead.status).toBe(200);
    const monitoring = await as(world.users.monitoring);
    const byMonitoring = await at(monitoring, `/projects/${id}/reopen`)
      .set('If-Match', await etag(monitoring, id))
      .send({ reason: 'মনিটরিং' });
    expect(byMonitoring.status).toBe(200);
  });
});

/** A published ready form of the kind other, placed on the project by the builder. */
async function placedOtherForm(builder: Session, projectId: string) {
  const ready = await publishedReadyForm(h, builder, 'other');
  const placed = await at(builder, `/projects/${projectId}/forms/place`).send({
    readyFormId: ready,
    key: 'survey',
  });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
}
