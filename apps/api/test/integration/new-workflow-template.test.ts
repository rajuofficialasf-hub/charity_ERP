import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { mergeWorkflowTemplates } from '@css/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedFormTemplates } from '../../seed/sets/base/forms.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { loadAccessRegistry } from '../../src/access/registry.js';
import { assertWorkflowNamesKnown } from '../../src/workflow/registry.js';
import {
  deriveTransitions,
  workflowDefinitionId,
  workflowTransitionId,
} from '../../src/workflow/template-sync.js';
import { readWorkflowTemplates } from '../../src/workflow/templates.js';
import { jpeg } from '../support/images.js';
import { accessWorld } from './support/access-fixtures.js';
import { IDENTITY_ANSWERS } from './support/applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import { fakeMobile, fakeNid } from './support/fixtures.js';
import { publishedForm } from './support/forms.js';
import { draftProject } from './support/projects.js';

// A seventh kind of project from a template file alone: a meat distribution template that only
// this test loads goes from the list of workflows through activation, an approved application,
// the packages sent and received, and the row given out with its photo, to its cost on the
// budget and the dashboard, with no code written for it.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'post' | 'patch' | 'put', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

const FIXTURES = join(import.meta.dirname, '../fixtures/workflow-templates');
const KEY = 'meat_distribution';

/** The template merged with what it extends and stored, as the template sync stores a shipped one. */
async function loadTemplate() {
  const definition = mergeWorkflowTemplates(KEY, [
    ...readWorkflowTemplates(),
    ...readWorkflowTemplates(FIXTURES),
  ]);
  assertWorkflowNamesKnown([definition], loadAccessRegistry().isKnownPermission);
  const id = workflowDefinitionId(definition.template, definition.version);
  await h.db.query(
    `INSERT INTO workflow_definitions (id, key, version, title_bn, title_en, definition, schema_version)
     VALUES ($1, $2, $3, $4, $5, $6, 1)`,
    [
      id,
      definition.template,
      definition.version,
      definition.title_bn,
      definition.title_en,
      JSON.stringify(definition),
    ],
  );
  for (const [index, r] of deriveTransitions(definition).entries())
    await h.db.query(
      `INSERT INTO workflow_transitions
         (id, workflow_definition_id, scope, from_state, to_state, permission_name, guards, effects)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        workflowTransitionId(definition, index, r),
        id,
        r.scope,
        r.from,
        r.to,
        r.permission,
        r.guards,
        r.effects,
      ],
    );
}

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
  await loadTemplate();
});
afterAll(async () => h.close());

/** A draft of the template made through the API, with every item activation asks for. */
async function completeDraft(pm: Session) {
  const created = await draftProject(h, pm, {
    programId: world.a1.program,
    code: 'MEAT',
    year: 2026,
    name: { bn: 'মাংস বিতরণ', en: 'Meat distribution' },
    source: { kind: 'workflow', workflowKey: KEY },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.data.id as string;
  const basics = await at(pm, 'patch', `/projects/${id}`)
    .set('If-Match', String(created.headers.etag))
    .send({
      applyFrom: '2026-01-01',
      applyTo: '2099-12-31',
      perVolunteerLimit: 50,
      costPerBeneficiary: '900.00',
      targetBeneficiaries: 10,
    });
  expect(basics.status, JSON.stringify(basics.body)).toBe(200);
  const funds = await at(pm, 'patch', `/projects/${id}/fund-sources`).send({
    fundSources: [{ source: 'general', amount: '9000.00' }],
  });
  expect(funds.status).toBe(200);
  const area = await at(pm, 'post', `/projects/${id}/areas`).send({
    locationId: world.dhaka.division,
    rpmUserId: world.users.rpmDhaka,
  });
  expect(area.status).toBe(201);
  const components = await at(pm, 'get', `/projects/${id}/components`);
  const distribution = components.body.data.find(
    (c: { componentKey: string }) => c.componentKey === 'distribution',
  );
  const rule = await at(pm, 'patch', `/projects/${id}/components/distribution`)
    .set('If-Match', distribution.etag)
    .send({ settings: { ...distribution.settings, rule: 'individual' } });
  expect(rule.status).toBe(200);
  const text = (bn: string) => ({ bn, en: `${bn} (en)` });
  const rules = await at(pm, 'put', `/projects/${id}/rules`).send({
    volunteer_duties: text('দায়িত্ব'),
    implementation_process: text('প্রক্রিয়া'),
    misconduct: text('অনিয়ম'),
  });
  expect(rules.status).toBe(200);
  const { versionId } = await publishedForm(h, await as(world.users.monitoring), id);
  return { id, versionId };
}

/** A workflow action with the version the caller last read, as the screen sends it. */
async function moved(s: Session, id: string, action: string) {
  const read = await at(s, 'get', `/applications/${id}`);
  const res = await at(s, 'post', `/applications/${id}/actions/${action}`)
    .set('If-Match', (read.headers.etag as string | undefined) ?? '"none"')
    .send({});
  expect(res.status, `${action}: ${JSON.stringify(res.body)}`).toBe(200);
  return res;
}

/** Uploads the photo of a distributed row from the camera and finalizes it. */
async function photographed(s: Session, activityId: string) {
  const bytes = jpeg({ metadata: false });
  const minutesFromNow = (minutes: number) =>
    new Date(h.clock.now().getTime() + minutes * 60_000).toISOString();
  const started = await at(s, 'post', '/upload-sessions').send({
    clientUuid: randomUUID(),
    kind: 'distribution_proof',
    entityType: 'activity',
    entityId: activityId,
    slot: 'distribution_proof',
    mime: 'image/jpeg',
    sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    capturedAt: minutesFromNow(-2),
    recordCreatedAt: minutesFromNow(-1),
    gps: { lat: 23.81, lng: 90.41, accuracyM: 8 },
    source: 'camera',
  });
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  const sessionId = started.body.data.id as string;
  const part = await at(s, 'put', `/upload-sessions/${sessionId}/parts/1`)
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(part.status).toBe(200);
  const done = await at(s, 'post', `/upload-sessions/${sessionId}/finalize`);
  expect(done.status, JSON.stringify(done.body)).toBe(201);
}

describe('a seventh kind of project from a template file alone', () => {
  it('goes from the list of workflows to a distributed application with its cost, with no code of its own', async () => {
    const pm = await as(world.users.pm);
    const rpm = await as(world.users.rpmDhaka);
    const volunteer = await as(world.users.general);

    // the PM finds it among the workflows, with the components it starts with
    const listed = await at(pm, 'get', '/workflows');
    expect(listed.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: KEY,
          title: { bn: 'মাংস বিতরণ', en: 'Meat distribution' },
          components: [
            'application_form',
            'volunteer_assignment',
            'dispatch_receive',
            'distribution',
          ],
          limitRequired: true,
        }),
      ]),
    );

    // a session made from it passes the setup check and activates with its own snapshot
    const { id, versionId } = await completeDraft(pm);
    const etag = String((await at(pm, 'get', `/projects/${id}`)).headers.etag);
    const activated = await at(pm, 'post', `/projects/${id}/activate`).set('If-Match', etag);
    expect(activated.status, JSON.stringify(activated.body)).toBe(200);
    const snapshot = await h.db.query<{ template: string }>(
      `SELECT workflow_snapshot->>'template' AS template FROM projects WHERE id = $1`,
      [id],
    );
    expect(snapshot.rows[0]!.template).toBe(KEY);

    // the volunteer's application is approved through the common cycle
    const volunteerId = (
      await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
        world.users.general,
      ])
    ).rows[0]!.id;
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
      [randomUUID(), id, volunteerId, world.dhaka.division, world.users.rpmDhaka],
    );
    const made = await at(volunteer, 'post', `/projects/${id}/applications`).send({
      clientUuid: randomUUID(),
      projectId: id,
      formVersionId: versionId,
      answers: Object.entries(IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka)).map(
        ([fieldKey, value]) => ({ fieldKey, value }),
      ),
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const applicationId = made.body.data.id as string;
    await moved(volunteer, applicationId, 'submit');
    await moved(rpm, applicationId, 'review');
    await moved(rpm, applicationId, 'send_for_approval');
    const approved = await moved(rpm, applicationId, 'approve');
    expect(approved.body.data.status).toBe('implementation');

    // the RPM sends the packages and the volunteer receives them
    const sent = await at(rpm, 'post', `/projects/${id}/dispatches`)
      .set('Idempotency-Key', randomUUID())
      .send({
        volunteerId,
        quantity: 5,
        dispatchedOn: '2026-12-20',
        courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' },
      });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const received = await at(volunteer, 'post', `/dispatches/${sent.body.data.id}/receive`)
      .set('Idempotency-Key', randomUUID())
      .send({ receivedQuantity: 5, receivedOn: '2026-12-21', plannedOn: '2026-12-22' });
    expect(received.status, JSON.stringify(received.body)).toBe(200);

    // the row is given out, and its photo completes the application
    const row = await at(volunteer, 'put', `/applications/${applicationId}/distribution`).send({
      clientUuid: randomUUID(),
      on: '2026-12-22',
      outcome: 'distributed',
      photoCount: 1,
    });
    expect(row.status, JSON.stringify(row.body)).toBe(200);
    await photographed(volunteer, row.body.data.id as string);
    const status = await h.db.query<{ status: string }>(
      'SELECT status FROM applications WHERE id = $1',
      [applicationId],
    );
    expect(status.rows[0]!.status).toBe('completed');

    // its cost is the money spent, which is what the account reads as used
    const spent = await h.db.query<{ amount: string }>(
      `SELECT amount FROM budget_ledger WHERE application_id = $1 AND bucket = 'spent'`,
      [applicationId],
    );
    expect(spent.rows.map((r) => r.amount)).toEqual(['900.00']);
    const accountTab = await at(pm, 'get', `/projects/${id}/account`);
    expect(accountTab.body.data).toMatchObject({ usedBucket: 'spent', used: '900.00' });

    // and the dashboard counts it among the distributed
    const dashboard = await at(pm, 'get', `/projects/${id}/dashboard`);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.distribution).toMatchObject({ distributed: 1 });
  });
});
