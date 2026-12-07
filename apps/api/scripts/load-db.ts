// The load test's database and password (docs/testing/LOAD_TEST.md, "The load server"). The
// load data set holds 2,000 volunteers who sign in with one password, so it lives in one database
// of its own, on this machine only, never under NODE_ENV=production; the measurement database
// css_erp_perf, the development and the test databases are never written by it.
import { checkPerfDbAccess } from '../src/config/db-guard.js';

/** The only database the load scripts write. */
export const LOAD_DATABASE = 'css_erp_perf_load';
/** The shortest password the load accounts may share. */
const PASSWORD_MIN = 16;

type Target = { allowed: true; url: string; database: string } | { allowed: false; reason: string };

/**
 * The load database: LOAD_DATABASE_URL when set (it must name the load database), otherwise the
 * server of DATABASE_URL with the database name replaced. The measurement guard then checks the
 * host and the environment.
 */
export function checkLoadDbAccess(env: {
  NODE_ENV?: string | undefined;
  DATABASE_URL?: string | undefined;
  LOAD_DATABASE_URL?: string | undefined;
}): Target {
  const base = env.LOAD_DATABASE_URL ?? env.DATABASE_URL;
  if (!base) return { allowed: false, reason: 'neither LOAD_DATABASE_URL nor DATABASE_URL is set' };
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return { allowed: false, reason: 'the database URL is not a valid URL' };
  }
  if (!env.LOAD_DATABASE_URL) url.pathname = `/${LOAD_DATABASE}`;
  const target = checkPerfDbAccess({ NODE_ENV: env.NODE_ENV, PERF_DATABASE_URL: url.toString() });
  if (!target.allowed) return target;
  if (target.database !== LOAD_DATABASE)
    return { allowed: false, reason: `"${target.database}" is not ${LOAD_DATABASE}` };
  return target;
}

/** Why the load accounts' password cannot be used, or null when it can. */
export function checkLoadPassword(value: string | undefined): string | null {
  if (!value) return 'LOAD_PASSWORD is not set';
  if (value.length < PASSWORD_MIN)
    return `LOAD_PASSWORD must have at least ${PASSWORD_MIN} characters`;
  return null;
}

/** The address and name of the load database; exits when the guard refuses it. */
export function loadDatabase(script: string): { url: string; database: string } {
  const target = checkLoadDbAccess(process.env);
  if (!target.allowed) {
    console.error(`${script} refused: ${target.reason}.`);
    process.exit(1);
  }
  return target;
}

/** The load accounts' password; exits when it is missing or too short. */
export function loadPassword(script: string): string {
  const value = process.env.LOAD_PASSWORD;
  const refused = checkLoadPassword(value);
  if (refused) {
    console.error(`${script} refused: ${refused}.`);
    process.exit(1);
  }
  return value!;
}
