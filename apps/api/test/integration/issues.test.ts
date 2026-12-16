import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, type Session } from './support/auth-app.js';
import { BENEFICIARY, idsOf, issueWorld, type IssueWorld } from './support/issues.js';

// The issue log of a project: the people on the site, the office and the Procurement Team raise an
// issue, the office gives it to a person, the office or the Procurement Team writes the solution,
// and a solved issue is opened again on the same record. Everyone on the project reads it; the
// beneficiary behind it only those who may open the application.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
});
afterAll(async () => w.h.close());

describe('raising an issue', () => {
  it('takes one from every person of the site and the office, with a house and without one', async () => {
    const paid = await w.worker('paid');
    const daee = await w.worker('local_daee');
    const general = await w.worker('general');
    const own = await w.house({ owner: general.volunteerId });
    await w.hold(paid.userId, own.id, 'paid_volunteer');
    await w.hold(daee.userId, own.id, 'local_daee');
    for (const userId of [
      paid.userId,
      daee.userId,
      general.userId,
      users.rpmDhaka,
      users.executive,
      w.procurement,
    ]) {
      const s = await w.as(userId);
      const about = await w.raise(s, { applicationId: own.id });
      expect(about.status, JSON.stringify(about.body)).toBe(201);
      expect(about.body.data).toMatchObject({
        status: 'new',
        type: { code: 'material_shortage', label: { en: 'Material shortage' } },
        description: 'রড আসেনি',
        raisedBy: { id: userId },
        assignedTo: null,
        resolution: null,
        application: { appNo: own.appNo },
      });
      const loose = await w.raise(s);
      expect(loose.status, JSON.stringify(loose.body)).toBe(201);
      expect(loose.body.data.application).toBeNull();
    }
  });

  it('answers the same issue to a request sent twice', async () => {
    const s = await w.as(users.rpmDhaka);
    const clientUuid = randomUUID();
    const first = await w.raise(s, { clientUuid });
    const again = await w.raise(s, { clientUuid });
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.id).toBe(first.body.data.id);
    const other = await w.raise(await w.as(users.executive), { clientUuid });
    expect(other.status).toBe(422);
  });

  it('refuses a type that is not in the list of the project (422)', async () => {
    const s = await w.as(users.rpmDhaka);
    expect((await w.raise(s, { typeCode: 'no_such_type' })).status).toBe(422);
    expect((await w.raise(s, { description: '  ' })).status).toBe(422);
    const own = { code: 'own_type', label: { bn: 'নিজস্ব ধরন', en: 'Own type' } };
    const old = { code: 'old_type', label: { bn: 'পুরনো', en: 'Old' }, active: false };
    await w.issueLog({ settings: { issue_types: [own, old] } });
    try {
      expect((await w.raise(s)).status).toBe(422);
      expect((await w.raise(s, { typeCode: 'old_type' })).status).toBe(422);
      expect((await w.raise(s, { typeCode: 'own_type' })).body.data.type).toEqual(own);
      expect((await w.summary(s)).body.data.types).toEqual([own]);
    } finally {
      await w.issueLog({ settings: {} });
    }
  });

  it('refuses a house out of the person’s reach or not approved yet', async () => {
    const foreign = await w.house({ loc: w.world.rangpur });
    const waiting = await w.house({ status: 'reviewed' });
    const others = await w.house();
    const rpm = await w.as(users.rpmDhaka);
    expect((await w.raise(rpm, { applicationId: foreign.id })).status).toBe(404);
    const early = await w.raise(rpm, { applicationId: waiting.id });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('issue.application_not_approved');
    const paid = await w.worker('paid');
    const s = await w.as(paid.userId);
    expect((await w.raise(s, { applicationId: others.id })).status).toBe(404);
  });

  it('refuses a person who is not on the project (404) and a role that raises none (403)', async () => {
    expect((await w.raise(await w.as(users.outsider))).status).toBe(404);
    const rpm = await w.as(users.rpmDhaka);
    expect((await w.raise(rpm, {}, w.world.b1.id)).status).toBe(404);
    expect((await w.raise(await w.as(w.officialDaee))).status).toBe(403);
    expect((await w.raise(await w.as(users.pm))).status).toBe(403);
  });

  it('takes none while the issue log is off, and no step once the project is closed (409)', async () => {
    const s = await w.as(users.rpmDhaka);
    const id = await w.raised(users.rpmDhaka);
    await w.issueLog({ enabled: false });
    const off = await w.raise(s);
    await w.issueLog({ enabled: true });
    expect(off.status).toBe(409);
    expect(off.body.error.code).toBe('issue.log_off');
    const state = (status: string) =>
      w.h.db.query('UPDATE projects SET status = $2 WHERE id = $1', [w.project, status]);
    await state('closed');
    try {
      expect((await w.raise(s)).status).toBe(409);
      expect((await w.step(s, id, 'resolve', { resolution: 'শেষ' })).status).toBe(409);
      expect((await w.read(s, id)).body.data).toMatchObject({
        mayAssign: false,
        mayResolve: false,
        mayReopen: false,
      });
    } finally {
      await state('active');
    }
  });
});

describe('giving an issue to a person', () => {
  it('gives it to anyone on the project, the Procurement Team included, and puts it in progress', async () => {
    const paid = await w.worker('paid');
    for (const [by, to] of [
      [users.pm, w.procurement],
      [users.rpmDhaka, paid.userId],
      [users.executive, users.rpmDhaka],
    ] as const) {
      const id = await w.raised(users.rpmDhaka);
      const res = await w.step(await w.as(by), id, 'assign', { assigneeUserId: to });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'in_progress', assignedTo: { id: to } });
      expect(await w.told(to, 'issue_assigned', id)).toHaveLength(1);
    }
  });

  it('refuses a person outside the project or outside the house’s area (422)', async () => {
    const own = await w.house();
    const id = await w.raised(users.rpmDhaka, { applicationId: own.id });
    const rpm = await w.as(users.rpmDhaka);
    const ended = await w.worker('general');
    await w.endWork(ended.volunteerId);
    for (const to of [users.outsider, users.rpmRangpur, ended.userId, randomUUID()]) {
      const res = await w.step(rpm, id, 'assign', { assigneeUserId: to });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(res.body.error.code).toBe('issue.assignee_not_on_project');
    }
  });

  it('lists the people to choose from by name', async () => {
    const paid = await w.worker('paid');
    const own = await w.house();
    const id = await w.raised(users.rpmDhaka, { applicationId: own.id });
    const people = (s: Session, q = '') =>
      w.api().get(`/api/v1/issues/${id}/assignees${q}`).set(bearer(s));
    const rpm = await w.as(users.rpmDhaka);
    const { rows } = await w.h.db.query<{ display_name: string }>(
      'SELECT display_name FROM users WHERE id = $1',
      [paid.userId],
    );
    const name = rows[0]!.display_name;
    const all = await people(rpm, `?q=${encodeURIComponent(name)}`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.data).toContainEqual({ userId: paid.userId, name, role: 'volunteer_paid' });
    const office = (await people(rpm)).body.data as { userId: string; role: string }[];
    expect(office).toContainEqual(
      expect.objectContaining({ userId: w.procurement, role: 'procurement_team' }),
    );
    const userIds = office.map((p) => p.userId);
    expect(userIds).not.toContain(users.outsider);
    // the other region's RPM does not reach this house, so the issue is not theirs to take
    expect(userIds).not.toContain(users.rpmRangpur);
    expect((await people(await w.as(w.procurement))).status).toBe(403);
    expect((await people(await w.as(users.rpmRangpur))).status).toBe(404);
  });

  it('refuses the people who may not give an issue, and a version read before another step', async () => {
    const id = await w.raised(users.rpmDhaka);
    const paid = await w.worker('paid');
    const body = { assigneeUserId: w.procurement };
    expect((await w.step(await w.as(paid.userId), id, 'assign', body)).status).toBe(403);
    expect((await w.step(await w.as(w.procurement), id, 'assign', body)).status).toBe(403);
    const rpm = await w.as(users.rpmDhaka);
    const version = (await w.read(rpm, id)).body.data.version as string;
    expect((await w.step(rpm, id, 'assign', body, version)).status).toBe(200);
    expect((await w.step(rpm, id, 'assign', body, version)).status).toBe(412);
  });
});

describe('writing the solution', () => {
  it('lets the office solve any issue of its reach, with the text everyone on the project reads', async () => {
    const reader = await w.worker('general');
    for (const by of [users.pm, users.rpmDhaka, users.executive]) {
      const id = await w.raised(w.procurement);
      const s = await w.as(by);
      const res = await w.step(s, id, 'resolve', { resolution: 'রড পৌঁছেছে' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'resolved',
        resolution: { text: 'রড পৌঁছেছে', by: { id: by } },
      });
      const seen = await w.read(await w.as(reader.userId), id);
      expect(seen.body.data.resolution.text).toBe('রড পৌঁছেছে');
      expect((await w.step(s, id, 'resolve', { resolution: 'আবার' })).status).toBe(409);
      expect((await w.step(s, id, 'assign', { assigneeUserId: by })).status).toBe(409);
    }
    const id = await w.raised(w.procurement);
    const empty = await w.step(await w.as(users.pm), id, 'resolve', { resolution: ' ' });
    expect(empty.status).toBe(422);
  });

  it('lets the Procurement Team solve its own, a paid volunteer’s and one given to it, and no other', async () => {
    const paid = await w.worker('paid');
    const daee = await w.worker('local_daee');
    const s = await w.as(w.procurement);
    const given = await w.raised(daee.userId);
    await w.step(await w.as(users.rpmDhaka), given, 'assign', { assigneeUserId: w.procurement });
    for (const id of [await w.raised(w.procurement), await w.raised(paid.userId), given]) {
      expect((await w.read(s, id)).body.data.mayResolve).toBe(true);
      const res = await w.step(s, id, 'resolve', { resolution: 'মাল পাঠানো হয়েছে' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    const others = await w.raised(daee.userId);
    expect((await w.read(s, others)).body.data.mayResolve).toBe(false);
    expect((await w.step(s, others, 'resolve', { resolution: 'না' })).status).toBe(403);
  });

  it('refuses a volunteer and a Local দায়ী, also on their own issue (403)', async () => {
    for (const type of ['general', 'paid', 'local_daee'] as const) {
      const who = await w.worker(type);
      const id = await w.raised(who.userId);
      const s = await w.as(who.userId);
      expect((await w.step(s, id, 'resolve', { resolution: 'হয়েছে' })).status).toBe(403);
      expect((await w.read(s, id)).body.data).toMatchObject({
        mayResolve: false,
        mayAssign: false,
      });
    }
  });
});

describe('opening a solved issue again', () => {
  const solved = async (by: string, assignee?: string) => {
    const id = await w.raised(by);
    const rpm = await w.as(users.rpmDhaka);
    if (assignee) await w.step(rpm, id, 'assign', { assigneeUserId: assignee });
    const res = await w.step(rpm, id, 'resolve', { resolution: 'সমাধান' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return id;
  };

  it('keeps the person it was given to, who is told, and clears the solution but not the history', async () => {
    const paid = await w.worker('paid');
    const id = await solved(paid.userId, w.procurement);
    const s = await w.as(paid.userId);
    expect((await w.read(s, id)).body.data.mayReopen).toBe(true);
    const res = await w.step(s, id, 'reopen', { reason: 'এখনও আসেনি' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'in_progress',
      assignedTo: { id: w.procurement },
      resolution: null,
      mayReopen: false,
    });
    expect(await w.told(w.procurement, 'issue_reopened', id)).toHaveLength(1);
    expect(await w.told(users.rpmDhaka, 'issue_reopened', id)).toHaveLength(1);
    const history = res.body.data.history as {
      action: string;
      text: string | null;
      by: object;
      assignee: object | null;
    }[];
    expect(history.map((e) => [e.action, e.text])).toEqual([
      ['raised', null],
      ['assigned', null],
      ['resolved', 'সমাধান'],
      ['reopened', 'এখনও আসেনি'],
    ]);
    expect(history[1]!.assignee).toMatchObject({ id: w.procurement });
    expect(history[3]!.by).toMatchObject({ id: paid.userId });
  });

  it('is new again when nobody held it, opened by the office', async () => {
    const paid = await w.worker('paid');
    const id = await solved(paid.userId);
    const executive = await w.as(users.executive);
    const res = await w.step(executive, id, 'reopen', { reason: 'আবার' });
    expect(res.body.data).toMatchObject({ status: 'new', assignedTo: null });
    expect(await w.told(paid.userId, 'issue_reopened', id)).toHaveLength(1);
  });

  it('asks a reason (422) and refuses anyone else (403) and an issue that is not solved (409)', async () => {
    const paid = await w.worker('paid');
    const other = await w.worker('general');
    const id = await solved(paid.userId);
    const raiser = await w.as(paid.userId);
    expect((await w.step(raiser, id, 'reopen', { reason: ' ' })).status).toBe(422);
    for (const userId of [other.userId, w.procurement, w.officialDaee]) {
      const s = await w.as(userId);
      expect((await w.read(s, id)).body.data.mayReopen).toBe(false);
      expect((await w.step(s, id, 'reopen', { reason: 'না' })).status).toBe(403);
    }
    const open = await w.raised(paid.userId);
    expect((await w.step(raiser, open, 'reopen', { reason: 'না' })).status).toBe(409);
  });
});

describe('who reads an issue', () => {
  it('shows it to everyone on the project and hides it from an outsider and another region', async () => {
    const own = await w.house();
    const id = await w.raised(users.rpmDhaka, { applicationId: own.id });
    const loose = await w.raised(users.rpmDhaka);
    for (const userId of [
      (await w.worker('paid')).userId,
      (await w.worker('general', w.world.rangpur)).userId,
      (await w.worker('local_daee')).userId,
      w.procurement,
      w.officialDaee,
      users.pm,
      users.executive,
      users.head,
    ]) {
      const s = await w.as(userId);
      const one = await w.read(s, id);
      expect(one.status, JSON.stringify(one.body)).toBe(200);
      const all = await w.list(s, '?limit=100');
      expect(idsOf(all.body)).toEqual(expect.arrayContaining([id, loose]));
    }
    const rangpur = await w.as(users.rpmRangpur);
    expect((await w.read(rangpur, id)).status).toBe(404);
    expect((await w.read(rangpur, loose)).status).toBe(200);
    expect(idsOf((await w.list(rangpur, '?limit=100')).body)).not.toContain(id);
    for (const [name, body] of [
      ['assign', { assigneeUserId: w.procurement }],
      ['resolve', { resolution: 'না' }],
      ['reopen', { reason: 'না' }],
    ] as const)
      expect((await w.step(rangpur, id, name, body)).status).toBe(404);

    const outsider = await w.as(users.outsider);
    expect((await w.read(outsider, id)).status).toBe(404);
    expect((await w.list(outsider)).status).toBe(404);
    const ended = await w.worker('paid');
    await w.endWork(ended.volunteerId);
    expect((await w.read(await w.as(ended.userId), id)).status).toBe(403);
  });

  it('names the beneficiary only to those who may open the application', async () => {
    const own = await w.house();
    const id = await w.raised(users.rpmDhaka, { applicationId: own.id });
    const rpm = await w.as(users.rpmDhaka);
    await w.step(rpm, id, 'assign', { assigneeUserId: w.procurement });
    for (const userId of [users.rpmDhaka, w.procurement])
      expect((await w.read(await w.as(userId), id)).body.data.application).toEqual({
        id: own.id,
        appNo: own.appNo,
        beneficiaryName: BENEFICIARY,
      });
    const general = await w.worker('general');
    const daee = await w.worker('local_daee');
    for (const userId of [general.userId, daee.userId]) {
      const s = await w.as(userId);
      for (const res of [await w.read(s, id), await w.list(s, '?limit=100')]) {
        const text = JSON.stringify(res.body);
        expect(text).not.toContain(BENEFICIARY);
        expect(text).not.toContain(own.nid);
        expect(text).not.toContain(own.id);
      }
      expect((await w.read(s, id)).body.data.application).toEqual({
        id: null,
        appNo: own.appNo,
        beneficiaryName: null,
      });
    }
    const { rows } = await w.h.db.query<{ params: object }>(
      `SELECT params FROM notifications WHERE params->>'issueId' = $1`,
      [id],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(JSON.stringify(row.params)).not.toContain(BENEFICIARY);
      expect(JSON.stringify(row.params)).not.toContain(own.id);
      expect(row.params).toMatchObject({ projectId: w.project });
    }
  });

  it('filters the list and counts each state', async () => {
    const own = await w.house();
    const s = await w.as(w.procurement);
    const mine = await w.raised(w.procurement, { typeCode: 'weather', applicationId: own.id });
    const given = await w.raised(users.rpmDhaka, { typeCode: 'land_problem' });
    const rpm = await w.as(users.rpmDhaka);
    await w.step(rpm, given, 'assign', { assigneeUserId: w.procurement });
    const found = async (query: string) => idsOf((await w.list(s, `?limit=100&${query}`)).body);
    expect(await found('status=new')).toContain(mine);
    expect(await found('status=new')).not.toContain(given);
    expect(await found('status=open')).toEqual(expect.arrayContaining([mine, given]));
    expect(await found('typeCode=weather')).toEqual([mine]);
    expect(await found('person=assigned_to_me')).toContain(given);
    expect(await found('person=assigned_to_me')).not.toContain(mine);
    expect(await found('person=raised_by_me')).toContain(mine);
    expect(await found(`applicationId=${own.id}`)).toEqual([mine]);
    const all = await w.list(s, '?limit=100');
    const { counts, types, mayRaise } = (await w.summary(s)).body.data;
    expect(counts.new + counts.in_progress + counts.resolved).toBe(all.body.meta.total);
    expect(types).toHaveLength(6);
    expect(mayRaise).toBe(true);
    expect((await w.summary(await w.as(users.pm))).body.data.mayRaise).toBe(false);
  });
});

describe('who hears of an issue', () => {
  it('tells the office of the area and the Procurement Team of a new one, and the followers of its solution', async () => {
    const paid = await w.worker('paid');
    const other = await w.worker('general');
    const own = await w.house();
    await w.hold(paid.userId, own.id, 'paid_volunteer');
    const id = await w.raised(paid.userId, { applicationId: own.id });
    for (const userId of [users.rpmDhaka, users.executive, w.procurement])
      expect(await w.told(userId, 'issue_raised', id)).toHaveLength(1);
    for (const userId of [users.rpmRangpur, users.head, paid.userId, other.userId])
      expect(await w.told(userId, 'issue_raised', id)).toHaveLength(0);

    const executive = await w.as(users.executive);
    await w.step(executive, id, 'assign', { assigneeUserId: w.procurement });
    await w.step(await w.as(w.procurement), id, 'resolve', { resolution: 'পাঠানো হয়েছে' });
    for (const userId of [paid.userId, users.executive])
      expect(await w.told(userId, 'issue_resolved', id)).toHaveLength(1);
    for (const userId of [w.procurement, other.userId])
      expect(await w.told(userId, 'issue_resolved', id)).toHaveLength(0);

    const loose = await w.raised(paid.userId);
    for (const userId of [users.rpmDhaka, users.rpmRangpur, users.executive])
      expect(await w.told(userId, 'issue_raised', loose)).toHaveLength(1);
  });
});

describe('the issue log on the home and on the project', () => {
  type Item = { kind: string; count: number; href: string };
  const waiting = async (userId: string) => {
    const res = await w
      .api()
      .get('/api/v1/me/attention')
      .set(bearer(await w.as(userId)));
    expect(res.status).toBe(200);
    const items = res.body.data as Item[];
    return {
      fresh: items.find((i) => i.kind === 'issues_new'),
      mine: items.find((i) => i.kind === 'issues_assigned'),
    };
  };

  it('counts the new issues for the office that gives them, and those given to a person', async () => {
    const own = await w.house();
    const before = await waiting(users.rpmDhaka);
    const rangpur = await waiting(users.rpmRangpur);
    const mine = (await waiting(w.procurement)).mine?.count ?? 0;
    const id = await w.raised(w.procurement, { applicationId: own.id });
    const now = await waiting(users.rpmDhaka);
    expect(now.fresh!.count).toBe((before.fresh?.count ?? 0) + 1);
    expect(now.fresh!.href).toMatch(
      new RegExp(`^/admin/projects/${w.project}/issues\\?issue=[0-9a-f-]{36}$`),
    );
    // a house of another region is not theirs to give
    expect((await waiting(users.rpmRangpur)).fresh?.count).toBe(rangpur.fresh?.count);
    // the Procurement Team gives no issue to anyone
    expect((await waiting(w.procurement)).fresh).toBeUndefined();

    const rpm = await w.as(users.rpmDhaka);
    await w.step(rpm, id, 'assign', { assigneeUserId: w.procurement });
    expect((await waiting(users.rpmDhaka)).fresh?.count).toBe(before.fresh?.count);
    expect((await waiting(w.procurement)).mine!.count).toBe(mine + 1);
    await w.step(rpm, id, 'resolve', { resolution: 'শেষ' });
    expect((await waiting(w.procurement)).mine?.count ?? 0).toBe(mine);
  });

  it('tells an official whether the project keeps an issue log', async () => {
    const s = await w.as(w.procurement);
    const read = async () =>
      (await w.api().get(`/api/v1/projects/${w.project}`).set(bearer(s))).body.data.issueLog;
    expect(await read()).toBe(true);
    await w.issueLog({ enabled: false });
    try {
      expect(await read()).toBe(false);
    } finally {
      await w.issueLog({ enabled: true });
    }
  });
});

describe('the photos of an issue', () => {
  const open = (s: Session, fileId: string) =>
    w.api().get(`/api/v1/files/${fileId}`).set(bearer(s));

  it('takes them from the raiser, and shows them to everyone who reads the issue', async () => {
    const stranger = await w.as(users.outsider);
    for (const type of ['paid', 'local_daee', 'general'] as const) {
      const who = await w.worker(type);
      const other = await w.as((await w.worker('general')).userId);
      const id = await w.raised(who.userId);
      const sent = await w.uploadPhoto(await w.as(who.userId), id);
      expect(sent.status, JSON.stringify(sent.body)).toBe(201);
      const fileId = sent.body.data.id as string;
      expect((await w.uploadPhoto(other, id)).status).toBe(403);
      expect((await w.read(other, id)).body.data.photos).toEqual([
        { fileId, by: expect.objectContaining({ id: who.userId }), at: expect.any(String) },
      ]);
      const opened = await open(other, fileId);
      expect(opened.status, JSON.stringify(opened.body)).toBe(200);
      expect((await open(stranger, fileId)).status).toBe(404);
    }
  });

  it('takes them from whoever solved it, and from no other official', async () => {
    const own = await w.house();
    const id = await w.raised(w.procurement, { applicationId: own.id });
    const s = await w.as(w.procurement);
    expect((await w.uploadPhoto(s, id, 'evidence')).status).toBe(422);
    expect((await w.uploadPhoto(s, id)).status).toBe(201);
    const executive = await w.as(users.executive);
    expect((await w.uploadPhoto(executive, id)).status).toBe(403);
    await w.step(executive, id, 'resolve', { resolution: 'হয়েছে' });
    expect((await w.uploadPhoto(executive, id)).status).toBe(201);
    expect((await w.uploadPhoto(await w.as(users.rpmRangpur), id)).status).toBe(404);
  });
});
