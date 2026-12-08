---
title: Rate limits and the unknown-id lockout in one store shared by every API process
type: feat
status: in-progress
source: plan
date: 2026-12-08
doc_review: 2026-12-08
---

# Rate limits and the unknown-id lockout in one store shared by every API process

## Goal
The server can run several API processes (D-219 P1) and every rate limit and every login lock still counts as one: a login id gets 10 tries a minute in total, not 10 per process. Volunteers who share a carrier's address can sign in on a distribution morning (D-219 P4).

## Problem
The load test of T3.4 found one API process answers about 45 requests a second against the about 100 a distribution day needs. The owner approved several processes on 2026-12-08 (D-219), on the condition found while answering the owner: the counters live in each process's memory, so N processes would allow N times each limit. Two counters are affected:
- every rate limit (`apps/api/src/rate-limit/limiters.ts`, express-rate-limit 8.7.1 with its default memory store);
- the lock of a login id that has no account (`UnknownIdLockout` in `apps/api/src/auth/lockout.ts`). An account's own lock is in its row and already shared. With N processes an unknown id would lock only after 5 failures in one process while a real account locks after 5 in all, which tells an attacker whether an account exists.

The load test also found that 50 volunteers behind one address were refused three sign-ins of four (`LOAD_TEST.md` 4.2), since the sign-in counts 10 a minute per address.

## Requirements
- **R1** Every window of every rate-limit class counts in one store in PostgreSQL that every API process shares; two app instances on one database refuse the 11th sign-in of a login id within a minute between them.
- **R2** The lock of a login id without an account counts in the same database, so it locks after 5 failures across every process, exactly as an account's lock does, and still answers the same as an account's. Its count of failures lasts as an account's does (an account's count today ends only at a sign-in or a lock), so waiting tells nothing about whether an account exists.
- **R3** A limited request costs one statement per window, and the counters and locks that have ended are removed on a schedule: a counter when its window ends, a lock when it ends, and a count of failures that never reached a lock 30 days after its last failure. So no row stays for good.
- **R4** When either store cannot answer, the request is refused with 503 `server.busy` and no internal detail, never let through uncounted. A failing lock in the sign-in is never read as a wrong password or an unlocked id.
- **R5** The volunteers of a union behind one carrier address sign in on a distribution morning, while the per-login-id windows (10 a minute, 100 an hour) stay and one address still cannot spray a password across many login ids. The address windows count only failed sign-ins (Key decisions). The numbers are measured with `pnpm load:shared-address` and confirmed by the owner before the merge.
- **R6** The load test runs again on the shared store and reports what it costs per request against the T3.4 run, and `docs/ops/DEPLOYMENT.md` says the server may run several API processes once this is deployed.

## Scope
- In: the store, the unknown-id lock, the sweep, the sign-in's and the lookup's per-address numbers (the lookup's 120 a minute refused one lookup in six behind one address), the measurement and the documents.
- Out (not now):
  - The session facts cache (`SessionService.facts`, 60 s). AUTH.md already says that a revocation or a permission change reaches other processes within 60 s; with several processes that window becomes real. It is unchanged here and named in the report for the owner.
  - Caches whose data never changes or carries its own version (the published form versions, the name-variant list, the storage figures of the health page).

## Key decisions
- **The counters in PostgreSQL, not Redis**: the stack has no Redis (ADR-004, pg-boss), and the store must be shared by processes on one server.
- **Fail closed (R4)**: security first (constitution §2). A database that cannot answer fails the request anyway.
- **Per-login-id windows unchanged (R5)**: the owner's choice for P4. Only the address windows move.
- **The sign-in's address windows count only failed sign-ins (R5)**: the owner's answer of 2026-12-08, after the plan's security review found that raised address numbers would also raise what one address may spray (one password tried across many login ids, which only the address window stops). express-rate-limit's `skipSuccessfulRequests` on the two address windows of the login class (the store's `decrement` gives back a correct sign-in). A volunteer's correct sign-in never uses the address's budget. The numbers stay 10 a minute and 100 an hour unless the measured typos of a union's morning need more, and any rise goes to the owner first.
- **The lookup's address window is raised as measured (R5)**: the owner's answer of 2026-12-08: the lookup's 120 a minute per address is raised to what a union's volunteers behind one address need, measured in the same run; the per-user windows (60 a minute, 600 a day) stay. The number goes to the owner before the merge.
- **The keys are hashed (R1, R2)**: every key is written as `identifierHash` of the limiter's key (the keyed hash the sign-in already writes into the audit as `loginIdHash`, `src/services/auth.ts`). No login id, mobile number or address is stored, and every key has one length.

## Technical decisions
- **A store of express-rate-limit's own `Store` interface** (`increment`, `decrement`, `resetKey`, `get`), so the limiter chains, keys, office-address skips and headers of `limiters.ts` stay as they are. Only the counting moves (the library's documented extension point; no fork).
- **One upsert per window**: `INSERT … ON CONFLICT (key) DO UPDATE` starts a new window when the old one ended and otherwise adds one, and `RETURNING hits, reset_at` gives the library its count and reset time in the same statement. Written with Prisma's tagged `$queryRaw` (stack profile; no `pg`). It runs outside the request's transaction, as the limiters run before the route.
- **UNLOGGED tables**: the counters need no WAL. A database crash empties them, which restarts every window once. That is the cost of a crash, not of a normal day. Prisma's schema has no word for UNLOGGED, so the migration writes it and the model is declared as usual (a drift check compares columns, not persistence; verified in U1).
- **Two tables**: `rate_limit_counters (key text primary key, hits integer, reset_at timestamptz)` and `login_unknown_locks (key text primary key, failed_count integer, locked_until timestamptz, updated_at timestamptz)`. The key is a keyed hash of the limiter's own string (`class:route:window-key`) or of the normalized login id, as above, so the tables hold no login id or address. The sweep removes the rows (R3).
- **The unknown-id lock** keeps `afterFailure` and `minutesLeft` (`lockout.ts`). `UnknownIdLockout` reads and writes the table in one upsert instead of a `Map`; its bounded capacity is replaced by the sweep.
- **Tests keep the memory store by default**: the `api` Vitest project builds the app without a database (`test/support/app.ts`). The container takes `rateLimitStore` as an override (the pattern of `officeAddresses` in `src/container.ts`). The production container always builds the PostgreSQL store. The `api-db` project proves the shared store with two app instances on one database.
- **The sweep** follows `jobs/upload-sweep.ts` (a cron on the `maintenance` queue, `jobs/consumers.ts`), every 15 minutes: counters `WHERE reset_at < now()`, locks `WHERE locked_until < now()`, and counts with no lock `WHERE locked_until IS NULL AND updated_at < now() - 30 days`.
- **A failing store answers 503** (R4): the store's error is raised as `ApiError('server.busy', 503)` (the code `core/bounded-read.ts` answers), with no internal message. `services/auth.ts` lets a lock error through as that error and never catches it into a wrong password.
- **Stack profile**: unchanged (no new library).

## Implementation units

### U1. The two tables
- **Goal:** the counters and the unknown-id locks have their UNLOGGED tables, reversible.
- **Requirements:** R1, R2, R3
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261208110000_shared_rate_limits/{migration.sql,down.sql}`, `apps/api/prisma/sql/roles.sql` (DELETE for `css_jobs_cleanup` only), `apps/api/test/integration/roles.test.ts`, `docs/database/DATABASE_SCHEMA.md`, `docs/database/ERD.md`
- **Approach:** as the latest migrations with a hand-written `down.sql` (for example the alerts migration of T3.3); `CREATE UNLOGGED TABLE`; no foreign keys (the keys are strings, not rows); an index on `reset_at` and `locked_until` for the sweep.
- **Tests:**
  - integration: the migration round trip test (`apps/api/test/integration/migrations.test.ts`) applies and reverts it; `prisma migrate diff` shows no drift.
- **Done when:** `pnpm db:migrate` applies it on a test database and the round trip passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** migration
- **Status:** done

### U2. The shared store and the shared unknown-id lock
- **Goal:** the limiters and the unknown-id lock count in the database, shared by every process.
- **Requirements:** R1, R2, R4
- **Files:** `apps/api/src/rate-limit/pg-store.ts` (new), `apps/api/src/rate-limit/limiters.ts`, `apps/api/src/auth/lockout.ts`, `apps/api/src/services/auth.ts`, `apps/api/src/container.ts`, `apps/api/src/app.ts`, `apps/api/test/support/app.ts`, `apps/api/test/integration/rate-limit-shared.test.ts` (new), `apps/api/src/rate-limit/pg-store.spec.ts` (new)
- **Approach:** a `Store` class over `PrismaService` (`increment` as the upsert above, `decrement` and `resetKey` as plain updates: a reset ends the window by setting `reset_at`, because `css_app` deletes no row of these tables and only the sweep's cleanup role does); `createRateLimiters(env, office, storeFor)` hands each limiter its own store instance (the library refuses one store shared by two limiters), which learns the window's length from `init`; `localKeys` false, and the key keeps its `class:route:` prefix; `UnknownIdLockout` becomes a small service over the table with the same `lockedUntil` and `fail` methods, now async. The callers in `services/auth.ts` await them. No existing store or shared counter exists in the repo to copy, so this is the new pattern.
- **Tests:**
  - unit: a new window starts at 1 when the old one ended; the reset time comes from the row; the key written is the keyed hash, never the plain key; a store error rejects with 503 `server.busy` (no pass).
  - integration (`api-db`, two `buildAuthApp` instances on one cloned database): 10 sign-ins of one login id spread over both instances, the 11th refused with 429 and `Retry-After`; the per-address window counted across both; an office address still skips the address windows; an unknown login id locks after 5 failures spread over both instances and answers exactly like a locked account (status, code, minutes, timing class); the account's own lock unchanged; a rate-limit store that throws refuses the request with 503 `server.busy`, not let through; a lock store that throws during a sign-in answers 503 `server.busy`, neither 401 nor a lock.
  - existing: covered by `apps/api/test/api/guards.api.test.ts` (the windows, headers and 429 per class, on the memory store), `apps/api/src/auth/auth.spec.ts` (the unknown-id lock), `apps/api/test/integration/office-addresses.test.ts` and `password.test.ts`; update them to the async lock and keep them on the memory store, so each class's numbers stay proven.
- **Done when:** the integration test passes on two instances, and the whole API suite passes.
- **Depends on:** U1
- **Size:** L
- **Risk area:** auth
- **Status:** done

### U3. The sweep
- **Goal:** ended counters and locks are removed every 15 minutes.
- **Requirements:** R3
- **Files:** `apps/api/src/jobs/rate-limit-sweep.ts` (new), `apps/api/src/jobs/consumers.ts`, `apps/api/src/jobs/consumers.spec.ts`, `apps/api/test/integration/rate-limit-sweep.test.ts` (new)
- **Approach:** as `jobs/upload-sweep.ts` and its schedule in `consumers.ts`.
- **Tests:**
  - unit: the consumer is scheduled under its cron.
  - integration: ended counters and ended locks go; a count with no lock goes 30 days after its last failure and stays before that; live rows stay.
- **Done when:** the job removes only ended rows.
- **Depends on:** U1
- **Size:** S
- **Risk area:** none
- **Status:** done

### U4. The measurement and the sign-in behind one address
- **Goal:** the cost of the shared store is known, and the sign-in's per-address numbers let a union's volunteers in.
- **Requirements:** R5, R6
- **Files:** `apps/api/src/rate-limit/rate-limit.ts` (the login class's two address windows counting failures only; the lookup's address window), `apps/api/src/rate-limit/limiters.ts` (a window's `skipSuccessfulRequests`), `apps/api/test/api/guards.api.test.ts`, `docs/api/API_STANDARDS.md` §10, `docs/api/openapi.yaml` (if a class's described limit changes), `test-results/load/` (the runs)
- **Approach:**
  - `perf:statements` on the shared store: the statements a request adds (one per window).
  - `load:server` and `pnpm load:run`: the ceiling against the T3.4 run's about 45 a second.
  - `pnpm load:shared-address` with 50, 200 and 500 volunteers at a union's morning pace, with the way the owner chose for R5: the numbers that refuse none of them. Proposed in `DECISION_LOG` as D-220 and asked of the owner; the numbers go into `RATE_LIMITS` only after the owner's yes.
- **Tests:**
  - integration: the login class's address windows as chosen (the 429 at the new limit, the per-id 10 unchanged); a spray of failed sign-ins across many login ids from one address that is not an office address is refused at the stated number.
  - existing: covered by `guards.api.test.ts`; update the login class's address case.
- **Done when:** the shared-address run refuses no sign-in at the chosen numbers, and the full run's figures are in the report.
- **Depends on:** U2
- **Size:** S
- **Risk area:** auth
- **Status:** done

### U5. The documents
- **Goal:** the documents say the counters are shared and the server may run several API processes.
- **Requirements:** R6
- **Files:** `docs/ops/DEPLOYMENT.md` §8.1, `docs/testing/LOAD_TEST.md` (a section for this run, 8.1 and 8.2), `docs/security/SECURITY_POLICY.md` (rate limits row), `docs/architecture/AUTH.md` (the unknown-id lock, and the 60-second session window with several processes), `docs/DECISION_LOG.md` (D-220), `docs/testing/PERFORMANCE.md` if the request times moved, `CLAUDE.md` (the map: `pg-store.ts`, the sweep, the tables), `docs/STATUS.md`
- **Approach:** as the documents of T3.4.
- **Tests:** `pnpm docs:check`.
- **Done when:** `docs:check` passes and `DEPLOYMENT.md` no longer holds the server to one API process.
- **Depends on:** U4
- **Size:** S
- **Risk area:** none
- **Status:** todo

## Checkpoints
- **Mode:** grouped (one by one 4, grouped 10, all at once 2; N is over 4, so one by one's 4 goes to grouped: 14)
- **Signals:** N 5, L 600, R 3, Fd 1, C 4, P 1
- **C1** after U1: a migration, and the foundation of U2 and U3
- **C2** after U2: the auth risk and the new pattern
- **C3** after U4: the auth risk of the new numbers (U3 is reviewed with it)
- **C4** after U5: end

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`
- `pnpm test` (the `api` and `api-db` projects), `pnpm --filter @css/api contract:coverage`
- `pnpm --filter @css/api authz:matrix` (no change expected)
- `pnpm db:migrate` on the test database, and the migration round trip
- `pnpm --filter @css/api load:server`, `pnpm load:smoke`, `pnpm load:run`, `pnpm load:shared-address`, `pnpm --filter @css/api perf:statements`
- `pnpm e2e` on the specs that sign in many times (`auth.spec.ts`, `registration.spec.ts`), `--repeat-each 3 --workers 1`

## Risks and rollback
- **The migration** only adds two tables; its `down.sql` drops them, and the earlier code never reads them.
- **The cost per request** is one statement per window, so the default class adds one round trip to every signed-in request. If the measurement shows a real loss, the measurement goes to the owner before the merge. A memory store for the plain classes only would weaken nothing of security, but it brings back the N-times count for them.
- **A database that does not answer** now refuses the limited requests too (R4). They would have failed at the route anyway.
- **The account's count of failures never ends by time**: AUTH.md section 6 says the counter also resets when the window passes, but `users` keeps no time of the last failure and the code resets it only at a sign-in or a lock. The unknown-id lock follows the code, so the two answer alike. The difference from AUTH.md is reported to the owner and not changed here.
- **Rollback**: revert the merge. The memory store comes back, and one API process must run again.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at each checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed
- The owner confirmed the sign-in's and the lookup's per-address numbers

## Progress
- **Branch:** `feat/shared-rate-limits`
- **Updated:** 2026-12-08 15:40
- **Next:** U5: the documents are written and uncommitted (API_STANDARDS §10, AUTH, SECURITY_POLICY, DEPLOYMENT §8.1, LOAD_TEST §8 and §10, DECISION_LOG D-220, the CLAUDE.md map, DATABASE_SCHEMA's sweep sentence); STATUS.md is left, then `pnpm docs:check` and the commit; then C4
- **Reviewed through:** C3 at 266cf3c4
- **Uncommitted:** the U5 documents above, all written
- **Notes:** the owner's answers of 2026-12-08: the sign-in's address windows count only failed sign-ins; the lookup's address window is raised as measured. D-220 is the next free decision number (checked on develop at de6baad6). C1's reviews: a give-back clamps at zero and only inside a live window (done in U2); the sweep deletes in batches so a backlog of sprayed unknown ids never holds a long lock (U3); the ADR path in `down.sql` is the form of every earlier migration. U2 found that a login id's minute and hour windows had the same limiter key, harmless in per-limiter memory but one row in a shared table: each key now carries the window's place in its class. A failed give-back is logged, never thrown, since the library calls it after the response without a catch. The integration harness takes `sharedRateLimits` for the database store; every other test keeps the library's memory store. C2's reviews: the 503 wrapper is one helper (`core/answer-or-busy.ts`); the failure tests drive the real store and lock over a database that throws, and the window roll, the give-back and the reset run against the real table. Kept on purpose: `unknownIdLockout` stays on the container as the tests' override; the lock keeps the app's clock as an account's lock does (AUTH.md in U5 asks the API hosts to keep their clocks in step); a database write per limited request is what U4 measures. U3: the sweep deletes with a plain batched DELETE under the table grant of `css_jobs_cleanup`, as `otp_codes` and `upload_sessions` are granted; the purge functions exist only where a status-log trigger needs `css.cleanup`, which these two tables have not. U4: the owner's numbers of 2026-12-08: the sign-in's address windows stay 10 a minute and 100 an hour, counting only the sign-ins the route refused; the lookup's address window 600 a minute (D-220). The first one-address series found that a 429 stayed counted as a failure and kept the window full (fixed in ac64991f); the windows of a class were sorted with an unset flag as NaN, so the address windows did not always run first (fixed in e5157813). A sign-in in flight still counts, so 50 phones pressing in one second get in 10 a minute; accepted by the owner. Refused phones coming back together write one counter row at once (up to 2.7 s each at 120 lookups a minute); none at 600. The full run kept the ceiling at about 45 a second. C3's reviews: the sweep's outer DELETE checks the condition again, since a request may renew a row between the subquery and the delete; an ended lock stays one sweep's interval (15 minutes) for a host whose clock runs behind; a server error at sign-in gives the address its hit back, now tested; the k6 scripts share one sign-in request. The four `password: 'wrong'` hits of the secret scan are the probe's test password.
