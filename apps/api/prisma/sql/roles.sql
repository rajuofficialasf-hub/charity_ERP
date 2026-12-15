-- Database roles and privileges (DATABASE_SCHEMA section 23). Idempotent; NOT run by the
-- migrations. The release (`infra/scripts/release.sh`) applies it as the superuser after every
-- `pnpm db:migrate`, so the tables a migration adds get their grants before the API starts. The
-- logins of each process and their passwords come from `infra/db/logins.sql`, never from here.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_migrate') THEN CREATE ROLE css_migrate NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_app') THEN CREATE ROLE css_app NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_jobs_cleanup') THEN CREATE ROLE css_jobs_cleanup NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_readonly') THEN CREATE ROLE css_readonly NOLOGIN; END IF;
END $$;

-- css_migrate owns the schema and runs DDL (one-shot migration container, ADR-003).
GRANT ALL ON SCHEMA public TO css_migrate;

-- css_app: read and write business data, no DDL, and DELETE only on three kinds of project setup
-- rows that are removed while unused and audited (DECISION_LOG D-106; DATABASE_SCHEMA 21).
GRANT USAGE ON SCHEMA public TO css_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO css_app;
GRANT DELETE ON fund_sources, project_areas, dawah_syllabus_topics TO css_app;
-- The working copies a service rewrites as a whole inside its audited change: a draft's answers,
-- a recomputed score, a draft claim's items, a form draft's sections, questions and options, a
-- project's quotas, a media work's team and a sync key given back. The owner allowed these nine
-- and no other business table.
GRANT DELETE ON application_answers, application_scores, expense_items, field_options, form_fields,
  form_sections, media_work_members, project_quotas, sync_batches TO css_app;
-- A new beneficiary draws its BEN number from this sequence, so the application role uses it.
GRANT USAGE, SELECT ON SEQUENCE beneficiaries_ben_no_seq TO css_app;
-- Append-only logs: INSERT only (the triggers of D-060 refuse changes for every role as well).
REVOKE UPDATE ON audit_log, budget_ledger, stock_movements, document_events, application_transfers,
  volunteer_categories_log, workflow_transitions, project_rules_versions, project_consents,
  identity_attempts, evidence_reviews FROM css_app;

-- css_jobs_cleanup: the only deletions the system performs (section 21); the jobs also set
-- css.cleanup = on, which the status-log trigger requires.
GRANT USAGE ON SCHEMA public TO css_jobs_cleanup;
GRANT SELECT, DELETE ON otp_codes, upload_sessions TO css_jobs_cleanup;
GRANT SELECT, UPDATE ON files TO css_jobs_cleanup;
-- The rate-limit counters and the locks of unknown login ids that ended; the API only counts in
-- them (a reset ends a window by update), so it never deletes a row.
GRANT SELECT, DELETE ON rate_limit_counters, login_unknown_locks TO css_jobs_cleanup;
-- Expired unsubmitted registration drafts and their photo rows go only through the purge
-- function, never a table-wide DELETE on files (DECISION_LOG D-082; DATABASE_SCHEMA 21).
GRANT EXECUTE ON FUNCTION purge_expired_registration_drafts(integer) TO css_jobs_cleanup;
-- Upload sessions that expired before they were finalized, the same narrow way.
GRANT EXECUTE ON FUNCTION purge_expired_upload_sessions(integer) TO css_jobs_cleanup;
-- Public form photos no submission claimed within a day, the same narrow way.
GRANT EXECUTE ON FUNCTION purge_unclaimed_public_photos(timestamptz, integer) TO css_jobs_cleanup;
-- A replaced registration photo (second upload to a draft slot), the same narrow way.
GRANT EXECUTE ON FUNCTION discard_registration_photo(uuid) TO css_app;

-- The job queue (pg-boss in its own schema, installed by `pnpm db:migrate`): the API sends jobs
-- and the worker takes, finishes and tidies them; neither changes the schema.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'pgboss') THEN
    GRANT USAGE ON SCHEMA pgboss TO css_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO css_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pgboss TO css_app;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pgboss TO css_app;
  END IF;
END $$;

-- css_readonly: reporting views without sensitive columns are added with the reports module;
-- until then it may read the two summary views only.
GRANT USAGE ON SCHEMA public TO css_readonly;
GRANT SELECT ON stock_balances, project_budget_summary TO css_readonly;
