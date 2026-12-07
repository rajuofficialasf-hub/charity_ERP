// SQL helpers of the measurement scripts (perf:seed, load:seed), which write their rows in bulk
// over one database connection.
import type { PrismaClient } from '../src/generated/prisma/client.js';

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
