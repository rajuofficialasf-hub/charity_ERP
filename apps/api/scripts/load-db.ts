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
 * server of DATABASE_URL with the database name replaced. The measurement guard checks the host,
 * the name and the environment first. Exported beside the exiting wrappers below so its refusals
 * are tested without ending the test process, as the measurement guard is.
 */
export function checkLoadDbAccess(env: {
  NODE_ENV?: string | undefined;
  DATABASE_URL?: string | undefined;
  LOAD_DATABASE_URL?: string | undefined;
}): Target {
  if (!env.LOAD_DATABASE_URL && !env.DATABASE_URL)
    return { allowed: false, reason: 'neither LOAD_DATABASE_URL nor DATABASE_URL is set' };
  const target = checkPerfDbAccess({
    NODE_ENV: env.NODE_ENV,
    DATABASE_URL: env.DATABASE_URL,
    PERF_DATABASE_URL: env.LOAD_DATABASE_URL,
  });
  if (!target.allowed) return target;
  if (env.LOAD_DATABASE_URL)
    return target.database === LOAD_DATABASE
      ? target
      : { allowed: false, reason: `"${target.database}" is not ${LOAD_DATABASE}` };
  // the measurement database's server, checked above, with the load database's name
  const url = new URL(target.url);
  url.pathname = `/${LOAD_DATABASE}`;
  return { allowed: true, url: url.toString(), database: LOAD_DATABASE };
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
  if (refused || !value) {
    console.error(`${script} refused: ${refused}.`);
    process.exit(1);
  }
  return value;
}
