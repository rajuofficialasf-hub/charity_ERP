import { readFile, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { uuidv7 } from '@css/shared';
import type { Logger } from 'pino';
import type { Clock } from '../core/clock.js';
import type { PrismaService } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { bilingualText } from '../notifications/account-events.js';
import { EMAIL_PRIORITY } from '../notifications/catalogue.js';
import { MONITORING } from '../notifications/recipients.js';
import type { DeliveryJob, NotificationService } from '../notifications/service.js';
import type { JobRunner } from './job-runner.js';
import { QUEUE_NAMES } from './queues.js';

/** Every 15 minutes, on the maintenance queue. */
export const OPS_CHECK_CRON = '*/15 * * * *';

/** The notification of a problem: in-app to the Monitoring Team, by email to the IT team. */
export const OPS_CHECK_KEY = 'ops_check';

/** The same problem is told once in this window; its end sends nothing. */
export const OPS_ALERT_REPEAT_MS = 6 * 60 * 60_000;
/** The nightly backup runs at 02:30; a marker older than a day and two hours means one was missed. */
export const BACKUP_MAX_AGE_MS = 26 * 60 * 60_000;
/** The restore drill is monthly; five weeks leaves room for a late one. */
export const DRILL_MAX_AGE_MS = 35 * 24 * 60 * 60_000;
/** The readiness answer is awaited this long. */
const READY_TIMEOUT_MS = 10_000;

export type OpsProblemKind =
  | 'api_down'
  | 'storage_low'
  | 'backup_disk_low'
  | 'queue_backlog'
  | 'backup_old'
  | 'backup_missing'
  | 'drill_old'
  | 'drill_missing';

export interface OpsProblem {
  kind: OpsProblemKind;
  /** The figure the text names: free percent, jobs waiting, hours or days. */
  value: number | string;
}

export interface OpsCheckSettings {
  /** The API's own address from the worker, e.g. http://api:4000. */
  apiUrl: string;
  storageRoot?: string;
  backupStatusDir?: string;
  /** The IT team's address; without it the problem is told in the app only. */
  alertEmail?: string;
  minFreePercent: number;
  queueBacklog: number;
}

/** What the checks read from outside; the tests give their own. */
export interface OpsProbes {
  ready(url: string): Promise<boolean>;
  freePercent(path: string): Promise<number>;
  readFirstLine(path: string): Promise<string>;
  /** Jobs ready to run now, per queue. */
  waiting(): Promise<Record<string, number>>;
}

/** A disk below the limit is a problem; at the limit it is not. */
export function diskProblem(
  kind: 'storage_low' | 'backup_disk_low',
  freePercent: number,
  min: number,
): OpsProblem | null {
  return freePercent < min ? { kind, value: Math.floor(freePercent) } : null;
}

/** The queues with more ready jobs than the limit, named with their counts. */
export function queueProblem(waiting: Record<string, number>, limit: number): OpsProblem | null {
  const over = Object.entries(waiting)
    .filter(([, count]) => count > limit)
    .map(([queue, count]) => `${queue} ${count}`);
  return over.length ? { kind: 'queue_backlog', value: over.join(', ') } : null;
}

/**
 * A marker's first line is the time its run succeeded: one older than the limit is a problem
 * named in hours (the backup) or days (the drill); a missing or unreadable marker, or one without
 * a time, is a problem of its own.
 */
export function markerProblem(
  marker: 'backup' | 'drill',
  firstLine: string | null,
  now: Date,
  maxAgeMs: number,
): OpsProblem | null {
  const at = firstLine ? Date.parse(firstLine.trim()) : Number.NaN;
  if (Number.isNaN(at)) return { kind: `${marker}_missing`, value: '' };
  const age = now.getTime() - at;
  const unit = marker === 'backup' ? 3_600_000 : 86_400_000;
  return age > maxAgeMs ? { kind: `${marker}_old`, value: Math.floor(age / unit) } : null;
}

export const nodeProbes = (jobs: JobRunner): OpsProbes => ({
  async ready(url) {
    try {
      const res = await fetch(`${url}/api/v1/readyz`, {
        signal: AbortSignal.timeout(READY_TIMEOUT_MS),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { status?: string };
      return body.status === 'pass';
    } catch {
      return false;
    }
  },
  async freePercent(path) {
    const s = await statfs(path);
    return s.blocks ? (s.bavail / s.blocks) * 100 : 0;
  },
  async readFirstLine(path) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the configured status folder plus a fixed marker name
    return (await readFile(path, 'utf8')).split('\n', 1)[0] ?? '';
  },
  async waiting() {
    const boss = await jobs.instance();
    const queues = await boss.getQueues([...QUEUE_NAMES]);
    return Object.fromEntries(queues.map((q) => [q.name, q.readyCount]));
  },
});

/**
 * The operations check (docs/ops/RUNBOOK.md, section 1): every 15 minutes the worker asks the API
 * whether it is ready, reads the free space of the stored files' disk and of the backup status
 * folder's, the jobs waiting in each queue, and the times of the last backup and restore drill.
 * Each problem is told to the Monitoring Team in the app and to the IT team by email, once in six
 * hours while it lasts; nothing is sent when it ends. The earlier notices of a problem are its
 * throttle, so no state is kept apart.
 */
export class OpsCheck {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly jobs: JobRunner,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly settings: OpsCheckSettings,
    private readonly probes: OpsProbes = nodeProbes(jobs),
  ) {}

  /** The problems of this moment; a probe that fails is its own problem. */
  async problems(): Promise<OpsProblem[]> {
    const s = this.settings;
    const now = this.clock.now();
    const found: (OpsProblem | null)[] = [];
    if (!(await this.probes.ready(s.apiUrl))) found.push({ kind: 'api_down', value: s.apiUrl });
    const disks: ['storage_low' | 'backup_disk_low', string | undefined][] = [
      ['storage_low', s.storageRoot],
      ['backup_disk_low', s.backupStatusDir],
    ];
    for (const [kind, path] of disks) {
      if (!path) continue;
      const free = await this.probes.freePercent(path).catch(() => 0);
      found.push(diskProblem(kind, free, s.minFreePercent));
    }
    const waiting = await this.probes.waiting().catch((error: unknown) => {
      this.logger.warn({ err: error }, 'operations check: queue sizes not read');
      return {};
    });
    found.push(queueProblem(waiting, s.queueBacklog));
    if (s.backupStatusDir) {
      const markers: ['backup' | 'drill', string, number][] = [
        ['backup', 'backup-last-success', BACKUP_MAX_AGE_MS],
        ['drill', 'drill-last-success', DRILL_MAX_AGE_MS],
      ];
      for (const [marker, file, maxAge] of markers) {
        const line = await this.probes
          .readFirstLine(join(s.backupStatusDir, file))
          .catch(() => null);
        found.push(markerProblem(marker, line, now, maxAge));
      }
    }
    return found.filter((p): p is OpsProblem => p !== null);
  }

  async run(): Promise<{ problems: OpsProblemKind[]; told: OpsProblemKind[] }> {
    const problems = await this.problems();
    const told: OpsProblemKind[] = [];
    for (const problem of problems) {
      if (await this.tell(problem)) told.push(problem.kind);
    }
    if (problems.length)
      this.logger.warn(
        { problems: problems.map((p) => p.kind), told },
        'operations check found problems',
      );
    return { problems: problems.map((p) => p.kind), told };
  }

  /** One problem, unless it was told within the window; false when it was. */
  private async tell(problem: OpsProblem): Promise<boolean> {
    const coalesceKey = `${OPS_CHECK_KEY}:${problem.kind}`;
    const since = new Date(this.clock.now().getTime() - OPS_ALERT_REPEAT_MS);
    const params = {
      problem: bilingualText(`notifications.ops_check.${problem.kind}`, { value: problem.value }),
    };
    return this.prisma.$transaction(async (tx) => {
      // one check at a time per problem, so two workers never both tell it
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${coalesceKey}, 0))`;
      const [inApp, email] = await Promise.all([
        tx.notification.count({ where: { coalesceKey, createdAt: { gte: since } } }),
        tx.outboundMessage.count({ where: { coalesceKey, createdAt: { gte: since } } }),
      ]);
      if (inApp || email) return false;
      await this.notifications.publish(tx, {
        key: OPS_CHECK_KEY,
        recipients: [{ roles: MONITORING }],
        params,
        about: problem.kind,
        only: 'in_app',
      });
      const address = this.settings.alertEmail;
      if (address) {
        // the IT team holds no account, so the message goes to the address itself
        const version = await tx.notificationTemplate.findFirst({
          where: { key: OPS_CHECK_KEY, channel: 'email', active: true },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        const id = uuidv7();
        await tx.outboundMessage.create({
          data: {
            id,
            eventId: id,
            recipientUserId: null,
            address,
            channel: 'email',
            templateKey: OPS_CHECK_KEY,
            coalesceKey,
            templateVersion: version?.version ?? 1,
            params: { problem: { ...params.problem } } as Prisma.InputJsonValue,
            idempotencyKey: `${id}:ops:email`,
          },
        });
        await this.jobs.enqueue<DeliveryJob>(
          'notify',
          { messageId: id },
          { tx, singletonKey: id, priority: EMAIL_PRIORITY.alert },
        );
      }
      return true;
    });
  }
}
