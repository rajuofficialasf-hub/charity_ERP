-- Reverses 20261211160000_application_zakat_decided_at (every migration ships its hand-written
-- reverse, docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The decision, its decider and the
-- nisab used stay on each application; the time of the decision and the alem's comment go with
-- their columns (the audit log keeps both in its entry of each decision).
ALTER TABLE "applications" DROP CONSTRAINT IF EXISTS "applications_zakat_comment_check";
ALTER TABLE "applications" DROP COLUMN IF EXISTS "zakat_comment";
ALTER TABLE "applications" DROP COLUMN IF EXISTS "zakat_decided_at";
