import { describe, expect, it } from 'vitest';
import { clientOptionsOf } from './prisma.service.js';

describe('the Prisma client of the process', () => {
  it('sizes the pool and the wait for a transaction from the settings', () => {
    expect(
      clientOptionsOf({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
        DATABASE_POOL_MAX: 10,
        DATABASE_TRANSACTION_WAIT_MS: 2_000,
      }),
    ).toEqual({
      pool: { connectionString: 'postgresql://u:p@localhost:5432/db', max: 10 },
      transactionOptions: { maxWait: 2_000 },
    });
    expect(
      clientOptionsOf({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
        DATABASE_POOL_MAX: 40,
        DATABASE_TRANSACTION_WAIT_MS: 5_000,
      }),
    ).toMatchObject({ pool: { max: 40 }, transactionOptions: { maxWait: 5_000 } });
  });
});
