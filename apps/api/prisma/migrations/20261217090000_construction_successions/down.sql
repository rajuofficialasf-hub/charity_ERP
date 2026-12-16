-- Reverses 20261217090000_construction_successions (every migration ships its hand-written
-- reverse, docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The older schema has no place
-- for the decisions: the table goes, and the audit log keeps every decision with its reason.
DROP TABLE IF EXISTS "construction_successions";
