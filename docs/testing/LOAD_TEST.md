# Load test and low-cost phone check (T3.4)

Status: in progress (2026-12-07). The distribution-day load of NFR-01 and NFR-02 and the phone's
first load and 3G wait of NFR-15 and NFR-16, measured on the development machine before the
field pilot (D-218). The run on the organization's server, which passes or fails NFR-02, follows
T3.0 with the same scripts.

## 1. Summary

To be written when the measurements and the fixes are done.

## 2. Machine and data set

The load database `css_erp_perf_load` is the measurement data set of `docs/testing/PERFORMANCE.md` (50,000 volunteers, 2,000,000 beneficiaries) built under its own name by `pnpm --filter @css/api load:seed`, which runs `perf:seed`, installs the job queue and then writes the day in the demo iftar session (IFT 2026, active, the distribution workflow): 2,000 volunteers of the set, one union each, with the role an approval gives their type (`volunteer_general` or `volunteer_both`, which the measurement set's volunteers lack), an accepted assignment, 20 approved applications each waiting for their package (40,000 in all), and one dispatch of 20 packages each, naming its courier office, received two days before. The demo session holds only an empty draft form, so the demo's ready application form is placed on it and published as the office places one. The 2,000 user ids are listed in the marker row `load.data_set`; only they sign in with `LOAD_PASSWORD` (at least 16 characters, set in the shell, never written or printed), their mobile number being the login id. `tests/load/.data/` (ignored by git) receives `accounts.json` (each account's login id, session, form version, the volunteer's division, district, upazila and union, and applications with their NIDs) and one photo of 240 to 300 KB at 1,600 × 1,200 pixels. The script writes only `css_erp_perf_load` on this machine and refuses `NODE_ENV=production` (`apps/api/scripts/load-db.ts`). The first build took 46 minutes on the development machine, 28 of them the name keys of 2,000,000 profiles; a run without `--fresh` keeps the data set and the day, sets the password again, gives a missing role and a missing courier office, and writes `accounts.json` again.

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

## 5. Findings

## 6. Results after the fixes

## 7. The phone

## 8. Remaining work and proposals for the owner

## 9. How to run it again
