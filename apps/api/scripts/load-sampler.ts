// What the load server uses while a load test runs (docs/testing/LOAD_TEST.md, "The load server"):
// every few seconds one line of JSON with the database connections by state, the photos waiting
// for the worker, and the processor and memory of the API and the worker, read with the operating
// system's own tools. No request, answer or setting value is read.
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { z } from 'zod';
import { prismaClientFor } from '../src/core/prisma.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { JOBS_SCHEMA } from '../src/jobs/queues.js';

const run = promisify(execFile);
/** How often a line is written. */
const EVERY_MS = 5_000;

/** A process's use at one moment: processor seconds so far and resident memory in bytes. */
interface ProcessUse {
  cpuSeconds: number;
  memoryBytes: number;
}

/** The processor share of an interval in percent of one core, from two readings. */
export function cpuPercent(before: number, after: number, seconds: number): number | null {
  if (seconds <= 0 || after < before) return null;
  return Math.round(((after - before) / seconds) * 1000) / 10;
}

const windowsProcess = z.object({
  Id: z.number().int(),
  CPU: z.number().nullable(),
  WorkingSet64: z.number(),
});
const windowsProcesses = z.union([
  windowsProcess.transform((row) => [row]),
  z.array(windowsProcess),
]);

/**
 * Reads `Get-Process`'s JSON on Windows: one object, or a list when there are several. Processes
 * that ended are missing from it.
 */
export function parseWindowsProcesses(json: string): Map<number, ProcessUse> {
  const uses = new Map<number, ProcessUse>();
  if (!json.trim()) return uses;
  for (const { Id, CPU, WorkingSet64 } of windowsProcesses.parse(JSON.parse(json))) {
    uses.set(Id, { cpuSeconds: CPU ?? 0, memoryBytes: WorkingSet64 });
  }
  return uses;
}

/** Reads `ps -o pid=,time=,rss=`: the processor time as [dd-]hh:mm:ss and the memory in KB. */
export function parsePs(text: string): Map<number, ProcessUse> {
  const uses = new Map<number, ProcessUse>();
  for (const line of text.split('\n')) {
    const [pid, time, rss] = line.trim().split(/\s+/);
    if (!pid || !time || !rss) continue;
    const [days, clock] = time.includes('-') ? time.split('-') : ['0', time];
    const parts = (clock ?? '').split(':').map(Number);
    while (parts.length < 3) parts.unshift(0);
    const [h = 0, m = 0, s = 0] = parts;
    uses.set(Number(pid), {
      cpuSeconds: Number(days) * 86_400 + h * 3_600 + m * 60 + s,
      memoryBytes: Number(rss) * 1024,
    });
  }
  return uses;
}

async function processUse(pids: number[]): Promise<Map<number, ProcessUse>> {
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | Select-Object Id,CPU,WorkingSet64 | ConvertTo-Json -Compress`,
    ]);
    return parseWindowsProcesses(stdout);
  }
  const { stdout } = await run('ps', ['-o', 'pid=,time=,rss=', '-p', pids.join(',')]);
  return parsePs(stdout);
}

/**
 * Starts sampling into `file`; the returned function stops it and closes its one database
 * connection.
 */
export function startSampler(options: {
  url: string;
  database: string;
  processes: Record<string, number>;
  file: string;
}): () => Promise<void> {
  const { url, database, processes, file } = options;
  const db = prismaClientFor(url, { max: 1 });
  const jobs = Prisma.raw(`"${JOBS_SCHEMA}".job`);
  let last: { at: number; uses: Map<number, ProcessUse> } | null = null;
  let busy = false;

  async function sample(): Promise<void> {
    // a slow reading under load skips the next tick instead of piling up
    if (busy) return;
    busy = true;
    try {
      const at = Date.now();
      const [connections, photos, uses] = await Promise.all([
        db.$queryRaw<{ state: string | null; n: number }[]>`
          SELECT state, count(*)::int AS n FROM pg_stat_activity
          WHERE datname = ${database} GROUP BY state`,
        db.$queryRaw<{ waiting: number; active: number }[]>`
          SELECT count(*) FILTER (WHERE state IN ('created', 'retry'))::int AS waiting,
                 count(*) FILTER (WHERE state = 'active')::int AS active
          FROM ${jobs} WHERE name = 'photos'`,
        processUse(Object.values(processes)),
      ]);
      const seconds = last ? (at - last.at) / 1000 : 0;
      const use = Object.fromEntries(
        Object.entries(processes).map(([name, pid]) => {
          const now = uses.get(pid);
          const before = last?.uses.get(pid);
          return [
            name,
            now
              ? {
                  cpuPercent: before
                    ? cpuPercent(before.cpuSeconds, now.cpuSeconds, seconds)
                    : null,
                  memoryMb: Math.round(now.memoryBytes / 1_048_576),
                }
              : null,
          ];
        }),
      );
      last = { at, uses };
      appendFileSync(
        file,
        `${JSON.stringify({
          at: new Date(at).toISOString(),
          connections: Object.fromEntries(connections.map((c) => [c.state ?? 'none', c.n])),
          photos: photos[0] ?? { waiting: 0, active: 0 },
          ...use,
        })}\n`,
      );
    } catch (error) {
      try {
        appendFileSync(
          file,
          `${JSON.stringify({ at: new Date().toISOString(), error: (error as Error).message })}\n`,
        );
      } catch {
        // the run's folder is gone: the samples end, the load server does not
      }
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(() => void sample(), EVERY_MS);
  void sample();
  return async () => {
    clearInterval(timer);
    await db.$disconnect();
  };
}
