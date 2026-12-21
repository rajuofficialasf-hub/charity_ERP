import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { applicationWhere } from '../../src/access/scope.js';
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
import { draftProject } from './support/projects.js';

// The setup parts of a project, each saved on its own: components, fund sources, areas, staff
// access and the syllabus.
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
});
afterAll(async () => h.close());

let n = 0;
const code = () => {
  n += 1;
  const letter = (v: number) => String.fromCharCode(65 + (Math.floor(v) % 26));
  return `S${letter(n / 676)}${letter(n / 26)}${letter(n)}`;
};
async function staff(role: string) {
  const a = await account(h.db, { role });
  accounts.set(a.id, a);
  return { id: a.id, session: await login(h, a) };
}
/** A draft of the PM's program, made through the API. */
async function draft(workflowKey = 'distribution') {
  const res = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: code(),
    year: 2026,
    name: { bn: 'নমুনা', en: 'Sample' },
    source: { kind: 'workflow', workflowKey },
  });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}
const setStatus = (id: string, status: string) =>
  h.db.query('UPDATE projects SET status = $1 WHERE id = $2', [status, id]);
async function audit(entityId: string, action: string) {
  const { rows } = await h.db.query<{ old: unknown; new: unknown; reason: string | null }>(
    'SELECT old, new, reason FROM audit_log WHERE entity_id = $1 AND action = $2 ORDER BY created_at',
    [entityId, action],
  );
  return rows;
}
const at = (s: Session, method: 'get' | 'post' | 'patch' | 'put', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));
async function etagOf(s: Session, id: string, componentKey: string) {
  const list = await at(s, 'get', `/projects/${id}/components`);
  return list.body.data.find((c: { componentKey: string }) => c.componentKey === componentKey)
    .etag as string;
}

describe('components', () => {
  it('switches a component and replaces its settings, checked against its schema', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const list = await at(pm, 'get', `/projects/${id}/components`);
    expect(list.status).toBe(200);
    const rating = list.body.data.find(
      (c: { componentKey: string }) => c.componentKey === 'rating_criteria',
    );
    const criteria = (k: number) =>
      Array.from({ length: k }, (_, i) => ({ code: `c${i}`, label: { bn: 'মান', en: 'Quality' } }));
    const ok = await at(pm, 'patch', `/projects/${id}/components/rating_criteria`)
      .set('If-Match', rating.etag)
      .send({ settings: { criteria: criteria(5) } });
    expect(ok.status).toBe(200);
    expect(ok.body.data.settings.criteria).toHaveLength(5);
    const six = await at(pm, 'patch', `/projects/${id}/components/rating_criteria`)
      .set('If-Match', ok.body.data.etag)
      .send({ settings: { criteria: criteria(6) } });
    expect(six.status).toBe(422);
    expect(JSON.stringify(six.body.error.details)).toContain('criteria');
    const unknownKey = await at(pm, 'patch', `/projects/${id}/components/rating_criteria`)
      .set('If-Match', ok.body.data.etag)
      .send({ settings: { criteria: [], extra: 1 } });
    expect(unknownKey.status).toBe(422);
    const stale = await at(pm, 'patch', `/projects/${id}/components/rating_criteria`)
      .set('If-Match', '"stale"')
      .send({ enabled: false });
    expect(stale.status).toBe(412);
    expect(
      (
        await at(pm, 'patch', `/projects/${id}/components/no_such_component`)
          .set('If-Match', rating.etag)
          .send({ enabled: true })
      ).status,
    ).toBe(404);
    expect(await audit(id, 'project.component_change')).toHaveLength(1);
  });

  it('ticks the expense categories by the codes of the admin list', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const ticked = await at(pm, 'patch', `/projects/${id}/components/volunteer_expenses`)
      .set('If-Match', await etagOf(pm, id, 'volunteer_expenses'))
      .send({ settings: { categories: ['food', 'banner'] } });
    expect(ticked.status, JSON.stringify(ticked.body)).toBe(200);
    expect(ticked.body.data.settings).toEqual({ categories: ['food', 'banner'] });
    const labelled = await at(pm, 'patch', `/projects/${id}/components/volunteer_expenses`)
      .set('If-Match', ticked.body.data.etag)
      .send({ settings: { categories: [{ code: 'food', label: { bn: 'খাবার', en: 'Food' } }] } });
    expect(labelled.status).toBe(422);
  });

  it('checks empty settings too, and switches the public link on only through its own route', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const empty = await at(pm, 'patch', `/projects/${id}/components/distribution`)
      .set('If-Match', await etagOf(pm, id, 'distribution'))
      .send({ settings: {} });
    expect(empty.status).toBe(422);
    const token = await at(pm, 'patch', `/projects/${id}/components/public_link`)
      .set('If-Match', await etagOf(pm, id, 'public_link'))
      .send({ settings: { enabled: true, token: 'a-token-of-my-own-choice' } });
    expect(token.status).toBe(422);
    expect(token.body.error.code).toBe('public.configure_through_link');
    const on = await at(pm, 'patch', `/projects/${id}/components/public_link`)
      .set('If-Match', await etagOf(pm, id, 'public_link'))
      .send({ enabled: true });
    expect(on.status).toBe(422);
    expect(on.body.error.code).toBe('public.configure_through_link');
    const off = await at(pm, 'patch', `/projects/${id}/components/public_link`)
      .set('If-Match', await etagOf(pm, id, 'public_link'))
      .send({ enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data.settings).toEqual({ enabled: false });
  });

  it('keeps an active project complete: no enabled component without valid settings', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    // activation needs a photo rule, so an active project has one
    await at(pm, 'patch', `/projects/${id}/components/distribution`)
      .set('If-Match', await etagOf(pm, id, 'distribution'))
      .send({ settings: { rule: 'group' } });
    await setStatus(id, 'active');
    const stages = await at(pm, 'patch', `/projects/${id}/components/stages`)
      .set('If-Match', await etagOf(pm, id, 'stages'))
      .send({ enabled: true, settings: {} });
    // the settings fail their schema before the completeness rule is reached
    expect(stages.status).toBe(422);
  });

  it('refuses component writes to a volunteer and to the PM of another program', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const etag = await etagOf(pm, id, 'dawah');
    const volunteer = await as(world.users.general);
    expect(
      (
        await at(volunteer, 'patch', `/projects/${id}/components/dawah`)
          .set('If-Match', etag)
          .send({ enabled: true })
      ).status,
    ).toBe(403);
    const other = await staff('program_manager');
    expect(
      (
        await at(other.session, 'patch', `/projects/${id}/components/dawah`)
          .set('If-Match', etag)
          .send({ enabled: true })
      ).status,
    ).toBe(404);
  });

  it('saves the package list of a distribution project, and locks it once a dispatch exists', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const items = [
      { code: 'blanket', label: { bn: 'কম্বল', en: 'Blanket' } },
      { code: 'rice', label: { bn: 'চাল', en: 'Rice' } },
    ];
    const volunteer = await as(world.users.general);
    expect(
      (
        await at(volunteer, 'patch', `/projects/${id}/components/dispatch_receive`)
          .set('If-Match', await etagOf(pm, id, 'dispatch_receive'))
          .send({ settings: { package_items: items } })
      ).status,
    ).toBe(403);
    const saved = await at(pm, 'patch', `/projects/${id}/components/dispatch_receive`)
      .set('If-Match', await etagOf(pm, id, 'dispatch_receive'))
      .send({ settings: { package_items: items } });
    expect(saved.status).toBe(200);
    expect(saved.body.data.settings.package_items).toEqual(items);

    // a dispatch exists: the list stays as it is, though the same list may be saved again
    const { rows } = await h.db.query<{ id: string }>(
      'SELECT id FROM volunteers WHERE user_id = $1',
      [world.users.general],
    );
    await h.db.query(
      `INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on, courier_address, dispatched_by)
       VALUES ($1, $2, $3, 10, '2026-12-10', '{"name":"সুন্দরবন","address":"ঢাকা"}', $4)`,
      [randomUUID(), id, rows[0]!.id, world.users.pm],
    );
    const changed = await at(pm, 'patch', `/projects/${id}/components/dispatch_receive`)
      .set('If-Match', saved.body.data.etag)
      .send({ settings: { package_items: [items[0]] } });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('project.package_locked');
    const same = await at(pm, 'patch', `/projects/${id}/components/dispatch_receive`)
      .set('If-Match', saved.body.data.etag)
      .send({ settings: { package_items: items } });
    expect(same.status).toBe(200);
    const stored = await h.db.query(
      `SELECT settings FROM project_components WHERE project_id = $1 AND component_key = 'dispatch_receive'`,
      [id],
    );
    expect(stored.rows[0].settings.package_items).toEqual(items);
  });

  it('starts a construction project with its six stages, and keeps the reached ones and the final photo in their place', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    const read = async () => {
      const list = await at(pm, 'get', `/projects/${id}/components`);
      return list.body.data.find((c: { componentKey: string }) => c.componentKey === 'stages');
    };
    const { settings } = await read();
    const list = settings.list as { key: string; label: { bn: string; en: string } }[];
    expect(list.map((s) => s.key)).toEqual([
      'materials_arrived',
      'earth_filling',
      'foundation',
      'wall',
      'roof',
      'final_photo',
    ]);
    const save = async (next: unknown[]) =>
      at(pm, 'patch', `/projects/${id}/components/stages`)
        .set('If-Match', (await read()).etag)
        .send({ settings: { list: next } });

    // a house is in work: its materials have arrived and the earth filling goes on
    const house = await f.application(
      h.db,
      { project: { ...world.a1, id }, loc: world.dhaka },
      {
        status: 'implementation',
        beneficiary_id: await f.beneficiary(h.db, world.dhaka),
      },
    );
    for (const [stage, status] of [
      ['materials_arrived', 'completed'],
      ['earth_filling', 'in_progress'],
    ]) {
      await h.db.query(
        `INSERT INTO activities (id, project_id, application_id, type, stage, outcome, done_by, done_at)
         VALUES ($1, $2, $3, 'construction', $4, 'in_progress', $5, now())`,
        [randomUUID(), id, house, stage, world.users.general],
      );
      await h.db.query(
        `INSERT INTO construction_stages (id, application_id, stage_key, status)
         VALUES ($1, $2, $3, $4)`,
        [randomUUID(), house, stage, status],
      );
    }

    const renamed = list.map((s) =>
      s.key === 'earth_filling' ? { ...s, label: { bn: 'ভিটা ভরাট', en: 'Plinth filling' } } : s,
    );
    const floor = { key: 'stage_7', label: { bn: 'মেঝে', en: 'Floor' } };
    const saved = await save([...renamed.slice(0, 5), floor, renamed[5]]);
    expect(saved.status).toBe(200);
    expect(saved.body.data.settings.list).toHaveLength(7);
    expect(saved.body.data.settings.list[1].label.bn).toBe('ভিটা ভরাট');

    for (const [next, code] of [
      [list.filter((s) => s.key !== 'earth_filling'), 'project.stages_stage_reached'],
      [[list[1], list[0], ...list.slice(2)], 'project.stages_stage_reached'],
      [[floor, ...list], 'project.stages_stage_reached'],
      [list.slice(0, 5), 'project.stages_final_photo_last'],
      [[...list, floor], 'project.stages_final_photo_last'],
      [[...list.slice(0, 5), list[3], list[5]], 'project.stages_repeated'],
    ] as const) {
      const refused = await save([...next]);
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe(code);
    }
    // the step that names the people is the workflow's own, never a stage of the list
    const own = { key: 'worker_assigned', label: { bn: 'কর্মী', en: 'People' } };
    const reserved = await save([own, ...list]);
    expect(reserved.status).toBe(422);
    expect(reserved.body.error.details).toMatchObject([
      { path: 'settings.list', code: 'validation.option_unknown' },
    ]);
    expect((await read()).settings.list).toHaveLength(7);
  });

  it('starts a safe water project with its two stages and the issue log, and keeps the finished work last', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('advance_voucher');
    const read = async (key: string) => {
      const list = await at(pm, 'get', `/projects/${id}/components`);
      return list.body.data.find((c: { componentKey: string }) => c.componentKey === key);
    };
    const { settings } = await read('stages');
    const list = settings.list as { key: string; label: { bn: string; en: string } }[];
    expect(list.map((s) => s.key)).toEqual(['work_started', 'work_completed']);
    expect((await read('issue_log')).enabled).toBe(true);
    const save = async (next: unknown[]) =>
      at(pm, 'patch', `/projects/${id}/components/stages`)
        .set('If-Match', (await read('stages')).etag)
        .send({ settings: { list: next } });

    const pipe = { key: 'stage_3', label: { bn: 'পাইপ বসানো', en: 'Pipe sunk' } };
    const saved = await save([list[0], pipe, list[1]]);
    expect(saved.status).toBe(200);
    expect(saved.body.data.settings.list.map((s: { key: string }) => s.key)).toEqual([
      'work_started',
      'stage_3',
      'work_completed',
    ]);

    for (const next of [
      [list[0], pipe],
      [list[1], list[0]],
      [...list, pipe],
    ]) {
      const refused = await save(next);
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('project.stages_work_completed_last');
    }
    // the advance, the statement and its verification are the workflow's own steps
    for (const key of ['fund_sent', 'voucher_submitted', 'verified']) {
      const reserved = await save([{ key, label: { bn: 'ধাপ', en: 'Step' } }, ...list]);
      expect(reserved.status).toBe(422);
      expect(reserved.body.error.details).toMatchObject([
        { path: 'settings.list', code: 'validation.option_unknown' },
      ]);
    }
    expect((await read('stages')).settings.list).toHaveLength(3);

    // stuck work tells its problem in the issue log, so it stays on
    const off = await at(pm, 'patch', `/projects/${id}/components/issue_log`)
      .set('If-Match', (await read('issue_log')).etag)
      .send({ enabled: false });
    expect(off.status).toBe(409);
    expect(off.body.error.code).toBe('project.issue_log_needed');
  });

  it('keeps the project dawah flag with the dawah component', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const list = await at(pm, 'get', `/projects/${id}/components`);
    const dawah = list.body.data.find((c: { componentKey: string }) => c.componentKey === 'dawah');
    const on = await at(pm, 'patch', `/projects/${id}/components/dawah`)
      .set('If-Match', dawah.etag)
      .send({ enabled: true });
    expect(on.status).toBe(200);
    const project = await at(pm, 'get', `/projects/${id}`);
    expect(project.body.data.dawahEnabled).toBe(true);
    const off = await at(pm, 'patch', `/projects/${id}/components/dawah`)
      .set('If-Match', on.body.data.etag)
      .send({ enabled: false });
    expect(off.status).toBe(200);
    expect((await at(pm, 'get', `/projects/${id}`)).body.data.dawahEnabled).toBe(false);
  });

  it('shows a volunteer only the enabled components and the photo rule', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const { rows } = await h.db.query<{ id: string }>(
      'SELECT id FROM volunteers WHERE user_id = $1',
      [world.users.general],
    );
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, assigned_by, consent_status)
       VALUES (gen_random_uuid(), $1, $2, $3, 'application_distribution', $4, 'accepted')`,
      [id, rows[0]!.id, world.dhaka.division, world.users.pm],
    );
    await setStatus(id, 'active');
    const volunteer = await as(world.users.general);
    const res = await at(volunteer, 'get', `/projects/${id}/components`);
    expect(res.status).toBe(200);
    const seen = res.body.data as { componentKey: string; enabled: boolean; settings?: unknown }[];
    expect(seen.length).toBeGreaterThan(0);
    for (const c of seen) {
      expect(c.enabled, c.componentKey).toBe(true);
      if (c.componentKey !== 'distribution')
        expect(c, c.componentKey).not.toHaveProperty('settings');
    }
    const all = (await at(pm, 'get', `/projects/${id}/components`)).body.data;
    expect(all.length).toBeGreaterThan(seen.length);
  });
});

describe('what the application asks', () => {
  const STRICT = {
    document: 'required',
    mobile: 'required',
    repeatPerson: 'hold',
    repeatFamily: 'hold',
  };
  const LOOSE = {
    document: 'optional',
    mobile: 'optional',
    repeatPerson: 'tell',
    repeatFamily: 'tell',
  };
  const ASKED = 'project.identity_rules_changed';
  interface Row {
    componentKey: string;
    enabled: boolean;
    settings: Record<string, unknown>;
    etag: string;
  }
  const formRow = async (s: Session, id: string) =>
    ((await at(s, 'get', `/projects/${id}/components`)).body.data as Row[]).find(
      (c) => c.componentKey === 'application_form',
    );
  /** Saves the component's settings as the setup screen does: the stored ones with the change. */
  const save = async (s: Session, id: string, settings: Record<string, unknown>) => {
    const row = await formRow(s, id);
    return at(s, 'patch', `/projects/${id}/components/application_form`)
      .set('If-Match', row?.etag ?? '"none"')
      .send({ settings: { ...row?.settings, ...settings } });
  };

  it('starts a distribution and a Qurbani project with the document and the mobile optional and repeats told, and a construction project with the defaults', async () => {
    const pm = await as(world.users.pm);
    const distribution = await draft('distribution');
    expect((await formRow(pm, distribution))!.settings).toMatchObject({
      identity_document: 'optional',
      mobile: 'optional',
      repeat_person: 'tell',
      repeat_family: 'tell',
    });
    expect((await formRow(pm, await draft('qurbani')))!.settings).toMatchObject({
      identity_document: 'optional',
      mobile: 'optional',
      repeat_person: 'tell',
      repeat_family: 'tell',
    });
    const construction = await draft('construction');
    const settings = (await formRow(pm, construction))!.settings;
    for (const key of ['identity_document', 'mobile', 'repeat_person', 'repeat_family'])
      expect(settings, key).not.toHaveProperty(key);
    // the starting values of a new project are no change of a project
    expect(await audit(distribution, ASKED)).toHaveLength(0);
    expect(await audit(construction, ASKED)).toHaveLength(0);
  });

  it('records the rules a new project starts with in the audit of its creation', async () => {
    const created = async (id: string) =>
      (await audit(id, 'project.create')).map((row) => row.new as { identityRules: unknown });
    expect(await created(await draft('distribution'))).toMatchObject([{ identityRules: LOOSE }]);
    expect(await created(await draft('construction'))).toMatchObject([{ identityRules: STRICT }]);
  });

  it('saves the four choices of the PM and audits the values before and after', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    const before = (await formRow(pm, id))!.settings;
    const first = await save(pm, id, { identity_document: 'optional', repeat_family: 'tell' });
    expect(first.status).toBe(200);
    // the other settings of the component stay as they were
    expect(first.body.data.settings).toEqual({
      ...before,
      identity_document: 'optional',
      repeat_family: 'tell',
    });
    expect((await save(pm, id, { mobile: 'optional', repeat_person: 'tell' })).status).toBe(200);
    expect((await save(pm, id, { identity_document: 'required' })).status).toBe(200);
    expect(await audit(id, ASKED)).toEqual([
      {
        old: STRICT,
        new: { ...STRICT, document: 'optional', repeatFamily: 'tell' },
        reason: null,
      },
      { old: { ...STRICT, document: 'optional', repeatFamily: 'tell' }, new: LOOSE, reason: null },
      { old: LOOSE, new: { ...LOOSE, document: 'required' }, reason: null },
    ]);
    // every save is a component change too
    expect(await audit(id, 'project.component_change')).toHaveLength(3);
  });

  it('audits no change of the rules for a save that leaves the four as they read', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    // naming the defaults, another setting of the component, and the switch alone
    expect(
      (await save(pm, id, { identity_document: 'required', repeat_person: 'hold' })).status,
    ).toBe(200);
    expect((await save(pm, id, { beneficiary_class_options: [] })).status).toBe(200);
    const off = await at(pm, 'patch', `/projects/${id}/components/application_form`)
      .set('If-Match', (await formRow(pm, id))!.etag)
      .send({ enabled: false });
    expect(off.status).toBe(200);
    expect(await audit(id, ASKED)).toHaveLength(0);
    expect(await audit(id, 'project.component_change')).toHaveLength(3);
  });

  it('refuses a value outside the two of a choice, and writes nothing', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    for (const settings of [
      { identity_document: 'sometimes' },
      { mobile: 'volunteer' },
      { repeat_person: 'reject' },
      { repeat_family: true },
    ]) {
      const res = await save(pm, id, settings);
      expect(res.status, JSON.stringify(settings)).toBe(422);
      expect(JSON.stringify(res.body.error.details)).toContain(Object.keys(settings)[0]);
    }
    expect(await audit(id, ASKED)).toHaveLength(0);
    expect(await audit(id, 'project.component_change')).toHaveLength(0);
  });

  it('creates the application form row of a project that has none, switched off, with the same audit', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    await h.db.query(
      `DELETE FROM project_components WHERE project_id = $1 AND component_key = 'application_form'`,
      [id],
    );
    expect(await formRow(pm, id)).toBeUndefined();
    const created = await save(pm, id, { mobile: 'optional' });
    expect(created.status).toBe(200);
    expect(created.body.data).toMatchObject({
      componentKey: 'application_form',
      enabled: false,
      settings: { mobile: 'optional' },
    });
    const { rows } = await h.db.query<{ created_by: string; updated_by: string }>(
      `SELECT created_by, updated_by FROM project_components
        WHERE project_id = $1 AND component_key = 'application_form'`,
      [id],
    );
    expect(rows).toEqual([{ created_by: world.users.pm, updated_by: world.users.pm }]);
    expect(await audit(id, ASKED)).toEqual([
      { old: STRICT, new: { ...STRICT, mobile: 'optional' }, reason: null },
    ]);
    expect((await audit(id, 'project.component_change'))[0]).toMatchObject({
      old: { componentKey: 'application_form', enabled: false, settings: {} },
      new: { componentKey: 'application_form', enabled: false, settings: { mobile: 'optional' } },
    });
    // the row now has a version: a save that does not carry it is stale
    const stale = await at(pm, 'patch', `/projects/${id}/components/application_form`)
      .set('If-Match', '"none"')
      .send({ settings: { mobile: 'required' } });
    expect(stale.status).toBe(412);
    // only the application form is created this way: another missing row stays not found
    await h.db.query(
      `DELETE FROM project_components WHERE project_id = $1 AND component_key = 'dawah'`,
      [id],
    );
    const dawah = await at(pm, 'patch', `/projects/${id}/components/dawah`)
      .set('If-Match', '"none"')
      .send({ enabled: true });
    expect(dawah.status).toBe(404);
  });

  it('is refused to the PM of another program, to an RPM and an Executive of the project and to a volunteer, and nothing is written', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    const etag = (await formRow(pm, id))!.etag;
    const attempt = (s: Session, project: string, tag: string) =>
      at(s, 'patch', `/projects/${project}/components/application_form`)
        .set('If-Match', tag)
        .send({ settings: { identity_document: 'optional' } });
    // a PM configures the projects of the own program: another program's project is not found
    const other = await staff('program_manager');
    expect((await attempt(other.session, id, etag)).status).toBe(404);
    // an RPM and an Executive work on the project and may not configure it
    expect((await attempt(await as(world.users.rpmDhaka), world.a1.id, '"none"')).status).toBe(403);
    expect((await attempt(await as(world.users.executive), world.a1.id, '"none"')).status).toBe(
      403,
    );
    expect((await attempt(await as(world.users.general), id, etag)).status).toBe(403);
    expect((await formRow(pm, id))!.settings).not.toHaveProperty('identity_document');
    expect(await audit(id, ASKED)).toHaveLength(0);
    expect(await audit(world.a1.id, ASKED)).toHaveLength(0);
    const { rows } = await h.db.query(
      `SELECT 1 FROM project_components WHERE project_id = $1 AND component_key = 'application_form'`,
      [world.a1.id],
    );
    expect(rows).toHaveLength(0);
  });

  it('audits the change when a draft takes the starting settings of another workflow', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('construction');
    const project = await at(pm, 'get', `/projects/${id}`);
    const moved = await at(pm, 'patch', `/projects/${id}`)
      .set('If-Match', String(project.headers.etag))
      .send({ workflowKey: 'distribution' });
    expect(moved.status).toBe(200);
    expect(await audit(id, ASKED)).toEqual([{ old: STRICT, new: LOOSE, reason: null }]);
  });
});

describe('fund sources', () => {
  it('saves one fund, audits it and refuses a second fund, a nameless donor and a negative amount', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const two = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      fundSources: [
        { source: 'zakat', amount: '60000.00' },
        { source: 'donor', label: 'নমুনা দাতা', amount: '40000.00' },
      ],
    });
    expect(two.status).toBe(422);
    const res = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      fundSources: [{ source: 'donor', label: 'নমুনা দাতা', amount: '100000.00' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const [entry] = await audit(id, 'project.fund_source_change');
    expect(entry?.new).toMatchObject({ fundSources: [{ source: 'donor' }] });
    expect(
      (
        await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
          fundSources: [{ source: 'donor', amount: '1.00' }],
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
          fundSources: [{ source: 'zakat', amount: '-5' }],
        })
      ).status,
    ).toBe(422);
    const read = await at(pm, 'get', `/projects/${id}/fund-sources`);
    expect(read.body.data.map((f: { source: string }) => f.source)).toEqual(['donor']);
  });

  it('keeps an active budget and its fund sources equal, saved together', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const current = await at(pm, 'get', `/projects/${id}`);
    await at(pm, 'patch', `/projects/${id}`)
      .set('If-Match', String(current.headers.etag))
      .send({ costPerBeneficiary: '100.00', targetBeneficiaries: 10 });
    // a draft saves them apart, whatever the total
    expect(
      (
        await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
          fundSources: [{ source: 'zakat', amount: '1.00' }],
        })
      ).status,
    ).toBe(200);
    await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      fundSources: [{ source: 'zakat', amount: '1000.00' }],
    });
    await setStatus(id, 'active');
    const empty = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({ fundSources: [] });
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('project.budget_mismatch');
    const short = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      fundSources: [{ source: 'zakat', amount: '900.00' }],
    });
    expect(short.status).toBe(422);
    expect(short.body.error.code).toBe('project.budget_mismatch');
    const together = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      costPerBeneficiary: '90.00',
      targetBeneficiaries: 10,
      fundSources: [{ source: 'zakat', amount: '900.00' }],
    });
    expect(together.status).toBe(200);
    const project = await at(pm, 'get', `/projects/${id}`);
    expect(project.body.data).toMatchObject({
      costPerBeneficiary: '90.00',
      budgetPlanned: '900.00',
    });
    const [entry] = (await audit(id, 'project.fund_source_change')).slice(-1);
    expect(entry?.new).toMatchObject({ costPerBeneficiary: '90.00', targetBeneficiaries: 10 });
    // the project form alone cannot move an active budget away from its fund sources
    const alone = await at(pm, 'patch', `/projects/${id}`)
      .set('If-Match', String(project.headers.etag))
      .send({ targetBeneficiaries: 11 });
    expect(alone.status).toBe(422);
    expect(alone.body.error.code).toBe('project.budget_mismatch');
  });

  it('changes the one fund in place, its kind and name included, before any approval', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const funds = async () =>
      (
        await h.db.query<{ id: string; source: string; label: string | null; amount: string }>(
          'SELECT id, source, label, amount::text FROM fund_sources WHERE project_id = $1',
          [id],
        )
      ).rows;
    await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      fundSources: [{ source: 'zakat', amount: '10.00' }],
    });
    const [before] = await funds();
    const changed = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
      fundSources: [{ source: 'donor', label: 'নমুনা দাতা', amount: '12.00' }],
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(await funds()).toEqual([
      { id: before!.id, source: 'donor', label: 'নমুনা দাতা', amount: '12.00' },
    ]);
    // an empty list removes it while the project is a draft
    expect(
      (await at(pm, 'patch', `/projects/${id}/fund-sources`).send({ fundSources: [] })).status,
    ).toBe(200);
    expect(await funds()).toEqual([]);
  });

  it('shows fund sources only at program level, never to area staff or a volunteer', async () => {
    const executive = await as(world.users.executive);
    expect((await at(executive, 'get', `/projects/${world.a1.id}/fund-sources`)).status).toBe(403);
    const volunteer = await as(world.users.general);
    expect((await at(volunteer, 'get', `/projects/${world.a1.id}/fund-sources`)).status).toBe(403);
    const pm = await as(world.users.pm);
    expect((await at(pm, 'get', `/projects/${world.a1.id}/fund-sources`)).status).toBe(200);
  });
});

describe('areas', () => {
  it('adds an area with its RPM, refuses a wrong RPM, a wrong level and a duplicate, and removes it', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const tree = await f.locationTree(h.db);
    const rpm = await staff('regional_program_manager');
    const added = await at(pm, 'post', `/projects/${id}/areas`).send({
      locationId: tree.division,
      rpmUserId: rpm.id,
    });
    expect(added.status).toBe(201);
    const areaId = added.body.data.find((a: { rpmUserId: string }) => a.rpmUserId === rpm.id).id;
    // a district split among RPMs
    const district = await at(pm, 'post', `/projects/${id}/areas`).send({
      locationId: tree.district,
      rpmUserId: rpm.id,
    });
    expect(district.status).toBe(201);
    const executive = await staff('project_executive');
    const wrongRole = await at(pm, 'post', `/projects/${id}/areas`).send({
      locationId: tree.division,
      rpmUserId: executive.id,
    });
    expect(wrongRole.status).toBe(422);
    expect(wrongRole.body.error.code).toBe('project.rpm_role_required');
    expect(
      (
        await at(pm, 'post', `/projects/${id}/areas`).send({
          locationId: tree.upazila,
          rpmUserId: rpm.id,
        })
      ).status,
    ).toBe(422);
    const twice = await at(pm, 'post', `/projects/${id}/areas`).send({
      locationId: tree.division,
      rpmUserId: rpm.id,
    });
    expect(twice.status).toBe(409);
    const removed = await at(pm, 'post', `/project-areas/${areaId}/remove`).send({});
    expect(removed.status).toBe(204);
    expect(await audit(id, 'project.area_assign')).toHaveLength(3);
  });

  it('lists the areas with their RPMs, and keeps an area while staff still work in it', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const tree = await f.locationTree(h.db);
    const rpm = await staff('regional_program_manager');
    const added = await at(pm, 'post', `/projects/${id}/areas`).send({
      locationId: tree.division,
      rpmUserId: rpm.id,
    });
    const areaId = added.body.data[0].id as string;
    const list = await at(pm, 'get', `/projects/${id}/areas`);
    expect(list.status).toBe(200);
    expect(list.body.data[0]).toMatchObject({ rpmUserId: rpm.id, level: 'division' });
    expect(typeof list.body.data[0].rpmName).toBe('string');
    const executive = await staff('project_executive');
    const given = await at(pm, 'post', `/projects/${id}/staff`).send({
      userId: executive.id,
      roleKey: 'project_executive',
      areaLocationId: tree.division,
    });
    expect(given.status).toBe(201);
    const inUse = await at(pm, 'post', `/project-areas/${areaId}/remove`).send({});
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('project.area_in_use');
    const assignment = given.body.data[0].id as string;
    await at(pm, 'post', `/project-staff/${assignment}/end`).send({ reason: 'বদল' });
    expect((await at(pm, 'post', `/project-areas/${areaId}/remove`).send({})).status).toBe(204);
    expect((await at(pm, 'post', `/project-areas/${areaId}/remove`).send({})).status).toBe(404);
  });

  it('keeps the last area of an active project, and refuses outsiders', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const tree = await f.locationTree(h.db);
    const rpm = await staff('regional_program_manager');
    const added = await at(pm, 'post', `/projects/${id}/areas`).send({
      locationId: tree.division,
      rpmUserId: rpm.id,
    });
    await setStatus(id, 'active');
    const last = await at(pm, 'post', `/project-areas/${added.body.data[0].id}/remove`).send({});
    expect(last.status).toBe(422);
    const other = await staff('program_manager');
    expect(
      (await at(other.session, 'post', `/project-areas/${added.body.data[0].id}/remove`).send({}))
        .status,
    ).toBe(404);
    const rangpur = await as(world.users.rpmRangpur);
    expect((await at(rangpur, 'post', `/projects/${id}/areas`).send({})).status).toBe(403);
    const volunteer = await as(world.users.general);
    expect((await at(volunteer, 'get', `/projects/${world.a1.id}/areas`)).status).toBe(403);
  });
});

describe('people to assign', () => {
  it('finds an RPM by name for the PM only, field officials also for an RPM, and names only', async () => {
    const rpm = await staff('regional_program_manager');
    await h.db.query('UPDATE users SET display_name = $1 WHERE id = $2', ['খোঁজার আরপিএম', rpm.id]);
    const executive = await staff('project_executive');
    await h.db.query('UPDATE users SET display_name = $1 WHERE id = $2', [
      'খোঁজার এক্সিকিউটিভ',
      executive.id,
    ]);
    // an RPM who left and one whose role was taken back are not offered
    const gone = await staff('regional_program_manager');
    await h.db.query(
      "UPDATE users SET display_name = 'খোঁজার বিদায়ী', state = 'deactivated' WHERE id = $1",
      [gone.id],
    );
    const revoked = await staff('regional_program_manager');
    await h.db.query("UPDATE users SET display_name = 'খোঁজার প্রত্যাহৃত' WHERE id = $1", [
      revoked.id,
    ]);
    await h.db.query('UPDATE user_roles SET revoked_at = now() WHERE user_id = $1', [revoked.id]);
    const find = (s: Session, query: string) =>
      at(s, 'get', `/projects/${world.a1.id}/candidates?${query}`);
    const pm = await as(world.users.pm);
    const rpms = await find(pm, `role=regional_program_manager&q=${encodeURIComponent('খোঁজার')}`);
    expect(rpms.status).toBe(200);
    expect(rpms.body.data).toEqual([
      { id: rpm.id, displayName: 'খোঁজার আরপিএম', designation: null },
    ]);
    // without a name the picker opens on the role's active officials
    const opened = await find(pm, 'role=regional_program_manager');
    expect(opened.status).toBe(200);
    const openedIds = opened.body.data.map((c: { id: string }) => c.id);
    expect(openedIds).toContain(rpm.id);
    expect(openedIds).not.toContain(gone.id);
    expect(openedIds).not.toContain(revoked.id);
    expect(openedIds).not.toContain(executive.id);
    const dhaka = await as(world.users.rpmDhaka);
    expect(
      (await find(dhaka, `role=regional_program_manager&q=${encodeURIComponent('খোঁজার')}`)).status,
    ).toBe(403);
    const executives = await find(
      dhaka,
      `role=project_executive&q=${encodeURIComponent('খোঁজার')}`,
    );
    expect(executives.status).toBe(200);
    expect(executives.body.data.map((c: { id: string }) => c.id)).toEqual([executive.id]);
    // a wildcard is a letter: no official's name contains "%%"
    const wildcard = await find(pm, `role=project_executive&q=${encodeURIComponent('%%')}`);
    expect(wildcard.body.data).toEqual([]);
    expect((await find(pm, 'role=project_executive&q=x')).status).toBe(422);
    expect((await find(pm, 'role=finance_team&q=abc')).status).toBe(422);
    const volunteer = await as(world.users.general);
    expect((await find(volunteer, 'role=project_executive&q=abc')).status).toBe(403);
    const other = await staff('program_manager');
    expect((await find(other.session, 'role=project_executive&q=abc')).status).toBe(404);
  });
});

describe('staff access', () => {
  it('lets the RPM give view and edit in its own area, never delete, and only to field officials', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const executive = await staff('project_executive');
    const give = (s: Session, body: Record<string, unknown>) =>
      at(s, 'post', `/projects/${world.a1.id}/staff`).send(body);
    const res = await give(rpm, {
      userId: executive.id,
      roleKey: 'project_executive',
      areaLocationId: world.dhaka.division,
      canEdit: true,
    });
    expect(res.status).toBe(201);
    const given = res.body.data.find((s: { userId: string }) => s.userId === executive.id);
    expect(given).toMatchObject({ canView: true, canEdit: true, canDelete: false });
    // a staff access is a permission change of that person, audited on the person and the project
    expect(await audit(executive.id, 'permission_change')).toHaveLength(1);
    const onProject = await audit(world.a1.id, 'permission_change');
    expect(onProject.some((e) => JSON.stringify(e.new).includes(executive.id))).toBe(true);

    const another = await staff('project_executive');
    expect(
      (
        await give(rpm, {
          userId: another.id,
          roleKey: 'project_executive',
          areaLocationId: world.dhaka.division,
          canDelete: true,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await give(rpm, {
          userId: another.id,
          roleKey: 'project_executive',
          areaLocationId: world.rangpur.division,
        })
      ).status,
    ).toBe(403);
    const finance = await staff('finance_team');
    const wrong = await give(rpm, {
      userId: finance.id,
      roleKey: 'project_executive',
      areaLocationId: world.dhaka.division,
    });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe('project.staff_role_required');
    const volunteer = await give(rpm, {
      userId: world.users.general,
      roleKey: 'project_executive',
      areaLocationId: world.dhaka.division,
    });
    expect(volunteer.status).toBe(422);
    // the same person twice
    expect(
      (
        await give(rpm, {
          userId: executive.id,
          roleKey: 'project_executive',
          areaLocationId: world.dhaka.division,
        })
      ).status,
    ).toBe(409);

    // a second RPM of the project cannot end what the first gave in its area
    const rangpur = await as(world.users.rpmRangpur);
    expect(
      (await at(rangpur, 'post', `/project-staff/${given.id}/end`).send({ reason: 'বদল' })).status,
    ).toBe(403);
    // the PM gives delete access and ends any access
    const pm = await as(world.users.pm);
    const full = await give(pm, {
      userId: another.id,
      roleKey: 'project_executive',
      areaLocationId: world.rangpur.division,
      canDelete: true,
    });
    expect(full.status).toBe(201);
    const ended = await at(pm, 'post', `/project-staff/${given.id}/end`).send({ reason: 'বদল' });
    expect(ended.status).toBe(204);
    const after = await at(pm, 'get', `/projects/${world.a1.id}/staff`);
    expect(after.body.data.map((s: { userId: string }) => s.userId)).not.toContain(executive.id);
  });

  it('adds the Procurement Team only where houses are built, to read the whole project, by the PM', async () => {
    const pm = await as(world.users.pm);
    const buyer = await staff('procurement_team');
    const houses = await draft('construction');
    const give = (s: Session, projectId: string, extra: Record<string, unknown> = {}) =>
      at(s, 'post', `/projects/${projectId}/staff`).send({
        userId: buyer.id,
        roleKey: 'procurement_team',
        ...extra,
      });
    // before the PM adds them, the project is not theirs to open
    const open = () => at(buyer.session, 'get', `/projects/${houses}`);
    expect((await open()).status).toBe(404);

    const elsewhere = await give(pm, await draft());
    expect(elsewhere.status).toBe(422);
    expect(elsewhere.body.error.code).toBe('project.staff_role_required');
    for (const extra of [
      { areaLocationId: world.dhaka.division },
      { canView: false },
      { canEdit: true },
      { canDelete: true },
    ])
      expect((await give(pm, houses, extra)).status, JSON.stringify(extra)).toBe(422);
    // an RPM neither gives this place nor looks the people up
    const rpm = await as(world.users.rpmDhaka);
    expect((await give(rpm, world.a1.id)).status).toBe(403);
    const lookUp = (s: Session, projectId: string) =>
      at(s, 'get', `/projects/${projectId}/candidates?role=procurement_team`);
    expect((await lookUp(rpm, world.a1.id)).status).toBe(403);
    const found = await lookUp(pm, houses);
    expect(found.body.data.map((c: { id: string }) => c.id)).toContain(buyer.id);

    const given = await give(pm, houses);
    expect(given.status, JSON.stringify(given.body)).toBe(201);
    expect(given.body.data).toContainEqual(
      expect.objectContaining({
        userId: buyer.id,
        roleKey: 'procurement_team',
        areaLocationId: null,
        canView: true,
        canEdit: false,
        canDelete: false,
      }),
    );
    expect(await audit(buyer.id, 'permission_change')).toHaveLength(1);
    // a new access asks for a new sign-in, after which the project opens
    const again = await login(h, accounts.get(buyer.id)!);
    expect((await at(again, 'get', `/projects/${houses}`)).status).toBe(200);
  });

  it('ends access in any state, once', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const executive = await staff('project_executive');
    const given = await at(pm, 'post', `/projects/${id}/staff`).send({
      userId: executive.id,
      roleKey: 'project_executive',
    });
    expect(given.status).toBe(201);
    await setStatus(id, 'closed');
    const assignment = given.body.data[0].id as string;
    const ended = await at(pm, 'post', `/project-staff/${assignment}/end`).send({ reason: 'শেষ' });
    expect(ended.status).toBe(204);
    const twice = await at(pm, 'post', `/project-staff/${assignment}/end`).send({ reason: 'শেষ' });
    expect(twice.status).toBe(404);
  });

  // Several districts of the area for one place (docs/security/RBAC.md, "Data scopes and their
  // resolution"): the place reaches its districts, or the whole area when it has none.
  describe('the districts of a staff place', () => {
    /** Another district of a division, with its own upazila and union. */
    async function districtOf(division: string) {
      const tree = await f.locationTree(h.db);
      await h.db.query('UPDATE locations SET parent_id = $1 WHERE id = $2', [
        division,
        tree.district,
      ]);
      return { ...tree, division };
    }
    const give = (s: Session, body: Record<string, unknown>) =>
      at(s, 'post', `/projects/${world.a1.id}/staff`).send(body);
    const placeOf = (res: { body: { data: { userId: string }[] } }, userId: string) =>
      res.body.data.find((s) => s.userId === userId) as unknown as {
        id: string;
        districtIds: string[];
      };
    /** The applications of the list a person reaches for `application.view`. */
    async function reached(userId: string, ids: string[]) {
      const scope = await h.container.access.scopeOfUser(userId, 'application.view', 'application');
      const rows = await h.container.prisma.application.findMany({
        where: { AND: [{ id: { in: ids } }, applicationWhere(scope)] },
        select: { id: true },
      });
      return rows.map((r) => r.id).sort();
    }
    const applicationIn = async (loc: Awaited<ReturnType<typeof f.locationTree>>) =>
      (await f.application(
        h.db,
        { project: world.a1, loc },
        { beneficiary_id: await f.beneficiary(h.db, loc) },
      )) as string;
    const version = async (userId: string) =>
      (await h.db.query('SELECT permission_version FROM users WHERE id = $1', [userId])).rows[0]
        .permission_version as number;

    it('gives two districts of the own area, and the place reaches those two alone', async () => {
      const rpm = await as(world.users.rpmDhaka);
      const second = await districtOf(world.dhaka.division);
      const third = await districtOf(world.dhaka.division);
      const executive = await staff('project_executive');
      const res = await give(rpm, {
        userId: executive.id,
        roleKey: 'project_executive',
        areaLocationId: world.dhaka.division,
        districtIds: [world.dhaka.district, second.district],
      });
      expect(res.status).toBe(201);
      expect([...placeOf(res, executive.id).districtIds].sort()).toEqual(
        [world.dhaka.district, second.district].sort(),
      );
      const ids = [
        await applicationIn(world.dhaka),
        await applicationIn(second),
        await applicationIn(third),
      ];
      expect(await reached(executive.id, ids)).toEqual([ids[0], ids[1]].sort());
    });

    it('holds the whole area with no district, as a place without any does', async () => {
      const rpm = await as(world.users.rpmDhaka);
      const second = await districtOf(world.dhaka.division);
      const executive = await staff('project_executive');
      const res = await give(rpm, {
        userId: executive.id,
        roleKey: 'project_executive',
        areaLocationId: world.dhaka.division,
      });
      expect(res.status).toBe(201);
      expect(placeOf(res, executive.id).districtIds).toEqual([]);
      const ids = [await applicationIn(world.dhaka), await applicationIn(second)];
      expect(await reached(executive.id, ids)).toEqual([...ids].sort());
    });

    it('refuses a district outside the area, a location that is no district, and districts without an area', async () => {
      const pm = await as(world.users.pm);
      const executive = await staff('project_executive');
      const base = { userId: executive.id, roleKey: 'project_executive' };
      for (const body of [
        { ...base, areaLocationId: world.dhaka.division, districtIds: [world.rangpur.district] },
        { ...base, areaLocationId: world.dhaka.division, districtIds: [world.dhaka.upazila] },
        { ...base, areaLocationId: world.dhaka.division, districtIds: [world.dhaka.division] },
        { ...base, districtIds: [world.dhaka.district] },
      ]) {
        const res = await give(pm, body);
        expect(res.status, JSON.stringify(body.districtIds)).toBe(422);
        expect(res.body.error.details).toContainEqual(
          expect.objectContaining({ path: 'districtIds', code: 'validation.option_unknown' }),
        );
      }
      const none = await h.db.query(
        'SELECT 1 FROM project_staff WHERE project_id = $1 AND user_id = $2',
        [world.a1.id, executive.id],
      );
      expect(none.rowCount).toBe(0);
    });

    it('changes the districts of a place: the person is refreshed, it is audited, and the lost district is out of reach', async () => {
      const rpm = await as(world.users.rpmDhaka);
      const second = await districtOf(world.dhaka.division);
      const executive = await staff('project_executive');
      const given = await give(rpm, {
        userId: executive.id,
        roleKey: 'project_executive',
        areaLocationId: world.dhaka.division,
        districtIds: [world.dhaka.district, second.district],
      });
      const place = placeOf(given, executive.id);
      const ids = [await applicationIn(world.dhaka), await applicationIn(second)];
      const before = await version(executive.id);
      const put = (s: Session, districtIds: string[]) =>
        at(s, 'put', `/project-staff/${place.id}/districts`).send({ districtIds });

      const narrowed = await put(rpm, [second.district]);
      expect(narrowed.status).toBe(200);
      expect(placeOf(narrowed, executive.id).districtIds).toEqual([second.district]);
      expect(await version(executive.id)).toBe(before + 1);
      expect(await reached(executive.id, ids)).toEqual([ids[1]]);
      // the change is written on the person and on the project, with the districts before and after
      const staffAccess = (districtIds: string[]) => ({
        projectId: world.a1.id,
        staffAccess: { id: place.id, districtIds: [...districtIds].sort() },
      });
      for (const entity of [executive.id, world.a1.id]) {
        const entry = (await audit(entity, 'permission_change')).at(-1)!;
        expect(entry.old, entity).toEqual(staffAccess([world.dhaka.district, second.district]));
        expect(entry.new, entity).toEqual(staffAccess([second.district]));
      }
      // the old token no longer passes
      const stale = await api().get('/api/v1/auth/me').set(bearer(executive.session)).expect(401);
      expect(stale.body.error.code).toBe('auth.token_stale');
      // the district that was taken away is ended, never deleted
      const rows = await h.db.query(
        'SELECT location_id, ended_at IS NULL AS live FROM project_staff_districts WHERE project_staff_id = $1 ORDER BY created_at, location_id',
        [place.id],
      );
      expect(rows.rows.filter((r) => !r.live).map((r) => r.location_id)).toEqual([
        world.dhaka.district,
      ]);

      // no district again: the whole area, and the same list twice changes nobody's version
      expect((await put(rpm, [])).status).toBe(200);
      expect(await reached(executive.id, ids)).toEqual([...ids].sort());
      const settled = await version(executive.id);
      expect((await put(rpm, [])).status).toBe(200);
      expect(await version(executive.id)).toBe(settled);

      // a district of another area is refused, and so is the RPM of another region
      expect((await put(rpm, [world.rangpur.district])).status).toBe(422);
      const rangpur = await as(world.users.rpmRangpur);
      expect((await put(rangpur, [world.dhaka.district])).status).toBe(403);
      expect((await put(await as(world.users.general), [])).status).toBe(403);
    });

    it('answers an RPM with the places of its own areas alone, and shows a person with districts the staff of the place area', async () => {
      const pm = await as(world.users.pm);
      const rpm = await as(world.users.rpmDhaka);
      const far = await staff('project_executive');
      const elsewhere = await give(pm, {
        userId: far.id,
        roleKey: 'project_executive',
        areaLocationId: world.rangpur.division,
      });
      expect(elsewhere.status).toBe(201);
      const near = await staff('project_executive');
      const given = await give(rpm, {
        userId: near.id,
        roleKey: 'project_executive',
        areaLocationId: world.dhaka.division,
      });
      const districts = (s: Session, districtIds: string[]) =>
        at(s, 'put', `/project-staff/${placeOf(given, near.id).id}/districts`).send({
          districtIds,
        });
      const users = (res: { body: { data: { userId: string }[] } }) =>
        res.body.data.map((s) => s.userId);
      for (const res of [given, await districts(rpm, [world.dhaka.district])]) {
        expect(users(res)).toContain(near.id);
        expect(users(res)).not.toContain(far.id);
      }
      // the person's place holds one district: the colleagues are those of the place's area
      const seen = await at(await as(near.id), 'get', `/projects/${world.a1.id}/staff`);
      expect(seen.status).toBe(200);
      expect(users(seen)).toContain(near.id);
      expect(users(seen)).not.toContain(far.id);
      // the PM is answered with every place
      expect(users(await districts(pm, []))).toEqual(expect.arrayContaining([near.id, far.id]));
    });

    it('refuses a place that does not exist, a closed project and an ended place, and changes no district', async () => {
      const pm = await as(world.users.pm);
      const put = (id: string) =>
        at(pm, 'put', `/project-staff/${id}/districts`).send({ districtIds: [] });
      expect((await put(randomUUID())).status).toBe(404);

      const id = await draft();
      const tree = await f.locationTree(h.db);
      const rpm = await staff('regional_program_manager');
      const area = await at(pm, 'post', `/projects/${id}/areas`).send({
        locationId: tree.division,
        rpmUserId: rpm.id,
      });
      expect(area.status).toBe(201);
      const executive = await staff('project_executive');
      const given = await at(pm, 'post', `/projects/${id}/staff`).send({
        userId: executive.id,
        roleKey: 'project_executive',
        areaLocationId: tree.division,
        districtIds: [tree.district],
      });
      expect(given.status).toBe(201);
      const place = placeOf(given, executive.id);
      const rows = async () =>
        (
          await h.db.query(
            'SELECT location_id, ended_at IS NULL AS live FROM project_staff_districts WHERE project_staff_id = $1',
            [place.id],
          )
        ).rows;
      const held = [{ location_id: tree.district, live: true }];

      await setStatus(id, 'closed');
      const closed = await put(place.id);
      expect(closed.status).toBe(409);
      expect(closed.body.error.code).toBe('project.read_only');
      expect(await rows()).toEqual(held);

      await setStatus(id, 'draft');
      const ended = await at(pm, 'post', `/project-staff/${place.id}/end`).send({ reason: 'বদল' });
      expect(ended.status).toBeLessThan(300);
      expect((await put(place.id)).status).toBe(404);
      expect(await rows()).toEqual(held);
    });
  });

  it('shows an RPM only the staff of its own areas', async () => {
    const pm = await as(world.users.pm);
    const executive = await staff('project_executive');
    const given = await at(pm, 'post', `/projects/${world.a1.id}/staff`).send({
      userId: executive.id,
      roleKey: 'project_executive',
      areaLocationId: world.rangpur.division,
    });
    expect(given.status).toBe(201);
    const dhaka = await as(world.users.rpmDhaka);
    const seen = await at(dhaka, 'get', `/projects/${world.a1.id}/staff`);
    expect(seen.status).toBe(200);
    for (const s of seen.body.data as { areaLocationId: string | null }[])
      expect(s.areaLocationId).toBe(world.dhaka.division);
    const all = await at(pm, 'get', `/projects/${world.a1.id}/staff`);
    expect(all.body.data.map((s: { userId: string }) => s.userId)).toContain(executive.id);
  });

  it('refuses a volunteer the staff list and another program the writes', async () => {
    const volunteer = await as(world.users.general);
    expect((await at(volunteer, 'get', `/projects/${world.a1.id}/staff`)).status).toBe(403);
    const other = await staff('program_manager');
    const executive = await staff('project_executive');
    expect(
      (
        await at(other.session, 'post', `/projects/${world.a1.id}/staff`).send({
          userId: executive.id,
          roleKey: 'project_executive',
        })
      ).status,
    ).toBe(404);
  });
});

describe('the syllabus', () => {
  it('replaces the topics in order, keeps a topic by its id, and is read-only when closed', async () => {
    const pm = await as(world.users.pm);
    const id = await draft('implementation_evidence');
    const first = await at(pm, 'put', `/projects/${id}/syllabus`).send({
      topics: [{ title: { bn: 'ঈমান', en: 'Faith' } }, { title: { bn: 'সালাত', en: 'Prayer' } }],
    });
    expect(first.status).toBe(200);
    const keep = first.body.data[1].id as string;
    const second = await at(pm, 'put', `/projects/${id}/syllabus`).send({
      topics: [
        { id: keep, title: { bn: 'সালাত', en: 'Prayer' } },
        { title: { bn: 'যাকাত', en: 'Zakat' } },
      ],
    });
    expect(second.body.data.map((t: { id: string; title: { en: string } }) => t.title.en)).toEqual([
      'Prayer',
      'Zakat',
    ]);
    expect(second.body.data[0].id).toBe(keep);
    const read = await at(pm, 'get', `/projects/${id}/syllabus`);
    expect(read.status).toBe(200);
    expect(read.body.data).toEqual(second.body.data);
    const twice = await at(pm, 'put', `/projects/${id}/syllabus`).send({
      topics: [
        { id: keep, title: { bn: 'সালাত', en: 'Prayer' } },
        { id: keep, title: { bn: 'যাকাত', en: 'Zakat' } },
      ],
    });
    expect(twice.status).toBe(422);
    const volunteer = await as(world.users.general);
    expect(
      (await at(volunteer, 'put', `/projects/${world.a1.id}/syllabus`).send({ topics: [] })).status,
    ).toBe(403);
    const other = await staff('program_manager');
    expect((await at(other.session, 'get', `/projects/${id}/syllabus`)).status).toBe(404);
    await setStatus(id, 'closed');
    const closed = await at(pm, 'put', `/projects/${id}/syllabus`).send({ topics: [] });
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('project.read_only');
  });
});

describe('a closed project', () => {
  it('refuses every setup write with project.read_only', async () => {
    const pm = await as(world.users.pm);
    const id = await draft();
    const components = await at(pm, 'get', `/projects/${id}/components`);
    const tree = await f.locationTree(h.db);
    const rpm = await staff('regional_program_manager');
    for (const status of ['closing', 'closed']) {
      await setStatus(id, status);
      const writes = [
        at(pm, 'patch', `/projects/${id}/components/dawah`)
          .set('If-Match', components.body.data[0].etag)
          .send({ enabled: true }),
        at(pm, 'patch', `/projects/${id}/fund-sources`).send({ fundSources: [] }),
        at(pm, 'post', `/projects/${id}/areas`).send({
          locationId: tree.division,
          rpmUserId: rpm.id,
        }),
      ];
      for (const res of await Promise.all(writes)) {
        expect(res.status, status).toBe(409);
        expect(res.body.error.code).toBe('project.read_only');
      }
    }
  });
});
