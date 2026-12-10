import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OPS_ALERT_REPEAT_MS, OpsCheck } from '../../src/jobs/ops-check.js';
import { syncNotificationTemplates } from '../../src/notifications/template-sync.js';
import { account, type AuthHarness, authHarness } from './support/auth-app.js';

// The worker's operations check (docs/ops/RUNBOOK.md, "Daily and weekly operations"): a problem reaches the Monitoring
// Team in the app and the IT team by email once in six hours; a healthy check writes nothing.
const IT_TEAM = 'it-team@example.org';

let h: AuthHarness;
let monitoring: string;
let api: Server;
let apiUrl: string;
let answer: { status: number; body: string };
let folder: string;

beforeAll(async () => {
  h = await authHarness();
  await syncNotificationTemplates(h.container.env.DATABASE_URL);
  monitoring = (await account(h.db, { role: 'monitoring_team' })).id;
  api = createServer((_req, res) => {
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(answer.body);
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  folder = await mkdtemp(join(tmpdir(), 'ops-check-'));
});
afterAll(async () => {
  await new Promise((resolve) => api.close(resolve));
  await rm(folder, { recursive: true, force: true });
  await h.close();
});

beforeEach(async () => {
  answer = { status: 200, body: '{"status":"pass"}' };
  const fresh = `${h.clock.now().toISOString()}\ndump=x.dump.age\n`;
  await writeFile(join(folder, 'backup-last-success'), fresh);
  await writeFile(join(folder, 'drill-last-success'), fresh);
});

const check = () =>
  new OpsCheck(
    h.container.prisma,
    h.container.notifications,
    h.container.jobs,
    h.clock,
    pino({ level: 'silent' }),
    {
      apiUrl,
      storageRoot: folder,
      backupStatusDir: folder,
      alertEmail: IT_TEAM,
      minFreePercent: 1,
      queueBacklog: 10_000,
    },
  );

const told = async () => {
  const inApp = await h.db.query<{ user_id: string; params: { problem: { en: string } } }>(
    `SELECT user_id, params FROM notifications WHERE template_key = 'ops_check' ORDER BY created_at`,
  );
  const email = await h.db.query<{ id: string; address: string; recipient_user_id: string | null }>(
    `SELECT id, address, recipient_user_id FROM outbound_messages WHERE template_key = 'ops_check' ORDER BY created_at`,
  );
  return { inApp: inApp.rows, email: email.rows };
};

describe('the operations check', () => {
  it('writes nothing when every check is fine', async () => {
    expect(await check().run()).toEqual({ problems: [], told: [] });
    expect(await told()).toEqual({ inApp: [], email: [] });
  });

  it('tells a stopped API once to the Monitoring Team and once by email to the IT team', async () => {
    answer = { status: 503, body: '{"status":"fail"}' };
    expect(await check().run()).toEqual({ problems: ['api_down'], told: ['api_down'] });
    const first = await told();
    expect(first.inApp).toHaveLength(1);
    expect(first.inApp[0]!.user_id).toBe(monitoring);
    expect(first.inApp[0]!.params.problem.en).toBe(`The API does not answer (${apiUrl}).`);
    expect(first.email).toEqual([
      { id: expect.any(String), address: IT_TEAM, recipient_user_id: null },
    ]);
    // the email's delivery waits in the notify queue
    const { rows } = await h.db.query(
      `SELECT 1 FROM pgboss.job WHERE name = 'notify' AND data->>'messageId' = $1`,
      [first.email[0]!.id],
    );
    expect(rows).toHaveLength(1);

    // a second check in the same six hours tells nothing more
    expect(await check().run()).toEqual({ problems: ['api_down'], told: [] });
    expect(await told()).toEqual(first);

    // after six hours, a problem that lasts is told again
    h.clock.advance(OPS_ALERT_REPEAT_MS + 60_000);
    await writeFile(join(folder, 'backup-last-success'), `${h.clock.now().toISOString()}\n`);
    await writeFile(join(folder, 'drill-last-success'), `${h.clock.now().toISOString()}\n`);
    expect(await check().run()).toEqual({ problems: ['api_down'], told: ['api_down'] });
    const again = await told();
    expect(again.email).toHaveLength(2);
    expect(again.inApp).toHaveLength(2);
  });

  it('tells a missing backup marker as its own problem', async () => {
    await rm(join(folder, 'backup-last-success'));
    expect(await check().run()).toEqual({ problems: ['backup_missing'], told: ['backup_missing'] });
  });
});
