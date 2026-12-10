---
title: Deployment pipeline, staging and backups for the pilot (T3.0)
type: chore
status: in-progress
source: plan
date: 2026-12-09
doc_review: 2026-12-09
---

# Deployment pipeline, staging and backups for the pilot (T3.0)

## Goal
The IT team can run the ERP on the organization's own server. It runs as production and as a staging copy, from images built from this repository, behind Caddy with TLS. Backups are encrypted nightly, and a restore drill proves they work. The four pieces the go-live checklist lists as missing (servers, virus scanner, first Main Admin, cleanup role) exist.

## Problem
Phase 3 is the first phase with real users and real data, so the pilot cannot start without these pieces. Today the repository has:
- only a development image (`docker/app/Dockerfile.dev`) and development composes;
- no production Dockerfile, Caddyfile, release script, backup or restore;
- a virus scanner that knows only `skip`, which production refuses (D-109);
- no way to make the first account on a production database, since the seed refuses every database but development and test;
- a database role for the cleanup jobs (`css_jobs_cleanup`) that nothing connects as, so the cleanup jobs would fail under the production roles;
- no way to load the locations master in production: `db:load-locations` refuses production.

## Requirements

**Images and environments**
- **R1** Production images are built from the repository for:
  - the API;
  - the worker, with the sandboxed Chromium of the PDFs (D-144);
  - the one-shot tools (migrations, roles, first admin, file copy);
  - the web app, served by Caddy.

  Every image runs as a non-root user.
- **R2** One compose file describes production:
  - Caddy, with TLS, serving the web app and passing `/api/v1` to the API;
  - the API and the worker;
  - PostgreSQL 17, with a persistent volume and no port outside its network;
  - the stored files on the NAS mount;
  - an optional ClamAV service.

  Staging is the same file with its own environment files, and local-staging environment files run it on this machine.
- **R3** Secrets live only in environment files on the server. A script generates them, they are never committed, and each process receives only its own file. A production configuration cannot start with any of these:
  - the seed;
  - the dummy OTP outside the pilot switch (D-222);
  - a skipped virus scan;
  - a development secret.

**Release and backups**
- **R4** A release script takes a version through these steps:
  1. backup;
  2. stop the API and the worker;
  3. apply the roles and logins;
  4. migrate (`pnpm db:migrate`, which includes the locations);
  5. start the new images;
  6. readiness and smoke checks.

  A failure before the migration starts the previous images again. A failure at or after the migration leaves the API and the worker stopped and names the two ways back:
  - undo this release's migrations through their `down.sql`;
  - restore the backup taken at the start of the release.

  The IT team chooses between them. A rollback script undoes one migration through its `down.sql`.
- **R5** A nightly backup writes two things to a separate location: the database dump, and the new permanent stored files. Exports, upload parts, and files that are infected or not yet cleared by the scan are left out.
  - Each backup file is encrypted with a public key. The private half is kept off the server.
  - Retention is 14 daily, 8 weekly and 12 monthly dumps.
  - The files mirror keeps every file it holds.
- **R6** A restore procedure and a restore drill check that the backups work.
  - The IT team runs the drill by hand once a month, with the private key brought for the run.
  - The drill restores the latest backup into a scratch database and folder, compares them with the live data, and records the time taken (RTO 4 h, O-06).
  - On success and on failure it removes the scratch data and the key.

**The missing pieces**
- **R7** The virus scanner has a ClamAV driver (clamd over TCP), and production accepts it.
- **R8** Each process connects with its own database login:
  - migrations as a member of `css_migrate`;
  - the API as a member of `css_app` only;
  - the worker as a member of `css_app` and `css_jobs_cleanup`.

  Every cleanup job works under the worker's login, and the API's login cannot run their deletions.
- **R9** A one-time command makes the first Main Admin on any database, production included.
  - It prints a set-password link once.
  - It refuses when a Main Admin exists.
  - It is audited.
- **R10** The locations master loads in every environment as part of the migrate step. It adds what is missing and deletes nothing.

**Monitoring, CI and docs**
- **R11** Every 15 minutes the worker checks:
  - the API's readiness;
  - the free space of the storage and backup folders;
  - the queue backlog;
  - the age of the last backup and of the last restore drill.

  A problem raises the existing operations alert in the app and an email to the IT team's address, at most once per kind every 6 hours.
- **R12** CI builds the images, checks the scripts and runs the staging drill on a fresh runner: deploy, smoke, first admin, backup, restore drill, no demo data.
- **R13** `docs/ops/DEPLOYMENT.md` and `RUNBOOK.md` are complete, with a Bengali quick section for the IT team. The README describes a staging start on a fresh machine.

## Scope
- In: everything above, run and proven on this machine and on the CI runner.
- Out (not now):
  - The deploy on the real staging and production servers, and the README-only proof on a fresh server machine. This waits for the server details, domains, SMTP, the NAS mount and the backup target from the IT team, and is tracked in `PILOT_GO_LIVE_CHECKLIST.md`.
  - WAL archiving (RPO 1 h): T6.5, before the rollout beyond the pilot region (owner, 2026-12-09).
  - Monitoring figures on the System health page: T6.5.
  - A real SMS gateway (O-33).
  - The ledger filter of D-223 (1).
  - MinIO: storage follows D-168 and D-169 (NAS, with S3 marked TEMP), not the MinIO of the old T3.0 prompt.
  - The owner did not take up three suggestions from the plan's security review (2026-12-09):
    - a check that only Caddy publishes ports;
    - the password and CSP hardening of the logins script and the web page;
    - a forced backup before `rollback-migration.sh`.

    These are recorded so a later task can take them up. The compose check still refuses a published PostgreSQL port (DB-ROLE-03, a MUST).

## Key decisions
The owner made these decisions in chat on 2026-12-09; they are recorded as D-224.
- **The first Main Admin** comes from a one-time command with a set-password link. Governs R9.
- **Backups run daily now**, with WAL archiving later. Governs R5.
- **Encryption** uses a separate key: the public key on the server, the private key held by IT off the server. Governs R5.
- **Retention** is 14 daily, 8 weekly and 12 monthly dumps. Governs R5.
- **The restore drill** is run by IT by hand once a month, with the key brought for the run. Governs R6.
- **The files backup** leaves out exports, upload parts, and infected or not yet cleared files. A restore therefore brings back no old export, and a person makes a new one. Governs R5.
- **A failed release after its migration** stops the system and lets a person choose: `down.sql`, or the backup. Governs R4.
- **Each process gets its own environment file.** Governs R3.

## Technical decisions

**Environments and images**
- **Staging mirrors production by construction.** One compose file (`infra/docker-compose.prod.yml`) serves both, with a folder of environment files per deployment and a compose project name each (constitution §9).
  - Local staging uses Caddy's internal certificate, a local folder as the NAS, and a `mailpit` service under the `local` profile.
- **Storage on the server is the NAS driver on a bind-mounted folder** (`STORAGE_DRIVER=nas`, `STORAGE_ROOT=/data/storage`). S3 stays the documented TEMP alternative (NS-34, NS-35). There is no MinIO container.
- **One multi-stage Dockerfile** (`docker/app/Dockerfile`) with the targets `api`, `worker`, `tools` and `web`, on the same pinned Node base as the development image.
  - `pnpm deploy --prod` gives the API and the worker production dependencies only.
  - Their images also copy `docs/security/permissions.yaml` and `docs/architecture/workflow-templates/`, which the API and worker refuse to start without (DEPLOYMENT sections 4 and 5).
  - `tools` keeps the build stage, with its development dependencies and the repository's `docs/`, because `jobs:install`, `notifications:sync`, `reference:sync` and the new scripts run through `tsx` and read the shipped data.
  - `web` is Caddy with `apps/web/dist`.
- **The worker container runs Chromium inside its sandbox** with a seccomp profile (`infra/seccomp/chromium.json`), never `--privileged` or `--no-sandbox` (D-144). The release's smoke check runs the sandbox check of DEPLOYMENT section 4.

**Secrets and database logins**
- **Secrets, one file per process** (NE-CFG-02, NE-CFG-04). `infra/scripts/gen-secrets.sh <env-dir>` writes, mode 600, from the examples in `infra/env/`:
  - `api.env` (the API login's URL and the app secrets);
  - `worker.env` (the worker login's URL, the same app secrets, the operations settings);
  - `tools.env` (the migrator login's URL);
  - `db.env` (the PostgreSQL superuser and the three login passwords, read only by the postgres service and the release script);
  - `backup.env` (the backup target, the recipient public key, the status folder).

  The real folders are git-ignored. The API's existing production refusals (the superRefine in `apps/api/src/config/env.ts`) stay the guard. The compose check proves that no service sets the seed or a dummy code, and that the api service reads no file but `api.env`.
- **Database logins per process** (DB-ROLE-01). `infra/db/logins.sh` reads `db.env` and creates or alters three logins:
  - `css_erp_migrator`, in `css_migrate`;
  - `css_erp_api`, in `css_app`;
  - `css_erp_worker`, in `css_app` and `css_jobs_cleanup`.

  Role inheritance gives the worker the cleanup grants with no code change. `roles.sql` gains the grants the pg-boss schema needs and default privileges on the tables `css_migrate` creates. The release applies `roles.sql` before the migration (roles and logins must exist for the migrator to connect) and again after it (grants on the new tables). The file is idempotent, so the second run changes only what the migration added. PostgreSQL never publishes its port (DB-ROLE-03).

**Scripts and backups**
- **Release, backup and restore scripts are POSIX shell** (`infra/scripts/*.sh`), because they run on the Linux server around Docker.
  - They are checked with shellcheck, run from its container.
  - The staging drill exercises them end to end.
  - Pure logic that needs cases, such as the retention choice, has a `--self-test` mode.
- **Backups:**
  - The database is dumped with `pg_dump -Fc` through the postgres container and encrypted with `age` to the recipient public key (`age`, BSD-3, one static binary on the host).
  - The files are chosen from the `files` table: each row created since the last marker whose kind is permanent (not an export or an upload part) and whose scan passed. Stored files are written once under server-made keys (NS-01) and never change, so each is encrypted once into a mirror tree.
  - Retention prunes dumps only. The files mirror keeps everything it holds, since the data is permanent (BD-46).
  - Each run writes the marker `backup-last-success` in the status folder: an ISO 8601 UTC time on the first line, then `key=value` lines (the dump's size, the file count, the live row counts the drill compares). The drill writes `drill-last-success` the same way.
  - `backup.sh` refuses a target that is the storage folder or on the database volume's filesystem, unless `BACKUP_ALLOW_SAME_FS=1`. That setting exists only in the local-staging example, and the compose check refuses it in the staging and production examples.
- **The first Main Admin:** the creation in `StaffAccountsService.create` (`apps/api/src/services/staff-accounts.ts`) splits into two parts:
  - a core, `createOfficial(tx, actor | null, body)`, that creates the user and issues the invitation token;
  - the existing caller, which keeps the email, the response and its route audit.

  `apps/api/scripts/admin-bootstrap.ts` runs through the tools image under the migrator login. In one transaction it:
  1. refuses when a system owner exists;
  2. calls the core with no actor and the Admin role;
  3. sets `is_system_owner`, following the org seed's first-admin rule (`apps/api/seed/sets/org/index.ts`);
  4. writes the audit row `user.bootstrapped` itself, with `AuditWriter` and no actor.

  It sends no email, since SMTP may not be set yet, and prints the link once on stdout (NE-CFG-03). It has no development-database guard.
- **Locations** load through a new `locations:sync`, added to `db:migrate` after `reference:sync`. It calls the existing `loadLocations` (which adds and never deletes), as D-179 made the shipped reference data part of the migrate step.

**ClamAV, monitoring and CI**
- **ClamAV:** `FILE_SCANNER=clamav`, with `CLAMAV_HOST`, `CLAMAV_PORT` (3310) and `CLAMAV_TIMEOUT_MS`.
  - The driver speaks clamd's `zINSTREAM` over `node:net`, with no new dependency, and sends the buffer in chunks under clamd's stream limit.
  - It throws on an error reply, a timeout or a refused connection, so the file stays quarantined (the contract of `apps/api/src/files/scanner.ts`).
  - The compose has a `clamav` service under the `scanner` profile for a server without the IT team's own ClamAV.
- **Monitoring** follows the existing job pattern (`apps/api/src/jobs/storage-stats.ts`, `consumers.ts`).
  - It raises the existing operations alert (`ops_alert`, `apps/api/src/notifications/delivery.ts`) and sends an email through the notification delivery to `OPS_ALERT_EMAIL`.
  - The worker mounts the backup status folder read-only to read the markers and its free space.
  - Logs stay pino JSON on stdout; the compose rotates them (json-file, maximum size and number of files).
- **The compose check** is `scripts/check-compose.mjs`, run by `pnpm infra:check`, which then runs its own cases with `node --test scripts/check-compose.test.mjs`. CI runs `infra:check` in the drill job.
- **The CI drill:**
  - actions are pinned by SHA, with `permissions: contents: read` (ST-35);
  - the Docker layer cache uses the GitHub Actions cache through a pinned buildx action;
  - the job runs on every pull request;
  - the runner opens user namespaces for the sandbox check, the throwaway-runner exception of D-144 that the E2E job already uses.

**Stack profile** (ST-43): `CLAUDE.md`'s profile gains three lines, recorded in D-224 before use:
- Caddy as the reverse proxy and web server;
- ClamAV as the production scanner;
- `age` for backup encryption, a host program like k6.

## Implementation units

### U1. Decision D-224 and the stack profile
- **Goal:** Record the owner's answers and the team's technical decisions before any code.
- **Requirements:** R1–R13
- **Files:** `docs/DECISION_LOG.md`, `CLAUDE.md` (Stack profile lines for Caddy, ClamAV and `age`), `docs/STATUS.md`
- **Approach:** As D-223. Fetch develop and take the next free number before writing.
- **Tests:** none; `pnpm docs:check`
- **Done when:** D-224 is in the log. It carries the owner's eight answers dated 2026-12-09 and the technical decisions marked as decided by the team under D-167.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. The ClamAV scanner driver
- **Goal:** Production can scan uploaded files with clamd and accepts this scanner at start.
- **Requirements:** R7, R3
- **Files:** `apps/api/src/files/scanner.ts`, `apps/api/src/files/clamav.ts` (new), `apps/api/src/files/clamav.spec.ts` (new), `apps/api/src/config/env.ts`, `apps/api/src/config/env.spec.ts`, `apps/api/.env.example`, `docs/architecture/FILES_AND_DOCUMENTS.md`, `docs/ops/DEPLOYMENT.md` section 4
- **Approach:** A `Scanner` like `skippingScanner`, built in `createScanner`. It sends chunked `zINSTREAM` frames (4-byte big-endian length, a zero-length end) on a `net.Socket` with a timeout, and reads the reply to its NUL terminator:
  - `stream: OK` gives `clean`;
  - `... FOUND` gives `infected`;
  - anything else throws.
- **Tests:**
  - unit (`clamav.spec.ts`, against a fake clamd on a local TCP server):
    - `OK` gives `clean`, and `Eicar-Test-Signature FOUND` gives `infected`;
    - an `INSTREAM size limit exceeded` reply throws;
    - a server that never answers throws after the timeout;
    - a refused connection throws;
    - a 5 MB buffer arrives in frames no larger than the chunk size, ending with a zero frame.
  - unit (`env.spec.ts`):
    - production starts with `FILE_SCANNER=clamav` and a host;
    - `clamav` without `CLAMAV_HOST` is refused with a message naming it;
    - `skip` is still refused in production.
  - existing: `env.spec.ts` covers the `skip` refusal; extend it. No test text holds the EICAR string; the fake server answers by name.
- **Done when:** the scanner specs pass, and a local `clamav/clamav` container reports `clean` for a small JPEG through the driver (a manual check, recorded in the PR).
- **Depends on:** U1
- **Size:** M
- **Risk area:** file storage
- **Status:** done

### U3. Database logins and the cleanup role
- **Goal:** The API, the worker and the migrations each run under the narrowest role, and every cleanup job works under the worker's login.
- **Requirements:** R8
- **Files:** `apps/api/prisma/sql/roles.sql`, `infra/db/logins.sh` (new), `apps/api/test/integration/roles.test.ts`, `apps/api/test/integration/db-logins.test.ts` (new), `docs/database/DATABASE_SCHEMA.md` section 23
- **Approach:**
  1. Read every deletion and update the worker's jobs run: the files the export sweep marks, local keys, upload parts, rate-limit windows and registration drafts. Grant only what is missing, to `css_jobs_cleanup`, or to `css_app` where it is the worker's ordinary write.
  2. Add the `pgboss` schema usage and the default privileges.
  3. `logins.sh` creates or alters the three logins from `db.env`. It is idempotent and runs as the superuser.
- **Tests:**
  - integration (`db-logins.test.ts`, in the `api-db` project, on a cloned database with `roles.sql` applied and three test logins):
    - each cleanup job's real method succeeds under the worker login: registration cleanup, upload sweep, rate-limit sweep, local-key cleanup and export sweep;
    - the same deletions under the API login fail with permission denied;
    - the API login inserts and reads an audit row but cannot update it;
    - the worker login reads and writes the `pgboss` tables;
    - none of the logins can create a table.
  - existing: `roles.test.ts` covers the grants; extend it with the new ones.
- **Done when:** both test files pass. The run under the real logins in the local staging is proven by U7's release and U10's drill.
- **Depends on:** none
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U4. The first Main Admin and the locations in migrate
- **Goal:** An empty production database gets its locations and one Main Admin, who sets their password through a link.
- **Requirements:** R9, R10
- **Files:** `apps/api/src/services/staff-accounts.ts` (split out the core), `apps/api/scripts/admin-bootstrap.ts` (new), `apps/api/scripts/locations-sync.ts` (new), `apps/api/package.json` (`admin:bootstrap`, `locations:sync`, `db:migrate`), `apps/api/test/integration/admin-bootstrap.test.ts` (new), `docs/security/RBAC.md`, `docs/architecture/AUTH.md`
- **Approach:** As in Technical decisions, "The first Main Admin".
  - Arguments: `--job-id`, `--name-bn`, `--name-en` and `--email`.
  - `locations-sync.ts` is `load-locations.ts` without the development guard.
- **Tests:**
  - integration:
    - on a database with no owner, the command creates one active Admin owner, prints one link and writes one `user.bootstrapped` audit row with no actor;
    - the link's token sets the password through the real `POST /auth/invitations/accept` route, and the person then signs in and opens the officials' list;
    - a second run is refused with "a Main Admin already exists" and changes nothing;
    - a bad email is refused before any write;
    - the link expires as an ordinary invite does;
    - `locations:sync` run twice adds the rows once and deletes nothing.
  - existing: the official's creation and invite are covered by `test/api` and `test/integration` tests of `/users`. They must stay green unchanged after the split, which proves the email and the route audit still happen.
- **Done when:** the tests pass, and `pnpm db:migrate` on css_erp_dev ends with `locations:sync` adding nothing.
- **Depends on:** none
- **Size:** M
- **Risk area:** auth
- **Status:** done

### U5. Production images
- **Goal:** The four images build from the repository and run as non-root.
- **Requirements:** R1
- **Files:** `docker/app/Dockerfile` (new), `infra/caddy/Caddyfile` (new, minimal: serve the dist folder; U6 completes it), `infra/seccomp/chromium.json` (new), `.dockerignore`, `apps/web/scripts/build.mjs` (only if a production build needs a flag)
- **Approach:**
  - Stages:
    - `base`: the pinned Node 24 image of `Dockerfile.dev`, with pnpm through corepack;
    - `deps`: `pnpm fetch`, then `pnpm install --frozen-lockfile --offline`;
    - `build`: the packages, `prisma generate`, the API build and the web build.
  - Targets:
    - `api`: `pnpm deploy --prod`, plus `docs/security/permissions.yaml` and `docs/architecture/workflow-templates/` at the paths the API reads; user `node`; `node dist/server.js`; a `HEALTHCHECK` on `/api/v1/livez`;
    - `worker`: from `api`, plus `playwright-core install --with-deps chromium` under `/opt/css-erp/ms-playwright`;
    - `tools`: the build stage, user `node`;
    - `web`: a pinned `caddy:2` with the dist folder and the Caddyfile.
- **Tests:**
  - CI and local:
    - each target builds;
    - `docker run --rm <image> id -u` is not 0 for all four;
    - the API image starts against the local database with a minimal environment and answers `livez`, which proves the permissions file and templates are found;
    - the worker image runs the sandbox check of DEPLOYMENT section 4 under the seccomp profile and prints `sandbox ok`;
    - the API image has no `tsx`, `vitest` or seed folder.
- **Done when:** all four images build on this machine, the checks pass, and their sizes are written in DEPLOYMENT section 3.
- **Depends on:** U1
- **Size:** L
- **Risk area:** none
- **Status:** done

### U6. Caddy, the production compose and the environment files
- **Goal:** One command starts a complete staging copy on this machine from the images, with production settings.
- **Requirements:** R2, R3
- **Files:** `infra/caddy/Caddyfile`, `infra/docker-compose.prod.yml` (new), `infra/env/example/{api,worker,tools,db,backup}.env` (new), `infra/env/local-staging-example/` (new, the same five with local values and `BACKUP_ALLOW_SAME_FS=1`), `infra/scripts/gen-secrets.sh` (new), `.gitignore`, `scripts/check-compose.mjs` (new), `scripts/check-compose.test.mjs` (new), root `package.json` (`infra:check`)
- **Approach:**
  - Caddy follows DEPLOYMENT section 2:
    - the site address comes from the environment (`tls internal` locally);
    - `/api/v1/*` goes to `api:4000`;
    - the SPA fallback;
    - a long cache for `assets/*`, and no cache for `index.html`, `sw.js` and `manifest.webmanifest`;
    - HSTS, nosniff and a referrer policy.
  - The compose:
    - postgres 17, pinned, with the `pgdata` volume and no `ports`, reading `db.env`;
    - api (`api.env`) and worker (`worker.env`) with the NAS bind mount, `restart: unless-stopped`, healthchecks and json-file logs with rotation;
    - the worker also gets its `security_opt` seccomp and the backup status folder mounted read-only;
    - `migrate` and `tools` (`tools.env`) under the `tools` profile;
    - `clamav` under the `scanner` profile, and `mailpit` under the `local` profile.
  - `TRUST_PROXY` is the Caddy network (D-072).
- **Tests:**
  - unit (`check-compose.test.mjs`, run by `pnpm infra:check` with `node --test`, on the real compose and env examples):
    - postgres publishes no port;
    - api and worker set `NODE_ENV=production`;
    - the api service reads only `api.env`, and that file names no superuser, migrator or worker password;
    - no service sets `OTP_DUMMY_ENABLED`, `OTP_DUMMY_CODE`, `RATE_LIMITS_RELAXED` or a seed command;
    - `BACKUP_ALLOW_SAME_FS` appears only in the local-staging example;
    - every service has a non-root user, or is Caddy, postgres, ClamAV or Mailpit;
    - every long-running service has a healthcheck and a restart policy;
    - the env examples hold placeholders only;
    - the check fails on a fixture that publishes 5432.
  - manual (recorded):
    - `gen-secrets.sh` and `docker compose -p css-erp-staging -f infra/docker-compose.prod.yml --profile local up -d` bring every service healthy;
    - https://localhost opens the sign-in page.
- **Done when:** `pnpm infra:check` passes, and the local staging runs healthy with the API answering `readyz` `pass`.
- **Depends on:** U1, U5
- **Size:** M
- **Risk area:** none
- **Status:** done

### U8. Encrypted backups, retention and the restore drill
(U8 comes before U7, because the release takes a backup first.)
- **Goal:** Every night the data and the new permanent files are saved encrypted elsewhere, and a monthly drill run by IT proves a restore works and how long it takes.
- **Requirements:** R5, R6
- **Files:** `infra/scripts/backup.sh`, `infra/scripts/restore.sh`, `infra/scripts/restore-drill.sh`, `infra/scripts/prune-backups.sh` (new), `infra/cron/css-erp.cron` (new: the nightly backup and prune only), `docs/ops/RUNBOOK.md` sections 1 and 2
- **Approach:**
  - `backup.sh`:
    - pipes `pg_dump -Fc` to `age -r <recipient>` into `<target>/db/<UTC stamp>.dump.age`;
    - selects the files as in Technical decisions and writes each to `<target>/files/<key>.age`;
    - writes the `backup-last-success` marker, an exit code and a log line.
  - `prune-backups.sh` keeps 14 daily, 8 weekly (Sundays) and 12 monthly (the 1st) dumps.
  - `restore.sh <dump.age> <identity file> <database>` restores into a new database. With `--files` it also decrypts the mirror into a folder.
  - `restore-drill.sh --identity <file>`:
    1. restores the newest dump into `css_erp_restore_drill`, and 50 sampled files into a scratch folder, and refuses any other database name;
    2. compares the live row counts recorded in the marker, and the sampled files' sizes with their `files` rows;
    3. writes `drill-last-success` with the time taken.

    A `trap` drops the scratch database and removes the scratch folder and the identity file's copy, on success and on failure.
- **Tests:**
  - `prune-backups.sh --self-test`: a year of dated dumps leaves exactly the 14 + 8 + 12 chosen (less the overlaps), and the newest is always kept;
  - shellcheck;
  - local staging with a demo-sized database:
    - a backup, then the drill, passes;
    - an export file and a quarantined file are not in the mirror;
    - a dump encrypted to another key fails the drill with a clear message, and the scratch data is gone afterwards;
    - a second backup the same night copies no file twice.
- **Done when:** the drill passes on the local staging, and the time it took is written in RUNBOOK section 2.
- **Depends on:** U1, U6
- **Size:** L
- **Risk area:** personal data
- **Status:** done

### U7. Release, smoke and rollback scripts
- **Goal:** A release is one command. It goes back by itself before the migration, and after the migration it stops safely and names the ways back.
- **Requirements:** R4
- **Files:** `infra/scripts/release.sh`, `infra/scripts/smoke.sh`, `infra/scripts/rollback-migration.sh` (new, `<settings> <tag> <migration>`), `docs/ops/DEPLOYMENT.md` sections 3 and 5
- **Approach:** `release.sh <env-dir> <tag>` runs:
  1. a preflight: the env files at mode 600, the compose config valid, free disk, the recipient key present;
  2. `backup.sh` (skipped with `--no-backup` only on a first install);
  3. the image build or load, tagged;
  4. stop the api and the worker; start postgres and wait for it;
  5. `roles.sql` and `logins.sh` as the superuser;
  6. `migrate` (`pnpm db:migrate` as the migrator);
  7. `roles.sql` again;
  8. `up -d api worker web` with the new tag, then waiting for readiness;
  9. `smoke.sh`.

  On failure:
  - a failure in steps 1–5 starts the previous tag again and exits non-zero;
  - a failure in steps 6–9 leaves the api and the worker stopped, prints the two ways back (`rollback-migration.sh` for this release's migrations, or `restore.sh` with step 2's dump) and exits non-zero.

  `smoke.sh` checks:
  - `livez` and `readyz` answer `pass`;
  - `/` serves `index.html` with `no-cache`, and `/assets/*` is immutable;
  - `GET /api/v1/public/settings` answers 200, and `GET /api/v1/auth/me` answers 401;
  - no `@example.org` user exists (BD-49);
  - the worker's Chromium sandbox check passes.

  `rollback-migration.sh <name>` applies that migration's `down.sql` through the tools image, then `prisma migrate resolve --rolled-back`.
- **Tests:**
  - shellcheck on every script (CI);
  - local staging:
    - a release of the current tag passes;
    - a release with a broken preflight (a missing env file) starts nothing new and exits non-zero, and the previous API is still serving;
    - a release whose new API image exits at start leaves the api and the worker stopped and prints both ways back;
    - `rollback-migration.sh` on the newest migration, then a release of the previous tag, serves again, checked by `prisma migrate status`;
    - the cleanup jobs run without error under the worker login.
- **Done when:** the local runs behave as written, with their output kept in the PR.
- **Depends on:** U3, U6, U8
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U9. The operations check
- **Goal:** The IT team and the Monitoring Team hear about a down API, a filling disk, a stuck queue or a missing backup or drill before users do.
- **Requirements:** R11
- **Files:**
  - `apps/api/src/jobs/ops-check.ts` and `ops-check.spec.ts` (new); `consumers.ts`, `worker.ts` and `container.ts`;
  - `apps/api/src/config/env.ts` (`OPS_ALERT_EMAIL`, `OPS_API_URL`, `BACKUP_STATUS_DIR`, and thresholds with defaults);
  - `apps/api/test/integration/ops-check.test.ts` (new);
  - `packages/shared/src/i18n/messages/{bn,en}/notifications.json`;
  - `docs/architecture/NOTIFICATIONS.md`.
- **Approach:** A cron job on the maintenance queue every 15 minutes, as `storage-stats.ts` is. Each check returns ok or a problem:
  - the `readyz` fetch;
  - the `statfs` free percent of `STORAGE_ROOT` and of `BACKUP_STATUS_DIR`;
  - the pg-boss queue sizes;
  - the markers' first-line times: a backup older than 26 h, a drill older than 35 days.

  A problem raises `ops_alert` through the delivery's existing path, with the kind in its data, and sends an email to `OPS_ALERT_EMAIL`. A throttle row per kind keeps this to once in 6 hours. A recovery sends nothing.
- **Tests:**
  - unit:
    - each threshold at, below and above its limit;
    - the throttle: a second problem within 6 hours sends nothing, and after 6 hours it sends again;
    - a missing or unreadable marker counts as a problem.
  - integration:
    - with a fake readiness URL answering 503, the job writes one `ops_alert` for the Monitoring Team and one email in the delivery queue;
    - a second run in the same window writes none;
    - with every check fine, the job writes nothing.
  - existing: `consumers.spec.ts` covers the job registration; extend it with the new kind.
- **Done when:** the tests pass, and the local staging with the API stopped delivers one alert email to its Mailpit.
- **Depends on:** U6, U8
- **Size:** M
- **Risk area:** none
- **Status:** done

### U10. The staging drill in CI
- **Goal:** Every pull request proves on a fresh runner that the images deploy, start, take a first admin, back up and restore.
- **Requirements:** R12
- **Files:** `.github/workflows/ci.yml` (job "Production images and staging drill"), `infra/scripts/staging-drill.sh` (new)
- **Approach:** `staging-drill.sh` chains:
  1. `gen-secrets.sh` (the local-staging examples and a throwaway `age` key pair);
  2. `release.sh --no-backup`;
  3. `admin:bootstrap` through the tools image;
  4. the password set through the printed link with curl, and a sign-in;
  5. `backup.sh`, then `restore-drill.sh` with the throwaway key;
  6. the BD-49 check.

  The CI job is set up as in Technical decisions, "The CI drill", and runs shellcheck and `pnpm infra:check` first.
- **Tests:** the job itself, green on the pull request. One red run on purpose (a broken smoke check) shows that the job fails.
- **Done when:** the job is green on the pull request and runs in under 15 minutes.
- **Depends on:** U4, U7, U8, U9
- **Size:** M
- **Risk area:** none
- **Status:** done (the job's first green run waits for the push)

### U11. Operations documents and the IT team's guide
- **Goal:** The IT team can install, release, back up, restore and watch the ERP from the documents alone.
- **Requirements:** R13
- **Files:**
  - `docs/ops/DEPLOYMENT.md`: sections 1, 3, 5, 6 and 7 complete, and the status line;
  - `docs/ops/RUNBOOK.md`: daily and weekly operations, the restore and the monthly drill with the key, the first admin, the release's two ways back, and the key handling;
  - a Bengali section "IT টিমের জন্য সংক্ষেপে" in both of them;
  - `README.md` ("Staging on a fresh machine");
  - `docs/ops/PILOT_GO_LIVE_CHECKLIST.md`: section 1 items 1.2–1.4 built, and the backup and restore checks naming the scripts;
  - `CLAUDE.md`: the map and commands for `infra/` and `docker/app/Dockerfile`;
  - `docs/STATUS.md`.
- **Approach:** Follow the style of the existing sections. Commands go in code blocks, and environment names are given without values. The Bengali section follows ae-bangla-copy, with English digits.
- **Tests:** `pnpm docs:check`; a read-through check that every command in the guide exists in a script or in `package.json`.
- **Done when:** the documents describe each script and the checklist points to them. Nothing in T3.0's sections is left as an outline.
- **Depends on:** U10
- **Size:** M
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped. The scores were one by one 10, grouped 7 + 10 = 17 and all at once 0; N is over 4, so one by one's score goes to grouped.
- **Signals:** N 11, L 2,050, R 5, Fd 3 (U1, U6, U8), C 7 (U1 → U5 → U6 → U8 → U7 → U10 → U11), P 5
- **Order of building:** U1, U2, U3, U4, U5, U6, U8, U7, U9, U10, U11.
- **Checkpoints:**
  - **C1** after U1: a foundation (the decision that U2, U5, U6 and U8 follow).
  - **C2** after U2: a risk unit (file storage).
  - **C3** after U3: a risk unit (database roles).
  - **C4** after U4: a risk unit (auth: an account made outside the app).
  - **C5** after U5: a new pattern (the production images).
  - **C6** after U6: a foundation of U7, U8 and U9, and a new pattern (Caddy and the production compose).
  - **C7** after U8: a risk unit (personal data in backups), a foundation of U7, U9 and U10, and a new pattern.
  - **C8** after U7: a risk unit (migrations in a release) and a new pattern (the release scripts).
  - **C9** after U10: a new pattern (the CI drill). It also reviews U9.
  - **C10** after U11: the end. This last checkpoint also runs the whole-branch `ae-check.mjs`.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm docs:check`
- `pnpm --filter @css/api exec vitest run --config vitest.db.config.mts test/integration/{roles,db-logins,admin-bootstrap,ops-check}.test.ts`
- `pnpm --filter @css/api contract:coverage` and `pnpm --filter @css/api authz:matrix` (no route changes are expected; both must stay green)
- `pnpm infra:check`
- shellcheck: `docker run --rm -v "$PWD:/mnt" koalaman/shellcheck:stable infra/scripts/*.sh infra/db/*.sh`
- `docker build -f docker/app/Dockerfile --target {api,worker,tools,web} .`
- `bash infra/scripts/staging-drill.sh` on this machine (local staging), then the CI job
- `pnpm e2e` once at the end: no screen changes are planned, so the existing suite must stay green

## Risks and rollback
- **Migrations:** the plan adds no migration. `roles.sql` changes only grants and is re-applied idempotently. A grant that turns out too narrow shows as a failing job in the staging drill, not in production.
- **Database logins:** if the per-process logins break something on the real server, the IT team can point the api and worker files at the migrator login for one release while the grant is fixed. RUNBOOK documents this as an emergency step, not a default.
- **First admin:** the command refuses once a Main Admin exists, so a repeat cannot create a second owner. A leaked link expires as every invite does, and the Admin can make a new one.
- **Backups:**
  - If the private key is lost, every backup is unreadable. RUNBOOK asks for two copies kept apart, and the monthly drill proves the key still opens them.
  - The drill refuses any database name but `css_erp_restore_drill`, so it never writes to the live database.
- **The staff accounts split:** the existing `/users` tests guard the creation, the email and the route audit, unchanged.
- **Windows and line endings:** `.gitattributes` keeps LF everywhere, so the scripts run unchanged on the Linux server.
- **EICAR:** the EICAR test string is never committed, because Windows Defender would quarantine the file. The manual ClamAV check builds it in memory.

## Definition of done
- All units done and their tests pass
- Verification commands pass, including the staging drill locally and in CI
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed
- The go-live checklist's section 1 shows items 1.2–1.4 built, and 1.1 waiting only for the servers

## Progress
- **Branch:** `chore/deployment-staging-backup`
- **Updated:** 2026-12-09 18:30
- **Next:** C10: `ae-test` and `ae-review` on the commits since C9 (U11), and the whole-branch `ae-check.mjs` with no scope flag; then the final report, and the push only on the owner's yes
- **Reviewed through:** C9 at 4857702f
- **Uncommitted:** none
- **Notes:** build order U1, U2, U3, U4, U5, U6, U8, U7, U9, U10, U11. In U11, update STATUS's D-059 known-issue line: D-224 drops MinIO from production. U2 manual check (2026-12-09, clamav/clamav:stable on 127.0.0.1:13310): a 24,881-byte JPEG `clean`, the test signature built in memory `infected`, a 30 MB buffer `clean`; the container was removed after. Owner in chat 2026-12-09: the API code deletes and rewrites working-copy rows in nine tables outside D-106 (application_answers, application_scores, sync_batches, expense_items, field_options, form_fields, form_sections, media_work_members, project_quotas); the owner chose to grant css_app DELETE on exactly these nine, recorded in D-224 with U3. The security review noted NODE_ENV defaults to development: U6's compose sets NODE_ENV=production for staging too. U3 changed the release order of Technical decisions: `logins.sql` (made by `logins.sh`, which also creates the group roles) runs before the migration, and `roles.sql` only after it, because `roles.sql` grants on tables an empty database does not have yet; no default privileges are used, since `roles.sql` runs after every migration. U4: the command takes `--name` and `--designation` (an official has one display name and a designation), not `--name-bn`/`--name-en`; the account stays pending until the link is used. With no system actor on a production database, the account's own id is the creator of its row, role and link, and `user.bootstrapped` has no actor. `--renew` was added for a link that lapses before IT hands it over, only while the Admin is still pending. `locations:sync` on css_erp_dev: 0 inserted, 5613 unchanged. U5: the image checks are `CHECK_DATABASE_URL=<url> infra/scripts/image-check.sh <tag>` (U10's CI job calls it); `pnpm deploy` runs online because the lockfile's supply-chain check reads registry metadata; Caddy listens on 8080/8443 inside its container (the official binary has the bind capability only as permitted, not effective), so U6 publishes 80/443 onto those; the seccomp profile is Playwright's own (v1.64.0, Apache-2.0); `.dockerignore` now leaves out every `.env` at any depth and all test output (a 440 MB `test-results/` had entered the context). U6: each deployment also has a `compose.env` (image tag, folders, site address, the frontend /29 that is `TRUST_PROXY`), given with `--env-file`, beside the five per-process files; Caddy writes its own HTTP-to-HTTPS redirect, since its automatic one would name the inside port 8443; its health check listens on 8081 inside the network; Mailpit's page is `CSS_MAILPIT_PORT` (18025 locally, beside the development Mailpit on 8025); ClamAV's stream limit is raised to 210M for the 200 MB videos; `OTP_DUMMY_ENABLED` is left out of the examples (default off) so `infra:check` refuses the name anywhere; the local staging copy runs as compose project `css-erp-staging` with its settings in the ignored `infra/env/local-staging/` of this worktree; a browser needs a hosts entry for `staging.css-erp.test`, so the check was made with curl `--resolve`. C6 review: Caddy refuses framing, answers 404 for a removed hashed file, and filters its default logger too; the NAS and status binds have `create_host_path: false`, which Docker Desktop on Windows does not honour (it created the missing folder), so U7's release script must refuse to start unless a marker file (`.css-erp-storage`) exists in `CSS_STORAGE_DIR`, and must refuse a settings folder that still holds a `<...>` value (the API would start with `SMTP_PASSWORD=<...>`); two deployments on one host need different `CSS_FRONTEND_SUBNET`s; gen-secrets removes a half-made folder and refuses a leftover placeholder; CI's gitleaks flagged a made-up hex secret in a test, so test fakes are plain words. U8: `age` 1.4.0 installed on this machine with winget on the owner's yes (2026-12-09); each settings folder's `compose.env` names `COMPOSE_PROJECT_NAME`, so every script reaches the deployment with `--env-file` alone; the row counts of eight never-deleted business tables are taken before and after the dump and the drill checks the restored count lies between them (`infra/scripts/row-counts.sql`); the mirror is idempotent (a file is skipped when its `.age` exists), so a file cleared by the scan after a night is taken the next night; on Windows the drill needs `TMPDIR` set to a Windows path, since the Windows `age` cannot open Git Bash's `/tmp`; the rehearsal on the local staging copy: first backup 77 objects in 28 s, drill 7 s restore and 50 files checked, second night 2 new and 77 held, a dump to another key refused clearly with nothing left behind, prune kept the newest of the day, `restore.sh --files` identical to the NAS except the infected and pending files; the test keys and target are in the session scratchpad, not the repository. C7 review (one security reviewer on top of the T0 pack, since the unit is a personal-data risk): `restore.sh` refuses to start until the seven roles exist (proven on an empty PostgreSQL: without `logins.sh` the restore stops at the first owner, with it the dump restores whole), so the RUNBOOK runs the logins before a restore; `umask 077` for decrypted files; signals run the cleanup; a stale lock with an ended process is taken over; a crash's cut mirror files are written again; the Docker-disk guard fails closed; `files_not_cleared` in the marker for the monitoring; `files` left out of the drill's counts because drafts and unclaimed public photos are hard-deleted; the owner decided in chat that the mirror keeps every file for ever (D-224 item 10), so an erasure request reaches the backup only by hand. U7: `rollback-migration.sh` takes the failed release's tag, because only its tools image holds the new migration's `down.sql`; it runs the `down.sql` and marks `_prisma_migrations.rolled_back_at` in one transaction as the migrator (`prisma migrate resolve --rolled-back` accepts only a failed migration, found when the first try left the migration counted as applied); the release found two faults of U5's tools image, a literal `\n` in the Dockerfile's API clean-up line and pnpm 12's check before each script trying to reinstall the root-owned dependencies (`ENV pnpm_config_verify_deps_before_run=false`; `npm_config_` is not read), and every script now hands Docker the Windows form of its folder (`pwd -W`), since `docker compose config` opens the file by that path; on Windows `TMPDIR` must be a Windows folder for curl and `age`; the NAS marker `.css-erp-storage` is written once by IT. C8 review (security and logic reviewers on top of the T0 pack, since the unit is a migration risk): the logins' SQL is written to a file in the checks, so a refused `db.env` stops there and not silently inside a pipe; `roles.sql` runs only after the migrations and comes from the new tag's tools image (the checked-out file could name tables an older database lacks); the backup is taken after the API and the worker stop and kept in `pre-release/`, out of the nightly retention; one release at a time (`.release-running`); a failed read of the applied migrations or a failed stop is said plainly; the tag is recorded in its own stage; `rollback-migration.sh` leaves out a `down.sql`'s own `BEGIN;`/`COMMIT;` lines (one `down.sql` has them), refuses an empty file, counts a restarting API as running, and raises when the record matches no row; rehearsed again: a release of `local`, the broken tag over an undone migration naming it with its command, that command, and the release of `local` applying it again. U9: the check's notice has its own key `ops_check` (in-app to the Monitoring Team, email to `OPS_ALERT_EMAIL` as an outbox row without a recipient account), since `ops_alert`'s text and link are the failed deliveries'; the six-hour throttle reads the problem's own notices of the window by their coalesce key under a per-problem advisory lock, so no throttle table or migration was needed; a missing or timeless marker is its own problem (`backup_missing`, `drill_missing`); `problem` joined the in-app parameters (bilingual, names no person); `OPS_API_URL` is set in the compose file (`http://api:4000`) and `OPS_ALERT_EMAIL` in `worker.env`; on the local staging copy with the API stopped, the 22:15 check delivered one email (`CSS ERP: সার্ভারে সমস্যা`) to Mailpit, the address given by a scratch compose override so the generated settings stayed untouched; that copy has no Monitoring Team account, so no in-app row there. U10: the drill runs in its own compose project (`css-erp-drill`, or `DRILL_PROJECT`) and folder, with its ports and subnet settable, so it never touches a running staging copy, and removes both at the end (`DRILL_KEEP=1` leaves them); a write to the API must carry the app's own `Origin` (the first local run was refused without it); the containers run as the image's `node` user (uid 1000), so the drill opens the stored files' folder to it, and the backup and drill markers are now written mode 644 (the drill's `umask 077` made `drill-last-success` unreadable to the worker, whose operations check would then have reported the drill missing every six hours) — U11 must tell IT to give the NAS share to uid 1000 and the status folder read access for it; on this machine the drill took 128 s on the `local` images, and on the `broken` tag it failed with both ways back printed and nothing left behind; shellcheck is not installed here, so the CI job is its first run; the Docker actions are pinned to setup-buildx v4.4.1 and build-push v7.4.0 (both released 2026-09). C9 (T2, three reviewers; no P0 or P1 held up: the scanner's three password leads are the runner's throwaway database and a generated drill password, and the cache-poisoning lead was lowered because the job publishes nothing): the job's setup-node cache is off anyway, so the standards check stays clean; an unreadable disk is now its own problem `disk_unreadable` with the path, instead of a false "0% free"; a problem counts as told only when a Monitoring Team account got it or an alert address is set, and otherwise the worker logs an error; the IT address's email is written by `NotificationService.emailAddress`, which shares the outbox write with `publish`; a production worker without `OPS_API_URL` warns at start; the drill refuses a tag with anything but letters, digits, dot, dash and underscore; the comments name document parts by their heading. U11: the image sizes measured on this machine (api 621 MB, worker 2.09 GB, tools 2.39 GB, web 98 MB); a release tag is the date and the commit; the IT team gives the NAS share to uid 1000 and keeps the status folder (root's, mode 755) on the backup disk; the backup key's two offline copies, and the old private key kept for good because the files mirror is never encrypted again; STATUS's D-059 line is closed by D-224.
