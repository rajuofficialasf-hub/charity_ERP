-- Reverses 20261208110000_shared_rate_limits (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the counters and the locks go with their tables. They hold no business data; the earlier code
-- counts in each process's memory and never reads them.
DROP TABLE IF EXISTS "login_unknown_locks";
DROP TABLE IF EXISTS "rate_limit_counters";
