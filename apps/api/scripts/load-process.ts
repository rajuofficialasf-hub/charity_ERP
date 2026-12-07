// The load server's own processes (docs/testing/LOAD_TEST.md, "The load server"): the state file
// that names them, and the check that a recorded process id still belongs to the process the server
// started before anything signals it, since the system gives an ended process's id to another.
import { execFileSync } from 'node:child_process';
import { z } from 'zod';

/** A process the server started, and a part of its command line only that process has. */
const processSchema = z.object({ pid: z.number().int().positive(), marker: z.string().min(1) });

const serverStateSchema = z.object({
  server: processSchema,
  api: processSchema,
  worker: processSchema,
  storageRoot: z.string().min(1),
});

export type ServerProcess = z.infer<typeof processSchema>;
export type ServerState = z.infer<typeof serverStateSchema>;

/** The state file's content, or null when it is not one the server wrote. */
export function parseServerState(text: string): ServerState | null {
  try {
    const parsed = serverStateSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Whether a command line is the recorded process's: a node process that carries its marker. */
export function isServerProcess(command: string | null, marker: string): boolean {
  if (!command) return false;
  return /\bnode(\.exe)?\b/i.test(command) && command.replaceAll('\\', '/').includes(marker);
}

/** The command line of a running process, or null when none runs under the id. */
function commandOf(pid: number): string | null {
  try {
    const out =
      process.platform === 'win32'
        ? execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
            ],
            { encoding: 'utf8' },
          )
        : execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
    return out.trim() || null;
  } catch {
    return null;
  }
}

/** Whether the recorded process still runs as the one the server started. */
export function stillOurs(recorded: ServerProcess): boolean {
  return isServerProcess(commandOf(recorded.pid), recorded.marker);
}

/** The pace a run may name, and the setting of the API and the worker each one sets. */
const PACES = {
  pool: 'DATABASE_POOL_MAX',
  'photo-jobs': 'PHOTO_JOBS_AT_ONCE',
  'photo-poll': 'PHOTO_JOBS_POLL_SECONDS',
} as const;

/**
 * The settings of the paces named on the command line (`--pool 20 --photo-jobs 4 --photo-poll
 * 0.5`); a pace not named keeps the settings' default. The settings check their own limits at start.
 */
export function paceOptions(argv: readonly string[]): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const [flag, name] of Object.entries(PACES)) {
    const at = argv.indexOf(`--${flag}`);
    if (at < 0) continue;
    const value = argv[at + 1];
    if (value === undefined || !(Number(value) > 0))
      throw new Error(`--${flag} needs a number, as --${flag} 4`);
    settings[name] = value;
  }
  return settings;
}
