---
title: Load test and low-cost phone check before the pilot (T3.4)
type: chore
status: in-progress
source: brainstorm
date: 2026-12-07
doc_review: 2026-12-07
---

# Load test and low-cost phone check before the pilot (T3.4)

## Goal

Before the field pilot the department knows from measurement, not from a guess, whether a distribution day with 2,000 volunteers at work stays inside the response-time targets, which requests were slow and are now fixed, and how long a volunteer's low-cost phone on 3G waits. The answer is a report with numbers, the scripts that produced them and the fixes they led to.

## Problem

Phase 3 puts real volunteers on the system, and nothing on the field paths has been measured under concurrency:

- `docs/testing/PERFORMANCE.md` measures the list services one call at a time (`perf:lists`, `perf:exports` on `css_erp_perf`). The sync batch, the upload sessions, the day's distribution rows, the lookup and the application submit have no number at all. No k6 script exists and k6 is not installed.
- NFR-02 asks for 2,000 virtual users over 30 minutes on the distribution-day mix, an error rate below 0.5 % and the p95 targets NFR-04 to NFR-07 (lookup 300 ms, submit 500 ms, sync batch of 50 records 2 s, the day's bulk save of 50 rows 1 s).
- The rate limits of the field classes are marked in `apps/api/src/rate-limit/rate-limit.ts` as proposals to tune before the pilot (`default`, `sync`). The sign-in allows 10 a minute and 100 an hour from one address, and the lookup 120 a minute from one address; volunteers on one mobile carrier may share an address.
- The first visit of a phone on the 3G profile of NFR-16 measured 6.7 s to interactive on 2026-11-07, against 5 s. The installed case NFR-16 names was never measured: Lighthouse bypasses the service worker's cache.
- The first route is 377.9 KB gzip of the 400 KB budget (NFR-15, D-154), so the budget holds; D-154 names the date pickers' provider (about 40 KB) as the part still to leave it.
- The task says "against staging", and section 2 of the NFR document measures "at the API from the organization's server". Staging does not exist: T3.0 waits for the server's details.

## Requirements

### Load scenarios

- **R1** k6 scenarios in the repository play the distribution-day mix as a volunteer's phone does it: the sign-in, the cached data set, the day's distribution opened, the day's rows saved through the sync batch with their photos through the upload sessions, identity lookups and application submits.
- **R2** The mix is written down with its numbers and where each comes from (rows, photos, lookups and submits per volunteer, the pacing over the 30 minutes), so a reader can judge whether it is a real day; a photo has the size NFR-25 allows.
- **R3** One command runs the scenarios against any address; the address and the accounts' secret are handed in from outside, and the repository holds no secret.
- **R4** A load data set gives 2,000 volunteer accounts that can sign in, each assigned to a session at work with approved applications and a received package, on top of the volume of the measurement data set (2,000,000 beneficiaries); it lives in a database of its own, never changes `css_erp_dev`, `css_erp_test` or `css_erp_perf`, and is refused under `NODE_ENV=production`.
- **R5** A short run with a few users proves the scripts before any full run: every request of the mix answers its success status and its body is checked; a full run is reported only after it.
- **R6** A full run of 2,000 virtual users over 30 minutes, with the worker consuming the photo queue beside the API, reports per action the p95 against its target, the error rate against 0.5 %, the requests a second, and what the API process, the worker and PostgreSQL used (processor, memory, connections, the queue's backlog).

### Findings and fixes

- **R7** For every request of the mix and of the volunteer's screens the SQL statements of one call are counted; each request whose count grows with its rows is listed and fixed, or listed as remaining with its reason.
- **R8** Every query changed and every index added carries its query plan before and after in the report; an index arrives as a migration with its `down.sql`.
- **R9** A fix changes no behaviour, contract, permission or validation, and the existing tests stay green; whatever needs more than that (a cache that shows older figures, a contract change, another limit) is a proposal to the owner in the report and is not built.
- **R10** The report shows what the real rate limits do to the mix, also with many volunteers behind one address, and proposes values for the classes the code marks as proposals and for any limit that would stop an honest volunteer on the day; no limit changes without the owner's decision.
- **R11** No check is switched off to gain speed: a run may use only the test switches that production refuses at start, and the report names the switches of each run.

### The phone's payload and 3G

- **R12** The bundle is analysed for the volunteer's path: what the first route, the home, my projects, the day's distribution and the application form each load when nothing is cached (gzip), and their largest parts.
- **R13** The first route is made smaller where the measurement shows a gain and no feature is removed; the date pickers' provider leaves it, the number after it is reported, and the lower budget is offered to the owner.
- **R14** The image handling of the volunteer's path is checked by measurement: a photo taken on the phone is within 300 KB and 1,600 px before its upload, and a list draws thumbnails, never whole photos; a miss is fixed or listed.
- **R15** NFR-16 is measured on the emulated profile (1.6 Mbps, 300 ms, the processor slowed four times) for the volunteer's home after the install, through the service worker's cache, and for the cold first visit, by a command anyone can repeat.
- **R16** The steps for a real 2 GB Android phone are written in Bengali in the device checklist (install, the time to open, the day's distribution with 50 rows, a photo, the memory) with a table for the results; they are not carried out in this task.

### Report

- **R17** A report in `docs/testing/` lists the findings by severity, each with what was found, its number, and whether it is fixed or remains; it states the machine of the run, calls the numbers a local measurement, says what is run again on staging, and leaves NFR-02 unpassed.
- **R18** The documents the work touches are updated in the same change: `PERFORMANCE.md`, the load section of `TEST_STRATEGY.md` (where the scripts live and how they run), the readiness step of `RUNBOOK.md`, the NFR document where a status changes, `STATUS.md` and `DECISION_LOG.md`.

## Scope

- In: the k6 scenarios and their data set; one smoke run and the full run on this machine; the statement counts, query plans, the fixes inside R9 and their migrations; the bundle analysis and the first route; the image check; the emulated 3G measurement; the Bengali phone steps; the report and the documents.
- Out (not now):
  - Staging and the deployment (T3.0), and the run on the organization's server that closes NFR-02.
  - The check on a real phone: none is at hand; it stays open before the pilot.
  - The officials' load beside the volunteers' (dashboards, exports, review queues); the whole system is measured in Phase 6.
  - A cache or a counter that changes how fresh a figure is, a changed rate limit, a changed contract: proposals only.
  - Tuning PostgreSQL's settings for production: the report recommends, T3.0 sets.
  - iPhone measurements.
  - Removing the leftover test databases on the development server (254 `css_erp_test_*` databases were found there on 2026-12-07); reported, not touched.

## Key decisions

- **The load test runs on this machine now, and again on staging after T3.0** (owner, in chat, 2026-12-07): slow queries are found before the pilot and the server's size can be reasoned from numbers; the local run does not pass NFR-02. Governs R3, R6, R17.
- **k6 2.4.0 is installed with winget by Claude** (owner, in chat, 2026-12-07): the tool the constitution's §14 names; AGPL-3.0, run beside the code, never linked into it or shipped. Governs R1.
- **No 2 GB phone now: emulation and written steps** (owner, in chat, 2026-12-07). Governs R15, R16.
- **The first route is already inside its budget, so the bundle work goes on only where it is measured to help and removes no feature** (Claude's reading of D-154 and of the owner's rule that size never cuts a feature; change it if wrong). Governs R13.
- **Fixes stay inside "no behaviour changes"; the rest is proposed** (Claude's reading of the constitution's §2 and of the task's last sentence). Governs R9, R10, R11.
- The owner's three answers are recorded in `docs/DECISION_LOG.md` under the next free number (D-218 on 2026-12-07; checked again on `develop` when the work starts) before any implementation.

## Success criteria

- The smoke run is green and one full run of 2,000 virtual users over 30 minutes ended and is reported.
- Every target missed in the local run has a finding with a severity, and either a fix with its number after or a named remaining item.
- `pnpm test`, `pnpm lint`, `pnpm typecheck` and `pnpm docs:check` pass after the fixes, and the first route is lower than its number before the task.

## Technical decisions

- **Stack profile: nothing joins the product** (ST-40, ST-43). k6 is a program on the machine, not a dependency of a package; its scripts are plain JavaScript modules in `tests/load/`, the folder `docs/testing/TEST_STRATEGY.md` already names. `CLAUDE.md` gains one stack line for it and the commands; every other tool is already in the repository (Prisma query events, Supertest, Playwright with a CDP session, sharp, `bundle-report.mjs`).
- **The load database is `css_erp_perf_load`, a copy of `css_erp_perf`** made with `CREATE DATABASE … TEMPLATE` (3.2 GB on 2026-12-07, 47 GB free). The name passes `checkPerfDbAccess` of `apps/api/src/config/db-guard.ts` through `PERF_DATABASE_URL` with no change to the guard, and the load script refuses any other name, so `css_erp_perf` itself is only read as the template: the newer migrations and the job queue's schema are applied to the copy alone. Governs R4.
- **The 2,000 accounts share one Argon2 hash** computed once from `LOAD_PASSWORD` (at least 16 characters, a fresh random value for each build of the data set), which the person running the test sets in the shell; no password is written to the repository, a log or the report (the seed's pattern: `apps/api/seed/sets/demo/index.ts`, `hash(…, ARGON2)`). The accounts exist only in the load database. Governs R3, R4.
- **The load server is the built API and its worker, started like the E2E server** (`apps/api/scripts/e2e-server.ts`), but it never recreates its database: `NODE_ENV=test`, `JOBS_INLINE=false` with the worker on the `photos` queue, the NAS driver on a folder under the system's temporary folder (the driver production will use, D-168), `LOG_LEVEL=info` as in production, fresh random secrets at each start, and `AUTH_COOKIE_SECURE=false` because k6 speaks plain HTTP to this machine. It sets no dummy OTP (the sign-in asks for none) and neither relaxed switch. Governs R6, R11.
- **The load server listens on 127.0.0.1 only.** The API listens on every network interface today (`server.listen(env.PORT)` in `apps/api/src/server.ts`), and a server holding 2,000 accounts with one password must not be reachable from the network; the API gains an optional listen address whose default is today's behaviour, and the load server sets it. Governs R11.
- **The scripts refuse a target that is not this machine** unless `LOAD_ALLOW_HOST` names that host exactly, so a mistyped address cannot send 2,000 users at a shared server; the run on staging sets it on purpose. Governs R3.
- **The real rate limits stay on in the main run.** `TRUST_PROXY` keeps its default `loopback`, so k6 on this machine plays the proxy and hands each virtual user its own address in `X-Forwarded-For`, as 2,000 phones would arrive through Caddy. A second, short run groups many users behind one address to show what the address windows do (the sign-in's 10 a minute, the lookup's 120 a minute). `RATE_LIMITS_RELAXED` is used only if the main run cannot be made otherwise, and then the report says so. Governs R10, R11.
- **Each virtual user is one volunteer with one session**: the access token in memory, the refresh cookie in k6's cookie jar, a refresh when the token ends, an `Origin` header on every write (`originCheck` in `apps/api/src/http/security.ts`), its own `Idempotency-Key` and `clientUuid` per write. Governs R1.
- **A photo is a real JPEG made unique per upload**: the seed writes one photo of the NFR-25 size with sharp into an ignored data folder, and the script changes a comment segment inside it, because the finalize step checks the type by its first bytes and its SHA-256 and refuses a file the project already holds. Governs R1, R2.
- **Statements are counted in process, not under load**: the real app (`createApp` on `createContainer` with a Prisma client that emits query events, the override `apps/api/scripts/perf-lists.ts` lines 44 to 51 already uses) answers each request of the mix through Supertest at two sizes, and a count that grows with the size marks an N+1. The slowest statement is run again under `EXPLAIN (ANALYZE, BUFFERS)`, as `perf:lists` does. Governs R7, R8.
- **The API's connection pool is the pg default of 10** (`apps/api/src/core/prisma.service.ts` sets none). If the baseline shows requests waiting for a connection, the pool gets a setting with today's value as its default, and the report recommends the value; the development PostgreSQL allows 100 connections and is not reconfigured. Governs R6, R9.
- **An index arrives by a Prisma migration with a hand-written `down.sql`** (DB-MIG-01, DB-MIG-02, DB-MIG-07; `CLAUDE.md` asks for the `down.sql`), following the repository's existing index migrations; `docs/database/DATABASE_SCHEMA.md` follows.
- **The date pickers' provider moves from the root provider into the date pieces** (`apps/web/src/ui/templates/asf/components/ui-provider.tsx` mounts `LocalizationProvider` with the Day.js adapter for every page; `pickers.tsx` already imports it). Pages keep importing the same names from `@/ui`. The change to a kit file is recorded where the app records its additions (`src/ui/templates/asf/local.json`), so a kit upgrade does not undo it. Governs R13.
- **The 3G measurement is a Playwright run on Chromium with a CDP session**, extending `throttle3g` of `apps/web/e2e/support/offline.ts` with the NFR-16 profile (1.6 Mbps, 300 ms) and `Emulation.setCPUThrottlingRate` 4, against `vite preview` with the service worker in control (as `e2e/shell.spec.ts` gets it). It has a Playwright configuration of its own (`apps/web/playwright.measure.config.ts`, test folder `measure/`), because `playwright test` runs every project of the default configuration; its servers are the E2E API (`e2e:server`, demo accounts) and `vite preview` of the production build on a port of its own. Governs R14, R15.
- **Tests for the tools** (TS-20): the pure parts (the database name check, the mix's arithmetic if any is shared) get Vitest tests; the k6 scripts are proven by their smoke run, whose checks assert every answer, and the measuring scripts by their run. A fix of U7 gets a failing-first test of the statement count or of the unchanged answer (TS-21, TS-24).
- **The code carries no ID of this plan, of a rule or of a decision** (ORG-CMT-10, ORG-CMT-50): comments and test names say the meaning in words.

## Implementation units

### U1. The decision and the stack line
- **Goal:** The owner's three answers are in the decision log and the load tool is named in the stack profile before any code.
- **Requirements:** R18
- **Files:** `docs/DECISION_LOG.md`, `CLAUDE.md` (stack profile: one line for k6), `docs/STATUS.md`, `docs/testing/LOAD_TEST.md` (new: the headings only, which U6, U8, U9, U10 and U12 fill)
- **Approach:** The next free D-number on `develop` (fetch first; D-218 on 2026-12-07), written as D-217 was; the stack line in the form of the profile's other lines.
- **Tests:** none (documents); `pnpm docs:check` passes.
- **Done when:** the decision row, the stack line and the report's headings are committed on the work branch.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. The load data set
- **Goal:** `pnpm --filter @css/api load:seed [--fresh]` builds `css_erp_perf_load` with 2,000 volunteers who can sign in and have a day of distribution in front of them.
- **Requirements:** R3, R4
- **Files:** `apps/api/scripts/load-seed.ts`, `apps/api/scripts/load-db.ts` (the database name and password checks), `apps/api/scripts/load-db.spec.ts`, `apps/api/vitest.config.mts` (the unit project reads `scripts/**/*.spec.ts`), `apps/api/package.json` (`load:seed`), `.gitignore` (`tests/load/.data/`)
- **Approach (as built):** `perf-seed.ts` runs under the load database's name, so the copy is built fresh with today's migrations and demo seed instead of a template copy of `css_erp_perf` (whose demo rows are from 2026-10-15 and which a template copy would need without connections); `css_erp_perf` is never opened. Then `jobs:install`'s `installJobs`, then the day in one transaction: 2,000 active approved volunteers of the copied set, one union each, an accepted assignment on the demo iftar session (active, with its published form and package), 20 approved applications each (status `implementation`) from active NID beneficiaries of their union, one dispatch of 20 received in full with its two stock movements; the marker row written last lists the 2,000 user ids, and only those users get the one hash of `LOAD_PASSWORD` (their mobile is the login id). The demo session holds only an empty draft form, so the demo's ready application form is placed on it and published (key `load_application`) through the form service's own `readDefinition`, `writeDefinitionRows` and `nameFormOnComponent`, as the office's placement does. The ids go to `tests/load/.data/accounts.json` and one photo of 240–300 KB at 1,600 × 1,200 to `photo.jpg`; no secret is printed. **Planned (superseded):** As `apps/api/scripts/perf-seed.ts` and `perf-db.ts`: `checkPerfDbAccess` with the fixed name, tagged `$executeRaw` only (the lint rule refuses the unsafe calls), rows by `generate_series`, a settings row written last that marks the set complete. It copies `css_erp_perf` by template (and says plainly when the copy is refused because a connection to `css_erp_perf` is open), then, on the copy alone, applies the newer migrations (`prisma migrate deploy`) and installs the job queue's schema and queues (`jobs:install`, which `css_erp_perf` does not have), then adds: one session at work on the distribution workflow with a published form, its area and its package; 2,000 of the copied volunteers with login ids of a fixed pattern on an example domain, the one hash from `LOAD_PASSWORD`, an active state, an accepted assignment and consent; approved applications for each (the number of the mix, from existing beneficiaries of their unions); a dispatch each, received. It writes the ids the scripts need and one photo of the NFR-25 size into `tests/load/.data/` and prints no secret. It refuses to run without a `LOAD_PASSWORD` of at least 16 characters.
- **Tests:**
  - unit: the name check allows `css_erp_perf_load` on this machine and refuses `css_erp_dev`, `css_erp_test`, `css_erp_perf` itself, another host and `NODE_ENV=production`.
- **Done when:** the command ends with the marker row, a second run without `--fresh` changes nothing, and `css_erp_perf`'s row counts and its list of applied migrations are what they were before.
- **Depends on:** U1
- **Size:** L
- **Risk area:** database (creates and drops a database, raw SQL); accounts with a known password, in a local database only
- **Status:** done

### U3. The load server
- **Goal:** `pnpm --filter @css/api load:server` starts the built API and its worker on the load database with production-like settings and the real limits, and samples what they use.
- **Requirements:** R6, R10, R11
- **Files:** `apps/api/scripts/load-server.ts`, `apps/api/scripts/load-sampler.ts`, `apps/api/package.json` (`load:server`), `apps/api/src/config/env.ts` and `apps/api/src/config/env.spec.ts` (the optional listen address), `apps/api/src/server.ts`, `docs/ops/DEPLOYMENT.md` (section 4: the setting's name)
- **Approach:** As `apps/api/scripts/e2e-server.ts` (child processes, the readiness wait, the clean stop), without its database reset and without the two relaxed switches; `--relaxed` turns `RATE_LIMITS_RELAXED` on and prints that it did. It sets the listen address to 127.0.0.1 and `AUTH_COOKIE_SECURE=false`, and nothing else that production would not run with. The settings it runs with are printed at the start from a fixed list of names (the switches and their values, never a secret) and saved beside the run's results. The sampler writes every 5 seconds to `test-results/load/`: the connections by state from `pg_stat_activity`, the waiting jobs of the `photos` queue, and the processor and memory of the API and worker processes read with the operating system's own tools. It checks the free disk space before starting and removes its storage folder at the stop.
- **Tests:**
  - unit: the listen address is unset by default, takes an IP address and refuses anything else; the start script itself is proven by its run.
- **Done when:** `GET /api/v1/readyz` answers on 127.0.0.1 at the load port and not on the machine's network address, a sign-in as the first load account answers 200 with the real limits on, and the sampler's file has rows.
- **Depends on:** U2
- **Size:** M
- **Risk area:** auth configuration (rate limits, the proxy trust, test switches)
- **Status:** done

### U4. The k6 scenarios
- **Goal:** One command plays the distribution-day mix against an address, and a short run proves every request of it.
- **Requirements:** R1, R2, R3, R5
- **Files:** `tests/load/README.md` (the mix with its numbers and sources, how to run), `tests/load/lib/{client,session,photo,ids}.js`, `tests/load/scenarios/distribution-day.js`, `tests/load/smoke.js`, `tests/load/shared-address.js`, `package.json` (`load:smoke`, `load:run`), `eslint.config.mjs` or `packages/config/eslint.config.mjs` (the k6 globals and modules for `tests/load/**`); as built also `apps/api/scripts/load-seed.ts` (roles, courier office, the address in `accounts.json`) and `docs/testing/LOAD_TEST.md` (the data set paragraph)
- **Approach:** First `winget install --id GrafanaLabs.k6 --exact` (the owner's yes of 2026-12-07). No example in the repository; the request shapes come from the API tests, not from memory: `apps/api/test/integration/{auth,sync-batch,sync-snapshot,distribution-rows,distribution-photos,beneficiary-identity,applications}.test.ts` and the upload tests, the shared schemas (`packages/shared/src/sync/records.ts`, `distribution/requests.ts`, `files/index.ts`, `beneficiaries/requests.ts`), and the phone's own order in `apps/web/src/offline/{sync-engine,photo-queue}.ts`. A virtual user: sign-in, `GET /sync/snapshot`, the day's reads (`/me/projects/{id}/dispatches`, `/stock`, `/remaining`), `POST /sync/batch` with `distribution_row` records in batches of up to 50, the photo of a row through an upload session (create, 256 KB parts, finalize), `POST /beneficiaries/lookup`, an application sent through the batch (`application_draft`, `application_submit`) and one online, a token refresh when due. Each request carries a name tag, a check of its status and body, and a threshold from its NFR target; the run ramps to 2,000 users and holds to 30 minutes. `BASE_URL` and `LOAD_PASSWORD` come from the environment; a `BASE_URL` whose host is not this machine stops the run before its first request unless `LOAD_ALLOW_HOST` names it. The scripts never print a request's or an answer's body or headers. The summary is exported to `test-results/load/` (ignored by git). The README states the starting mix (rows, photos, lookups and submits a volunteer, the share who sign in during the run) with the source of each number (`docs/architecture/OFFLINE_SYNC.md`, the project's limits, NFR-25) and the disk the photos need.
- **Tests:**
  - the smoke run (5 users, 1 minute): every check passes, no request fails; `k6 inspect` reads every script.
- **Done when:** `pnpm load:smoke` is green against the load server, the same command with a `BASE_URL` on another host and no `LOAD_ALLOW_HOST` ends before any request, and `pnpm lint` passes with the new folder.
- **Depends on:** U2, U3
- **Size:** L
- **Risk area:** none
- **Approach (as built):** one iteration per virtual user (`per-vu-iterations`): the sign-ins spread over the ramp, then the steps paced to fill the run. Rows come from the snapshot's waiting list, so a later run saves only rows still waiting; the smoke run takes the last 5 accounts. `shared-address.js` counts the answers refused by a limit (`pnpm load:shared-address`). The seed also gives the load volunteers the role of their type and names a courier office on their dispatches (both missing from the data set and found by the first smoke runs), and writes each volunteer's whole address into `accounts.json` for the new applications.
- **Status:** done

### U5. The statement count
- **Goal:** `pnpm --filter @css/api perf:statements` prints, for each request of the mix and of the volunteer's screens, how many SQL statements one call makes at two sizes, and the plan of the slow ones.
- **Requirements:** R7, R8
- **Files:** `apps/api/scripts/perf-statements.ts`, `apps/api/package.json` (`perf:statements`)
- **Approach:** As `apps/api/scripts/perf-lists.ts`: the query events of a Prisma client handed to `createContainer` as an override, here with `createApp` and Supertest so the whole chain of a request is counted (access check, validation, service, audit). Sizes: a batch of 5 and of 50 records, a volunteer with few and with many applications, a snapshot from empty and from a recent point. Output: statements a call, time, the growth mark, and with `--explain-over <ms>` the plan of the slowest statement.
- **Tests:** none in Vitest (a measuring script); proven by its run on the load database.
- **Done when:** the table prints for every request of the mix and the home, my projects, the day's distribution and the application form's reads.
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done
- **As built:** the sizes are those one load volunteer can make (a batch of 2 and 10 rows of its 20, 1 and 3 applications, a page of 5 and 25 of its own applications), each read sent twice and counted the second time; the rate limits are relaxed, since one sender makes a volunteer's whole day in seconds; `loggedStatement` moved to `scripts/perf-sql.ts` for both scripts.

### U6. The first measurement
- **Goal:** The numbers before any fix are on record.
- **Requirements:** R5, R6, R7, R10, R17
- **Files:** `docs/testing/LOAD_TEST.md` (the machine, the method, the baseline tables, the findings by severity)
- **Approach:** With nothing else heavy running on the machine: the smoke run, the full run of 2,000 users over 30 minutes, the short shared-address run, and the statement count. The report takes its shape from `docs/testing/PERFORMANCE.md` (data set, method, results). Each finding gets a severity (blocks the pilot, slows the day, worth doing) and a number. Before the report is committed it is searched for the password's value and for a token's first characters.
- **Tests:** the runs themselves.
- **Done when:** the baseline section holds p95 per action against its target, the error rate, requests a second, the resource samples, the address-window results and the statement table.
- **Depends on:** U3, U4, U5
- **Size:** S
- **Risk area:** none
- **Status:** done
- **As built:** the full run broke at about 37 requests a second (about 600 volunteers): 17.4 % errors, p95 60 s; ten findings L1 to L10 in LOAD_TEST.md section 5. The statement count is U5's run on account 1975, made just before.

### U7. The fixes
- **Goal:** Each N+1 and each missing index the baseline found is fixed without a change of behaviour, or is listed as remaining with its reason.
- **Requirements:** R7, R8, R9
- **Files:** named by the findings; the candidates are the services behind the mix (`apps/api/src/services/{distribution-rows,distribution-photos,uploads,beneficiary-identity,my-projects}.ts`, `apps/api/src/applications/{service,submission}.ts`, the sync batch and snapshot services), `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/<timestamp>_<name>/{migration.sql,down.sql}`, `docs/database/DATABASE_SCHEMA.md`, and, only if requests waited for a connection, `apps/api/src/core/prisma.service.ts`, `apps/api/src/config/env.ts`, `apps/api/src/config/env.spec.ts`, `docs/ops/DEPLOYMENT.md` (the pool setting with today's value as default)
- **Approach:** One finding, one commit. An N+1 becomes one statement for the set (the batched reads the list services already use). An index follows the repository's index migrations. Whatever needs a changed answer, a cache, a limit or a contract goes into the report as a proposal and is not built. If the fixes pass about 400 lines or 10 files, stop and split this unit in the plan before going on.
- **Tests:**
  - integration: for each N+1, a test first that the request makes the same number of statements for 5 and for 50 rows (query events on the test database), failing before the fix, and a test that another volunteer, or one outside the session or the area, is still refused or still sees none of the rows through the changed query (TS-13), written before the fix where no existing test proves it; for a pool setting, the default is 10 and a set value is used.
  - existing: covered by `apps/api/test/integration/{sync-batch,sync-rules,sync-snapshot,distribution-rows,distribution-photos,beneficiary-identity,applications}.test.ts` and the upload tests; they stay green unchanged, since no behaviour changes.
- **Done when:** the touched API tests and `pnpm --filter @css/api contract:coverage` pass, each changed query has its plan before and after in the report, and a new migration applies and rolls back on a test database.
- **Depends on:** U6
- **Size:** L
- **Risk area:** migrations; queries of the field paths
- **Status:** done
- **As built:** seven commits, no migration (the creator's index the own applications need existed). (a) `DATABASE_POOL_MAX` and `DATABASE_TRANSACTION_WAIT_MS`, (b) `PHOTO_JOBS_AT_ONCE` and `PHOTO_JOBS_POLL_SECONDS`, defaults today's values; (c) the sync batch holds the volunteer's grants (`AccessService.holding`); (d) an official's areas grouped by their set of places in `applicationWhere` (the notification recipients' reach count planned 450 ms with 102 joins, now 1.3 ms with one), and a published or retired form version's definition kept in the process by version, publication and audience (it never changes; a draft is read each time); (e) a route may declare `holdAccess` (the application draft and actions, the upload finalize), and the two photo guards read the photo state once per move; (f) the own applications compare the owner by the caller's volunteer ids (`ownPlacesOf`), so the owner's and the creator's indexes serve the OR; (g) the stock readers of one project sum its own movements, not the view. The held access means a grant changed by someone else during a request applies from the next request, as the access check at the start already decided; the report says so. Not built (section 8 of the report): the officials the send notifies each read their grants and count their reach (8 statements an official); the JIT compile of the linked profiles query (42 ms of a 43 ms read); a row of the sync batch still costs 44 statements, mostly the per-row checks and writes of the distribution.
- **Split after U6** (the findings name more than 10 files): U7 is done in steps, one finding a commit, each with its test first: (a) L2, the pool's size and Prisma's wait for a connection as settings with today's values as defaults; (b) L3, the photo queue's jobs a poll and the jobs at once in the worker as settings with today's values as defaults; (c) L4, the statements of a row in the sync batch; (d) L5, the statements of an application, the count with a join per area first; (e) L6, the finalize of an upload; (f) L7, the cached data set's applications query; (g) L8, my applications and the stock. L1 (several API processes), L9 (the database server's memory) and L10 (the limits per address) are proposals to the owner, not built (R9, R10). The load server sets the values the report recommends for (a) and (b) in the second run and prints them.

### U8. The second measurement
- **Goal:** The same runs after the fixes show what changed.
- **Requirements:** R6, R8, R17
- **Files:** `docs/testing/LOAD_TEST.md` (the tables after, beside the baseline)
- **Approach:** `load:seed --fresh` (the indexes arrive through the migrations), then the smoke run, the full run and the statement count as in U6, on the same machine state.
- **Tests:** the runs themselves.
- **Done when:** every finding of U6 has its number after, or its place in the remaining list.
- **Depends on:** U7
- **Size:** S
- **Risk area:** none
- **Status:** done
- **As built:** two fresh data sets and two full runs: with the defaults (38.3 requests a second, 17.9 % failed, 8,413 photos waiting) and with `load:server --pool 20 --photo-jobs 4 --photo-poll 0.5` (a commit adds the three options; 36.5 a second, 15.8 % failed, every photo processed during the run). The ceiling of one process rose from about 37 to about 45 requests a second; a larger pool did not lift it. LOAD_TEST.md 6.2 to 6.4.

### U9. The phone's measurements
- **Goal:** One command measures what the volunteer's path loads and how long a slow phone on 3G waits, before anything is changed.
- **Requirements:** R12, R14, R15
- **Files:** `apps/web/scripts/bundle-report.mjs` (the volunteer path: the home, my projects, the day's distribution, the application form, each with what it adds uncached and its largest parts), `apps/web/e2e/support/offline.ts` (`throttle3g` takes a profile and a processor slow-down), `apps/web/measure/phone.measure.ts`, `apps/web/playwright.measure.config.ts` (its own test folder and servers; the default configuration is untouched), `apps/web/package.json` (`measure:phone`: the production build, then `playwright test -c playwright.measure.config.ts`), `docs/testing/LOAD_TEST.md` (the phone section, numbers before)
- **Approach:** `bundle-report.mjs` already computes what the home adds; the same closure for the other three pages. The measure spec, on Chromium with the NFR-16 profile and the processor slowed four times: the cold first visit to `/login`; then, signed in as the demo volunteer with the service worker in control (as `apps/web/e2e/shell.spec.ts` waits for it), a reload of the home, timed from the navigation's start to the moment the home's main content is on screen and its first control answers a tap; the method is written in the report. The image check in the same spec: a 12-megapixel picture chosen on a project that allows the gallery reaches the upload session at no more than 300 KB and 1,600 px, and the day's distribution and the office's list ask for thumbnails, never the whole photo. Results go to `test-results/measure/`.
- **Tests:** the measure run itself; the default `pnpm e2e` projects are unchanged (`offline.spec.ts` still calls `throttle3g` with its present profile).
- **Done when:** `pnpm --filter @css/web bundle:report` prints the four pages and `pnpm --filter @css/web measure:phone` writes its numbers three times within a tenth of each other.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done
- **As built:** on a quiet machine after U10, two runs a minute apart: the first visit 4.59 to 4.74 s, the installed home 1.42 to 1.50 s, the first tap 2.66 to 2.94 s; the photo 2,425 KB to 223 KB at 1,600 px; no whole photo read. LOAD_TEST.md 3.4 and 7.

### U10. The date pickers' provider leaves the first route
- **Goal:** The sign-in page no longer loads the date pickers' provider and Day.js, and every date field works as before.
- **Requirements:** R13
- **Files:** `apps/web/src/ui/templates/asf/components/ui-provider.tsx`, `apps/web/src/ui/templates/asf/components/pickers.tsx`, `apps/web/src/ui/templates/asf/local.json`, the template's date field tests (`apps/web/src/ui/templates/asf/ui.*.test.tsx`), `docs/testing/PERFORMANCE.md` (section 6: a new row), `docs/testing/LOAD_TEST.md` (numbers after)
- **Approach:** Measure first what the first route holds of `@mui/x-date-pickers` and Day.js (the build's chunk list). The provider and its adapter move into the date pieces; if the pieces themselves sit in the shared chunk, they load lazily behind the names `@/ui` exports, with the field's own skeleton meanwhile (the sign-in form's lazy load is the example: `apps/web/src/features/auth`). No page changes its imports. The budget of `bundle-report.mjs` stays 400 until the owner decides on the lower one.
- **Tests:**
  - unit (component): a date field renders, takes a typed date and gives its value with no provider above it but the theme; the root provider's tree holds no date provider.
  - existing: covered by the template's tests of the date pieces and by the pages with a date (`apps/web/src/features/distribution/distribution.test.tsx`, the registration, the dispatch dialog, the finance filters); e2e `distribution.spec.ts` and `registration.spec.ts` stay green.
- **Done when:** the first route's number is lower than before in `bundle:report`, `pnpm --filter @css/web test` passes, and the two specs pass three times in a row on one worker.
- **Depends on:** U9
- **Size:** M
- **Risk area:** none
- **Status:** done

### U11. The steps for a real phone
- **Goal:** Someone with a 2 GB Android phone can do the check alone from a Bengali list and write the result down.
- **Requirements:** R16
- **Files:** `docs/testing/uat/OFFLINE_DEVICE_CHECKLIST_BN.md` (a new part with its results table)
- **Approach:** The file's present form (step, what should happen, result). Written with `ae-bangla-copy`. Steps: the phone joined to the computer by USB with Chrome's port forwarding, or the staging address once it exists; the install; the time to open from the icon with a watch; the day's distribution with 50 rows; a photo; the phone's memory in Chrome's own page; what to write down.
- **Tests:** none (a document); `pnpm docs:check` passes.
- **Done when:** the part is in the checklist and the report points to it as open.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U12. The report and the documents
- **Goal:** One report answers the task's closing check, and every document the work touched says the same.
- **Requirements:** R17, R18
- **Files:** `docs/testing/LOAD_TEST.md` (the summary by severity, fixed and remaining, the proposals for the owner, what is run again on staging), `docs/testing/PERFORMANCE.md` (a pointer and section 5), `docs/testing/TEST_STRATEGY.md` (section 3.5 and the tools table), `docs/ops/RUNBOOK.md` (section 5: the commands), `docs/NON_FUNCTIONAL_REQUIREMENTS.md` (a note on NFR-02 and NFR-16: measured locally on the date, the server run open), `CLAUDE.md` (the map and the commands), `README.md` if it lists commands, `docs/STATUS.md`
- **Approach:** The report's shape follows `docs/testing/PERFORMANCE.md`. NFR-02 keeps its status; the note names the local numbers and the open server run. The rate-limit proposals and the lower first-route budget are put as decisions needed, not written into the code. For the run on staging the report and the runbook say: the load accounts are made by the seed on the staging database for that run only, with a fresh password, and removed when it ends; never on production.
- **Tests:** `pnpm docs:check`, `pnpm lint`.
- **Done when:** a reader finds in the report the k6 numbers at 2,000 users against each target, the N+1 list with its fixes, and the phone's bundle and 3G numbers, each with fixed or remaining.
- **Depends on:** U8, U10, U11
- **Size:** M
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 8, added to grouped since N is over 4; grouped 16, all at once 0)
- **Signals:** N 12, L 2,150, R 3, Fd 2, C 7, P 1
- **C1** after U2: a foundation for U3 to U5, and a script that creates a database and accounts
- **C2** after U3: a foundation for U4 and U6, and the settings of the limits and the proxy trust
- **C3** after U4: a new pattern (the first k6 scripts)
- **C4** after U7: the fixes and any migration, with U5 and U6 before them
- **C5** after U12: the second measurement, the phone's measurements, the provider's move, the phone steps and the report; the last unit

## Verification

- `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`
- `pnpm test` (and for the touched API files `pnpm exec vitest run --project api-db <files>`, `--project api <files>`)
- `pnpm --filter @css/api contract:coverage` after U7
- `pnpm --filter @css/web build`, then `pnpm --filter @css/web bundle:report`
- `pnpm e2e distribution.spec.ts registration.spec.ts --repeat-each 3 --workers 1` after U10
- The task's own commands: `pnpm --filter @css/api perf:seed`, `pnpm --filter @css/api load:seed`, `pnpm --filter @css/api load:server`, `pnpm load:smoke`, `pnpm load:run`, `pnpm --filter @css/api perf:statements`, `pnpm --filter @css/web measure:phone`
- A full load run is never started beside `pnpm e2e` or another heavy run on this machine.

## Risks and rollback

- **A migration with an index** (U7): undone by its `down.sql`, which drops the index; no data changes. On `css_erp_dev` it arrives with `pnpm db:migrate` after the merge.
- **The load database**: `load:seed --fresh` drops only `css_erp_perf_load`; `css_erp_perf`, `css_erp_dev` and `css_erp_test` are never written. Remove it with `DROP DATABASE css_erp_perf_load` when the disk is needed.
- **The disk**: the copy takes about 3.2 GB and the photos of a full run several more; the server checks the free space before a run and removes its storage folder after it.
- **The machine carries k6, the API, the worker and PostgreSQL at once**, so the numbers are a floor for one process on shared hardware, not the server's; the report says so, and the development containers are neither restarted nor reconfigured.
- **The pool setting** (only if built) **and the listen address**: each defaults to today's behaviour, so a server without the setting runs as before.
- **The provider's move** touches a file of the kit: a kit upgrade could bring the root provider back; `local.json` records the change, and the first-route number in CI's `bundle:report` shows it if it returns.
- **k6** leaves with `winget uninstall --id GrafanaLabs.k6`.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at each checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed
- The report states plainly that NFR-02 waits for the run on the organization's server and that the real-phone check is open

## Progress
- **Branch:** `chore/load-test-low-end-phones`
- **Updated:** 2026-12-07 19:25
- **Reviewed through:** C4 at 022ebfe5
- **Next:** C5: ae-test on 022ebfe5..HEAD, ae-review on the same range with the whole branch's scripted check, fixes; then the final report and the offer to ship
- **Uncommitted:** none
- **Notes:** the owner said "কাজ শুরু করো" on 2026-12-07 after the doc review; k6 is installed with winget at the start of U4 (the owner's yes of 2026-12-07). The first build of `css_erp_perf_load` took 46 minutes, 28 of them the name keys of 2,000,000 profiles; a later run without `--fresh` reruns the demo seed and the key job over the kept set. The per-volunteer limit counts applications live (`applications/limit.ts`), so a load volunteer with 20 applications of the day has 30 submits left under the session's limit of 50; the scenario stays under it. The rules-acceptance rows (`project_consents`) are written only when a volunteer accepts and are not read as a gate, so the day writes none. C1 (T2, three reviewers): no P0 to P2; the guard now reuses the measurement guard's address check and its test asserts each refusal's reason; the security reviewer asks that `accounts.json` stays synthetic when the staging run comes (U12's report notes it). U3 as built: the setting is `LISTEN_ADDRESS` (IPv4 or IPv6, unset by default), the port `LOAD_API_PORT` (default 4200); the sampler's parsers have unit tests (`scripts/load-sampler.spec.ts`); on Windows a stopped background task kills only the parent and leaves the API and worker running, so the server keeps `test-results/load/server.json` and `load:server --stop` ends what it names and removes the file folder, and a start refuses while one runs. The worker listens on no port, so it needs no address. `pnpm --filter "./packages/*" build` fails on `packages/config`, which has no build; `pnpm --filter @css/shared build` builds what the API needs. C2 (T2, three reviewers): no P0 or P1; fixed the P2s and P3s: `--stop` and a start signal a recorded process only while its command line is still the server's (`scripts/load-process.ts`, tested), the two log streams no longer end the file early, a child ended by a signal no longer hangs the stop, a failed spawn stops the server, only the operating system's own names of the shell's environment reach the processes (mail to Mailpit, SMS to the log, both in the switches), the state file and PowerShell's answer are parsed with zod, and LOAD_TEST.md §3.2 lists every setting that differs from production (also `NODE_ENV=development` and `FILE_SCANNER=skip`, so the photo scan is not measured). The API's log redacts the key `address` everywhere, so its start line names the listen address `listenOn`. For U4: with `TRUST_PROXY=loopback` every k6 user arrives from 127.0.0.1, so the per-address limits (sign-in 10 a minute per address, lookups 120 a minute per address) see one sender unless the address is an office address (`src/rate-limit/office-addresses.ts`) or the scenario says how it treats it; the report states which. U4: the load server runs with `NODE_ENV=development`, not the `test` the decisions above name (U3, C2: production refuses the plain-http cookie and the skipped scanner, and `test` would change more). The smoke run at 5 users already shows the application send at 1.4 to 1.9 s and a batch of rows at 1.2 s p95, over their targets, and the photo queue left with a backlog after the run: candidates for U6 and U7. k6 reads the shell environment in `run` but not in `inspect` (`-e` there). C3 (T2: logic, security, standards): all three found the target check read the host before a user name, so `http://127.0.0.1:4200@elsewhere` passed as this machine; fixed in `tests/load/lib/target.js` (a host and a port and nothing else, k6 has no `URL`) with `apps/api/scripts/load-target.spec.ts`; the photo is opened once through `k6/experimental/fs` (a relative path and a file address are misread on Windows, so a decoded drive path), a batch answer without results no longer throws, rule ids left the comments, the seeds share `scripts/perf-sql.ts`. The staging run sees one address unless its proxy trusts the k6 machine (README). The smoke runs used accounts 1995-1999, 1990-1994 and 1980-1984, whose rows are spent. U5's count on account 1975 (spent too): a row adds 56 statements to a batch and an application 305, the online send makes 174, the cached data set 68 (435 ms from nothing, a parallel scan of the applications with an OR filter); kept in `test-results/load/2026-12-07T0720-statements-account-1975.txt`, the input of U6 and U7. U6's full run (2026-12-07 07:28 to 08:01 UTC) is in `test-results/load/2026-12-07T08-01-04-904Z-distribution-day.json`, with the server's logs and samples in `test-results/load/2026-12-07T06-56-55-332Z-server/`; the photo queue kept 7,481 jobs after it, so the second run starts on `load:seed --fresh` (U8). The 102-join count of L5 is an access scope with 102 areas checked inside the send; which caller it is, is the first thing U7 (d) finds. C4 (T2: logic, security, standards; the full API run passed: typecheck, lint, 644 unit and API tests, 1,957 database tests, 290 of 290 operations in the contract coverage): no P0 or P1; the scanner's credential-URI hit on this plan is the example `http://127.0.0.1:4200@elsewhere` above (no secret); the measurement scripts now share `arg` and `out` from `scripts/perf-sql.ts`. Kept as notes, at confidence 50: a held access also answers the caller's own reads inside the request's transaction, which holds while the held routes change no access of their caller (an application's draft, actions and photo finalize, and the sync batch); a scope marked self without the caller's own places matches only the applications the caller made with no owner (fails closed; every live path fills it); and a route step that calls `next` from a stream event would lose the hold without an error, so a statement count is the check. U9 as built so far: `bundle:report` prints the four volunteer pages with their three largest files; `measure:phone` (the production build, then `playwright.measure.config.ts`, port 3200, the E2E API told the page's origin through `E2E_APP_ORIGIN`) times the cold sign-in page (one uncounted visit first), the installed home and its first tap, and checks the voucher photo from the gallery (a 12-megapixel JPEG of 2,425 KB left as 223 KB at 1,600 px) and that the day's distribution and the office's list read no whole photo (neither reads any photo now). Trial numbers while the load seed ran (not the report's): sign-in 4.9 to 5.3 s, home 1.7 to 2.1 s, first tap 3.0 to 3.7 s; the report's numbers come from a quiet machine after U8. U10 as built: the provider alone moved out gave 0.4 KB (the pickers sat in the shared React chunk the first route loads), so the three date fields now load the pickers module on their first render through `date-fields.tsx` (a loader, not `React.lazy`, so a field drawn after the load renders at once; the web test setup loads it first, as it primes the catalogues): first route 377.9 to 330.4 KB, the pickers in their own chunk. The time field had relied on the root provider and now brings its own calendar words. The template's tests, the 23 page test files that timed out under the seed's load (passed again with three workers) and `distribution.spec.ts` and `registration.spec.ts` three times on one worker (24 passed) are green.
