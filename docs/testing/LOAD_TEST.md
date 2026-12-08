# Load test and low-cost phone check (T3.4)

Status: done on the development machine (2026-12-07); the run on the organization's server is open. The distribution-day load of NFR-01 and NFR-02 and the phone's
first load and 3G wait of NFR-15 and NFR-16, measured on the development machine before the
field pilot (D-218). The run on the organization's server, which passes or fails NFR-02, follows
T3.0 with the same scripts.

## 1. Summary

On this machine one API process does not carry a distribution day of 2,000 volunteers. It answers about 45 requests a second, and the day asks for about 100. Past about 600 signed-in volunteers every request queues. 16 to 18 % of the requests fail against the 0.5 % allowed, and every p95 target is missed (sections 4.1, 6.3, 6.4). The fixes made the volunteer's requests lighter: an application's send from 963 to 324 ms, the cached data set from 435 to 115 ms, my applications from 185 to 48 ms. That lifted the ceiling from about 37 to about 45 requests a second. Only several API processes can lift it to the day's 100 (P1). The photos keep up once the worker takes four at a time (P3). The phone side meets its targets. The installed volunteer home is on screen in 1.5 s and answers its first tap in 2.8 s on 3G with a slow processor, against the 5 s of NFR-16. The first route is 330.4 KB after the date pickers left it, against 400 KB. A gallery photo leaves the phone at 223 KB and 1,600 px.

| No. | Severity | Finding | State |
| --- | --- | --- | --- |
| L1 | blocks the pilot | One API process tops out at about 45 requests a second | Decided (D-219): several processes on the server, once the rate limits count in one shared store (8.1) |
| L2 | blocks the pilot | Requests wait for one of the pool's connections and fail | Measured: a larger pool alone does not help (6.4); decided (D-219): 10 a process, `max_connections` sized for them |
| L3 | blocks the pilot | The worker takes one photo every 2 s | Settings built (`PHOTO_JOBS_AT_ONCE`, `PHOTO_JOBS_POLL_SECONDS`, defaults unchanged); with 4 and 0.5 no photo waits (6.4); decided (D-219): 4 and 0.5 on the server |
| L4 | slows the day | A row of the sync batch costs 56 statements | Partly fixed: 44 (6.1); reading once a batch what is the same for every row is a later task (8.2) |
| L5 | slows the day | An application costs 305 statements, and one count planned for 450 ms | Fixed: 220 statements; the count plans in 1.3 ms; the send 963 to 324 ms (6.1) |
| L6 | slows the day | A photo's upload costs 81 statements | Fixed: 72; the finalize 56 to 47 (6.1) |
| L7 | slows the day | The cached data set's applications query scanned the whole table | Fixed: an index scan, 179 to 0.6 ms; the shared memory errors gone (6.1) |
| L8 | worth doing | My applications and the stock were slow for one volunteer | Fixed: 185 to 48 ms and 82 to 24 ms (6.1) |
| L9 | worth doing | The database container's shared memory is too small for parallel queries | Remaining: proposal P5 for the IT team |
| L10 | slows the day | The per-address limits refuse volunteers behind one carrier address | Decided (D-219): the sign-in's per-address limit raised, the per-login-id limit kept; a later task (8.2) |

The decisions needed are in section 8.1. NFR-02 is passed or failed only by the run on the organization's server after T3.0, and the real 2 GB phone check is open (section 8.3).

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

`pnpm --filter @css/web bundle:report` (after `pnpm --filter @css/web build`) prints the first route, which CI holds to its budget, and, for the volunteer's path, what each page adds when it is not cached yet: the home, my projects, the day's distribution and the application form, each with the app shell and the rest of the Bengali catalogue, as the static import closure of its chunks without the first route's, gzip level 9, with its three largest files; and on a line of its own the date pickers, which the first date field a page draws loads on top of its page.

`pnpm --filter @css/web measure:phone` builds the production web app and runs `apps/web/measure/phone.measure.ts` with its own configuration (`playwright.measure.config.ts`: the E2E API on port 4100 with the demo seed, `vite preview` on port 3200, one worker, Chromium as a Pixel 7). Every page of it runs with the 3G profile of NFR-16 (1.6 Mbit/s, 300 ms round trip) and the processor slowed four times, as a low-cost Android phone, through Chrome's own network and CPU emulation. It measures three things, each timing three times, and writes them to `apps/web/test-results/measure/<time>-phone.json`:

- the first visit of `/login` on a new phone: a new browser context each time (nothing cached, no service worker), timed from the start of the navigation to the moment the sign-in button is on screen and enabled, read on every frame inside the page; one visit first is not counted, so the preview server has read its files from the disk;
- the installed app opened again: the demo volunteer signs in, the cached data set arrives and the service worker takes control, then the page is reloaded three times; each is timed to the moment the home's heading "আমার কাজ" is on screen, and then to the moment the profile menu opens after a tap, the first control answering;
- the photo: a 12-megapixel JPEG of 4000 × 3000 pixels drawn in the page is chosen from the gallery for a voucher of an expense claim on the demo iftar session; the parts the upload sends are put together and must be at most 300 KB and 1,600 pixels on the long side (NFR-25); then the day's distribution as the volunteer and the session's applications as its PM are opened, and every photo they read must be a thumbnail (`variant=`), never the whole photo.

The real phone, a 2 GB Android, is checked by hand from the Bengali steps of `docs/testing/uat/OFFLINE_DEVICE_CHECKLIST_BN.md` section 6, with its own results table.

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

### 6.2 The statement count after the fixes

The data set was built again with `load:seed --fresh` on the code of the fixes, and `perf:statements` ran on account 1964 (`test-results/load/2026-12-07T1115-statements-account-1964.txt`), beside the count of 4.3:

| Request | Size | Statements before | Statements after | Time before | Time after |
| --- | --- | ---: | ---: | ---: | ---: |
| sign-in | | 9 | 9 | 464 ms | 480 ms |
| home: needs your attention | | 37 | 37 | 49 ms | 47 ms |
| my projects | | 14 | 14 | 31 ms | 32 ms |
| my applications | page of 5 / 25 | 17 / 17 | 19 / 19 | 185 / 148 ms | 48 / 38 ms |
| dispatches | | 10 | 10 | 22 ms | 24 ms |
| stock | | 8 | 8 | 82 ms | 24 ms |
| cached data set | from nothing / a recent point | 68 / 68 | 55 / 55 | 435 / 263 ms | 115 / 112 ms |
| lookup | known / unknown | 21 / 18 | 21 / 18 | 43 / 57 ms | 39 / 46 ms |
| sync batch of rows | 2 / 10 rows | 134 / 582 | 112 / 464 | 291 / 1,083 ms | 185 / 803 ms |
| upload start, part, finalize | a photo | 16, 9, 56 | 16, 9, 47 | 37, 25, 156 ms | 38, 29, 153 ms |
| sync batch of applications | 1 / 3 | 321 / 931 | 244 / 684 | 1,230 / 3,644 ms | 463 / 1,406 ms |
| application draft, send (online) | | 93, 174 | 69, 132 | 131, 963 ms | 170, 324 ms |
| token refresh | | 6 | 6 | 25 ms | 20 ms |

A row of the batch now adds 44 statements (56 before) and an application 220 (305 before). Both still grow with the size, by design: each record of a batch is checked and written on its own, with its own result, so one refused record never fails the others. Of a row's 44, about a dozen read what is the same for every row of one batch (the linked-profile query four times, the workflow definition, the project and its components, the volunteer's record by user); the list of one row is in `test-results/load/2026-12-07T1120-statements-rows-account-1963.txt`. Reading those once a batch is a proposal of section 8.

One volunteer alone, five of them in one minute (`pnpm load:smoke` on accounts 1995 to 1999, `2026-12-07T11-10-12-643Z-smoke.json`): every check passed and no request failed, 435 requests. The p95: lookup 94 ms (target 300), online send 437 ms (500), sync batch of an application 734 ms (500), sync batch of rows 1,178 ms (1,000; the volunteer's batches are of up to 20 rows), upload finalize 277 ms, cached data set 251 ms. With no load at all, the rows and the applications of a batch already miss their targets; a batch of 50 rows would take about 4 s at 80 ms a row.

### 6.3 The full run after the fixes, with the default settings

The same run as 4.1 on the fresh data set, 2,000 virtual users from 11:09 to 11:43 UTC, the load server with today's defaults (10 connections, one photo every 2 s), so it compares with the baseline one to one (`test-results/load/2026-12-07T11-43-49-305Z-distribution-day.json`, the server's logs and samples in `2026-12-07T11-09-01-039Z-server/`):

| Request | Count | p50 | p95 | p95 before | Target (p95) |
| --- | ---: | ---: | ---: | ---: | ---: |
| lookup | 8,680 | 18,255 ms | 20,899 ms | 20,129 ms | 300 ms |
| sync batch of an application (draft and send) | 1,193 | 59,329 ms | 60,001 ms | 60,001 ms | 500 ms |
| application send (online) | 0 | | | | 500 ms |
| sync batch of rows | 19,090 | 32,172 ms | 59,999 ms | 59,999 ms | 1,000 ms |
| sign-in | 2,000 | 727 ms | 6,613 ms | 7,378 ms | |
| token refresh | 3,532 | 9,548 ms | 10,370 ms | 10,940 ms | |
| cached data set (a page) | 5,465 | 55,055 ms | 60,001 ms | 60,002 ms | |
| my projects | 1,736 | 221 ms | 11,293 ms | 11,791 ms | |
| dispatches | 1,736 | 185 ms | 16,220 ms | 17,104 ms | |
| stock | 1,736 | 143 ms | 10,795 ms | 7,738 ms | |
| upload start | 10,181 | 13,463 ms | 21,528 ms | 20,669 ms | |
| upload part | 9,367 | 8,265 ms | 9,987 ms | 9,980 ms | |
| upload finalize | 9,367 | 20,209 ms | 31,096 ms | 24,874 ms | |
| application draft (online) | 549 | 32,733 ms | 60,001 ms | 60,001 ms | |

74,632 requests (38.3 a second, 32.8 before), 17.9 % failed (17.4 % before), 80.1 % of the checks passed. Every target is still missed. The API's log, a minute at a time:

| Minute (UTC) | Requests a second | p50 | p95 |
| --- | ---: | ---: | ---: |
| 11:13 | 30.6 | 43 ms | 255 ms |
| 11:14 | 38.1 | 66 ms | 397 ms |
| 11:15 | 45.1 | 219 ms | 1,093 ms |
| 11:16 | 45.5 | 1,442 ms | 6,466 ms |
| 11:18 | 43.1 | 7,375 ms | 20,709 ms |
| 11:21 | 42.4 | 17,240 ms | 59,998 ms |

The ceiling rose from about 37 to about 45 requests a second, as the lighter requests predict, and the queue now starts about a minute later; the day still asks for about 100. The API's process used 125 % of a processor at the median and 169 % at most, up to 1.3 GB of memory. Of 27,849 errors, 27,317 are again "Unable to start a transaction in the given time", and all 10 connections were at times idle in a transaction: a transaction holds its connection while its next statement waits for the process's one JavaScript thread, so the pool empties because the thread is full (L1), and a larger pool alone moves the wait rather than removing it. The shared memory errors are gone (234 before): the applications query no longer scans in parallel (L7). The worker processed 1,060 photos in 36 minutes, each in 165 ms at the median and 225 ms at the 95th percentile, then waited for the queue's next poll; 8,413 were still waiting at the end (L3).

The worker's log holds 60,700 warnings, all in its first minute, that a photo "could not be read or measured": at its start the job that stores the width and height of photos without them went over the 60,700 photo rows the seed writes for the data set, whose files the measurement set never stores. They say nothing about the day's photos.

### 6.4 The full run with more connections and a faster photo pace

The same run on a data set built fresh again, with `load:server --pool 20 --photo-jobs 4 --photo-poll 0.5`: 20 connections for the API instead of 10, and the worker taking up to four photos at once and asking the queue every half second instead of one every 2 s (12:44 to 13:18 UTC; `test-results/load/2026-12-07T13-17-57-776Z-distribution-day.json`, the server's files in `2026-12-07T12-43-58-075Z-server/`). The smoke run before it passed every check with no request failed.

| Request | Count | p50 | p95 | p95 with the defaults (6.3) | Target (p95) |
| --- | ---: | ---: | ---: | ---: | ---: |
| lookup | 7,995 | 17,660 ms | 20,555 ms | 20,899 ms | 300 ms |
| sync batch of an application (draft and send) | 1,169 | 60,000 ms | 60,001 ms | 60,001 ms | 500 ms |
| application send (online) | 0 | | | | 500 ms |
| sync batch of rows | 17,556 | 31,454 ms | 59,999 ms | 59,999 ms | 1,000 ms |
| sign-in | 2,000 | 1,071 ms | 7,097 ms | 6,613 ms | |
| token refresh | 3,274 | 9,371 ms | 11,722 ms | 10,370 ms | |
| cached data set (a page) | 5,177 | 50,311 ms | 60,001 ms | 60,001 ms | |
| my projects | 1,599 | 159 ms | 11,399 ms | 11,293 ms | |
| dispatches | 1,599 | 123 ms | 16,270 ms | 16,220 ms | |
| stock | 1,599 | 109 ms | 6,879 ms | 10,795 ms | |
| upload start | 10,268 | 12,966 ms | 21,221 ms | 21,528 ms | |
| upload part | 9,354 | 8,047 ms | 10,024 ms | 9,987 ms | |
| upload finalize | 9,354 | 20,507 ms | 31,434 ms | 31,096 ms | |
| application draft (online) | 479 | 32,890 ms | 60,001 ms | 60,001 ms | |

71,423 requests (36.5 a second), 15.8 % failed (17.9 % with the defaults), 82.3 % of the checks passed.

- **The photos (L3) keep up.** The worker processed all 9,453 photos of the run while it ran, each in 232 ms at the median and 390 ms at the 95th percentile; at most 40 waited at any moment and none at the end (8,413 with the defaults). It used 75 % of a processor at the median and 137 % at most, on the same machine as the API, which is why the API answered slightly fewer requests than in 6.3.
- **More connections (L2) do not lift the ceiling.** The API answered at most 43 to 45 requests a second, as with 10 connections, and its process again used about 125 % of a processor at the median; all 20 connections were at times idle in a transaction. The transaction start errors fell from 27,317 to 21,628 because a request waits for a connection less often, but the requests still queue behind the one JavaScript thread (L1). A larger pool is worth setting only with several API processes, and their number decides it: each process keeps its own pool, so 10 a process stays the proposal until the staging run measures several.
- No shared memory error, as in 6.3. The worker's log again opens with the 60,712 photo rows of the data set that have no file (6.3).

## 7. The phone

### 7.1 What a page loads

The first route, the sign-in page, was 377.9 KB of compressed JavaScript before this work, under the budget of 400 KB of that day (NFR-15, D-154; 350 KB since D-219). Its shared React chunk carried the date pickers of MUI X and Day.js, because the root provider held their localization provider and every date field was exported from the same barrel. The provider left the root and the date, time and month fields now load the pickers with the first date a page draws (`apps/web/src/ui/templates/asf/components/date-fields.tsx`; the field's place at its height meanwhile, and every later field at once): the first route is 330.4 KB in 20 files, 69.6 KB under the budget of that day, 19.6 KB under the 350 KB the owner set afterwards (D-219; `docs/testing/PERFORMANCE.md` section 6). A page with a date adds the pickers' chunk with what it imports, 59.5 KB, the first time; the service worker precaches it with the rest of the build.

What each page of the volunteer's path adds when it is not cached yet (with the app shell and the rest of the Bengali catalogue, 55.4 KB of it): the home 101.1 KB, my projects 92.3 KB, the day's distribution 99.3 KB, the application form 158.9 KB. The first date field a page draws adds the date pickers on top, 59.5 KB: a row of the day's distribution and a date question of the application form draw one. After the first visit the service worker has the whole build, so an installed app loads none of it again.

### 7.2 A slow phone on 3G

Measured on 2026-12-07 with `measure:phone` on the development machine with nothing else running (`apps/web/test-results/measure/2026-12-07T11-55-16.252Z-phone.json`; the run just before it gave the same numbers within 0.2 s):

| What | Run 1 | Run 2 | Run 3 | Median | Target |
| --- | ---: | ---: | ---: | ---: | ---: |
| First visit: the sign-in page ready | 4,735 ms | 4,668 ms | 4,594 ms | 4,668 ms | |
| Installed app: the home on screen | 1,450 ms | 1,416 ms | 1,498 ms | 1,450 ms | 5 s (NFR-16) |
| Installed app: the first tap answered | 2,780 ms | 2,663 ms | 2,942 ms | 2,780 ms | 5 s (NFR-16) |

The first visit brings 382 KB over the network (the JavaScript, the styles, the fonts it needs and the page); the installed app's reload brings 1 KB, the rest coming from the service worker's cache. NFR-16 asks for the installed volunteer home within 5 s on this profile: it is on screen in about 1.5 s and answers the first tap in about 2.8 s. The cold first visit, which NFR-16 does not cover, is under 5 s too; Lighthouse put it at 6.7 s to interactive on 2026-11-07 with the 381.6 KB first route of then (`docs/testing/PERFORMANCE.md` section 6), measured another way, so the two numbers are not one to one.

### 7.3 Photos

The 4000 × 3000 JPEG of 2,425 KB left the phone as 223 KB at 1,600 × 1,200 pixels (NFR-25: at most 300 KB at 1,600 px). The day's distribution and the office's list of applications read no photo at all while they settled (the demo session's rows hold none yet), and the check fails on any whole photo they read; the lists that show photos ask for the thumbnail variants (`FileImage` with `variant`). Nothing needed changing here.

### 7.4 The real phone

Open. No 2 GB Android phone was at hand (D-218); the steps and the results table are in `docs/testing/uat/OFFLINE_DEVICE_CHECKLIST_BN.md` section 6, for the person who has one, with the computer's API reached through Chrome's USB port forwarding, or through the staging address once it exists.

## 8. Remaining work and proposals for the owner

Nothing in this section is built; each item is either a decision for the owner or the IT team, or a later task. No security check, limit or validation was loosened for speed in this work.

### 8.1 Decisions needed

The owner approved every proposal below on 2026-12-08 (D-219), P4 with the sign-in's per-address limit raised and the per-login-id limit kept. The settings of P2, P3, P5 and P6 change no code and are written for the IT team in `docs/ops/DEPLOYMENT.md` section 8.1; P7 is in force (`BUDGET_KB` 350). **P1 has a condition found while answering the owner:** the rate limits count in each process's own memory (express-rate-limit's default store), so N processes would allow N times each limit, the sign-in's 10 a minute per login id among them. Until the counters move to one store in PostgreSQL shared by every process (8.2), the server runs one API process. Done on 2026-12-08 (D-220, section 10): the counters are shared, so several processes may run.

| No. | Severity | Proposal | Why | Who decides |
| --- | --- | --- | --- | --- |
| P1 (L1) | blocks the pilot | Run several API processes on the organization's server, one a processor core the server can spare, behind Caddy, which already spreads the requests (several containers of the same image, or Node's cluster in one); the worker stays one process. Each process holds its own pool, so PostgreSQL's `max_connections` must cover them all | One process answers about 45 requests a second here and the day asks for about 100 (6.3). The fixes made each request lighter but cannot lift one JavaScript thread's limit | The owner, then the IT team in the deployment of T3.0 |
| P2 (L2) | blocks the pilot | Keep `DATABASE_POOL_MAX` at 10 for each API process and `DATABASE_TRANSACTION_WAIT_MS` at 2,000 ms, and size PostgreSQL's `max_connections` for the processes of P1 (each process 10, the worker 10, the migrations and the administrators); measure again on staging with several processes before raising either | 6.4: 20 connections for one process left the ceiling where it was and only moved the wait; the pool empties because the process's thread is full | The owner and the IT team, written into `docs/ops/DEPLOYMENT.md` |
| P3 (L3) | blocks the pilot | Set the worker's `PHOTO_JOBS_AT_ONCE` to 4 and `PHOTO_JOBS_POLL_SECONDS` to 0.5 on the server, on a host with a processor core or more to spare for it | With the defaults a photo takes 165 to 232 ms of the worker here (without the virus scan the server adds) but the queue hands out one every 2 s, so a day's 40,000 photos would wait 22 hours (6.3); with 4 and 0.5 every photo of the run was processed while it ran (6.4) | The owner and the IT team |
| P4 (L10) | slows the day | Let the sign-in and the lookup count a carrier's shared address more loosely (for example the sign-in's 10 a minute per address raised, the 10 a minute per login id kept), or list the carriers' addresses of a distribution area as the settings' office addresses for the day | Phones on mobile data often share one public address; 4.2 refused three of four sign-ins and one in six lookups of 50 volunteers behind one address | The owner (a security setting) |
| P5 (L9) | worth doing | Give the organization's PostgreSQL enough shared memory for parallel queries (`shm_size` of its container, or the host's setting) and settle its `work_mem` and parallel workers with the IT team | 234 shared memory errors in 4.1 on the development container's 64 MB; none in 6.3 since the query that caused them no longer scans in parallel, but other parallel reads remain | The IT team |
| P6 | worth doing | Turn PostgreSQL's JIT off for the API's role (`ALTER ROLE … SET jit = off`), or raise `jit_above_cost` | The linked-profile query spends 42 ms compiling for under 1 ms of work (6.1), on every send of an application | The IT team; a database setting, no code |
| P7 | worth doing | Lower the first route's budget from 400 KB, for example to 350 KB, so the margin the date pickers' move freed (69.6 KB) is kept | 7.1: the first route is now 330.4 KB | The owner (D-154 set 400) |

### 8.2 Later tasks

- ~~**The rate limits in one store shared by every API process**~~ (P1's condition, D-219): done on 2026-12-08 with the per-address numbers of P4 (D-220, section 10).
- **The rows and applications of a batch read once a batch what is the same for all of them** (L4, L5): the volunteer's record, the project with its components and workflow, the linked-profile query of the beneficiary, which today each record reads again (about a dozen of a row's 44 statements). With no load a batch of 10 rows takes 0.8 s and one of 50 would take about 4 s against the target of 1 s (6.2); the batch of one application 463 ms against 500. A change of the sync batch service with its own tests, the next performance task.
- **The officials the send notifies** each read their grants and count their reach, 8 statements an official (6.1); one read of the grants of all of them would do.
- **The held access** (6.1): on the routes that change no one's access the caller's grants are read once per request. A grant someone else changes during that request applies from the next request; the access check at the start of the request had already decided with the old grant, so nothing is allowed that was not allowed at the start.

### 8.3 Still open

- **NFR-02 is not passed or failed by this report.** The run that decides it is on the organization's server after T3.0, with the same scripts, P1 to P3 in place, and the load accounts made on the staging database for that run only, with a fresh password, and removed when it ends (`docs/ops/RUNBOOK.md` section 5). Never on production.
- **The real 2 GB Android phone** (7.4).

## 9. How to run it again

On this machine, with `docker compose up -d` from the main checkout and k6 installed (`tests/load/README.md`). Every command below runs from the repository root; `LOAD_PASSWORD` is set in the shell and never written down.

1. The data set (once, or `--fresh` for unspent accounts; about an hour): `pnpm --filter @css/api perf:seed` if `css_erp_perf` does not exist yet, then `pnpm --filter @css/api load:seed --fresh`.
2. The build: `pnpm --filter "./packages/*" build`, then `pnpm --filter @css/api build`.
3. The server: `pnpm --filter @css/api load:server`, with `--pool <n> --photo-jobs <n> --photo-poll <s>` for the settings of 6.4; it stops with Ctrl+C or `pnpm --filter @css/api load:server --stop`.
4. In another shell: `pnpm load:smoke`, then `pnpm load:run` (about 40 minutes), and `pnpm load:shared-address`. The summaries go to `test-results/load/`, the server's logs and samples beside them.
5. The statement count, on an account no run has spent: `pnpm --filter @css/api perf:statements --account <n> [--explain-over 50]`.
6. The phone: `pnpm --filter @css/web build`, then `pnpm --filter @css/web bundle:report`; and `pnpm --filter @css/web measure:phone` (it builds the web app itself and starts the E2E API, so never beside `pnpm e2e` or a load run).

On the organization's staging server the same scripts run with `BASE_URL` (and `LOAD_ALLOW_HOST` naming its host) once T3.0 has put it up; the steps for its load accounts are in `docs/ops/RUNBOOK.md` section 5.

## 10. The shared store and one address (2026-12-08, D-220)

The rate limits and the lock of a login id without an account moved from each process's memory to tables in PostgreSQL that every API process shares (D-220), the condition of P1. The runs below are on a data set built fresh again (`load:seed --fresh`) and the load server with the defaults, as 6.3.

### 10.1 What the shared store costs

`perf:statements` on account 1962 (`test-results/load/2026-12-08-statements-account-1962.txt`) beside 6.2: each window of a request adds one statement, an upsert of its row. Most requests add 1 (the `default` class has one window), the lookup 3, the sign-in 4 (9 to 13 statements); the times stayed within a few milliseconds of 6.2 (the sign-in 445 ms, the lookup 38 and 39 ms, a batch of 10 rows 745 ms).

The full run (`2026-12-08T07-11-17-124Z-distribution-day.json`, the server's files in `2026-12-08T06-36-54-423Z-server/`) against 6.3:

| | 6.3 (memory) | Shared store |
| --- | ---: | ---: |
| Requests | 74,632 (38.3 a second) | 77,647 (39.1 a second) |
| Failed | 17.9 % | 17.81 % |
| The most requests a second in one minute | about 45 | about 45 |
| The API's processor, median and most | 125 %, 169 % | 128 %, 170 % |
| "Unable to start a transaction in the given time" | 27,823 | 29,131 |

The ceiling is the same, set by the process's one JavaScript thread (L1), and the store never failed to answer. During the ramp the queue began a little earlier, at about 36 requests a second against 45 in 6.3; one local run cannot tell the added statements from the machine's own noise. Several API processes (P1) lift the ceiling either way.

### 10.2 Many volunteers behind one address

`shared-address.js` gained the settings of a union's morning (`tests/load/README.md`): the phones sign in at random moments of 10 minutes, one in ten mistypes the password once, and each looks a family up every minute, for 15 minutes. The counters were emptied before each run.

| Phones | Sign-ins answered / refused | Wrong passwords refused (401) / by a limit | Lookups answered / refused | Lookup p95 |
| ---: | --- | --- | --- | ---: |
| 50, all at once (4.2's run) | 30 / 90 | none tried | 360 / 70 | 193 ms |
| 50 | 50 / 0 | 5 / 0 | 479 / 0 | 104 ms |
| 200 | 200 / 0 | 20 / 0 | 1,376 / 520 | 931 ms |
| 500 | 500 / 1 | 50 / 0 | 1,572 / 3,203 | 2,634 ms |
| 500, lookup 600 a minute | 500 / 0 | 50 / 0 | 4,780 / 0 | 77 ms |

The first series found a fault, fixed before the rows above: a request a limit refused (429) stayed counted as a failed sign-in, so once a burst filled the address's window, every phone trying again after `Retry-After` kept it full (140 of 185 sign-ins of 200 phones refused, and none of 500). The address windows now count only the sign-ins the route refused (a wrong password, a lock).

A sign-in still counts while it is in flight, until its answer is sent, so a spray of one password across many ids cannot pass in one burst. The cost is the first row: 50 phones pressing in the same second get in 10 a minute. The owner kept 10 a minute and 100 an hour (D-220).

At 120 lookups a minute per address, the refused phones came back together when the window ended: 120 to 190 lookups in one second, all writing the window's one row, each taking up to 2.7 s against 13 ms in a quiet second. At 600 a minute (D-220) none of 500 phones was refused (`test-results/load/shared-address-runs-final.log`).
