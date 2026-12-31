# RUNBOOK

Status: sections 1, 2 and 4 complete for staging and the pilot (task T3.0, 2026-12-10); incident response, change management and the WAL-based restore follow in task T6.5.

## IT টিমের জন্য সংক্ষেপে

- **প্রতিদিন সকালে:** `/var/log/css-erp-backup.log`-এর শেষ লাইনে `backup: ok` আছে কি না দেখুন। `missing` শূন্যের বেশি হলে আগে সেই ফাইলটি খুঁজুন।
- **সমস্যার ইমেইল:** worker-এর ইমেইলে সমস্যার নাম থাকে। প্রতিটি সমস্যায় কী দেখতে হবে, অংশ 1-এর তালিকায় লেখা আছে। সমস্যা না মেটা পর্যন্ত একই ইমেইল ছয় ঘণ্টা পরপর আসে।
- **প্রতি সপ্তাহে:** `docker compose ps`-এ সব অংশ `healthy` কি না, আর সিস্টেম হেলথ পাতায় ডিস্ক কতটা বাড়ল।
- **প্রতি মাসে:** রিস্টোর ড্রিল (অংশ 2)। প্রাইভেট কি রিমুভেবল ডিস্কে এনে চালান, কাজ শেষে ডিস্কটি সরিয়ে নিন। ফল ড্রিল লগে লিখুন।
- **প্রাইভেট কি:** দুটি কপি রাখুন, দুই জায়গায়, সার্ভারের বাইরে। কি হারালে কোনো ব্যাকআপ আর খোলা যাবে না।
- **রিলিজ ব্যর্থ হলে:** স্ক্রিপ্ট ফেরার দুটি পথ দেখায়: মাইগ্রেশন ফিরিয়ে নেওয়া, অথবা রিলিজের নিজের ব্যাকআপ থেকে রিস্টোর। কোনটি কখন নেবেন, অংশ 2-এ লেখা আছে।
- **প্রথম মেইন অ্যাডমিন:** অংশ 4-এর কমান্ড একবারই চালান। লিংকটি একবারই দেখায়; সেটি মেইন অ্যাডমিনের হাতে নিজে পৌঁছে দিন, ইমেইল বা চ্যাটে নয়।

## 1. Daily and weekly operations
Backup verification, queue and sync-failure review, storage growth, certificate renewal.

The nightly backup (DEPLOYMENT section 6) is installed once per deployment: copy `infra/cron/css-erp.cron` to `/etc/cron.d/css-erp`, replace its two paths, and give `backup.env` the backup disk's folder, the public key of `age-keygen` (made on IT's own machine; only the line starting `age1` goes to the server) and the status folder that `compose.env` mounts into the worker. Each morning, read the last line of `/var/log/css-erp-backup.log` (`backup: ok <stamp>, dump <bytes>, files <n> new, <n> already held, <n> missing`) or the marker `backup-last-success`. `missing` above 0 names a stored file whose row exists but whose file is not on the NAS: find it before anything else. A run refuses to start while another holds `<target>/.backup-running`; a lock whose process has ended (a crash) is removed by the next run, which also writes again any mirror file a crash cut short. `files_not_cleared` in the marker counts kept files the scan has not cleared (pending or failed): they are saved on a later night once clean, so a number that stays above 0 for more than a day means the scanner needs a look. The release checkout the cron runs from belongs to root, and no group or other user may write to it.

The worker checks the server every 15 minutes (`apps/api/src/jobs/ops-check.ts`): whether the API answers its readiness probe, the free space of the stored files' disk and of the backup status folder's, the jobs waiting in each queue, and the times in `backup-last-success` (older than 26 hours is a problem) and `drill-last-success` (older than 35 days). Each problem reaches the Monitoring Team in the app and the IT team at `OPS_ALERT_EMAIL` by email, once in six hours while it lasts; its end sends nothing, so a problem that stops being told for more than six hours has ended. What each one asks:

- the API does not answer: `docker compose ps` and the API's log; a failed release says its ways back (DEPLOYMENT section 5).
- a disk with little free space: the stored files' disk grows with every photo (the system health page shows the growth per bucket); the backup's disk is pruned by `prune-backups.sh`.
- a disk that cannot be read: the folder named in the message is not mounted into the worker or not readable by its user (uid 1000); the worker's log has the error. The backup's free space is read through the status folder, so keep that folder on the backup disk.
- jobs piling up: the queue named in the message; `notify` waits on the SMTP server, `photos` on the scanner and the worker's pace (`PHOTO_JOBS_AT_ONCE`).
- the backup or drill too old or missing: the last lines of `/var/log/css-erp-backup.log`, then the steps of section 2.

Each week: every service `healthy` in `docker compose ps`; the storage growth on the system health page against the NAS's free space; `docker system df` for the images and volumes (the release keeps the previous tag's images, so older tags can be removed with `docker image rm`). Caddy renews its certificate by itself well before it ends; a failed renewal shows in `docker compose logs web`, and the browser warns once the old one ends.

Each month: the restore drill of section 2, with its line in the drill log.

## 2. Restore procedure and drill
Step-by-step restore of database and object storage; monthly drill log with date, duration and result (NFR-35).

The backup key (D-224): IT makes the pair once with `age-keygen -o css-erp-backup.key` on its own machine, never on the server. Only the public line (`age1...`, also printed by `age-keygen -y css-erp-backup.key`) goes into `backup.env` as `BACKUP_RECIPIENT`. The private file is kept in two copies on removable disks in two places and comes to the server only for a drill or a restore, then leaves with the disk. Without it no backup opens. To change the key, make a new pair and put its public line in `backup.env`; the next backup uses it. Keep the old private key as long as anything made under it is kept: the dumps expire within 12 months, but the files mirror keeps every file as it was first encrypted, so the old key stays for good.

The monthly drill, by IT, with the private key brought for the run on a removable disk and taken away after it (D-224):

1. On the server: `infra/scripts/restore-drill.sh --identity <key file> <settings folder>`.
2. It restores the newest dump into `css_erp_restore_drill` (no other name), checks the eight business tables' counts against the counts the backup recorded before and after its dump, decrypts 50 sampled files from the mirror and checks each one's size and SHA-256 against its row, then writes `drill-last-success` with the time taken. The scratch database and folder are removed whether it passes or fails.
3. Write the line in the drill log below. A failure names its cause: a dump encrypted to another key or damaged, a table whose count lies outside the recorded range, a file missing from the mirror or differing from its row.

After a failed release (DEPLOYMENT section 5), the release script names its two ways back. Undoing the migrations is the smaller step when the release applied few and their `down.sql` keep the data the new code wrote (read each deploy note); restoring the release's own backup (`<target>/pre-release/`, taken after the API and the worker stopped) loses nothing, since nothing wrote between it and the failure. Either way, release the previous tag afterwards and run `smoke.sh`.

A real restore, after a loss (RTO 4 h, O-06), is a person's decision at each step:

1. Stop the api, the worker and the web: `docker compose ... stop api worker web`. On a new server, first bring up PostgreSQL and run the logins (DEPLOYMENT section 5, steps 1 to 3): the dump's owners and grants name the seven roles, and `restore.sh` refuses to start without them (on an empty PostgreSQL the restore otherwise stops at `role "css_erp_migrator" does not exist`; checked 2026-12-09).
2. `infra/scripts/restore.sh <settings folder> <dump.age> <key file> <new database> --files <empty folder>` restores the chosen dump into a new database (never the live one, never a name that exists) and decrypts the files mirror into the folder.
3. Compare, then bring it into service: rename the databases (`alter database css_erp rename to css_erp_before_restore; alter database <new> rename to css_erp;`) and copy the restored files into the NAS folder, keeping what is there.
4. Run the grants again (DEPLOYMENT section 5, step 5), start everything, and check `readyz`. The old database stays until the owner decides. The restored files folder holds personal data in plain form (mode 700): copy it into the NAS with the owner and mode the api expects, then remove it.

The files mirror keeps every file it saved, also the files the system later removes on purpose, such as an expired registration draft's photos (D-224, item 10). A request to erase a person's data reaches the backup only when IT removes that person's files from `files/` of the target by hand, by the keys the request names; the dumps expire with their retention.

Drill log (date, dump, restore time, result):

| Date | Dump | Restore | Result |
| --- | --- | --- | --- |
| 2026-12-09 | local staging copy, 58 files and 1 account | 7 s (20 s with the checks) | pass; a dump encrypted to another key refused with a clear message, scratch data removed (rehearsal on a developer machine, not the server) |

After a restore into a server whose collation or ICU version differs from the source (another operating system, a PostgreSQL upgrade), rebuild the indexes on expressions over text, because their stored order may no longer match: `REINDEX INDEX CONCURRENTLY beneficiaries_dup_name_father_mobile_idx;` and `REINDEX INDEX CONCURRENTLY beneficiaries_dup_name_dob_union_idx;` (the duplicate suggestions, built on `person_name_key`). Then run the nightly duplicate job once by hand (queue `duplicates`) so the pairs table matches the restored data. PostgreSQL warns about a collation version mismatch in the server log; `ALTER DATABASE css_erp REFRESH COLLATION VERSION;` clears the warning only after the rebuild.

## 3. Incident response
Severity levels, who to contact, first actions, communication to field users during distribution season.

## 4. Common tasks
Revoke a device session, unlock an account, re-send donor emails, re-run a failed sync batch, regenerate an export, rotate a secret.

The first Main Admin of a new deployment (AUTH.md section 11, D-224), once, after the first release, with `C` as in DEPLOYMENT section 5:

```sh
$C --profile tools run --rm -T tools pnpm admin:bootstrap --job-id <id> --name <name> --designation <title> --email <email>
```

It prints the set-password link once (72 hours, one use) and sends nothing. Hand it to the person yourself, never by email or chat, and do not keep a copy. It refuses while a Main Admin exists. A link that lapsed before its use is replaced with `pnpm admin:bootstrap --renew` the same way, only while that Admin has no password yet; later links come from the officials' screen.

The API refuses to start with "APP_ORIGIN: set it to the app's own address" (D-204): production has no app address, or a loopback one, so every set-password link would open only on the server itself. Set `APP_ORIGIN` to the address officials open the app at (https) and start again.

After a migration in the Docker development stack (`docker compose up`): the api container keeps its own generated Prisma client, so a migration that adds a column needs `docker exec css-erp-dev-api-1 sh -c 'cd /app/apps/api && pnpm db:generate'` and `docker restart css-erp-dev-api-1`; until then a call that writes the new column answers 500 (`Unknown argument …` in the api log; the re-check of 2026-12-02 met it on the exports and the extra areas). On the host, `pnpm --filter @css/api db:generate` after the migration, then a restart of `pnpm dev`, does the same.

Exempting the office from the per-address rate limits (D-198): an Admin opens the settings' "নিরাপত্তা" tab from the office network, checks that "এই কম্পিউটারের ঠিকানা" shows the office's public address (if it shows the proxy's address or a private one, `TRUST_PROXY` does not name Caddy and every user looks like one client; fix that first), and adds it, or the office's range up to a /24. The list reaches the API at once; another API instance reads it within a minute. Remove an address when the office moves.

Rotating `LOCAL_KEY_SECRET` (the seal of the device keys, AUTH.md §5): set `LOCAL_KEY_PREVIOUS_SECRET` to the current value and `LOCAL_KEY_SECRET` to the new one, restart the api and the worker; every session is re-sealed under the new secret at its next refresh (within 30 days, the refresh window), and a key the previous secret sealed still opens meanwhile. After 30 days clear `LOCAL_KEY_PREVIOUS_SECRET` and restart again; a session that never refreshed in that time has ended and its key is dropped by the nightly cleanup anyway.

Moving the files to the NAS (D-168), once IT has mounted the NAS on the server: set `STORAGE_ROOT` to the mount for the api and the worker, keep `STORAGE_DRIVER=s3` and the `S3_*` settings, and run `pnpm --filter @css/api storage:copy --from s3 --to nas --dry-run` to see how many files wait, then the same without `--dry-run` (a `--limit 100` first is a fair trial; runs may go on while the app works). Each file and its thumbnails are copied and checked (the size, and the file's SHA-256 read back from the NAS), and only then is the row marked `nas`; the source is never changed, so a stopped run is run again and copies only what is left. An upload still being processed (`unprocessed`) waits for a later run, because its thumbnails come after it. A row reported `missing` has no object in the S3 store; a row reported `failed` did not arrive whole: look at both before switching. The switch itself: (1) stop the api, so no new file is written; (2) let the worker finish the `photos` queue (no file with `virus_scan = 'pending'` left), then stop it; (3) run the copy until it reports `remaining: 0` and exits 0; (4) set `STORAGE_DRIVER=nas` and start the api and the worker. The S3 store stays until a backup of the NAS has been checked. Each batch writes one `storage.copied` audit entry. After the switch, a later migration may drop the column's default `s3` (it stays while an older API may write during a deploy).

Security scan of a deployment (the ZAP baseline, before every gate and after a change of Caddy's headers): `sh infra/scripts/zap-baseline.sh https://<site address>/`, or with `--host-gateway` for a copy on the same machine whose name has no DNS entry (the local staging copy: `https://staging.css-erp.test/ --host-gateway`). It needs Docker and pulls the pinned ZAP image once. The scan only reads: it walks the pages for a minute, signs in nowhere and writes nothing, so it may run against production too. The reports are `test-results/zap/zap-report.html` and `.md`; it ends with status 1 when a FAIL rule of `infra/zap/rules.tsv` fired. A new WARN is looked at and either fixed (in Caddy or the app) or written into the rules with its reason. CI runs it on the staging drill's copy (`DRILL_ZAP=1`).

## 5. Distribution-day readiness
Pre-season checklist: load test done, helpline active, capacity verified, on-call.

The pilot of Phase 3 starts only when every item of `docs/ops/PILOT_GO_LIVE_CHECKLIST.md` is ticked and signed; each later region joins by the stages and the weekly feedback review of `docs/ops/ROLLOUT_PLAN.md`. The people of the field are trained with the Bengali pack in `docs/training/`.

The load test before each field rollout (NFR-02; method and results in `docs/testing/LOAD_TEST.md`, the scripts in `tests/load/`):

- On the development machine: `docs/testing/LOAD_TEST.md` section 9. The load data set lives only in `css_erp_perf_load`, which `load:seed` alone writes and which it refuses to write anywhere else or under `NODE_ENV=production`.
- On staging, once T3.0 has put it up: the API's and the worker's settings as they will run in production, including the API processes, the pool and the photo pace that `docs/testing/LOAD_TEST.md` section 8 proposes and the owner has decided. The load accounts are made on the staging database for that run only, with a password set in the shell for the run, and removed when it ends; the way to make them there is a step of T3.0, since `load:seed` writes only the local load database. k6 runs from a machine that can reach staging, with `BASE_URL` set to staging's address and `LOAD_ALLOW_HOST` to its host name, which the scripts require for any host other than this machine. Never against production, and never with production's data.
- Pass: the error rate below 0.5 % and each p95 within its target (lookup 300 ms, an application's send 500 ms, a batch of rows 1 s) over the 30 minutes of 2,000 volunteers; the photos the worker has not processed shrink back to none within the day. Record the run in `docs/testing/LOAD_TEST.md` with the server's numbers beside the local ones.

## 6. Change management
How hotfixes are deployed and recorded; link to DEPLOYMENT.md.
