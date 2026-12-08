// SQL helpers of the measurement scripts: the uuid7 function of the seeds (perf:seed, load:seed),
// which write their rows in bulk over one database connection, and the logged statement run again
// under EXPLAIN (perf:lists, perf:statements).
import { Prisma, type PrismaClient } from '../src/generated/prisma/client.js';

/** A numeric option of the command line (`--name <n>`), or the fallback without it. */
export const arg = (name: string, fallback: number): number => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
};

/** A line of a script's report on stdout (console.log is kept out of the code by the lint rules). */
export const out = (line = ''): void => {
  process.stdout.write(`${line}
`);
};

/**
 * A UUID v7 for a given time, like uuidv7() of @css/shared (PostgreSQL 17 has no uuidv7()), as the
 * temporary function `pg_temp.uuid7(ts)`. It lives as long as the connection, so `db` must hold a
 * single one for the later statements to see it, those of a transaction included.
 */
export async function createUuid7Function(db: PrismaClient): Promise<void> {
  await db.$executeRaw`
    CREATE OR REPLACE FUNCTION pg_temp.uuid7(ts timestamptz) RETURNS uuid LANGUAGE sql VOLATILE AS $$
      SELECT encode(set_bit(set_bit(overlay(uuid_send(gen_random_uuid())
        PLACING substring(int8send(floor(extract(epoch FROM ts) * 1000)::bigint) FROM 3)
        FROM 1 FOR 6), 52, 1), 53, 1), 'hex')::uuid
    $$`;
}

/**
 * A statement Prisma logged, with its parameters, as a query to run again: the text is the one
 * Prisma generated for a service call, and each $n placeholder becomes its parameter again.
 */
export function loggedStatement(query: string, params: unknown[]): Prisma.Sql {
  const parts = query.split(/\$(\d+)/);
  const strings = parts.filter((_, i) => i % 2 === 0);
  const values = parts.filter((_, i) => i % 2 === 1).map((n) => params[Number(n) - 1]);
  return new Prisma.Sql(strings, values);
}
