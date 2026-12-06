---
title: Project dashboard and the first monitoring alerts (T3.3)
type: feat
status: in-progress
source: brainstorm
date: 2026-12-06
doc_review: 2026-12-06
---

# Project dashboard and the first monitoring alerts (T3.3)

## Goal

An official who opens a session sees on its first tab how the work stands: progress against the target, the applications by state, the distribution, the volunteers, the budget from the ledger and what needs attention, the whole session at the top and their own reach below. The system itself raises an alert when work is stuck or a rule is not followed, tells the people who can act, and closes the alert when the cause is gone.

## Problem

The summary tab of a session shows a stage strip and six counts (D-185); the distribution, the budget and the alerts each sit on their own tab or nowhere. The four alerts of the distribution workflow (BR-343) are stored and sent as notices, but no screen lists them and nothing closes them. The thresholds of BR-173 have been in the admin settings since T1.13 with nothing reading them. Before the pilot (T3.6) the PM, the RPMs and the Monitoring Team need one place per project that says where the work stands and where it is stuck (MASTER_SPEC A10, A11; SCREENS SCR-050; UX-10).

## Requirements

### The dashboard on the summary tab

- **R1** The session's summary tab ("সারসংক্ষেপ") is the project dashboard. Its sections come in this order (UX-10, SCR-050): the stage strip as today; progress cards (target, applications, approved, distributed or completed); the applications by state as a funnel; the open alerts; the budget; the area table; the volunteer summary; the stock account for a session with the distribution component.
- **R2** The stage strip and the progress cards count the whole session for every holder of `project.overview.view`, as the six counts do today (D-185 (3) stays). A reader without `dashboard.project.view` on the session sees only this top part.
- **R3** Every section below the progress cards counts only what the reader reaches: an RPM and a Project Executive the areas of the session they hold, a PM, the Department Head, an Admin, the Monitoring Team and the Finance Team the whole session. A reader whose reach is a part of the session sees a line saying the figures below are of their area ("আপনার এলাকা").
- **R4** The funnel shows the count of applications in each workflow state of the session's template, in the template's order, with waitlisted and rejected beside it. Each count opens the applications list with that state (and the chosen area) as its filter, for a reader who may open that list.
- **R5** The distribution section shows, for a session with the distribution component: approved, distributed (complete with photos), distributed with photos still missing, absent or later, not distributed, and the packages sent, received, in hand and damaged. A session without that component shows no distribution section.
- **R6** The budget section shows the cards of the ledger: planned (allocated), approved, spent or distributed, remaining, and, as two separate lines that are never added together, the beneficiaries' cost and the volunteers' expenses (claimed, verified, paid) (BD-29). It is the whole session's budget for every reader who holds `budget.view` on the session, as on the account tab (D-215); a reader without it sees no budget section. The area filter does not change it, and the section says so.
- **R7** The area table lists, per area of the session (the RPM's areas; inside one area the districts, then upazilas and unions as the filter narrows), the target where a quota exists, applications, approved, distributed and volunteers. It is paginated.
- **R8** The volunteer summary shows the number of active volunteers and teams, and a paginated table of the session's volunteers with their applications brought, approved and distributed and the date of their last work. No rating or category appears. A volunteer never reads the dashboard.
- **R9** Filters: the year chooses among the sessions of the same permanent project (D-176) and opens that session's dashboard; division, district, upazila and union narrow the sections of R3 to R5, R7 and R8 inside the reader's reach. The area filter is kept in the address, so a link or a reload opens the same view.
- **R10** A session with no applications yet shows its targets and zero counts with a line saying no application has come yet, not an error. A draft session shows the stage strip and the setup facts only.
- **R11** Every number of the dashboard is computed by one query service on the server, and the same service answers the tests: the dashboard of the demo iftar session shows exactly the numbers the demo seed holds, for the PM (whole session) and for an RPM (their area only).
- **R12** The dashboard works at 360 px, in Bengali and English, with English digits, light and dark; the cards stack and the tables scroll inside their own box.

### The alerts

- **R13** Seven alerts are raised by a scheduled job that runs every day, on sessions that are at work (not draft, closed or cancelled):
  1. review waiting: applications submitted or under review for longer than `reviewPendingDays` (7);
  2. approval waiting: applications reviewed and not decided for longer than `approvalPendingDays` (5);
  3. inactive volunteers (R16);
  4. distribution without the required photos: a row marked distributed whose photos its rule asks for have not arrived a day after it was marked (the photos travel after the text);
  5. stock not balanced: a volunteer's stock account that has its remaining figure and still shows a difference;
  6. repeated attempts on a known identity (R17);
  7. budget use: the used amount, as the budget card counts it, above `budgetAlertPercent` (90) of the planned budget.
  The thresholds are the admin settings of `monitoring.thresholds`; a changed threshold is used by the next run.
- **R14** One alert of a kind stays open per subject and never per application: review waiting, approval waiting and inactive volunteers are one alert per session and RPM area, carrying the current count, which each daily run brings up to date; stock and repeated attempts are one alert per volunteer and session; a distribution without photos is one alert per volunteer and session with its count; budget use is one alert per session.
- **R15** A notice goes out once, when the alert opens, never again while it stays open: to the Monitoring Team and the PMs of the program for every kind, and also to the RPM of the area for the kinds bound to an area (1 to 6). Budget use goes to the Monitoring Team and the PMs only. The notice opens the session's dashboard at the alert. The four alerts of BR-343 keep their notices and gain the area's RPM where their subject lies in an area.
- **R16** A volunteer is inactive only while there is work for them: (a) the session takes applications and the volunteer, assigned with the rules accepted, has brought no application for `inactiveVolunteerDays` (14) since the assignment or since their last one; or (b) the volunteer holds packages (received and not yet distributed, returned or counted damaged) and has recorded no distribution row for that many days. Between the end of the application window and the first receipt nobody is inactive.
- **R17** An attempt on a known identity is an application a volunteer tries to create or submit for a person who already has one in the same session and the server refuses (`beneficiary.already_applied`), or an offline entry held for verification because its identity number is known (BD-48). Each attempt is recorded; when one volunteer reaches 3 in one session the alert opens for that volunteer, with the count and the people concerned (the identity number masked as everywhere else). The number 3 is a new admin threshold beside the others.
- **R18** An alert whose cause can end closes itself at the next run when it has ended (nothing waits longer than the threshold, the volunteer worked again, the photos arrived, the account balances, the budget use fell under the percentage), with the time it closed. An alert about something that happened (damaged or lost goods, a shortage, repeated attempts on a known identity) stays open until a person closes it with a comment: the Monitoring Team, the Department Head, an Admin, or a PM of the session's program. The close is audited with the comment. A closed alert of this kind does not open again for the same event; a new event opens a new one.
- **R19** The dashboard's alert section lists the session's open alerts the reader reaches: kind with its icon and label, area or volunteer, count, since when, and for a holder of the close permission the close action. An alert bound to an area or a volunteer is listed only for a reader who reaches that area; a session-wide alert for every reader of the session's alerts. Readers are the holders of `monitoring.view` on the session; others see no alert section. An alert about waiting applications opens the applications list filtered to that state and area, oldest first.
- **R20** The My Work home gains one attention item for a holder of `monitoring.view`: "N টি সতর্কবার্তা খোলা", counting the open alerts within their reach. It opens a plain list of those alerts across the sessions (kind, project and session, area or volunteer, count, since when; open and closed; filters by kind and project), from which an alert opens its session's dashboard and a close-by-hand alert can be closed.
- **R21** The demo seed holds at least one open alert of each kind that the iftar demo's data can cause, so the dashboard and the list show them after `pnpm db:seed --set demo`.

## Scope

- In: the dashboard on the summary tab with its query service and filters; the seven scheduled alerts and the area's RPM on the four existing ones; closing by the system and by hand; the alert section, the home attention item and the plain alerts list; the new threshold and the photo grace in the admin settings; notices and their bn/en texts; the demo seed, the Phase 3 UAT scenes, OpenAPI, permissions, BUSINESS_RULES, SCREENS and the authorization matrix.
- Out (not now):
  - the program, central and dawah dashboards and the progress cards of the My Work home (T6.1);
  - the monitoring control centre: stuck work by person, regularity, assignment and escalation of alerts (T5.2);
  - the other alerts of BR-173: no update from a দায়ী or a paid volunteer, incomplete activity, implementation delayed, overdue documents, repeated deficiency reports, the photo data-quality alert of BR-241 (Phases 4 and 5);
  - an export of the dashboard and the "রিপোর্ট" tab (it stays "শীঘ্রই আসছে");
  - email or SMS for alerts (in-app notices only);
  - the work summary per person (BD-41, Phase 5).

## Key decisions

Answers of the owner in chat on 2026-12-06 (to be recorded as one decision in `docs/DECISION_LOG.md`, the next free number after D-215, checked on `develop` at the time):

- **The summary tab is the dashboard**: opening a project shows the progress first, and no number lives in two places. Governs R1.
- **Whole session on top, own reach below**: the top cards stay as D-185 decided, the detailed sections follow the reader's reach, so "an RPM sees only their region's numbers" holds for everything below the top. Governs R2, R3.
- **Seven alerts now**: the five of the task plus review waiting and budget use, whose thresholds and data already exist. Governs R13.
- **One alert per session and area, one notice at opening**: 300 waiting applications are one alert with a count, not 300 notices. Governs R14, R15.
- **The area's RPM gets the notice too**: the work is in their hands. Governs R15.
- **Closing**: by the system when the cause ends; by the Monitoring Team, the Department Head, an Admin or the program's PM with a comment for events. Governs R18.
- **Repeated attempts count from 3 by one volunteer in one session**, editable in the settings; a single attempt is normal. Governs R17.
- **Inactive only while there is work**: no alert in the gap between the application window and the distribution. Governs R16.
- **Scope**: the project dashboard, plus one attention item on the home and a plain alerts list; the wider dashboards and the control centre keep their phases. Governs R20.

Choices of this document, for the owner to object to:

- **The year filter switches sessions**: a session is one year's work of a permanent project (D-176), so the year opens the sibling session. Governs R9.
- **A day's grace for missing photos**: photos sync after the text (constitution §9), so a row is "without photo" only once a day has passed; the grace is a setting. Governs R13 (4).
- **The budget is not cut by area**: a session has one budget (BD-29), read whole as on the account tab. Governs R6.
- **Readers follow the permissions already decided**: `dashboard.project.view` for the sections, `budget.view` for the budget, `monitoring.view` for the alerts (so a Project Executive sees no alert section unless granted it). Closing by hand needs a permission of its own, which the plan names. Governs R2, R6, R18, R19.
- **The budget-use alert follows the budget**: only a reader who may see the session's budget sees it, counts it on the home or receives its notice. Governs R6, R15, R19.
- **A shortage alert is per area**, no longer one per session, so the RPM of the area where the packages fell short hears of it. Governs R15.
- **The people in an attempts alert**: the name and the BEN number for a reader who may open that person's profile, the count alone for anyone else; the notice names the volunteer and the count only. Governs R17.

## Success criteria

- A test builds the demo set and compares every number of the iftar session's dashboard with the seeded rows, as the PM and as the Dhaka RPM.
- An RPM of another area receives no number, alert or notice of an area they do not hold.
- A second run of the alert job on unchanged data writes no alert and sends no notice.

## Technical decisions

- **Stack profile unchanged** (CLAUDE.md "Stack profile"; ST-43): Express 5 with `defineRoute`, Prisma 7 on PostgreSQL 17, pg-boss, React 19 with the asf UI contract. No new dependency. The funnel and the budget are drawn with the contract's `ProgressBar` (segments) and `ProgressStat`; the contract has no chart piece and none is needed.
- **One service for the work figures**: `apps/api/src/services/project-dashboard.ts` computes every count of R3 to R5, R7 and R8 from one reach (`access.scopeFor(principal, grants, 'dashboard.project.view', 'application')` then `applicationWhere`, the pattern of `FinanceListsService.areaReach`, `finance-lists.ts:240`), so no number is computed twice. The top cards stay on `GET /projects/{projectId}/summary` (`project-series.ts:589`), which gains `completed` (the applications whose work is complete; the screen calls it distributed on a session that distributes).
- **The money and the stock keep their own services**: the budget section reuses `BudgetCard` and `CostLines` over `GET /projects/{projectId}/account`, the stock section `StockTable` over the stock account read; both already scope by the caller. The seed test reads them beside the dashboard, so R11 holds for every number without a second calculation of the ledger.
- **No server cache**: each dashboard read is a handful of grouped counts on one project inside `boundedRead`; the web keeps a read fresh for 60 s (TanStack Query `staleTime`) and refetches on focus. The calls are measured on css_erp_perf (`perf:lists`), and a cache is added only if a p95 misses the NFR.
- **An alert's subject is (kind, project, subject type, subject id)**: the partial unique index of `alerts` gains `project_id`, because the same location or volunteer is a subject in many sessions. Subject types: `project`, `activity` (existing), `area` (a location that is an RPM's area of the session), `volunteer`. An application lies in an area by the rule of `applicationsIn` (`scope.ts:964`). Where two areas nest, each area's alert counts what lies inside it.
- **`alerts` gains** `location_id`, `resolved_by`, `resolution_note` and `updated_at` (`NOT NULL DEFAULT now()`, the existing rows filled from `raised_at`; DB-MIG-04); the count of an alert stays in `details`. Status uses `open` and `resolved` only. The alert's ETag for the close comes from `updated_at`.
- **Every alert that is not about the whole session carries its location**, and a CHECK enforces it (`subject_type = 'project' OR location_id IS NOT NULL`): an area alert its area, a volunteer alert the volunteer's region on the session (`project_volunteers.region_location_id`, never empty and one per volunteer and session), an alert born from an application that application's region (`applications.region_location_id`). A reader reaches such an alert only when its location is one of their areas on the session or lies inside one (the ancestry rule of `applicationsIn`); nothing falls back to session-wide. The migration fills the location of the existing `damaged_goods` rows from their application before it adds the CHECK.
- **The four existing kinds**: `damaged_goods` (subject `activity`) takes its application's region; `stock_shortage` moves from one alert per session to one per area (subject `area`, the region of the application that fell short), so the area's RPM is told (R15); `stock_unbalanced` and `distribution_without_photo` are raised at the close about the whole session and stay session-wide, their details holding counts only. `AlertInput` gains `locationId`, and its `actorId` becomes optional.
- **Budget use is read only with the budget**: the `budget_use` alert is listed, counted on the home and sent only for readers who hold `budget.view` on the session, so R6 holds for the alert too; its details carry the percentage and no amount.
- **The people of an attempts alert are resolved at read**: `details` holds profile ids only; the list answers each person's name and BEN number through the beneficiary services' field mask for a reader who may open that profile, and the count alone otherwise. Notice texts, logs and the audit entry of a close carry the volunteer and the count, never a beneficiary's name or number.
- **Kinds**: closing by the system for `review_waiting`, `approval_waiting`, `inactive_volunteers`, `photos_missing`, `stock_difference`, `budget_use`; by hand for `identity_attempts` and the four existing kinds (`damaged_goods`, `stock_shortage`, `stock_unbalanced` and `distribution_without_photo`, which are raised at an event or at the close and never end by themselves). The two scheduled distribution kinds get names of their own so the close-time kinds keep their meaning (BR-343).
- **Attempts are their own append-only table** `identity_attempts` (project, volunteer, actor, the profile concerned, the kind `refused` or `held`, the time): the refusal happens in a transaction that rolls back, so the row is written in a short transaction of its own before the error is thrown. It stores the profile's id, never an identity number. Only a refusal `beneficiary.already_applied` and a held entry carrying the flag `existing_identity` count; an entry held for any other flag does not. The rows are kept like the audit log (BD-46); a profile retired by a merge keeps its rows and is named through the kept profile at read.
- **The scan is one daily job on the existing `alerts` queue** (`queues.ts:19`, no consumer yet), wired like `jobs/duplicates.ts` in `consumers.ts:204`. Each kind is one set-based query over the sessions at work that returns its subjects with counts; one reconcile step opens the missing alerts, brings the counts of open ones up to date, and resolves the system-closed kinds whose subject no longer appears or whose session is no longer at work. A second run on the same data changes nothing: a row is written only when its count or details changed, so `updated_at` moves only then.
- **Notices**: `ProjectEvents.alertRaised` (`project-events.ts:228`) takes the alert's location and adds the recipients rule `{ project: { rpms, regionLocationId } }` (`recipients.ts:36`) for the area kinds; the job publishes with no actor (`actorId` is optional in `notifications/service.ts:25` and becomes optional in `alertRaised`). The notices are built before the scan (U6, then U7), so the scan's first alert already has its text.
- **Two new thresholds** `identityAttemptCount` (3) and `photoGraceHours` (24) in `monitoring.thresholds`. The schema is a strict object and a stored value that fails it falls back to the defaults (`settings.ts:118`), which would discard an admin's edited thresholds, so the migration adds the two keys to a stored row.
- **A new permission `monitoring.alert.close`** (PROGRAM for the PM; the Monitoring Team, the Department Head and an Admin as they hold `monitoring.view`), an ordinary permission, not a key one. The reads use `monitoring.view`. Every new endpoint has its refusal test (TS-13).
- **Migration** with a hand-written `down.sql` (CLAUDE.md; DB-MIG-02, DB-TX-03): CHECK constraints for the attempt kind and the alert's subject type; the index is replaced in the same migration (the table is small, so no concurrent build; DB-MIG-06 does not apply).
- **Layout of the summary tab**: stage strip, filters, progress cards, funnel with the distribution figures, alerts, budget, area table, volunteers, stock; the facts of the session (period, limit, program and the rest) follow in one card at the end, so progress comes first (UX-10) and no fact is said twice.

## Implementation units

### U1. Decision and business rules
- **Goal:** Record the owner's answers and the rules before any code.
- **Requirements:** R1 to R21 (as rules)
- **Files:** `docs/DECISION_LOG.md` (next free number after D-215, checked on `develop`), `docs/BUSINESS_RULES.md` (BR-141, BR-172, BR-173, BR-343 updated; new rules for the dashboard's reach, the alert subjects and notices, the two ways of closing, the inactive rule, the attempts)
- **Approach:** As the D-215 row and BR-139; the register's Phase column so `pnpm rules:status --phase 3` lists the new rules.
- **Tests:** none (documents); `pnpm docs:check`.
- **Done when:** `pnpm docs:check` passes and each requirement has a rule id.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. Migration: alert subjects, closing columns, attempts, thresholds
- **Goal:** The tables carry what the alerts and the attempts need, and the existing alerts keep working.
- **Requirements:** R14, R17, R18, R13 (thresholds)
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<stamp>_alert_subjects/{migration.sql,down.sql}`, `apps/api/src/services/alerts.ts` (the `ON CONFLICT` target, the subject types, `locationId`), `apps/api/src/services/distribution-rows.ts` (the damaged goods alert passes its application's region), `packages/shared/src/settings/index.ts` and `settings.test.ts` (two fields and defaults), `docs/database/DATABASE_SCHEMA.md`, `docs/database/ERD.md`
- **Approach:** As the money migrations of T3.2 (`20261205110000` onwards) with their `down.sql`; the stored `monitoring.thresholds` row gets the two keys by `jsonb ||` only where they are missing; the migration round-trip test covers up and down.
- **Tests:**
  - unit: the thresholds schema takes 3 and 24 as defaults, refuses 0 and a fraction, keeps the earlier bounds.
  - integration: the migration round trip; a stored thresholds row edited by an admin keeps its values and gains the two keys; an alert of the same kind and subject on two sessions is two rows, a repeat on one session is absorbed; the distribution alerts still raise; an area, volunteer or activity alert with no location is refused by the database; an existing `damaged_goods` row gets its application's region and every existing row an `updated_at` equal to its `raised_at`.
  - existing: integration covered by `apps/api/test/integration/stock-account.test.ts` and the migration round-trip test; unit covered by `packages/shared/src/settings/settings.test.ts` (updated, not duplicated).
- **Done when:** `pnpm db:migrate` and the down script run clean on a seeded database and the distribution tests pass.
- **Depends on:** U1
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U3. The dashboard service and its endpoints
- **Goal:** One service answers every work figure of a session within the reader's reach.
- **Requirements:** R2, R3, R4, R5, R7, R8, R9, R10, R11
- **Files:** `apps/api/src/services/project-dashboard.ts`, `apps/api/src/routes/project-dashboard.ts`, `apps/api/src/container.ts`, `apps/api/src/app.ts`, `apps/api/src/services/project-series.ts` and `apps/api/src/routes/project-series.ts` (`sessionFigures` and `summary` gain `completed`), `apps/api/src/services/project-volunteers.ts` (`callerAreas` opened for reuse), `packages/shared/src/projects/dashboard.ts` with `dashboard.test.ts` (the filter and table request schemas; the response schemas stay in the route file as everywhere in the API), `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md`, `apps/api/test/integration/project-dashboard.test.ts`, `apps/api/test/integration/project-series.test.ts`, `apps/api/scripts/perf-lists.ts`
- **Approach:** Three operations with `defineRoute`, permission `dashboard.project.view`, scope project: `GET /projects/{projectId}/dashboard` (reach `whole` or `area`, the funnel by the template's states with waitlisted and rejected, the distribution figures when the component is on, the volunteer and team counts), `GET /projects/{projectId}/dashboard/areas` and `GET /projects/{projectId}/dashboard/volunteers` (page numbers, as the applications list). Filters `divisionId`, `districtId`, `upazilaId`, `unionId` as the applications list names them. Reach as `FinanceListsService.areaReach`; counts with Prisma `groupBy` under `applicationWhere`; the volunteers by the rule of `ExpenseClaimsService.officeWhere` (an assignment in the reader's areas, `expense-claims.ts:473`); everything inside `boundedRead`. The page size of the two tables is capped as the applications list caps it.
- **Tests:**
  - integration: the PM reads the whole session (the funnel sums to the applications count; the distribution figures match the rows); the Dhaka RPM and the Executive read only Dhaka's figures with `reach: area`; a Rangpur RPM reads none of Dhaka's; an RPM with no area on the session gets 404; a volunteer gets 403; the area filter narrows inside the reach and never widens it (a filter outside the reach answers zeros); a session with no application answers zeros and its targets; a draft session answers the empty shape; the area and volunteer tables page; no rating, category, identity number or mobile is in any response; the summary's `completed` equals the completed distributions.
  - unit: the area filter takes each level and nothing else, the narrowest place wins, a table's page and size keep their bounds.
  - existing: integration for the summary covered by `apps/api/test/integration/project-series.test.ts` (updated for `completed`).
- **Done when:** the contract recorder passes on the three operations and `authz:matrix` is regenerated.
- **Depends on:** U1
- **Size:** L
- **Risk area:** auth (scope inside a project), personal data (volunteer names)
- **Status:** done

### U4. The two thresholds in the admin settings
- **Goal:** An admin reads and changes the attempt count and the photo grace beside the other thresholds.
- **Requirements:** R13, R17
- **Files:** `apps/web/src/admin/settings/SettingsForms.tsx` and `settings.test.tsx`, `packages/shared/src/i18n/messages/{bn,en}/` (the namespace the card uses), `apps/api/test/integration/settings.test.ts`
- **Approach:** The existing thresholds form of `SettingsForms.tsx` on `useSchemaResolver` with `monitoringThresholdsSchema`; labels "একই পরিচয়ে চেষ্টার সীমা (বার)" and "ছবি আসার সময় (ঘণ্টা)".
- **Tests:**
  - integration: a save with the two fields is stored and audited; a body without them is refused (strict schema).
  - existing: the card's component test (updated to show and save the two fields).
- **Done when:** the settings page saves both fields in bn and en.
- **Depends on:** U2
- **Size:** S
- **Risk area:** none
- **Status:** done

### U5. Recording attempts on a known identity
- **Goal:** Every refused or held attempt is kept, so the scan can count them per volunteer and session.
- **Requirements:** R17
- **Files:** `apps/api/src/applications/attempts.ts` (new: `IdentityAttempts` with `record` and `refusedOn`, and the one refusal `alreadyApplied`), `apps/api/src/applications/attempts.spec.ts`, `apps/api/src/applications/service.ts` (the refusals of the create, the save and the send, and the held entry of the create), `apps/api/src/applications/merged-twins.ts`, `apps/api/src/container.ts`, `apps/api/test/integration/identity-attempts.test.ts`
- **Approach:** One helper that writes the row in a transaction of its own and never fails the request it sits in (a write error is logged and the refusal still answers 409). Only a volunteer's attempt is recorded; an official's, or a replay of the same client id, is not. Of the held entries only one carrying the flag `existing_identity` (`service.ts:409`) is recorded.
- **Tests:**
  - integration: a volunteer's second application for the same person answers 409 and leaves one attempt row with the profile's id; a replay of the same client id leaves none; an offline entry held for a known number leaves one of kind `held`; an entry held only for another flag leaves none; an official's refusal leaves none; the row holds no identity number.
  - existing: the refusals covered by the applications integration tests (their status and code unchanged).
- **Done when:** the application tests pass unchanged and the new test passes.
- **Depends on:** U2
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U6. Notices of the alerts
- **Goal:** The right people are told once when an alert opens, for the four existing kinds and the seven new ones.
- **Requirements:** R15
- **Files:** `apps/api/src/notifications/project-events.ts`, `apps/api/src/notifications/catalogue.ts`, `apps/api/src/services/alerts.ts` (the new kinds and severities, `locationId`, the optional actor), `packages/shared/src/notifications/templates.ts`, `packages/shared/src/notifications/links.ts`, the call sites of `AlertsService.raise` (`distribution-rows.ts:299`, `stock-account.ts:236` and `:272`, `applications/side-effects.ts:25` through `raiseForApplication`), `apps/api/test/integration/alert-notices.test.ts`, `docs/architecture/NOTIFICATIONS.md`
- **Approach:** As the four entries of `catalogue.ts:72` and their texts in `templates.ts:934`; the Bengali texts written with `ae-bangla-copy` (for example "{area}: {count}টি আবেদন {days} দিনের বেশি অনুমোদনের অপেক্ষায়"), carrying the area or the volunteer and the count only; every alert link opens `/admin/projects/{projectId}#alerts`. `alertRaised` takes the alert's location: a kind bound to an area adds the RPMs of that location, and budget use leaves out a recipient without `budget.view` on the session. `raiseForApplication` opens the shortage on the area of its application. `notifications:sync` adds the new texts at `db:migrate`.
- **Tests:**
  - integration (alerts opened through `AlertsService.raise`): an area alert tells the Monitoring Team, the program's PMs and the RPM of that area, and not the RPM of another area; budget use tells the Monitoring Team and the PMs only, and nobody without `budget.view`; a repeat absorbed by the open alert tells nobody again; a raise with no actor is accepted; a blocked or inactive official receives none; `damaged_goods` and `stock_shortage` now tell the area's RPM, and a shortage in Dhaka and one in Rangpur are two alerts; the two close-time kinds tell the Monitoring Team and the PM as before; the body of an attempts notice holds no beneficiary's name or number.
  - existing: the notices of BR-343 covered by `apps/api/test/integration/stock-account.test.ts` and the distribution tests (updated for the added recipient and the shortage's subject).
- **Done when:** the catalogue test and `pnpm i18n:check` pass, and every kind of `ALERT_KINDS` has its catalogue entry, text and link.
- **Depends on:** U2
- **Size:** M
- **Risk area:** permissions (who is told about an area)
- **Status:** done

### U7. The daily alert scan
- **Goal:** One job opens, counts and closes the seven scheduled alerts.
- **Requirements:** R13, R14, R16, R17, R18 (system close)
- **Files:** `apps/api/src/services/alert-scan.ts`, `apps/api/src/jobs/alert-scan.ts`, `apps/api/src/jobs/consumers.ts`, `apps/api/src/jobs/consumers.spec.ts`, `apps/api/src/container.ts`, `apps/api/src/services/alerts.ts` (`refresh`, `resolveBySystem`), `apps/api/test/integration/alert-scan.test.ts`, `docs/architecture/SYSTEM_ARCHITECTURE.md` (the jobs list)
- **Approach:** As `jobs/duplicates.ts` with its service: cron once a night (Asia/Dhaka), a `Clock` for the time, the thresholds read through `SettingsService` at each run. One query per kind returns `{ projectId, subjectType, subjectId, locationId, count, details }`; a single reconcile function applies them through `AlertsService` (open with its notice, refresh, resolve) and writes a row only when its count or details changed. The used share of the budget comes from `account.ts` of `@css/shared/projects`, the balance of a stock account from `stockBalance` of `@css/shared/distribution`, the photos from the rule of `distribution-photos.ts`.
- **Tests:**
  - integration, with a fixed clock, one case per kind: nothing opens under the threshold and one alert per area opens above it with the right count and its location; two areas give two alerts; the count follows the next run; the alert is resolved by the system when the cause ends; a changed threshold is used by the next run; a second run on the same data writes nothing and sends no notice; inactive volunteers only inside the application window or with packages in hand, never in the gap, never without accepted rules; attempts open at the third by one volunteer in one session, and not at two volunteers with two each; after a close by hand only attempts after the close count; a draft, closed or cancelled session raises nothing and its system-closed alerts are resolved.
  - unit: `consumers.spec.ts` checks the schedule and the worker of the new job.
- **Done when:** the scan run on the demo data opens the expected alerts, each with one notice, and a second run changes nothing.
- **Depends on:** U2, U5, U6
- **Size:** L
- **Risk area:** none
- **Status:** done

### U8. The alerts API, the close by hand and the home item
- **Goal:** A reader lists the alerts they reach and an authorised official closes an event alert with a comment.
- **Requirements:** R18 (by hand), R19, R20
- **Files:** `apps/api/src/services/alert-list.ts`, `apps/api/src/routes/alerts.ts`, `apps/api/src/container.ts`, `apps/api/src/services/attention.ts`, `packages/shared/src/attention.ts`, `packages/shared/src/projects/alerts.ts` (kinds, which close by hand, request schemas), `docs/security/permissions.yaml`, `docs/security/RBAC.md`, `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md`, `apps/api/test/integration/alerts.test.ts`, the attention integration test
- **Approach:** `GET /projects/{projectId}/alerts` and `GET /alerts` (permission `monitoring.view`, scope project; filters `kind`, `projectId`, `status`; page numbers) and `POST /alerts/{alertId}/close` (permission `monitoring.alert.close`, body `{ comment }`, a comment within the bounds of the other reason fields, audit `alert.closed` with the comment, `If-Match` on the alert from its `updated_at`). The lists cap their page size as the applications list does and sit behind the routes' usual rate-limit class. `budget_use` is listed and counted only for a holder of `budget.view` on the session, and the people of an attempts alert are resolved at read as the technical decisions say. The reach of an area or volunteer alert by its `location_id` against the reader's areas, as `projectWhere` and `applicationsIn` do; a session-wide alert by the session. The attention kind `alerts_open` with the route `/admin/alerts`, added as the other kinds of `AttentionService.items`.
- **Tests:**
  - integration: the PM lists every alert of the session; the Dhaka RPM lists Dhaka's and the session-wide ones and not Rangpur's; a Project Executive without `monitoring.view` gets 403; a volunteer gets 403; the Monitoring Team closes an event alert with a comment and it is audited; a close without a comment answers 422; a system-closed kind answers 409 on a close by hand; an RPM (no close permission) gets 403; a PM of another program gets 404; a stale `If-Match` answers 412; the attention count equals the open alerts in reach and is absent at zero; `GET /alerts` with no `projectId` answers a PM of another program none of this program's alerts, and a `projectId` outside the caller's reach answers an empty list; an RPM without `budget.view` neither lists nor counts `budget_use`; an attempts alert names its people for a reader who may open their profiles and gives the count alone otherwise; a comment over the length limit answers 422.; an attempts alert whose person was merged into another profile since names the kept profile, for a reader who may open it (the attempt rows stay on the retired profile, they are append-only)
- **Done when:** the contract recorder passes, `authz:matrix` is regenerated and `pnpm docs:check` accepts the new permission.
- **Depends on:** U2, U6 (the kinds)
- **Size:** L
- **Risk area:** auth
- **Status:** done

### U9. The dashboard on the summary tab
- **Goal:** The summary tab shows the dashboard in the decided order, scoped and filtered.
- **Requirements:** R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R12
- **Files:** `apps/web/src/admin/projects/ProjectOverviewPage.tsx`, `apps/web/src/admin/projects/summary/` (`ProgressCards.tsx` from `SessionCounts.tsx`, `StateFunnel.tsx`, `DistributionFigures.tsx`, `AreaTable.tsx`, `VolunteerTable.tsx`, `DashboardFilters.tsx`, `dashboard-api.ts`, `summary.test.tsx`, `dashboard.test.tsx`), `apps/web/src/api/schemas/dashboard.ts`, `apps/web/src/admin/roles.ts` and `roles.test.ts` (`canSeeDashboard`), `packages/shared/src/i18n/messages/{bn,en}/projects.json`, the MSW handlers in `apps/web/test/msw/`, `apps/web/e2e/dashboard.spec.ts`, `apps/web/tests/contract/dashboard.contract.test.ts`, `docs/ui/SCREENS.md` (SCR-050)
- **Approach:** Pages import only `@/ui`: `Card`, `Grid`, `ProgressStat`, `ProgressBar`, `DataTable` with pagination, `SelectField`; the area filter is `admin/AreaFilter.tsx` with its values in the address as `ApplicationsPage.tsx:424` keeps them; the session select lists the sibling sessions from the series detail the frame already reads and navigates to the chosen one. `BudgetCard` and `CostLines` from `apps/web/src/admin/projects/accounts/`, `StockTable` from `apps/web/src/admin/projects/distribution/`. Each funnel count links to the session's applications list with the state and the area filter. Read the design brief first (CLAUDE.md "UI rules").
- **Tests:**
  - unit (component, MSW): the sections render in the order of R1 (the alerts section comes with U10); a reader with `reach: area` sees "নিচের হিসাব আপনার এলাকার।" and a PM does not; without `dashboard.project.view` only the stage strip and the progress cards show; no budget section without the account; no distribution or stock section without the component; an empty session shows "এখনো কোনো আবেদন আসেনি।"; changing the area filter refetches with the ids and writes them to the address; the funnel count links to the filtered list; axe finds no violation in bn and en.
  - e2e (`dashboard.spec.ts`, desktop and mobile at 360 px, the demo iftar session): the PM (`pm.hum@example.org`) opens "প্রোগ্রাম ও প্রকল্প", the iftar session, and on "সারসংক্ষেপ" sees the headings "অগ্রগতি", "আবেদনের ধাপ", "বিতরণ", "বাজেট", "এলাকা অনুযায়ী", "স্বেচ্ছাসেবক", "মজুদের হিসাব" and the cards "লক্ষ্য", "আবেদন", "অনুমোদিত", "বিতরণ সম্পন্ন"; choosing a division in the area filter keeps the page and puts `divisionId` in the address; the RPM (`rpm.dhaka@example.org`) sees "নিচের হিসাব আপনার এলাকার।"; the select "সেশন" lists the session's label.
  - existing: unit covered by `apps/web/src/admin/projects/summary/summary.test.tsx` (updated to the new layout); e2e of the summary covered by `apps/web/e2e/screens.spec.ts` and the frame's spec (updated where a heading moved).
- **Done when:** the specs pass with `--repeat-each 3` and `--workers 1`, and `bundle:report` stays within 400 KB (the page is a lazy chunk).
- **Depends on:** U3
- **Size:** L
- **Risk area:** none
- **Status:** done

### U10. Alerts on the dashboard, the alerts list and the home item
- **Goal:** Readers see their open alerts on the session and across sessions, and close the event ones.
- **Requirements:** R1 (the alerts section), R18, R19, R20
- **Files:** `apps/web/src/admin/projects/summary/AlertsSection.tsx`, `apps/web/src/admin/alerts/` (`AlertsPage.tsx`, `AlertRow.tsx`, `CloseAlertDialog.tsx`, `alert-look.ts`, `alerts-api.ts`, `alerts.test.tsx`), `apps/web/src/api/schemas/alerts.ts`, `apps/web/src/routes/index.tsx` (`/admin/alerts`, lazy), `apps/web/src/admin/roles.ts`, `apps/web/src/features/home/AttentionList.tsx` and its test, `packages/shared/src/i18n/messages/{bn,en}/` (the alerts texts), `apps/web/e2e/distribution.spec.ts`, `apps/web/e2e/dashboard.spec.ts`, `apps/web/tests/contract/alerts.contract.test.ts`, `docs/ui/SCREENS.md` (SCR-050 gains the alerts section, SCR-017 the attention item, and the alerts list takes the next free screen id)
- **Approach:** The list as `admin/finance/FinancePage.tsx` (tabs "খোলা" and "বন্ধ", filters in the address); the close dialog is the kit's confirm dialog with its reason on react-hook-form, as `admin/applications/DecisionDialog.tsx`; each kind's icon, tone and sentence in `alert-look.ts`, as `admin/projects/state-look.ts`; a status colour always with an icon and a label. The sentence of a waiting alert links to the applications list with the state and the area.
- **Tests:**
  - unit (component, MSW): the section sits between the funnel and the budget; it lists the open alerts with kind, area, count and "{n} দিন ধরে"; "খোলা সতর্কবার্তা নেই" when none; the section is absent without `monitoring.view`; "বন্ধ করুন" shows only on event kinds and only with the close permission; the dialog "সতর্কবার্তা বন্ধ করুন" refuses an empty "মন্তব্য", and after the close the row is gone with "সতর্কবার্তা বন্ধ হয়েছে"; the home shows "3টি সতর্কবার্তা খোলা" linking to `/admin/alerts`; the list's tabs and filters keep the address; a Media Team account opening `/admin/alerts` sees "প্রবেশাধিকার নেই".
  - e2e: in `distribution.spec.ts`, after the close with a difference, the PM opens the run's session, sees the heading "সতর্কবার্তা" on "সারসংক্ষেপ" and under it "স্টকের হিসাব মিলছে না", presses "বন্ধ করুন", types a comment, confirms, and the alert is gone and listed under "বন্ধ" on `/admin/alerts`; in `dashboard.spec.ts`, the Monitoring account (`monitoring@example.org`) sees "সতর্কবার্তা খোলা" on the home, opens the list at the heading "সতর্কবার্তা" and from a row lands on the session's "সারসংক্ষেপ".
  - existing: e2e covered by `apps/web/e2e/distribution.spec.ts` (extended); the home list by the tests in `apps/web/src/features/home/` (updated).
- **Done when:** the specs pass with `--repeat-each 3` and `--workers 1`.
- **Depends on:** U8, U9
- **Size:** M
- **Risk area:** none
- **Status:** done

### U11. Demo data and the seed-number test
- **Goal:** The demo shows a living dashboard, and a test proves the numbers against the seed.
- **Requirements:** R11, R21
- **Files:** `apps/api/seed/sets/demo/alerts.ts` (new) and `index.ts`, `apps/api/test/integration/dashboard-seed.test.ts`, `docs/testing/DEMO_ACCOUNTS.md`, `docs/testing/PERFORMANCE.md`
- **Approach:** As `seed/sets/demo/money.ts`: deterministic rows on the iftar session that cause each kind its data can cause (applications reviewed long ago in Dhaka, a volunteer with no application, a distribution row without its photo, a stock difference, three attempts by one volunteer), then one run of the scan with the seed's clock; a rerun of the seed changes nothing. The test builds the demo set and compares every figure of the summary, the dashboard, the account and the stock of the iftar session with counts read straight from the seeded rows, as the PM and as the Dhaka RPM.
- **Tests:**
  - integration: the seed-number test above; the seed run twice gives the same alerts; `perf:lists` gains the three dashboard calls and the scan (numbers written to `PERFORMANCE.md`).
- **Done when:** `pnpm db:seed --set demo` on a fresh database shows the alerts and the test passes.
- **Depends on:** U3, U6, U7
- **Size:** M
- **Risk area:** none
- **Status:** todo

### U12. UAT scenes and documents
- **Goal:** The owner can test the dashboard and the alerts by a Bengali script, and every document follows the code.
- **Requirements:** all
- **Files:** `docs/testing/uat/PHASE_3_UAT_BN.md` (new scenes: the dashboard as PM and RPM, an alert opening and closing, the home item), `docs/ui/SCREENS.md`, `docs/architecture/SYSTEM_ARCHITECTURE.md`, `CLAUDE.md` (the repository map: the new services, job, pages and spec), `docs/MODULE_CATALOG.md`, `docs/STATUS.md`
- **Approach:** Scene ঝ (the alerts) is rewritten for the alerts on screen and their closing; the new scenes go before the closing scene ণ, which stays last under the next free letter, and the tester table of section 1 follows; written with `ae-bangla-copy` in the form of the existing scenes; `pnpm rules:status --phase 3 --report-only` for the rule register.
- **Tests:** `pnpm docs:check`; the web contract run against the E2E API.
- **Done when:** `pnpm docs:check` passes and the script's steps were walked once in the browser on the demo data.
- **Depends on:** U9, U10, U11
- **Size:** M
- **Risk area:** none
- **Status:** todo

## Checkpoints
- **Mode:** grouped (one by one 9, grouped 6, all at once 1; N is over 4, so one by one's 9 goes to grouped: 15)
- **Signals:** N 12, L 2,600, R 5, Fd 4, C 5, P 0
- **C1** after U2: foundation for U4, U5, U6 and U8, and a migration
- **C2** after U3: foundation for U9 and U11, scope inside a project
- **C3** after U5: personal data (U4 rides along)
- **C4** after U6: who is told about an area, and U7 depends on it
- **C5** after U7: foundation for U11
- **C6** after U8: auth, and U10 depends on it
- **C7** after U10: the web (size and file limit)
- **C8** after U12: end, with the full run

## Verification

- `pnpm typecheck` · `pnpm lint` · `pnpm docs:check`
- `pnpm test` (the API tests need `docker compose up -d` from the main checkout); the web project alone when the machine is loaded: `pnpm exec vitest run --project web --project shared`
- `pnpm --filter @css/api contract:coverage` · `pnpm --filter @css/api authz:matrix`
- `pnpm e2e` (at C8); single specs with `--repeat-each 3 --workers 1`: `dashboard.spec.ts`, `distribution.spec.ts`
- `pnpm --filter @css/web build` then `pnpm --filter @css/web bundle:report`
- `pnpm --filter @css/api perf:seed` (no `--fresh`) then `pnpm --filter @css/api perf:lists --only dashboard`
- `pnpm rules:status --phase 3 --report-only`

## Risks and rollback

- **Migration**: adds columns, a table and two JSON keys and replaces one index; `down.sql` drops them, restores the earlier index and removes the two keys. The down refuses while two open alerts share a kind and subject across sessions (the earlier index could not hold them); the round-trip test resolves the demo's alerts first, as the money migration's test clears its rows. The CHECK on the location is added after the existing rows are filled.
- **Scope leak**: an RPM reading another area's figures or alerts is the main risk; each read has its refusal test, and the reviews at C2 and C6 run at the security tier.
- **Notice flood**: a wrong subject would tell hundreds of people; the scan's "second run writes nothing" test and the "tells nobody again" test guard it.
- **Load**: the scan reads every session at work once a night; measured on css_erp_perf before C5 closes.
- After the merge: `pnpm db:migrate` (authorized on css_erp_dev) and, on the owner's word, `pnpm db:seed --set demo`.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at every checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/project-dashboard-alerts`
- **Updated:** 2026-12-06 17:30
- **Next:** U11, the demo alerts of the iftar session (`apps/api/seed/sets/demo/alerts.ts`) and the seed-number test (`apps/api/test/integration/dashboard-seed.test.ts`), and with it the Monitoring account's journey in `apps/web/e2e/dashboard.spec.ts`; then U12 and checkpoint C8
- **Reviewed through:** C7 at 31b01bfb
- **Uncommitted:** none
- **Notes:** U9 as built: the summary texts live in `admin.json` under `projects.summary` (not `projects.json`); the stage strip's card is "সেশনের ধাপ" and the whole session's cards are "অগ্রগতি" with the caption "পুরো সেশন", because the area filter stands above cards it does not narrow; the stock section uses the app's own word "মজুদের হিসাব" (`distribution.stock.title`); the funnel is a list of bars on the page's own CSS, since each state is a link; the four fact tiles are gone and every fact stands once in the card at the end; a reader refused the dashboard (403) or without an area on the session (404) keeps the top part, and a reader refused the account sees no budget; the dashboard's two component test files set a longer wait for the page's chain of reads. U10 puts `AlertsSection` between `StateFunnel`/`DistributionFigures` and `BudgetSection` in `ProjectOverviewPage.tsx` (element id `alerts`) and extends `test/msw/dashboard.ts`, `dashboard.test.tsx` and `dashboard.spec.ts`. The owner approved the plan in chat on 2026-12-06 with the three choices the plan review added (the budget-use alert follows `budget.view`; a shortage alert per area; the people of an attempts alert only for a reader of the profile). The untracked `apps/web/public/fonts/` is not part of this work and stays untouched. The decision is D-216 and the rules are BR-354 to BR-364; a rule whose module belongs to Phase 1 (M02, M17) fails `pnpm docs:check` without a register line, so each new rule has a `deferred to T3.3` line in the test-status register that the unit bringing its test replaces with the test's name. The migration is `20261206120000_alert_subjects`; `identity_attempts` also keeps the entry's `client_uuid` (a partial unique index), so an entry sent again from the phone's queue is one attempt; the thresholds schema is strict, so the admin's thresholds form sends the two new figures. Checkpoint C1 (three reviewers) found that form unable to save after U2, so U4 was built right after U2 and is reviewed with U3 at C2; the checkpoint also moved the index that can refuse to the top of the migration's `down.sql`. Left for later units: the reader of an attempts alert names a merged person through the kept profile (U8, its test is listed there); `beneficiary-merges.ts` still moves alerts with a `beneficiary` subject, which the new CHECK on `alerts.subject_type` never lets exist (unused before too; report it under Remaining issues, do not remove a key of the stored merge snapshots here). U3 as built: the summary's new figure is `completed`, since it counts the finished work of any kind of project and the screen names it by the session's kind; the packages sent, received, in hand and damaged stay with the stock account's read (BR-355 now says so) and the web reads them beside the dashboard; a reader of the whole session counts every volunteer at work on it, as the summary does, and a reader of a part the assignments of their areas (`ProjectVolunteersService.reachable`); the two tables page by `page` and `limit` with `meta.total`, and an unknown query key answers 400 as on every strict query; the web's `sessionSummarySchema` gains `completed` with the screen in U9; `perf-lists.ts` has the six dashboard cases (`--only dashboard`), measured before C5 closes. Checkpoint C2 (three reviewers): a volunteer given `dashboard.project.view` on a session did read the dashboard (the permission is not a sensitive one, so the hard rules let it be given), so the service refuses a volunteer itself, with its test; the last work of a volunteer is dated only by the applications the table counts (work on no application stays the volunteer's own); the area table reads the volunteers of a page's places once instead of once per row. Not a defect, for the owner's word in the final report: the Finance Team reads the whole dashboard, the table of volunteers with their names and counts too, as R3 names it, while it has no volunteer tab (D-215); the tests fix that reading. The funnel covers all twelve states (a unit test proves it), so the reviewer's doubt there did not hold. U5 as built: the create, the save and the send each remember the person their write named and record after the rollback, so the refusal carries nothing and `merged-twins.ts` only shares the one refusal; a refused save or send of a draft is keyed by the draft's own client id, so the same draft tried again is one attempt; a team member's attempt is the lead's with the member as the actor; of the held entries only the one whose number is known under other names counts, and one whose pick ran out (the same flag, no number) does not. One change of behaviour beside the plan: two creates with the same client id arriving at once for a known person answered 409 to the second; it now answers the replay, as the create already did for a new person, and no attempt is kept. BR-362 keeps its `deferred` register line until the scan (U7) and the read of the people (U8) bring the rest of its tests. Checkpoint C3 (two reviewers): a save or a create refused by any other unique index answered the same 409 and would have been kept as an attempt on the draft's own person, so an attempt is kept only for the service's own refusal or the index of one application of a person per session (`isSecondApplication`, with its unit test). Kept as built: one row per entry, so a held entry or a draft tried for several people is one attempt (the key is the entry's client id, as the rule says). The scripted duplicate-code leads on the constructor of `IdentityAttempts` are the container's wiring convention. U6 as built: the readers of an alert are asked through one new recipient rule, `holding` (the people of other rules who hold a permission on a project), so the PM is told as a holder of `monitoring.view` and no longer as the program's `pm_user_id` (a blocked PM, or one whose monitoring was taken away on the session, hears nothing), and budget use is the same rule with `budget.view`; the RPMs are those of the session's areas at the alert's place or around it; an application's area is the narrowest area the session names around its union (`AlertsService.areaOf`), which the shortage and the damaged goods both use; the figures of a notice (`count`, `days`, `percent`) are read from the alert's details and a raise whose text would lack one fails; the texts of `damaged_goods` and `stock_shortage` name their area now, which `notifications:sync` ships as a new version; every alert links to `/admin/projects/{id}#alerts`, so the section of U10 carries the id `alerts` and scrolls into view. A notice never names the volunteer (D-099 and the shared tests keep people's names out of in-app entries), though D-216 (7) says it names the volunteer and the count: reported to the owner under decisions needed. The email of the earlier notification matrix for waiting approvals, reviews and budget use is not built. C4 (T2: logic, security, standards) found no P0 or P1; fixed: a workflow move may raise only `damaged_goods` and `stock_shortage` (`MOVE_ALERT_KINDS`), since a scan kind named in a template would fail the move for want of its figures. Kept: an application outside every area of its session gives an alert in its division that tells no RPM (the plan's rule, nothing falls back to session-wide). For U7: a raise whose notice lacks a figure throws, so every row of the scan carries its figures and one bad row must not undo the others (reconcile each kind, or each alert, in a transaction of its own). U7 as built: `AlertScanService.run` (one query per kind, one reconcile; each alert written on its own, a failure logged and the run failed at its end so the queue tries again), the job at 04:15 on the `alerts` queue. An area alert counts a row in every area of the session at or around its place and, where the session names none, in the row's own division (subject `area`, no RPM told), as `AlertsService.areaOf` does for a move. `updated_at` of an alert is the table's trigger's, so a refresh that changes nothing leaves it. Three readings of the inactive rule were built and are reported to the owner under decisions needed: a volunteer who reached the session's per-volunteer limit is not inactive, an account that is not active is not counted, and the 14 days run at the earliest from the start of the application window. Budget use opens strictly above the percentage (the amounts decide, not the rounded share). The photo alert reads every handover row of the sessions at work each night and the stock alert the whole `stock_balances` view: both are measured at C5. Checkpoint C5 (T2: logic, security, standards) found no P0 or P1. Fixed: an open alert about a volunteer follows the volunteer to the area of a moved assignment (`AlertsService.refresh` writes the area with what the alert found, nobody is told again); the volunteers the scan cannot place are one log line with their number, not a line each; a unit test keeps the kinds the system closes apart from the kinds a move raises and from the attempts. Not defects: an assignment is never removed, so an open alert never loses its place; a close by hand of a kind the system closes is refused in U8. For the final report under remaining issues: an application sent back from rejected to reviewed keeps the time of its first review (the template stamps no new one), so it counts as waiting for approval from that earlier day; an entry that waited for verification counts from its submission. Measured on css_erp_perf (docs/testing/PERFORMANCE.md, "The project dashboard and the alert scan"): `perf:seed` gained the distribution work of the completed applications, `perf:lists` the flag `--alert-scan-job`; the six dashboard reads are at 25 to 89 ms p95, the scan on unchanged data takes 11.3 s with 3,435 alerts open, an alert that opens about 85 ms (its notice), so nothing was changed. `perf:lists` needs the `S3_*` settings: this worktree's `apps/api/.env` still has the earlier `MINIO_*` names, so the run used the main checkout's file through `tsx --env-file`. U8 as built: `AlertListService` (`services/alert-list.ts`) with the reach filter `alertWhere` in `access/scope.ts` (an area reader reads the alerts whose place is one of their areas or inside it, and the session-wide ones; the revoked sessions and places left out); the kinds, which of them a person closes and the request schemas moved to `@css/shared/projects` (`alerts.ts`), and `services/alerts.ts` takes them from there; the routes `GET /projects/{id}/alerts`, `GET /alerts` and `POST /alerts/{id}/close` in `routes/alerts.ts`; the lists page by `page` and `limit` (25, at most 100) with `meta.total`; a row carries `byHand`, `mayClose` (the close permission reaching the alert) and `version` for `If-Match`; the home kind is `alerts_open`, opening `/admin/alerts`; the error codes are `alert.closes_itself` and `alert.already_closed` (409). A volunteer is refused by the service whatever was given to them, as on the dashboard. The people of an attempts alert are read through the kept profile of a merged one and filtered by the reader’s `beneficiary.view_all` scope; a reader without it gets an empty list. Learned on the way: Prisma drops an empty relation filter, so `{ OR: [a, { project: {} }] }` is `a` alone; a reader of every budget (a global role) lost the budget alert until the service returned no restriction for an empty session filter. An invalid query value answers 422 and an unknown key 400. The web screens of the alerts (U10) read `figures`, `area`, `volunteer` and `people` from these rows. Checkpoint C6 (T2: logic, security, standards) found no P0. One P1, true until U10: the home item `alerts_open` opens `/admin/alerts`, a page U10 builds on this same branch, so nothing ships between the two; U10 adds a test that every route of `ATTENTION_ROUTES` is a page the app registers. Fixed: the close writes only on the version the closer read (a refresh by the scan between the read and the write answers 412; the stored time is finer than the one read, so the condition is the millisecond the version lies in, an exact match never held); the page-by-number envelope of the dashboard and the alerts routes is one helper, `numberedPage` of `http/send.ts`. The scripted leads (duplicate code on the constructor and the route options, no test beside the service) did not hold: the integration test covers the service through its routes. U10 as built: the alerts texts are the block `alerts` of `admin.json` (`admin.alerts`); an alert's kind is named by its notice's title, so the plan's e2e words "স্টকের হিসাব মিলছে না" are "মালের হিসাব মেলেনি" on the screen and in `distribution.spec.ts`; the section stands after the distribution figures and before the budget; the result of a close is a notice in place ("সতর্কবার্তা বন্ধ হয়েছে", or that the alert had changed and the list was read again), as the admin pages say a success, not a toast; the list page is a `DataTable` whose rows are cards on a phone, with page numbers, and `/admin/alerts` has no sidebar entry (the home item and "সব সতর্কবার্তা" on a summary lead there); the area filter of the dashboard does not narrow the alerts section; a lifecycle move reads the alerts again (`ProjectFrame`), since a close opens them; `canSeeAlerts` is the global roles, the PM and the RPM, so a Project Executive and the Finance Team read the dashboard without the section; a waiting alert's sentence opens the applications by one state (`submitted` for the review, `reviewed` for the approval) and the alert's area, though the review count also holds `under_review` (remaining issue). The contract case needs a dispatch and its receipt before the damaged row (the receipt guard), and uses volunteer 3. One part of U10's e2e moves to U11: the Monitoring account's journey from the home item to the list and a session needs open alerts in the demo data, which U11 seeds; `dashboard.spec.ts` checks the section's heading for the PM and the RPM now. Verified for U10: the web component tests of the alerts, the summary, the frame, the home, the routes and the roles; typecheck; lint with the i18n check; `dashboard.spec.ts` and `distribution.spec.ts` on mobile and desktop, also with `--repeat-each 3 --workers 1`; the web contract suite (19 files, 78 tests); first route 380.1 KB of 400 KB. C7 (U9 and U10, T2, three reviewers): security found nothing. Fixed: the alerts list moves its address to the last page that holds alerts when a page past it is asked (the only alert of a page closed, or an old address); the funnel's counts are no links while another area's figures load; the alerts and the progress of a summary are named sections (`<section aria-label>`), so the Playwright specs find them by role and no spec reads a class of the template; the kind of the address is read by `kindOf`, without a cast; the contract tests meet the refusals (a volunteer on the alerts and the dashboard, an RPM on the close); the two whole-page accessibility tests of the summary carry a 20 s limit, since the page grew by a section. Kept: the alerts section stays inside the dashboard's guard (every holder of `monitoring.view` reads the dashboard), and the prop block the three numbered tables repeat (a lead of the scripted check, no defect). Under the whole web suite four tests of other areas timed out (the form builder, the permission panel twice, the home's phone items) and passed when their files ran alone: load, not this work. Verified for C7: the web and shared suites, typecheck, lint, both specs on mobile and desktop (also `--repeat-each 3 --workers 1`), the web contract suite (19 files, 79 tests).
