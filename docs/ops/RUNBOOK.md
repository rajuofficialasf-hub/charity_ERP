# RUNBOOK

Status: outline, written in task T0.1 (2026-10-10); completed in tasks T3.0 and T6.5.

## 1. Daily and weekly operations
Backup verification, queue and sync-failure review, storage growth, certificate renewal.

## 2. Restore procedure and drill
Step-by-step restore of database and object storage; monthly drill log with date, duration and result (NFR-35).

After a restore into a server whose collation or ICU version differs from the source (another operating system, a PostgreSQL upgrade), rebuild the indexes on expressions over text, because their stored order may no longer match: `REINDEX INDEX CONCURRENTLY beneficiaries_dup_name_father_mobile_idx;` and `REINDEX INDEX CONCURRENTLY beneficiaries_dup_name_dob_union_idx;` (the duplicate suggestions, built on `person_name_key`). Then run the nightly duplicate job once by hand (queue `duplicates`) so the pairs table matches the restored data. PostgreSQL warns about a collation version mismatch in the server log; `ALTER DATABASE css_erp REFRESH COLLATION VERSION;` clears the warning only after the rebuild.

## 3. Incident response
Severity levels, who to contact, first actions, communication to field users during distribution season.

## 4. Common tasks
Revoke a device session, unlock an account, re-send donor emails, re-run a failed sync batch, regenerate an export, rotate a secret.

The API refuses to start with "APP_ORIGIN: set it to the app's own address" (D-204): production has no app address, or a loopback one, so every set-password link would open only on the server itself. Set `APP_ORIGIN` to the address officials open the app at (https) and start again.

After a migration in the Docker development stack (`docker compose up`): the api container keeps its own generated Prisma client, so a migration that adds a column needs `docker exec css-erp-dev-api-1 sh -c 'cd /app/apps/api && pnpm db:generate'` and `docker restart css-erp-dev-api-1`; until then a call that writes the new column answers 500 (`Unknown argument …` in the api log; the re-check of 2026-12-02 met it on the exports and the extra areas). On the host, `pnpm --filter @css/api db:generate` after the migration, then a restart of `pnpm dev`, does the same.

Exempting the office from the per-address rate limits (D-198): an Admin opens the settings' "নিরাপত্তা" tab from the office network, checks that "এই কম্পিউটারের ঠিকানা" shows the office's public address (if it shows the proxy's address or a private one, `TRUST_PROXY` does not name Caddy and every user looks like one client; fix that first), and adds it, or the office's range up to a /24. The list reaches the API at once; another API instance reads it within a minute. Remove an address when the office moves.

Rotating `LOCAL_KEY_SECRET` (the seal of the device keys, AUTH.md §5): set `LOCAL_KEY_PREVIOUS_SECRET` to the current value and `LOCAL_KEY_SECRET` to the new one, restart the api and the worker; every session is re-sealed under the new secret at its next refresh (within 30 days, the refresh window), and a key the previous secret sealed still opens meanwhile. After 30 days clear `LOCAL_KEY_PREVIOUS_SECRET` and restart again; a session that never refreshed in that time has ended and its key is dropped by the nightly cleanup anyway.

Moving the files to the NAS (D-168), once IT has mounted the NAS on the server: set `STORAGE_ROOT` to the mount for the api and the worker, keep `STORAGE_DRIVER=s3` and the `S3_*` settings, and run `pnpm --filter @css/api storage:copy --from s3 --to nas --dry-run` to see how many files wait, then the same without `--dry-run` (a `--limit 100` first is a fair trial; runs may go on while the app works). Each file and its thumbnails are copied and checked (the size, and the file's SHA-256 read back from the NAS), and only then is the row marked `nas`; the source is never changed, so a stopped run is run again and copies only what is left. An upload still being processed (`unprocessed`) waits for a later run, because its thumbnails come after it. A row reported `missing` has no object in the S3 store; a row reported `failed` did not arrive whole: look at both before switching. The switch itself: (1) stop the api, so no new file is written; (2) let the worker finish the `photos` queue (no file with `virus_scan = 'pending'` left), then stop it; (3) run the copy until it reports `remaining: 0` and exits 0; (4) set `STORAGE_DRIVER=nas` and start the api and the worker. The S3 store stays until a backup of the NAS has been checked. Each batch writes one `storage.copied` audit entry. After the switch, a later migration may drop the column's default `s3` (it stays while an older API may write during a deploy).

## 5. Distribution-day readiness
Pre-season checklist: load test done, helpline active, capacity verified, on-call.

The pilot of Phase 3 starts only when every item of `docs/ops/PILOT_GO_LIVE_CHECKLIST.md` is ticked and signed; each later region joins by the stages and the weekly feedback review of `docs/ops/ROLLOUT_PLAN.md`. The people of the field are trained with the Bengali pack in `docs/training/`.

The load test before each field rollout (NFR-02; method and results in `docs/testing/LOAD_TEST.md`, the scripts in `tests/load/`):

- On the development machine: `docs/testing/LOAD_TEST.md` section 9. The load data set lives only in `css_erp_perf_load`, which `load:seed` alone writes and which it refuses to write anywhere else or under `NODE_ENV=production`.
- On staging, once T3.0 has put it up: the API's and the worker's settings as they will run in production, including the API processes, the pool and the photo pace that `docs/testing/LOAD_TEST.md` section 8 proposes and the owner has decided. The load accounts are made on the staging database for that run only, with a password set in the shell for the run, and removed when it ends; the way to make them there is a step of T3.0, since `load:seed` writes only the local load database. k6 runs from a machine that can reach staging, with `BASE_URL` set to staging's address and `LOAD_ALLOW_HOST` to its host name, which the scripts require for any host other than this machine. Never against production, and never with production's data.
- Pass: the error rate below 0.5 % and each p95 within its target (lookup 300 ms, an application's send 500 ms, a batch of rows 1 s) over the 30 minutes of 2,000 volunteers; the photos the worker has not processed shrink back to none within the day. Record the run in `docs/testing/LOAD_TEST.md` with the server's numbers beside the local ones.

## 6. Change management
How hotfixes are deployed and recorded; link to DEPLOYMENT.md.
