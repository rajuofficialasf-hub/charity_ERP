import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { syncReferenceLists } from '../../src/services/reference-lists-sync.js';
import { jpeg } from '../support/images.js';
import { accessWorld } from './support/access-fixtures.js';
import { applicationProject, IDENTITY_ANSWERS } from './support/applications.js';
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
import { draftProject } from './support/projects.js';

// The beneficiaries of a Qurbani session get their meat through the distribution work as it
// stands: the same application and approval, the packages sent and received, the day's row with
// its photo, the cost on the budget, and the volunteer's expenses through a claim that is paid.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'post' | 'put', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

const DAY = '2026-11-20';
let project: string;
let versionId: string;
let generalVolunteer: string;

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  await syncReferenceLists(h.container.prisma);
  await seedWorkflows(new SeedContext(h.container.prisma));
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'QRB',
    year: 2026,
    name: { bn: 'কুরবানি', en: 'Qurbani' },
    source: { kind: 'workflow', workflowKey: 'qurbani' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'qurbani',
  }));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  await h.db.query('UPDATE volunteers SET courier_address = $1 WHERE id = $2', [
    JSON.stringify({ name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' }),
    generalVolunteer,
  ]);
  await h.db.query('UPDATE projects SET cost_per_beneficiary = 900 WHERE id = $1', [project]);
  // a photo per family, as a door to door distribution takes it
  await h.db.query(
    `UPDATE project_components SET settings = settings || '{"rule": "individual"}'::jsonb
      WHERE project_id = $1 AND component_key = 'distribution'`,
    [project],
  );
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), project, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
     VALUES ($1, $2, $3, 'project_executive', $4, '{}', $5)`,
    [randomUUID(), project, world.users.executive, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

/** A workflow action with the version the caller last read, as the screen sends it. */
async function moved(s: Session, id: string, action: string) {
  const read = await at(s, 'get', `/applications/${id}`);
  const res = await at(s, 'post', `/applications/${id}/actions/${action}`)
    .set('If-Match', (read.headers.etag as string | undefined) ?? '"none"')
    .send({});
  expect(res.status, `${action}: ${JSON.stringify(res.body)}`).toBe(200);
  return res.body.data as { status: string };
}

/** A small JPEG of the run's own, uploaded from the camera onto the day's row. */
async function photoOn(s: Session, activityId: string) {
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, 7)]);
  const now = h.clock.now().getTime();
  const created = await api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      kind: 'distribution_proof',
      entityType: 'activity',
      entityId: activityId,
      slot: 'distribution_proof',
      mime: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      capturedAt: new Date(now - 120_000).toISOString(),
      recordCreatedAt: new Date(now - 60_000).toISOString(),
      gps: { lat: 23.81, lng: 90.41, accuracyM: 8 },
      source: 'camera',
    });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.data.id as string;
  const part = await api()
    .put(`/api/v1/upload-sessions/${id}/parts/1`)
    .set(bearer(s))
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(part.status).toBe(200);
  const done = await api().post(`/api/v1/upload-sessions/${id}/finalize`).set(bearer(s));
  expect(done.status, JSON.stringify(done.body)).toBe(201);
}

/** A voucher photo kept on the claim, as the phone's upload leaves it. */
async function voucher(claimId: string): Promise<string> {
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO files (id, bucket, storage_driver, object_key, kind, mime, size_bytes, sha256, project_id, uploaded_by, source, virus_scan)
     VALUES ($1, 'vouchers', 'nas', $2, 'voucher', 'image/jpeg', 10, $3, $4, $5, 'camera', 'skipped')`,
    [
      id,
      `vouchers/${id}.jpg`,
      createHash('sha256').update(id).digest('hex'),
      project,
      world.users.general,
    ],
  );
  await h.db.query(
    `INSERT INTO file_links (id, file_id, entity_type, entity_id, slot) VALUES ($1, $2, 'expense_claim', $3, 'voucher')`,
    [randomUUID(), id, claimId],
  );
  return id;
}

describe('the beneficiary side of a Qurbani session', () => {
  it('takes an application from its submission to the meat given, with its cost on the budget', async () => {
    const volunteer = await as(world.users.general);
    const executive = await as(world.users.executive);
    const rpm = await as(world.users.rpmDhaka);

    const made = await at(volunteer, 'post', `/projects/${project}/applications`).send({
      clientUuid: randomUUID(),
      projectId: project,
      formVersionId: versionId,
      answers: Object.entries(IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka)).map(
        ([fieldKey, value]) => ({ fieldKey, value }),
      ),
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.data.id as string;
    await moved(volunteer, id, 'submit');
    await moved(executive, id, 'review');
    await moved(executive, id, 'send_for_approval');
    expect((await moved(rpm, id, 'approve')).status).toBe('implementation');

    // the office sends the meat packets and the volunteer takes them in
    const sent = await at(rpm, 'post', `/projects/${project}/dispatches`)
      .set('Idempotency-Key', randomUUID())
      .send({ volunteerId: generalVolunteer, quantity: 10, dispatchedOn: '2026-11-10' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const received = await at(volunteer, 'post', `/dispatches/${sent.body.data.id}/receive`)
      .set('Idempotency-Key', randomUUID())
      .send({ receivedQuantity: 10, receivedOn: '2026-11-11', plannedOn: DAY });
    expect(received.status, JSON.stringify(received.body)).toBe(200);

    // the phone carries the session for today's distribution, offline too
    const snapshot = await at(volunteer, 'get', '/sync/snapshot');
    expect(snapshot.status, JSON.stringify(snapshot.body)).toBe(200);
    const onPhone = (
      snapshot.body.data.distribution as {
        projectId: string;
        photoRule: string;
        waiting: { applicationId: string }[];
      }[]
    ).find((d) => d.projectId === project);
    expect(onPhone?.photoRule).toBe('individual');
    expect(onPhone?.waiting.map((w) => w.applicationId)).toContain(id);

    // the day's row waits for its photo, then the application completes with its cost
    const row = await at(volunteer, 'put', `/applications/${id}/distribution`).send({
      clientUuid: randomUUID(),
      on: DAY,
      outcome: 'distributed',
      photoCount: 1,
    });
    expect(row.status, JSON.stringify(row.body)).toBe(200);
    await photoOn(volunteer, row.body.data.id as string);
    const after = await h.db.query<{ status: string }>(
      'SELECT status FROM applications WHERE id = $1',
      [id],
    );
    expect(after.rows[0]!.status).toBe('completed');
    const spent = await h.db.query<{ amount: string }>(
      `SELECT amount FROM budget_ledger WHERE application_id = $1 AND bucket = 'spent'`,
      [id],
    );
    expect(spent.rows.map((r) => r.amount)).toEqual(['900.00']);

    // the stock account counts the packet given out
    const stock = await at(rpm, 'get', `/projects/${project}/stock`);
    expect(stock.status, JSON.stringify(stock.body)).toBe(200);
    const held = stock.body.data.volunteers.find(
      (v: { volunteerId: string }) => v.volunteerId === generalVolunteer,
    );
    expect(held).toMatchObject({ sent: 10, received: 10, distributed: 1 });
  });

  it("pays the volunteer's expenses through a claim, with no voucher step of its own", async () => {
    const volunteer = await as(world.users.general);
    const rpm = await as(world.users.rpmDhaka);
    const executive = await as(world.users.executive);
    const draft = await at(volunteer, 'post', `/projects/${project}/expense-claims`).send({});
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    const claimId = draft.body.data.id as string;
    const filled = await at(volunteer, 'put', `/expense-claims/${claimId}`)
      .set('If-Match', draft.headers.etag!)
      .send({
        items: [
          { categoryCode: 'vehicle_hire', amount: '300.00', voucherFileId: await voucher(claimId) },
        ],
      });
    expect(filled.status, JSON.stringify(filled.body)).toBe(200);
    const submitted = await at(volunteer, 'post', `/expense-claims/${claimId}/submit`).send({});
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    const verified = await at(rpm, 'post', `/expense-claims/${claimId}/decision`)
      .set('If-Match', submitted.headers.etag!)
      .send({
        decision: 'verify',
        items: [{ itemId: submitted.body.data.items[0].id, verifiedAmount: '300.00' }],
      });
    expect(verified.status, JSON.stringify(verified.body)).toBe(200);
    const paid = await at(executive, 'post', `/expense-claims/${claimId}/payment`)
      .set('Idempotency-Key', randomUUID())
      .send({
        paidOn: '2026-12-05',
        amount: '300.00',
        methodCode: 'bkash',
        transactionId: 'QRB001',
      });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const claim = await at(executive, 'get', `/expense-claims/${claimId}`);
    expect(claim.body.data.status).toBe('paid');
  });
});
