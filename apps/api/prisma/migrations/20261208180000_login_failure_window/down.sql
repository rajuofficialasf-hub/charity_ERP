-- Reverses 20261208180000_login_failure_window (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the earlier code counts failures without a window and never reads the column.
ALTER TABLE "users" DROP COLUMN IF EXISTS "last_failed_login_at";
