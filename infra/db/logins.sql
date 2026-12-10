-- The database logins of the deployment (DATABASE_SCHEMA section 23): one login per process, each
-- a member of the narrowest role. `logins.sh` fills the names and passwords from the deployment's
-- db.env and the release runs it as the superuser before every migration. Idempotent: a second
-- run only sets the passwords again. Never commit a filled copy.

-- The group roles, as roles.sql makes them, so the logins can join them on an empty database.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_migrate') THEN CREATE ROLE css_migrate NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_app') THEN CREATE ROLE css_app NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_jobs_cleanup') THEN CREATE ROLE css_jobs_cleanup NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_readonly') THEN CREATE ROLE css_readonly NOLOGIN; END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '__MIGRATOR__') THEN CREATE ROLE __MIGRATOR__ LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '__API__') THEN CREATE ROLE __API__ LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '__WORKER__') THEN CREATE ROLE __WORKER__ LOGIN; END IF;
END $$;

ALTER ROLE __MIGRATOR__ WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD '__MIGRATOR_PASSWORD__';
ALTER ROLE __API__ WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD '__API_PASSWORD__';
ALTER ROLE __WORKER__ WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD '__WORKER_PASSWORD__';

-- The migrations' login owns what it creates: the tables in public, the extension and the job
-- queue's schema. The API and the worker change no schema.
GRANT css_migrate TO __MIGRATOR__;
GRANT ALL ON SCHEMA public TO css_migrate;
DO $$
BEGIN
  EXECUTE format('GRANT CREATE ON DATABASE %I TO css_migrate', current_database());
END $$;

GRANT css_app TO __API__;
GRANT css_app, css_jobs_cleanup TO __WORKER__;
