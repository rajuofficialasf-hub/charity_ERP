import pino from 'pino';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_MAX_AGE_MS,
  DRILL_MAX_AGE_MS,
  diskProblem,
  markerProblem,
  OpsCheck,
  type OpsProbes,
  queueProblem,
} from './ops-check.js';

const now = new Date('2026-12-09T06:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe('the free space of a disk', () => {
  it('is a problem below the limit and not at or above it', () => {
    expect(diskProblem('storage_low', 9.9, 10)).toEqual({ kind: 'storage_low', value: 9 });
    expect(diskProblem('storage_low', 10, 10)).toBeNull();
    expect(diskProblem('backup_disk_low', 55, 10)).toBeNull();
  });
});

describe('the jobs waiting in the queues', () => {
  it('names each queue over the limit with its count, and none at the limit', () => {
    expect(queueProblem({ notify: 501, photos: 500, sync: 2 }, 500)).toEqual({
      kind: 'queue_backlog',
      value: 'notify 501',
    });
    expect(queueProblem({ notify: 500 }, 500)).toBeNull();
    expect(queueProblem({}, 500)).toBeNull();
  });
});

describe('the backup and drill markers', () => {
  it('counts a backup older than its limit in hours, and not one at the limit', () => {
    expect(
      markerProblem('backup', ago(BACKUP_MAX_AGE_MS + 60_000), now, BACKUP_MAX_AGE_MS),
    ).toEqual({ kind: 'backup_old', value: 26 });
    expect(markerProblem('backup', ago(BACKUP_MAX_AGE_MS), now, BACKUP_MAX_AGE_MS)).toBeNull();
    expect(markerProblem('backup', ago(60_000), now, BACKUP_MAX_AGE_MS)).toBeNull();
  });

  it('counts a drill older than its limit in days', () => {
    expect(
      markerProblem('drill', ago(DRILL_MAX_AGE_MS + 86_400_000), now, DRILL_MAX_AGE_MS),
    ).toEqual({ kind: 'drill_old', value: 36 });
    expect(
      markerProblem('drill', ago(DRILL_MAX_AGE_MS - 60_000), now, DRILL_MAX_AGE_MS),
    ).toBeNull();
  });

  it('takes a missing, empty or timeless marker as missing', () => {
    for (const line of [null, '', 'not a time'])
      expect(markerProblem('backup', line, now, BACKUP_MAX_AGE_MS)).toEqual({
        kind: 'backup_missing',
        value: '',
      });
  });
});

describe('the problems of one check', () => {
  const settings = {
    apiUrl: 'http://api:4000',
    storageRoot: '/data/storage',
    backupStatusDir: '/data/backup-status',
    minFreePercent: 10,
    queueBacklog: 500,
  };
  const healthy: OpsProbes = {
    ready: () => Promise.resolve(true),
    freePercent: () => Promise.resolve(50),
    readFirstLine: () => Promise.resolve(ago(60_000)),
    waiting: () => Promise.resolve({ notify: 0 }),
  };
  const check = (probes: Partial<OpsProbes>) =>
    new OpsCheck(
      {} as never,
      {} as never,
      {} as never,
      { now: () => now } as never,
      pino({ level: 'silent' }),
      settings,
      { ...healthy, ...probes },
    );

  it('finds nothing when everything answers', async () => {
    expect(await check({}).problems()).toEqual([]);
  });

  it('finds a stopped API, a full disk and an unreadable marker together', async () => {
    const problems = await check({
      ready: () => Promise.resolve(false),
      freePercent: (path) => (path === '/data/storage' ? Promise.resolve(3) : Promise.resolve(40)),
      readFirstLine: (path) =>
        path.endsWith('drill-last-success')
          ? Promise.reject(new Error('ENOENT'))
          : Promise.resolve(ago(60_000)),
    }).problems();
    expect(problems.map((p) => p.kind)).toEqual(['api_down', 'storage_low', 'drill_missing']);
  });

  it('takes a disk it cannot read as full, and goes on when the queues cannot be read', async () => {
    const problems = await check({
      freePercent: () => Promise.reject(new Error('EACCES')),
      waiting: () => Promise.reject(new Error('no connection')),
    }).problems();
    expect(problems.map((p) => p.kind)).toEqual(['storage_low', 'backup_disk_low']);
  });
});
