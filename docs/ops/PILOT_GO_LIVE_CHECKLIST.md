# Pilot go-live checklist (Phase 3, one region)

## সংক্ষেপে (বাংলা)

পাইলট রিজিওনে production চালুর আগে এই তালিকার প্রতিটি ঘর পূরণ হতে হবে। প্রতিটি ঘরে লেখা আছে কে দেখবেন আর কীভাবে দেখবেন। একটি ঘরও বাকি থাকলে পাইলট শুরু হবে না।

- **আসল অ্যাকাউন্ট:** প্রথম মেইন অ্যাডমিন, পাইলটের কর্মকর্তারা আর স্বেচ্ছাসেবকেরা আসল নাম-নম্বরে।
- **ডেমো ডেটা নেই:** কোনো ডেমো অ্যাকাউন্ট, প্রকল্প বা উপকারভোগী নেই।
- **ডামি OTP:** বন্ধ, অথবা DECISION_LOG-এ মালিকের লিখিত অনুমোদন আর শেষ সময়সহ চালু।
- **ব্যাকআপ:** ব্যাকআপ নেওয়া হয় আর তা থেকে ফিরিয়ে আনা পরীক্ষা করা হয়েছে।
- **ভাইরাস স্ক্যানার আর ইমেইল:** চালু।
- **staging UAT:** পাস।

এখনো চারটি কাজ বাকি, যেগুলো ছাড়া production চালু হবে না বা ঠিকমতো চলবে না (অংশ ১): সার্ভার তৈরি (T3.0), ভাইরাস স্ক্যানারের সংযোগ, production ডেটাবেসে প্রথম মেইন অ্যাডমিন তৈরির উপায়, আর পরিষ্কারের কাজগুলোর ডেটাবেস রোল।

## How to use this list

- Copy it into the pilot's go-live record (the date, the region, the release tag) and tick each item there with the name of who checked it and the evidence (a command's output, a screenshot, a log line).
- The **owner** is the department's decision maker; **IT** is the organization's IT team that runs the server; **Claude** is the development team.
- Never paste a secret (a password, the dummy code, a key) into the record. Write that it was checked, not its value.

## 1. Work still to be done before any production start

These are not checks but missing pieces. Production does not start, or cannot be used, until each is done.

| # | Missing piece | Why it blocks | Owner |
|---|---|---|---|
| 1.1 | The staging and production servers (T3.0): the images, Caddy, PostgreSQL 17, the storage (NAS or S3), the worker | Nothing to deploy to | IT, Claude |
| 1.2 | The virus scanner's driver: `FILE_SCANNER` knows only `skip`, and a production start refuses `skip` (D-109) | The API refuses to start in production | Claude (ClamAV on its own server by default), IT (the ClamAV server) |
| 1.3 | A way to make the first Main Admin on the production database: the seed refuses every database but development and test (`apps/api/src/config/db-guard.ts`), and no other script makes an account | Nobody can sign in to create the other officials | Claude (a decision first: DECISION_LOG) |
| 1.4 | The database role of the cleanup jobs: `apps/api/prisma/sql/roles.sql` gives the deletions (expired codes and upload sessions, the purge functions, the ended rate-limit windows) to `css_jobs_cleanup`, a role without login, and the worker connects with the one `DATABASE_URL` | With `roles.sql` applied and the app connected as `css_app`, every cleanup job fails and its tables grow | Claude, IT (with T3.0) |

## 2. Accounts

| # | Check | Who | How |
|---|---|---|---|
| 2.1 | The Main Admin exists, and only one | IT | `select count(*) from users where is_system_owner;` answers 1 |
| 2.2 | The pilot's officials (the Department Head, the Monitoring Team, the PM, the region's RPM and Project Executives, the Finance Team) have real accounts and have each set their password through their own link | Owner | The Admin opens "মানুষ" → "কর্মী" and sees each of them active; each official confirms a sign-in on their own phone |
| 2.3 | Each official holds the right role and area | Owner | The official's profile in "কর্মী"; the RPM's region is the pilot region |
| 2.4 | The pilot's volunteers have registered with their own mobile and email, and each registration is approved | Owner (RPM, Executive) | "মানুষ" → "স্বেচ্ছাসেবক" shows them active; none waits under "অনুমোদনের অপেক্ষায়" |
| 2.5 | Every volunteer has an email on the account | RPM | During the pilot a password reset goes to email only (AUTH.md section 2.1.1); the volunteer list shows the email column |

## 3. No seed or demo data

| # | Check | Who | How |
|---|---|---|---|
| 3.1 | No demo account | IT | `select count(*) from users where email like '%@example.org';` answers 0 |
| 3.2 | No demo project, application or beneficiary | IT | `select count(*) from beneficiaries;` and `select count(*) from applications;` answer 0 before the first real application; `select code, year from projects;` lists only the pilot's real sessions |
| 3.3 | The reference data came from `pnpm db:migrate` alone (`reference:sync`), never from `pnpm db:seed` | IT | The deployment log shows `db:migrate` and no `db:seed`; the seed refuses a production database anyway |
| 3.4 | The production settings hold no development value | IT | The API started (a production start refuses every example secret, `RATE_LIMITS_RELAXED` and `SESSION_DEVICE_LIMIT_RELAXED`); `JOBS_INLINE=false`, `AUTH_COOKIE_SECURE=true`, `APP_ORIGIN` is the pilot's https address |

## 4. The OTP during the pilot

Choose one of the two paths and record which.

**Path A, a real SMS gateway (preferred).**

| # | Check | Who | How |
|---|---|---|---|
| 4.A1 | `OTP_DUMMY_ENABLED` is false or unset, and `OTP_PILOT_UNTIL` is unset | IT | The production settings; the API start log has no boxed dummy-OTP warning |
| 4.A2 | A registration's mobile code arrives as an SMS | Owner | One registration on a real phone |

**Path B, the dummy code for the registration's mobile check (O-49, D-222).**

| # | Check | Who | How |
|---|---|---|---|
| 4.B1 | The owner's written approval is in `docs/DECISION_LOG.md` with its D-number and the exact end time | Owner | The entry D-___ names the region, the end time with its offset (for example `2027-01-31T23:59:00+06:00`) and the people who receive the code |
| 4.B2 | `OTP_PILOT_UNTIL` equals that end time exactly | IT | The production settings, compared with the entry |
| 4.B3 | `OTP_DUMMY_CODE` is a secret outside git and is not `123456` or `246810` (the API refuses both) | IT | The secret store; the API started |
| 4.B4 | The API start log shows the boxed warning with the same end time | IT | The log line at start |
| 4.B5 | The home of the Admin, the Department Head and the Monitoring Team shows the pilot notice with the end time | Owner | Sign in as each |
| 4.B6 | Only the registration's mobile check takes the code: an email code arrives by SMTP, and a password reset goes to email | Owner | One registration and one password reset on a test person of the pilot |
| 4.B7 | No screen shows the code | Owner | The settings' channels card and the system health page say the dummy code is on, never its value |
| 4.B8 | The code reaches only the people the approval names, by hand | Owner | The owner gives it; it is never sent through the app, a group chat or this repository |

After the end time a running API issues real codes without a restart. Before the end time either the real gateway is live (then switch to path A) or the owner extends the window with a new written approval and a new D-number.

## 5. Backups and restore

| # | Check | Who | How |
|---|---|---|---|
| 5.1 | The database backup runs on its schedule, encrypted, off the server | IT | The backup log of the last 3 days (DEPLOYMENT.md section 6) |
| 5.2 | The stored files (NAS or S3 buckets) are backed up | IT | The same log |
| 5.3 | A restore drill succeeded after the last release: the database and the files restored into a separate place, the app opened on it, a photo opened | IT | RUNBOOK.md section 2; the drill log with date, duration and result |
| 5.4 | After a restore into another server, the indexes on name keys were rebuilt and the duplicate job run | IT | RUNBOOK.md section 2, its REINDEX steps |

## 6. Services

| # | Check | Who | How |
|---|---|---|---|
| 6.1 | The virus scanner scans every upload (after 1.2) | IT | Upload a harmless test file in a test project; the file opens after the scan. Upload the EICAR test string; it is quarantined |
| 6.2 | SMTP sends | IT | A set-password link and an email OTP arrive; the settings' channels card shows the SMTP host as configured |
| 6.3 | The worker runs | IT | `GET /api/v1/readyz` answers ready; a photo's thumbnail appears within a minute |
| 6.4 | Storage growth is reported | IT | The system health page shows the buckets' sizes |
| 6.5 | The helpline number works and is staffed during the pilot's hours | Owner | A test call; the number is written into `docs/training/HELP_AND_REPORTING_BN.md` before printing |

## 7. Readiness of the people and the release

| # | Check | Who | How |
|---|---|---|---|
| 7.1 | The staging UAT of `docs/testing/uat/PHASE_3_UAT_BN.md` passed, its feedback processed with `/css-uat` | Owner, Claude | The filled feedback table; no open item marked critical |
| 7.2 | The load test passed on staging with the production settings (NFR-02) | Claude, IT | `docs/testing/LOAD_TEST.md`, the staging run's row |
| 7.3 | The release is tagged and its notes written | Claude | `docs/gates/PHASE_3_RELEASE_NOTES.md` |
| 7.4 | Every pilot person received the training pack and one session | Owner | `docs/training/`; the champion volunteer of each area is named |
| 7.5 | The pilot project's sessions are set up and active, with the pilot region's areas | Owner (PM) | The session's "সারসংক্ষেপ" shows the stage active |
| 7.6 | "সমস্যা জানান" reaches its readers | Owner | One report from a volunteer arrives in "সমস্যার রিপোর্ট" for the Monitoring Team and the region's RPM |

## Sign-off

| Role | Name | Date | Signature |
|---|---|---|---|
| Owner (Department Head) | | | |
| IT | | | |
| Development (Claude, through the owner) | | | |
