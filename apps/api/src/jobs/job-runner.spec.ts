import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { JobRunner } from './job-runner.js';

const starts = vi.hoisted(() => vi.fn<() => Promise<void>>());
const works = vi.hoisted(() => vi.fn());

vi.mock('pg-boss', () => ({
  fromPrisma: vi.fn(),
  PgBoss: class {
    on() {}
    start() {
      return starts();
    }
    isInstalled() {
      return Promise.resolve(true);
    }
    work(...args: unknown[]) {
      works(...args);
      return Promise.resolve('worker');
    }
  },
}));

const env = { DATABASE_URL: 'postgresql://db/css' } as Env;
const logger = { error: vi.fn() } as never;

describe('JobRunner work', () => {
  beforeEach(() => starts.mockResolvedValue(undefined));

  it('hands the queue options to the job queue, and none when none are given', async () => {
    const jobs = new JobRunner(env, logger);
    await jobs.work('photos', vi.fn(), { localConcurrency: 4, pollingIntervalSeconds: 0.5 });
    await jobs.work('notify', vi.fn());
    expect(works.mock.calls[0]?.slice(0, 2)).toEqual([
      'photos',
      { localConcurrency: 4, pollingIntervalSeconds: 0.5 },
    ]);
    expect(works.mock.calls[1]?.slice(0, 2)).toEqual(['notify', {}]);
  });
});

describe('JobRunner start', () => {
  beforeEach(() => starts.mockReset());

  it('tries again after a start that failed, so a passing database outage is not permanent', async () => {
    starts.mockRejectedValueOnce(new Error('database unreachable')).mockResolvedValue(undefined);
    const jobs = new JobRunner(env, logger);
    await expect(jobs.ping()).rejects.toThrow('database unreachable');
    await expect(jobs.ping()).resolves.toBe(true);
    expect(starts).toHaveBeenCalledTimes(2);
  });

  it('starts once for callers that arrive together', async () => {
    starts.mockResolvedValue(undefined);
    const jobs = new JobRunner(env, logger);
    await Promise.all([jobs.ping(), jobs.ping(), jobs.ping()]);
    expect(starts).toHaveBeenCalledTimes(1);
  });
});
