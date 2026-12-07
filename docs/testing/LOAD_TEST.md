# Load test and low-cost phone check (T3.4)

Status: in progress (2026-12-07). The distribution-day load of NFR-01 and NFR-02 and the phone's
first load and 3G wait of NFR-15 and NFR-16, measured on the development machine before the
field pilot (D-218). The run on the organization's server, which passes or fails NFR-02, follows
T3.0 with the same scripts.

## 1. Summary

To be written when the measurements and the fixes are done.

## 2. Machine and data set

The load database `css_erp_perf_load` is the measurement data set of `docs/testing/PERFORMANCE.md` (50,000 volunteers, 2,000,000 beneficiaries) built under its own name by `pnpm --filter @css/api load:seed`, which runs `perf:seed`, installs the job queue and then writes the day in the demo iftar session (IFT 2026, active, the distribution workflow): 2,000 volunteers of the set, one union each, with the role an approval gives their type (`volunteer_general` or `volunteer_both`, which the measurement set's volunteers lack), an accepted assignment, 20 approved applications each waiting for their package (40,000 in all), and one dispatch of 20 packages each, naming its courier office, received two days before. The demo session holds only an empty draft form, so the demo's ready application form is placed on it and published as the office places one. The 2,000 user ids are listed in the marker row `load.data_set`; only they sign in with `LOAD_PASSWORD` (at least 16 characters, set in the shell, never written or printed), their mobile number being the login id. `tests/load/.data/` (ignored by git) receives `accounts.json` (each account's login id, session, form version, the volunteer's division, district, upazila and union, and applications with their NIDs) and one photo of 240 to 300 KB at 1,600 × 1,200 pixels. The script writes only `css_erp_perf_load` on this machine and refuses `NODE_ENV=production` (`apps/api/scripts/load-db.ts`). The first build took 46 minutes on the development machine, 28 of them the name keys of 2,000,000 profiles; a run without `--fresh` keeps the data set and the day, sets the password again, gives a missing role and a missing courier office, and writes `accounts.json` again.

The machine is the development computer: an Intel Core i5-12400 (6 cores, 12 threads), 32 GB of memory, an NVMe SSD, Windows 11, Node.js 24.22. PostgreSQL 17.11 runs in Docker Desktop's Linux machine (12 processors, 15.5 GB) with the development settings: 100 connections, 128 MB of shared buffers, 4 MB of work memory, two parallel workers a query, and the container's 64 MB of shared memory. k6, the API, the worker and the database share the machine, and the developer's own containers (the dev web and API servers) took about one processor during the runs; about 3.6 GB of memory was free when the full run started. The numbers are a local measurement: they show where the code spends its time and how the load grows, not what the organization's server will do.

## 3. Method

### 3.1 The distribution-day mix

The scripts, the mix with the source of each number and how to run them: `tests/load/README.md`.

### 3.2 The load server

`pnpm --filter @css/api load:server` starts the built API (`dist/server.js`) and its worker (`dist/worker.js`) on the load database with production's settings except where a developer machine needs another, each listed with its reason in the script's `SWITCHES`: the API listens on 127.0.0.1 alone (`LISTEN_ADDRESS`); the refresh cookie travels over plain http (`AUTH_COOKIE_SECURE=false`); the files go to a fresh folder under the temporary folder (`STORAGE_DRIVER=nas`, at least 15 GB free or it refuses); no virus scanner runs (`FILE_SCANNER=skip`), so the scan of each photo is not part of the measurement; mail goes to Mailpit and SMS to the log; the secrets are new random values each start; and `NODE_ENV=development`, because production refuses the plain-http cookie, the skipped scanner and a loopback origin, whose runtime difference is the OpenAPI document served without sign-in and unscanned files viewable. Of the shell's environment only the operating system's own names reach the two processes, so a developer's mail, SMS or store settings never do. The rate limits and the device limit are the real ones; `--relaxed` multiplies the rate limits a hundredfold, as the E2E run does, and prints that it did. Jobs run in the worker, not inline. The settings (names and switches, never a secret) are printed and kept with the logs of both processes in `test-results/load/<time>-server/`, beside `samples.jsonl`: every 5 seconds the database connections by state, the photos waiting for the worker, and the processor share and memory of the API and the worker, read with the operating system's own tools. Ctrl+C stops it, and `load:server --stop` stops it from another shell without a signal, which Windows needs because a stopped parent leaves its children running there; either removes the file folder. The stop signals a process named in `test-results/load/server.json` only while its command line is still the one the server started, so a process id the system gave to another program since is left alone. A second start while one runs is refused.

### 3.3 The statement count

`pnpm --filter @css/api perf:statements [--account <n>] [--explain-over <ms>]` builds the real app on the load database (`createApp` with a container whose Prisma client reports every query) and sends one volunteer's requests through Supertest, so a count holds the whole chain of a request: the sign-in check, the access check, the validation, the service and the audit. For each request it prints the statements of one call, the time of the call and of its slowest statement, and, where a request is sent at two sizes, the statements each further row or application adds (a mark when that number grows with the size: the N+1 this section looks for). The sizes are those a volunteer of the load data set can make: a batch of 2 and of 10 rows (the volunteer has 20), a batch of 1 and of 3 applications, the own applications at a page of 5 and of 25, and the cached data set from nothing and from a recent point. A read is sent twice and counted the second time; a write is counted after one write of its kind has warmed the app. With `--explain-over` the slowest read of each call over that time is run again under `EXPLAIN (ANALYZE, BUFFERS)` and its plan printed.

The script writes rows: the account it uses (1975 by default) has its rows saved and its applications sent, like an account of a run, so a second count takes another account or a fresh data set. It runs with the rate limits relaxed, because one sender makes every request of a volunteer within a few seconds, which the limits of one address would refuse; the limits are not part of what a count measures. It prints to the shell; the run of this report is kept in `test-results/load/<time>-statements-account-<n>.txt`.

### 3.4 The phone

## 4. Results before the fixes

Run on 2026-12-07 on the code of `develop` at the start of this work, with the load server's real rate limits (no `--relaxed`), `TRUST_PROXY=loopback` and one address per virtual user.

### 4.1 The full run

2,000 virtual users, the sign-ins spread over 10 minutes, the day over 30 (07:28 to 08:01 UTC). 21 accounts (1975 and 1980 to 1999) had their rows saved by the smoke runs and the statement count, so they saved none. The online send was never reached, because every online draft before it waited out its time.

| Request | Count | p50 | p95 | Target (p95) |
| --- | ---: | ---: | ---: | ---: |
| lookup | 7,110 | 16,310 ms | 20,129 ms | 300 ms |
| sync batch of an application (draft and send) | 1,096 | 60,000 ms | 60,001 ms | 500 ms |
| application send (online) | 0 | | | 500 ms |
| sync batch of rows | 15,477 | 27,668 ms | 59,999 ms | 1,000 ms |
| sign-in | 2,000 | 2,659 ms | 7,378 ms | |
| token refresh | 2,911 | 9,401 ms | 10,940 ms | |
| cached data set (a page) | 4,801 | 57,157 ms | 60,002 ms | |
| my projects | 1,422 | 998 ms | 11,791 ms | |
| dispatches | 1,422 | 873 ms | 17,104 ms | |
| stock | 1,422 | 681 ms | 7,738 ms | |
| upload start | 9,441 | 11,203 ms | 20,669 ms | |
| upload part | 8,465 | 6,514 ms | 9,980 ms | |
| upload finalize | 8,465 | 15,747 ms | 24,874 ms | |
| application draft (online) | 709 | 46,167 ms | 60,001 ms | |

64,741 requests (32.8 a second against the about 100 the mix asks for), 17.4 % failed against 0.5 %, 81.1 % of the checks passed; every target missed. 60 s is k6's time limit for a request.

The API's own log, a minute at a time during the ramp, shows where it broke:

| Minute (UTC) | Requests a second | p50 | p95 |
| --- | ---: | ---: | ---: |
| 07:28 | 14.2 | 72 ms | 707 ms |
| 07:29 | 21.8 | 81 ms | 661 ms |
| 07:30 | 32.5 | 118 ms | 711 ms |
| 07:31 | 36.4 | 643 ms | 3,390 ms |
| 07:32 | 36.1 | 3,283 ms | 12,962 ms |
| 07:35 | 37.1 | 12,595 ms | 42,806 ms |

The API answered at most about 37 requests a second, reached in the third minute with about 600 volunteers signed in; from there every request queued. Its process used 112 % of a processor at the median and 164 % at most (one Node.js process, whose JavaScript runs on one thread), and up to 1.3 GB of memory. Of the 21,133 errors in its log, 19,037 are "Unable to start a transaction in the given time": a request waited more than Prisma's 2 s for one of the pool's 10 connections, which were busy or held by open transactions (up to 8 "idle in transaction" at once). 234 are "could not resize shared memory segment" from a parallel scan of the cached data set's query beyond the container's 64 MB. The worker processed 1,283 photos in the hour, one every 2 s, while 8,465 arrived; 7,481 still waited after the run.

### 4.2 Many volunteers behind one address

50 virtual users from one address for 3 minutes, each signing in and then looking a family up every 5 s. The sign-in answered 30 of 120 and refused 90 by its limit of 10 a minute per address; the lookup answered 360 of 430 and refused 70 by its limit of 120 a minute per address. The lookups that were answered had a p95 of 146 ms.

### 4.3 The statement count

`perf:statements` on account 1975, one call a line (`test-results/load/2026-12-07T0720-statements-account-1975.txt`):

| Request | Size | Statements | Time | Slowest read |
| --- | --- | ---: | ---: | ---: |
| sign-in | | 9 | 464 ms | 30 ms |
| home: needs your attention | | 37 | 49 ms | 8 ms |
| my projects | | 14 | 31 ms | 5 ms |
| my applications | page of 5 / 25 | 17 / 17 | 185 / 148 ms | 151 / 116 ms |
| dispatches | | 10 | 22 ms | 4 ms |
| stock | | 8 | 82 ms | 70 ms |
| cached data set | from nothing / a recent point | 68 / 68 | 435 / 263 ms | 173 / 121 ms |
| lookup | known / unknown | 21 / 18 | 43 / 57 ms | 3 / 18 ms |
| sync batch of rows | 2 / 10 rows | 134 / 582 | 291 / 1,083 ms | 5 / 6 ms |
| upload start, part, finalize | a photo | 16, 9, 56 | 37, 25, 156 ms | 6 ms |
| sync batch of applications | 1 / 3 | 321 / 931 | 1,230 / 3,644 ms | 461 / 503 ms |
| application draft, send (online) | | 93, 174 | 131, 963 ms | 3, 401 ms |
| token refresh | | 6 | 25 ms | 3 ms |

Two counts grow with the size: a row adds 56 statements to a batch and an application 305. A volunteer's day is about 3,700 statements (rows 1,120, photos 1,620, applications 600, the cached data set 200), so 2,000 volunteers ask for about 7.4 million in 30 minutes, about 4,100 a second through 10 connections.

## 5. Findings

Severity: **blocks the pilot** (the day fails at this load), **slows the day** (a target is missed or a volunteer waits), **worth doing** (a cost with no target missed). A number names each finding; section 6 gives its result after the fixes.

| No. | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| L1 | blocks the pilot | One API process tops out at about 37 requests a second, a third of the day's 100: past about 600 volunteers every request queues and the day fails | 4.1: 17.4 % errors, p95 60 s |
| L2 | blocks the pilot | The pool of 10 connections is the queue: requests wait more than 2 s for a connection and fail, while transactions hold connections as the app works between their statements | 19,037 transaction start errors; up to 8 connections idle in a transaction |
| L3 | blocks the pilot | The worker takes one photo every 2 s (the job queue's default of one job a poll), so a day's 40,000 photos would take 22 hours and a distribution waits for its photos | 4.1: 1,283 done, 7,481 waiting |
| L4 | slows the day | A row of the sync batch costs 56 statements, so a batch of 50 rows is about 2,800 | 4.3 |
| L5 | slows the day | An application of the sync batch costs 305 statements, and the online send 174; one statement among them, a count of the applications in many areas with a join for each area (102 joins), takes 450 to 520 ms to plan and 7 to 15 ms to run | 4.3; the plans' planning time |
| L6 | slows the day | A photo's upload costs 81 statements, 56 of them the finalize | 4.3 |
| L7 | slows the day | The cached data set's applications query scans the whole table in parallel (180,000 rows a worker) for a volunteer's 36, because the owner filter is an OR across two joins | 4.3: 173 ms; the shared memory errors of 4.1 |
| L8 | worth doing | My applications reads 151 ms and the stock 70 ms for one volunteer | 4.3 |
| L9 | worth doing | The development database's container has 64 MB of shared memory, too little for parallel scans under load; the organization's server needs its own setting | 4.1: 234 errors |
| L10 | slows the day | The sign-in limit of 10 a minute per address refuses three of four volunteers who share a carrier's address; the lookup's 120 a minute refuses one in six | 4.2 |

## 6. Results after the fixes

### 6.1 The statements of a request

Each fix is measured with `perf:statements` on a fresh account of the load data set (an account's waiting rows are spent by a count, so each count takes the next one). The counts are kept in `test-results/load/`.

| Fix | Request | Before | After |
| --- | --- | --- | --- |
| The sync batch reads the volunteer's grants once for all its records, not once a record (L4, L5) | a row of the batch; an application of the batch | 56; 305 statements | 44; 269 statements |
| An official's areas are compared as lists, one filter for each set of places with the projects that hold it, not a join of the union's upazila for each area (L5) | the online send; a batch of 1 and of 3 applications | 963 ms; 1,230 and 3,644 ms | 306 ms; 501 and 1,429 ms |
| A published or retired form version's questions are read once and kept in the process (they never change; a version never goes back to draft), one read of the version's state instead of seven (L5) | an application of the batch; the online draft and send; the cached data set | 269; 93 and 174; 68 statements | 211; 78 and 141; 52 statements |
| The caller's access read by the access check is held for the request on the routes that change no one's access (the application draft and actions, the upload finalize), and the two photo checks of a completion read the photos once (L5, L6) | the upload finalize; the online draft and send | 56; 78 and 141 statements | 46; 66 and 129 statements |
| A person's own applications compare the owner by the person's volunteer ids, not through a join of the volunteers, so the owner's and the creator's indexes find the rows (L7, L8) | my applications (a page of 5 and of 25); the cached data set from nothing and from a recent point | 188 and 148 ms; 319 and 205 ms (slowest read 152 and 137 ms) | 51 and 37 ms; 134 and 98 ms (slowest read 15 and 14 ms) |
| The stock account of a volunteer and the project's account at the close sum the project's own stock movements, not the `stock_balances` view, which sums every project's movements before a project can be chosen (L8) | the volunteer's stock | 100 ms (the read 74 ms) | 32 ms (the read 0.9 ms) |

The send notifies the officials who reach the application, and each is checked by a count of the applications their scope reaches. An RPM who holds a region project by project had one area a project, and each area added a join of `locations` (the upazila of the application's union) to the count: 102 joins for the load set's RPM. PostgreSQL took 444 to 520 ms to plan that count and 3 to 15 ms to run it (`2026-12-07T0720-statements-account-1975.txt`). The projects that hold the same places now share one filter, `project_id IN (…)` beside the four place columns compared with `IN (…)`; 51 joins were left after grouping by project alone, with 185 to 243 ms of planning (`2026-12-07T0830-statements-account-1976.txt`), and one after grouping by the places, with 1.3 ms of planning (`2026-12-07T0850-statements-account-1974.txt`). The filter's rows are the same: the access, application, notification and beneficiary tests run against the real database unchanged.

The own applications (the volunteer's list and the cached data set) asked for the rows whose owner's volunteer has the caller's user id, or that the caller created with no owner. The first half was a join of `volunteers`, so PostgreSQL could use no index for the OR and read the whole table in parallel, three workers and 180,000 rows each, for a volunteer's 36:

```text
Gather Merge (actual time=174.723..178.715 rows=26)
  Rows Removed by Filter: 180342
  ->  Parallel Seq Scan on applications a (actual time=0.046..80.349 rows=180352 loops=3)
        ->  Parallel Seq Scan on volunteers j0 (rows=16674 loops=3)
Planning Time: 12.244 ms
Execution Time: 179.007 ms
```

The caller's volunteer ids are now read first (one statement) and the owner compared by id, so the two halves of the OR each have an index (the owner's `applications_owner_volunteer_id_status_idx` and the creator's `applications_created_by_user_id_idx`, which existed already):

```text
Bitmap Heap Scan on applications (actual time=0.202..0.322 rows=31)
  ->  BitmapOr
        ->  Bitmap Index Scan on applications_owner_volunteer_id_status_idx (rows=37)
        ->  BitmapAnd
              ->  Bitmap Index Scan on applications_created_by_user_id_idx (rows=47)
              ->  Bitmap Index Scan on applications_owner_volunteer_id_status_idx (owner_volunteer_id IS NULL)
Execution Time: 0.586 ms
```

The same owner filter is the volunteer's reach (SELF) in every application filter, so a volunteer's application reads all use it. The shared memory errors of 4.1 came from these parallel scans under load.

The stock account read the view `stock_balances`, a full join of every project's movements summed by project, volunteer and item with the remainders; the project is a `coalesce` of the two sides, so PostgreSQL summed all 121,000 movements (a hash aggregate of 20,752 groups) and then kept one. The two readers of one project now sum that project's rows through the index `stock_movements_project_id_volunteer_id_item_kind_idx` (15 rows for a volunteer); the view stays for the daily alert scan, which reads every project.

The slowest read of the send is now the beneficiary's linked profiles (a recursive query, 42 ms), and 42 ms of it is PostgreSQL compiling the query (the JIT, since its estimate of 101,850 passes the threshold of 100,000) for well under 1 ms of work; that stays for section 8.

## 7. The phone

## 8. Remaining work and proposals for the owner

## 9. How to run it again
