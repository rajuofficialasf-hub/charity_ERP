---
title: Phase 3 pilot gate, without the server
type: feat
status: in-progress
source: brainstorm
doc_review: 2026-12-09
date: 2026-12-09
---

# Phase 3 pilot gate, without the server

## Goal
Everything the Phase 3 pilot needs that does not need the server is ready, so the pilot can start once T3.0 is done. That means:
- the phase gate's checks and documents;
- a production switch for the dummy OTP that holds only until a set date;
- an in-app "সমস্যা জানান" with its status and reply;
- a Bengali training pack;
- a go-live checklist;
- a rollout plan from the pilot region to all regions.

## Problem
T3.6 (PLAN) asks for a staging UAT and a pilot in one region on production. T3.0 has not been done: no staging or production server, Caddy, backups or restore drill, and the IT team's server details, domain and backup target are still missing. So the staging UAT and the pilot cannot run yet. The owner decided on 2026-12-09 that this task does now everything that does not need the server.

Three things the pilot needs do not exist yet:
- **The dummy-OTP switch.** O-49 lets the pilot run with the dummy OTP under an explicit, time-limited switch. Production refuses the dummy OTP outright today, and the switch is not built (AUTH.md says so).
- **A way to report a problem.** The app has no way for a person to report a problem from inside it.
- **Training and launch documents.** No training material or go-live list exists.

## Requirements

### Phase gate steps (`/css-gate 3`)
- **R1** Every Phase 3 module's documents agree with the code (the `/css-docsync` checks), and every mismatch is fixed.
- **R2** Each Phase 3 module is reviewed against MASTER_SPEC, BUSINESS_RULES, RBAC and API_STANDARDS. Critical findings are fixed with tests; the rest are listed under known issues in STATUS.md.
- **R3** The complete suite runs and its summaries are reported: unit, API and contract, E2E, axe. The report lists the Phase 3 BR ids still untested, with the reason for each.
- **R4** `docs/testing/uat/PHASE_3_UAT_BN.md` serves the staging UAT of the pilot testers (the pilot region's RPM, Project Executive and 20–30 volunteers). It covers the new "সমস্যা জানান", and its feedback table has the gate's columns.
- **R5** `docs/gates/PHASE_3_RELEASE_NOTES.md` is written in English with a Bengali summary at the top. `docs/gates/PHASE_3_SIGNOFF.md` is a draft whose sign-off line waits for the pilot.
- **R6** `gate-phase-3` is not tagged in this task. The tag comes when the owner signs off after the pilot.

### The pilot's dummy-OTP switch (O-49)
- **R7** Production starts with the dummy OTP only when a pilot end date is configured and has not passed. Without an end date, or after it, the API refuses to start, and the message names the setting.
- **R8** Once the end date passes, a running API refuses the dummy code without a restart.
- **R9** Every start with the switch on prints the boxed warning with the end date, and the log keeps it.
- **R10** While the switch is on, the Department Head, the Monitoring Team and Admins see in the app that the dummy OTP is on and until when.
- **R11** No production screen ever shows the dummy code.
- **R25** In production the dummy code serves only the mobile check of a new registration. Every email code stays real (SMTP). During the pilot a password reset goes to the person's email, and any other SMS code is refused with a message until a real gateway exists.

### In-app "সমস্যা জানান"
- **R12** Every signed-in person, volunteer or official, can open "সমস্যা জানান" from the app shell on a phone and on a computer.
- **R13** Sending a report needs the network. Without it, the screen says the network is needed and keeps what was typed.
- **R14** A report holds a required description and, optionally, one photo or screenshot (the upload rules of the files module). It also records by itself:
  - the page the person came from;
  - the app version;
  - the phone or browser;
  - the language;
  - the time.
- **R15** The Department Head, the Monitoring Team and Admins read and handle every report. An RPM reads and handles the reports of the volunteers inside their reach. A report from an official who is not a volunteer reaches the central team only.
- **R16** Readers see a list filtered by status and a report's detail. A volunteer never sees another person's report, and anyone else is refused.
- **R17** A report's status moves new → in progress → resolved. Resolving needs a comment, and every change is audited.
- **R18** The reporter sees their own reports with their status and the resolving comment, and gets an in-app notice when a report is resolved.
- **R19** A new report gives its readers an in-app notice.
- **R20** One person cannot flood the list: report sending has its own rate limit.

### Training, go-live and rollout documents
- **R21** `docs/training/` holds the Bengali training pack. It has a one-page quick guide per role for the winter/iftar flow:
  - Volunteer
  - RPM
  - Project Executive
  - PM
  - Finance Team
  - Monitoring Team
- **R22** The pack also holds a champion-volunteer checklist and the "সমস্যা জানান" and helpline instructions: in the app first, then the champion volunteer, then the helpline.
- **R23** A go-live checklist for the pilot covers each launch condition, and each item says who checks it and how:
  - real accounts created;
  - no seed or demo data;
  - the dummy OTP either off, or on with the owner's written approval in DECISION_LOG and an end date;
  - backups and a restore verified;
  - the virus scanner and SMTP live;
  - the staging UAT passed.
- **R24** A rollout plan takes the work from the pilot region to all regions. It covers:
  - the feedback loop: in-app reports and the testers' table, processed with `/css-uat`;
  - the conditions for widening, among them a real SMS gateway (O-49) and no open critical issue;
  - the order of regions.

## Scope
- **In:**
  - the gate steps above;
  - the pilot's OTP switch;
  - "সমস্যা জানান" with its readers, statuses, notices and audit;
  - the training pack, go-live checklist and rollout plan.
- **Out (not now):**
  - T3.0: the servers, Caddy, backups and the restore drill;
  - running the staging UAT and the production pilot;
  - a real SMS gateway (O-33);
  - sending a report offline;
  - more than one photo per report;
  - email or SMS for reports;
  - the `gate-phase-3` tag;
  - the owner's written approval of the dummy OTP itself, which is given at go-live.

## Key decisions
- **Only the work that needs no server** (owner, 2026-12-09): T3.0 is not done. The staging UAT, the pilot and the tag wait for it. Governs R1–R6, R23, R24.
- **Build the pilot switch now, turn it on later** (owner, 2026-12-09): the switch works only with an end date. The owner's written approval goes into DECISION_LOG before go-live. Governs R7–R11.
- **"সমস্যা জানান" in the app** (owner, 2026-12-09): this is a new feature, not only a helpline instruction. Governs R12–R20 and R22.
- **Readers: the Monitoring Team and Admins see every report, an RPM sees their own area's** (owner, 2026-12-09). Governs R15.
- **Network only, with one photo** (owner, 2026-12-09). Governs R13, R14.
- **Status and reply both** (owner, 2026-12-09): new → in progress → resolved, a comment to resolve, and the reporter sees the reply with a notice. Governs R17, R18.
- **A decision entry before building:** the switch and the new feature go into DECISION_LOG as proposed, until the owner confirms. D-222 is the next free number today; if a parallel session has taken it, use the next free one and change every reference (U1, U8's checklist).
- **The dummy code only for the registration's mobile check** (owner, 2026-12-09, after the security review: with one code for every OTP, anyone who knew it could reset any account's password, an Admin's too). Governs R25.
- **No maximum length for the pilot window** (owner, 2026-12-09): the owner's written approval names the exact end time, and the go-live checklist checks that `OTP_PILOT_UNTIL` matches it. Governs R7, R23.
- **The Department Head reads and handles reports too** (owner, 2026-12-09, in the plan's questions). Governs R15.
- **An official's report reaches the central team only** (owner, 2026-12-09): the Head, the Monitoring Team and Admins, never an RPM. Governs R15.

## Open questions
- Which region is the pilot region, and what is the helpline number? Neither blocks this task: the documents leave a marked blank for each, filled at go-live.

## Technical decisions
- **Stack profile unchanged** (`ST-40`–`ST-44`): the one in CLAUDE.md. Nothing new is added: Prisma for the new table, the storage adapter for the one photo, the notifications module, defineRoute.
- **The pilot switch is a setting with an end time** (`OTP_PILOT_UNTIL`, an ISO date and time with its offset). In production, `OTP_DUMMY_ENABLED=true` is refused at start unless `OTP_PILOT_UNTIL` is set and later than the start (`env.ts` superRefine, the same place as today's refusal). `OtpDeliveryService.dummy` reads the injected clock, so after the end time new codes are real codes with no restart.
  - A code issued before the end keeps its own lifetime of a few minutes.
  - In development and test, the dummy OTP stays as it is, and no end time is needed.
  - No maximum length for the window (owner); the approval names the end time.
  - In production the dummy code is issued only for `purpose = registration` on the SMS channel. Email codes always go through SMTP. A password reset in pilot mode goes by email for everyone (volunteers registered with a verified email, BD-44); any other SMS code (a reset by SMS, a new mobile) answers a localized refusal until a real SMS adapter is configured.
  - Production refuses an `OTP_DUMMY_CODE` equal to the development default (`123456`) or to `.env.example`'s value; the code is a secret kept outside git, given to testers only by the owner.
  - The lockout and the rate limits apply to dummy-code attempts as to any other.
- **Who sees that the dummy OTP is on:** `GET /me/attention` gains an optional `dummyOtp: { until: string | null }` for Admins, the Department Head and holders of `monitoring.view`. The My Work home shows a warning banner from it. The flag is never in the public settings, because telling every visitor the code is fake invites abuse. In development the banner shows whenever the dummy OTP is on, which keeps it testable.
- **The reports module copies the monitoring alerts** (T3.3):
  - the service and list pattern of `services/alert-list.ts`;
  - the close-with-a-comment dialog of `admin/alerts/CloseAlertDialog.tsx`;
  - the notices of `notifications/project-events.ts`;
  - the filters-in-the-address list of `admin/alerts/AlertsPage.tsx`.
- **Permissions** (`docs/security/permissions.yaml`, default deny):
  - `problem_report.create`: every role, SELF. Sending and reading one's own reports.
  - `problem_report.view` and `problem_report.manage`: GLOBAL for the Admin, the Department Head and the Monitoring Team; REGION for the RPM. An RPM's reach is the volunteer reach of `volunteerWhere` in `access/scope.ts`, so a report from an official never reaches an RPM.
  - None of them is a key permission.
- **Status moves:** `POST /problem-reports/{reportId}/status` with If-Match. new → in_progress → resolved; new → resolved is allowed too. Resolving needs a comment of 1 to 1,000 characters. Each move is audited as `problem_report.status_changed`.
- **The photo:** a file kind `problem_report_photo` (JPEG, PNG or WebP, the photo limits) linked to the report. Only the reporter uploads it, only while the report is new, and only one. It is read through the report's readers. It follows the voucher photo of a claim (`files/records.ts`, `use-file-upload.ts`).
- **Rate limit:** a new class `problem-report`, 10 reports an hour per user (`rate-limit/rate-limit.ts`), listed in openapi.yaml like the others.
- **What the client records by itself:**
  - the path of the page it came from (no query string, so no search terms or ids of people);
  - `VITE_APP_VERSION`;
  - the user agent;
  - the UI language.
- **Personal data:**
  - A report's description is the person's own text. The list shows the reporter's name and role to its readers only. Volunteers never see another person's report.
  - Reports and their photos are kept like the other records (BD-46, no hard delete).
  - The description, the comment and the user agent never go into the logs, and notices carry only the link and the status, never the text.
  - The form asks people not to write other people's personal details.
- **Limits on what the client sends** (shared schema and database checks): the path starts with `/`, has no `?` or `#` and is at most 200 characters; the version at most 40 characters of `[0-9A-Za-z.+-]`; the language `bn` or `en`; the user agent is read from the request header on the server and cut to 300 characters.
- **The photo's access:** the upload session checks that the caller is the report's reporter and the report is new. The download is the reporter's and the readers' inside `problemReportWhere`, and anyone else gets 404. Files are streamed with `nosniff` as the files module does.
- **Writes check scope too:** the status move reads the report through `problemReportWhere` inside the service, not only on the list.

## Implementation units

### U1. Decision, rules and STATUS
- **Goal:** Record the switch and the reports feature as proposed D-222 before building, with their business rules.
- **Requirements:** R7–R20 (their record), Key decisions
- **Files:** `docs/DECISION_LOG.md`, `docs/BUSINESS_RULES.md`, `docs/STATUS.md`
- **Approach:**
  - D-222 follows the shape of D-221.
  - New BR rows for the pilot switch and for reports: their readers, statuses, comment, photo, rate limit and notices. Status "untested" until the units test them.
  - STATUS: PR #99 merged at `53c6173c`, and T3.6 started.
- **Tests:** none (documents); `pnpm docs:check`
- **Done when:** D-222 is in the log, the BR rows exist, and `pnpm docs:check` passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. The pilot's dummy-OTP switch
- **Goal:** Production runs the dummy OTP only until a configured end time, refused at start without it and honoured at run time after it.
- **Requirements:** R7, R8, R9, R25
- **Files:** `apps/api/src/config/env.ts`, `apps/api/src/config/env.spec.ts`, `apps/api/src/auth/otp.service.ts`, `apps/api/src/auth/otp-delivery.spec.ts`, `apps/api/src/services/auth.ts` (the reset's channel), `apps/api/src/services/change-requests.ts` (a new mobile's code), the refusal's bn/en error text, `apps/api/test/integration/auth.test.ts`, `apps/api/src/server.ts`, `apps/api/.env.example`, `docs/architecture/AUTH.md`, `docs/security/SECURITY_POLICY.md`, `docs/ops/DEPLOYMENT.md` (section 4)
- **Approach:**
  - Extend the existing production refusal in the `env.ts` superRefine.
  - `OtpDeliveryService` gets the clock from the container, as other services do.
  - `otpStartupMessage` gains the end time.
- **Tests:**
  - unit (`env.spec.ts`):
    - production with the dummy OTP and no `OTP_PILOT_UNTIL` is refused, naming the setting;
    - an end time in the past is refused;
    - a future end time is accepted;
    - development needs no end time;
    - a malformed value is refused;
    - production refuses the development default code.
  - unit (`otp-delivery.spec.ts`):
    - before the end the code is the dummy code and nothing is sent;
    - after the clock passes the end, a new code is random and goes to the adapter;
    - the start message holds the end time;
    - in pilot mode, a registration's SMS code is the dummy code, an email code is random and goes to SMTP, and a password reset or a new mobile by SMS is refused.
  - integration (`apps/api/test/integration/auth.test.ts`, a harness in production pilot mode): a password reset asked by mobile in pilot mode goes to the email instead; five wrong dummy codes lock as any other code does.
  - existing:
    - unit covered by `apps/api/src/config/env.spec.ts` (production refusal, code required), `apps/api/src/auth/auth.spec.ts:144`, `apps/api/src/auth/otp-delivery.spec.ts`; update them rather than add duplicates;
    - integration covered by `apps/api/test/integration/admin-system.test.ts:34,104`, which must still pass.
- **Done when:** the unit tests pass, and AUTH.md no longer says the pilot flag is not built.
- **Depends on:** U1
- **Size:** L
- **Risk area:** auth
- **Status:** done

### U3. The dummy OTP shown to the central team
- **Goal:** Admins, the Department Head and the Monitoring Team see on their home that the dummy OTP is on, and until when. No production screen shows the code.
- **Requirements:** R10, R11
- **Files:** `apps/api/src/services/attention.ts`, `apps/api/src/routes/me.ts`, `docs/api/openapi.yaml`, `packages/shared/src/attention.ts`, `apps/web/src/api/schemas/` (the attention schema), `apps/web/src/features/home/TodayBanner.tsx` (or a sibling `DummyOtpBanner.tsx`), `packages/shared/src/i18n/messages/{bn,en}/home.json`, tests beside them
- **Approach:**
  - An optional field on the attention response, set only for those roles.
  - The banner uses the asf `Alert` and the existing words of the settings page's `DummyOtpAlert` (`admin.settings.channels.dummy_title`, "ডামি OTP চালু আছে"), with a new key for the end time: "শেষ সময় {date}". The settings and health pages keep their alert as it is.
- **Tests:**
  - integration (`apps/api/test/integration/attention.test.ts`, or the existing home test):
    - an Admin, the Head and the Monitoring Team get `dummyOtp` while it is on;
    - a PM, an RPM and a volunteer never get the field;
    - with the dummy OTP off, nobody gets it.
  - unit (web): the banner renders with and without an end time and renders nothing without the field; the registration and reset screens show no dummy note without `VITE_OTP_DUMMY`.
  - e2e: `apps/web/e2e/home.spec.ts` (desktop project): the Monitoring demo account on `/` sees "ডামি OTP চালু আছে"; a volunteer on `/` does not.
  - existing: home covered by `apps/web/e2e/home.spec.ts` and the web home tests; attention by its integration test; update them.
- **Done when:** the banner shows for the three roles only, and the tests pass.
- **Depends on:** U2
- **Size:** M
- **Risk area:** auth
- **Status:** done

### U4. Reports: table, permissions, shared schemas
- **Goal:** The data and access foundation of "সমস্যা জানান" exists.
- **Requirements:** R14, R15, R17
- **Files:**
  - `apps/api/prisma/schema.prisma`
  - `apps/api/prisma/migrations/<ts>_problem_reports/{migration.sql,down.sql}`
  - `docs/security/permissions.yaml`
  - `docs/security/RBAC.md`
  - `packages/shared/src/problem-reports/` (statuses, request schemas, limits)
  - `packages/shared/src/files/index.ts` (the new kind)
  - `apps/api/src/files/policy.ts`
  - `docs/database/DATABASE_SCHEMA.md`, `docs/database/ERD.md`
- **Approach:**
  - Copy `20261206120000_alert_subjects`: uuid ids, audit columns, the `set_updated_at` trigger, foreign keys with `ON DELETE RESTRICT`, indexes on `reporter_id` and `(status, created_at)`.
  - Checks:
    - `status IN ('new','in_progress','resolved')`;
    - a resolved row has a comment, `resolved_by` and `resolved_at`;
    - the description is 1 to 2,000 characters.
  - A hand-written `down.sql` (`DB-MIG-05`, ADR-003).
  - No hard delete.
- **Tests:**
  - unit (shared): the request schemas refuse an empty description and accept one at the limit; the status moves are allowed or refused.
  - integration: the migration's up-down-up round trip in `apps/api/test/integration/migrations.test.ts`; the permission registry loads the new names with their defaults (the registry test).
- **Done when:** the migration applies and reverses, and the registry and schema tests pass.
- **Depends on:** U1
- **Size:** M
- **Risk area:** migration, permissions
- **Status:** done

### U5. Reports: API, photo, notices, audit
- **Goal:** People send reports, and their readers list them, read them and move their status, with notices and audit.
- **Requirements:** R14–R20
- **Files:**
  - `apps/api/src/services/problem-reports.ts`
  - `apps/api/src/routes/problem-reports.ts`
  - `apps/api/src/container.ts`, `apps/api/src/app.ts`
  - `apps/api/src/access/scope.ts` (`problemReportWhere`)
  - `apps/api/src/files/records.ts`
  - `apps/api/src/rate-limit/rate-limit.ts`
  - `apps/api/src/notifications/{catalogue.ts,recipients.ts}`
  - `apps/api/src/notifications/problem-report-events.ts`
  - `packages/shared/src/notifications/templates.ts`
  - `docs/api/openapi.yaml`
  - `docs/security/AUTHORIZATION_MATRIX.md` (regenerated)
  - `docs/architecture/NOTIFICATIONS.md`
  - `apps/api/test/integration/problem-reports.test.ts`
- **Approach:**
  - Routes:
    - `POST /problem-reports` (class `problem-report`);
    - `GET /me/problem-reports`;
    - `GET /problem-reports` (status filter, page numbers like the alerts list, `boundedRead`);
    - `GET /problem-reports/{reportId}`;
    - `POST /problem-reports/{reportId}/status` (If-Match).
  - The photo goes through its own single request, `PUT /problem-reports/{reportId}/photo` (raw JPEG or PNG, as the registration photo; changed while building: the upload sessions need `file.upload`, which the Finance Team and the team members do not hold).
  - Notices are published in the same transaction (`publish(tx, …)`): a new report goes to its readers; a resolved one goes to the reporter.
- **Tests (integration):**
  - Creating:
    - a volunteer sends a report, which records its page, version, device and language;
    - the reporter adds one photo while the report is new, and a second photo or a photo after a status move is refused (409);
    - the eleventh report within an hour answers 429.
  - Reading:
    - the reporter lists their own reports with the resolving comment;
    - the Monitoring Team, the Head and an Admin list every report and filter by status;
    - the Dhaka RPM lists the report of a Dhaka volunteer but not that of a Rangpur volunteer (404 on its detail) nor that of a Project Executive;
    - a volunteer, the Finance Team and a PM reading another person's report get 404 (the read by id is open to every reporter, so out of reach is one 404), and 403 on the readers' list.
  - Status moves:
    - new → in progress → resolved, with the audit row of each move;
    - resolving without a comment answers 422;
    - a stale If-Match answers 412;
    - moving a resolved report answers 409;
    - new → resolved with a comment succeeds, with one audit row;
    - a Dhaka RPM moving a Rangpur volunteer's report or an official's report gets 404;
    - a volunteer, a PM or the Finance Team moving any report gets 403, the reporter's own included.
  - The photo:
    - another volunteer's photo for the report answers 404, a non-image 415, a second photo 409 and the same photo again 200 with `Idempotent-Replay`;
    - the reporter, the Monitoring Team and the Dhaka RPM read it; a Rangpur RPM, a PM, the Finance Team and another volunteer get 404;
    - the download carries `nosniff` and the photo's type.
  - Limits: a path with a query string, an unknown language or an over-long version answers 422; the stored user agent comes from the header.
  - Privacy: the notice bodies hold no description or comment text (checked on the stored notifications).
  - Notices:
    - a new report notifies the central team and the volunteer's RPM;
    - an official's report notifies the central team only;
    - resolving notifies the reporter.
  - Every response is checked by the contract recorder.
- **Done when:**
  - the integration tests pass;
  - `contract:coverage` lists no new operation without a success test;
  - `authz:matrix` is regenerated and its test passes.
- **Depends on:** U4
- **Size:** L
- **Risk area:** permissions, personal data, file upload
- **Status:** done

### U6. Reports: the screens
- **Goal:** Everyone finds "সমস্যা জানান" in the shell, sees their own reports, and the readers handle them on a list page.
- **Requirements:** R12, R13, R16–R18
- **Files:**
  - `apps/web/src/features/problem-reports/` (`ReportProblemPage.tsx`, `MyReportsPage.tsx`, `problem-reports-api.ts`)
  - `apps/web/src/admin/problem-reports/` (`ProblemReportsPage.tsx`, `ReportDetail.tsx`, `StatusDialog.tsx`)
  - `apps/web/src/routes/index.tsx`
  - `apps/web/src/components/shell/{ProfileMenu.tsx,MoreSheet.tsx}`
  - `apps/web/src/admin/navigation.ts`
  - `apps/web/src/api/schemas/`
  - `packages/shared/src/i18n/catalogue.ts`
  - `packages/shared/src/i18n/messages/{bn,en}/problem-reports.json` (a rest namespace)
  - `apps/web/test/msw/problem-reports.ts`
  - `docs/ui/SCREENS.md`
- **Approach:**
  - The form is built on the asf `Form` with react-hook-form and the shared request schema (`useSchemaResolver`).
  - The photo goes through `useFileUpload`, like `ClaimItemRow.tsx`. (Built instead: the photo is kept on the page, made smaller by `compressImage`, and sent by the raw `PUT /problem-reports/{id}/photo` once the report exists; the picker takes JPEG and PNG only, the types the server takes.)
  - Offline is read from `use-online.ts`. The form stays filled offline, and the send button is disabled with the message.
  - The admin list copies `AlertsPage.tsx`: the filters in the address, `PageCrumbs`, and a sidebar entry for the readers.
  - Notices link to the report.
  - Works at 360 px.
- **Tests:**
  - unit (web, MSW): the form refuses an empty description; offline shows "রিপোর্ট পাঠাতে নেটওয়ার্ক লাগবে" and keeps the text; the own list shows the status and the comment; the status dialog asks for a comment before "সমাধান হয়েছে".
  - e2e: `apps/web/e2e/problem-report.spec.ts`:
    - On the mobile project, the volunteer demo account opens the profile menu, presses "সমস্যা জানান", lands on `/report-problem`, writes a description, adds a photo, presses "পাঠান" and sees "রিপোর্ট পাঠানো হয়েছে".
    - Going offline before sending shows "রিপোর্ট পাঠাতে নেটওয়ার্ক লাগবে" and keeps the text.
    - On the desktop project, the Monitoring demo account opens `/admin/problem-reports`, sees the report under "নতুন", presses "কাজ শুরু করুন", then "সমাধান হয়েছে" with a comment.
    - The volunteer finds "সমাধান হয়েছে" and the comment on `/account/problem-reports`, and a notice in `/notifications`.
  - a11y: the three pages join `a11y.spec.ts` in both languages.
- **Done when:**
  - the component and E2E tests pass (`--repeat-each 3`, `--workers 1`);
  - `bundle:report` stays under its budget;
  - `class-names.test.ts` passes.
- **Depends on:** U5
- **Size:** L
- **Risk area:** none
- **Status:** done

### U7. The Bengali training pack
- **Goal:** Every pilot role has a one-page quick guide to the winter/iftar flow, plus a champion-volunteer checklist and the help-and-report instructions.
- **Requirements:** R21, R22
- **Files:** `docs/training/README.md`, plus one Bengali file per role and topic:
  - `docs/training/QUICK_GUIDE_VOLUNTEER_BN.md`
  - `docs/training/QUICK_GUIDE_RPM_BN.md`
  - `docs/training/QUICK_GUIDE_PROJECT_EXECUTIVE_BN.md`
  - `docs/training/QUICK_GUIDE_PM_BN.md`
  - `docs/training/QUICK_GUIDE_FINANCE_BN.md`
  - `docs/training/QUICK_GUIDE_MONITORING_BN.md`
  - `docs/training/CHAMPION_VOLUNTEER_CHECKLIST_BN.md`
  - `docs/training/HELP_AND_REPORTING_BN.md`
- **Approach:**
  - Each guide fits one printed page and walks the role's steps in the order of the flow, with each screen's own label and menu path read from the app's bn catalogue, not invented.
  - The steps run from registration and the project's consent, through receive, today's distribution with photos and the remaining figure, to expenses, verification and payment, the dashboard and alerts.
  - The help guide gives the order "অ্যাপে সমস্যা জানান → চ্যাম্পিয়ন স্বেচ্ছাসেবক → হেল্পলাইন". Blanks are marked for the helpline number and the pilot region.
  - Written with ae-bangla-copy, with English digits (UX-05).
- **Tests:** a reading check: every label quoted in a guide exists in `packages/shared/src/i18n/messages/bn/`, by a short grep in the unit's commit check; `pnpm lint` (prettier stays off docs).
- **Done when:** the eight files exist, each guide fits one page, and every quoted label matches the app.
- **Depends on:** U6
- **Size:** M
- **Risk area:** none
- **Status:** done

### U8. Go-live checklist and rollout plan
- **Goal:** The pilot has a checklist that says who checks each launch condition and how, and a plan from the pilot region to every region with its feedback loop.
- **Requirements:** R23, R24
- **Files:** `docs/ops/PILOT_GO_LIVE_CHECKLIST.md`, `docs/ops/ROLLOUT_PLAN.md`, `docs/ops/RUNBOOK.md` (links), `docs/ops/DEPLOYMENT.md` (links)
- **Approach:**
  - English with a Bengali summary at the top, like the release notes.
  - Each checklist item names its owner (the owner, the IT team or Claude) and the exact check:
    - the start guard refusing seed data;
    - the org seed set's real accounts;
    - `OTP_PILOT_UNTIL` equal to the end time the owner's written approval names, with that approval's D-number, and the dummy code a secret outside git;
    - the restore drill of RUNBOOK section 2;
    - ClamAV and SMTP;
    - the staging UAT result.
  - The rollout plan has three stages:
    - stage 1, the pilot region;
    - stage 2, the next regions;
    - stage 3, all regions.
  - Each stage has entry conditions: the real SMS gateway before stage 2, no open critical report, and the `/css-uat` round done. It also names the feedback loop: in-app reports and the testers' table, processed with `/css-uat`.
- **Tests:** `pnpm docs:check`
- **Done when:** both documents exist and cover every item of R23 and R24.
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done

### U9. The phase gate
- **Goal:** Phase 3's documents, review, full test run, UAT script, release notes and sign-off draft are ready, with no tag.
- **Requirements:** R1–R6
- **Files:**
  - `docs/testing/uat/PHASE_3_UAT_BN.md`
  - `docs/gates/PHASE_3_RELEASE_NOTES.md`
  - `docs/gates/PHASE_3_SIGNOFF.md`
  - `docs/gates/README.md`
  - `docs/STATUS.md`
  - `docs/BUSINESS_RULES.md`
  - whatever documents the docs sync finds stale
  - fixes with tests for any critical review finding
- **Approach:** follow `.claude/commands/css-gate.md` steps 1–6:
  - review each module (distribution, money, dashboard and alerts, load and performance, reports) in parallel subagents;
  - fix the critical findings with tests, and log the rest;
  - run the full suite and paste its summaries;
  - list the untested Phase 3 BR ids (`pnpm rules:status --phase 3`);
  - update the UAT script for the staging UAT, with a "সমস্যা জানান" scene;
  - write the release notes, and the sign-off draft with its line waiting for the pilot;
  - mark STATUS "Phase 3 complete pending the pilot".
  - Skip the `gate-phase-3` tag (R6).
- **Tests:**
  - `pnpm test`, `pnpm --filter @css/api contract:coverage`, the authorization matrix, `pnpm e2e` (with axe), `pnpm lint`, `pnpm typecheck`, `pnpm docs:check`, `pnpm rules:status --phase 3`;
  - the full E2E run once more if a review fix touches a screen.
- **Done when:** the gate's six steps are reported, every check passes (or a failure is explained with its evidence), and no tag is made.
- **Depends on:** U6, U7, U8
- **Size:** L
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped. Scores: one by one 9, grouped 6, all at once 1. One by one is only for plans of 4 units or fewer, so its 9 is added to grouped, which ends at 15.
- **Signals:** N 9, L 2,250, R 4, Fd 3, C 6 (the chain U1, U4, U5, U6, U7, U9), P 0
- **C1** after U1: foundation (the decision U2 and U4 build on)
- **C2** after U2: auth, and a foundation for U3 and U8
- **C3** after U3: auth (who sees the dummy OTP)
- **C4** after U4: migration and permissions, the base of U5
- **C5** after U5: permissions, personal data and file upload; U6 depends on it
- **C6** after U6: foundation for U7 and U9 (the screens the guides quote)
- **C7** after U9: end, after U7 and U8 (about 700 lines of documents with the gate's fixes)

## Verification
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm --filter @css/api contract:coverage`
- `pnpm --filter @css/api authz:matrix`
- `pnpm docs:check`
- `pnpm rules:status --phase 3`
- `pnpm --filter @css/web build` then `pnpm --filter @css/web bundle:report`
- `pnpm e2e`, and the new or changed specs with `--repeat-each 3 --workers 1`
- After the merge: `pnpm db:migrate` on css_erp_dev (one new migration)

## Risks and rollback
- **Migration:** the reports table is new and nothing else reads it, so its `down.sql` drops it with its trigger and indexes. The round trip is tested.
- **Auth:** the switch widens the production start: production today refuses the dummy OTP outright, and the new path allows it only with an end time and only for the registration's mobile check. The rollback is to unset `OTP_DUMMY_ENABLED`.
- **Notices:** new events only; no existing template changes. `notifications:sync` adds their templates at `db:migrate`.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at each checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/pilot-gate`
- **Updated:** 2026-12-09 19:30
- **Next:** C7, the last checkpoint: ae-review on c447af60..HEAD with the whole-branch ae-check, then the finish
- **Reviewed through:** C6 at 94553c1d
- **Uncommitted:** none
- **Notes:** C2 accepted risks: during the pilot anyone holding the fixed code can pass the mobile check of a registration for a number not yet registered (the owner chose the code for the registration SMS; the email check stays real and every registration is approved by an official); a reset started just before the end and finished after it asks again. The settings channels card and the system health read the dummy state through OtpDeliveryService.dummy. The integration harness takes env overrides (authHarness({ env })). BR-365 to BR-370 are marked deferred in the register until their unit lands its tests (the Phase 1 docs check needs every M01/M21 rule tested, deferred or manual); replace each line with its test line. The pilot behaviour is tied to OTP_PILOT_UNTIL being set, not to NODE_ENV, so tests run it. The owner chose on 2026-12-09: the dummy code only for the registration's mobile check; no maximum pilot window; the Head reads reports; an official's report reaches the central team only. C4 carried to U5: the RPM's reach is derived through the reporter's volunteer area (no area column on the report), an official's or an RPM's report never reaches an RPM reader, and the read by id applies the reach in the query with one refusal for unknown and out of reach; the status move is a conditional update with If-Match; the photo link only by the reporter, once, on their own report, keeping project_id null on the file (the duplicate index); the description stays out of the logs and the notice bodies; the hourly create limit per user with the notice fan-out held to one per reader per window; the page path is shown as text, never a link. The page and limit fields of the paged lists are one helper, pageQueryFields in @css/shared paging. U5 as built: the photo has its own route (PUT /problem-reports/{reportId}/photo, raw JPEG or PNG through reportPhotoBody and cleanImage; the app sends every photo as JPEG, so WebP of D-222 still works for the person), because the upload sessions need file.upload; the read by id uses problem_report.create at self and answers the own report or one inside problemReportWhere of the view scope, so out of reach is 404 for everyone; a reader of every report gets the plain id filter, since an empty filter inside OR would read as nothing; the notice problem_report_new is counted with one about for every report; a file of a report links in the slot photo; the upload-session kind enum of the contract gained problem_report_photo (U4 had left it out; the sessions still refuse the kind, no record type takes it). C5: the T2 review found no P0 to P2 in the code; fixed the photo decoded before the ownership check, the second read after the insert, the untested busy list and large photo; the seed test now counts 168 permissions (left at 165 in U4); contract coverage 296 of 296. Left as accepted: the resolve comment is the reason of the status audit entry (the audit is read only by the global roles); a double tap on send makes two reports, within the hourly limit. U6 as built: the photo is kept on the page and sent by the raw photo route once the report exists, JPEG or PNG only (so the WebP note above no longer applies: the picker takes the two types the server takes); the profile menu and the "more" sheet pass the page they were opened on; the e2e spec runs on the mobile project with the Monitoring Team in a 1280 px context of the same test, and accepts the scan's note in place of the photo; the i18n check's scanner now reads a namespace with a hyphen; web contract 80 of 80, the a11y sweeps 8 of 8, the first route 330.9 KB of 350. C6: the T2 review (logic, security, standards) found no P0 to P2 in the code; fixed the photo made smaller after another was chosen or removed (the later choice wins), the router state read without a cast, and the one mapping of the reporter's kind; added the sidebar and "more" tests of the report entries; dismissed the contract test's missing refusals, since the API integration tests prove the 403, 404, 409 and 412 answers against the contract. Left as accepted (as at C5): a send whose answer is lost can make a second report, within the hourly limit. U7: the pack follows the Phase 3 UAT scenes; the volunteer registrations are decided on the volunteer tab ("অনুমোদনের অপেক্ষায়"), not on the registrations page, which keeps the edit requests; the home has no attention item for problem reports, so the guides point to the menu and the notice; the label check (every quoted label is a value of the bn catalogue) checked 141 labels, none missing. U8: two missing pieces block any production start and are listed as such in the checklist, not built here: the virus scanner has only the `skip` driver, which a production start refuses, and nothing makes the first Main Admin on a production database (the seed refuses it); both go to the owner with T3.0. The checklist reads "no demo data" from the demo accounts' example.org addresses and empty application and beneficiary tables; there is no start guard against seed data, because the seed itself refuses a production database. The pilot's length and the order of the later regions are proposals for the owner. U9: five module reviewers and a docs check found no critical issue; four defects fixed at the gate with tests (rows only on a project that sends packages, no damaged goods in the office's record, the login id normalized before its rate-limit key is cut, reports from a pending account); 25 document mismatches fixed; the rest and two owner decisions (the ledger of an area-only reader, D-222's WebP wording) in the release notes. The whole `pnpm test` and `pnpm e2e` had timeouts when other runs shared the machine; the failed files and specs passed alone.
