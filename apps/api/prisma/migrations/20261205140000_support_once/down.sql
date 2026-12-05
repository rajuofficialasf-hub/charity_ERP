-- Reverses 20261205140000_support_once (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- support payments may repeat on an application again.
DROP INDEX IF EXISTS "payments_support_application_key";
