-- The rate-limit counters and the locks of login ids without an account, shared by every API
-- process (docs/architecture/AUTH.md, "Lockout after failed attempts"; docs/api/API_STANDARDS.md,
-- "Rate limiting"). Each key is a keyed hash, so neither table holds a login id or an address.
-- Both tables are UNLOGGED: they need no write-ahead log, and a database crash only empties them,
-- which starts every window and every count again once. The sweep removes the rows that ended.

-- 1. One row per window of a limiter: its hits and the time the window ends
CREATE UNLOGGED TABLE "rate_limit_counters" (
    "key" TEXT NOT NULL,
    "hits" INTEGER NOT NULL,
    "reset_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("key")
);
ALTER TABLE "rate_limit_counters" ADD CONSTRAINT "rate_limit_counters_hits_check"
  CHECK ("hits" >= 0);
CREATE INDEX "rate_limit_counters_reset_at_idx" ON "rate_limit_counters"("reset_at");

-- 2. One row per login id without an account: its failures in a row, or its lock
CREATE UNLOGGED TABLE "login_unknown_locks" (
    "key" TEXT NOT NULL,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "login_unknown_locks_pkey" PRIMARY KEY ("key")
);
ALTER TABLE "login_unknown_locks" ADD CONSTRAINT "login_unknown_locks_failed_count_check"
  CHECK ("failed_count" >= 0);
CREATE INDEX "login_unknown_locks_locked_until_idx" ON "login_unknown_locks"("locked_until");
CREATE INDEX "login_unknown_locks_updated_at_idx" ON "login_unknown_locks"("updated_at");
