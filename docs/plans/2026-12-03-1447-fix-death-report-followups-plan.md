---
title: Follow-ups of a reported death or relocation
type: fix
status: in-progress
source: brainstorm
date: 2026-12-03
doc_review: 2026-12-03
---

# Follow-ups of a reported death or relocation

## Goal

When a volunteer reports a beneficiary's death or relocation, the right officials hear of it, only the officials who work on it or oversee it read it, and setting back one of several confirmed reports never leaves the person's status wrong.

## Problem

T3.1 built the report, the office's decision and its notice (D-210). Testing it left three known issues (docs/STATUS.md):

1. A person can have confirmed reports on two applications. Setting back the second gives the profile the status from before that confirmation, which is already "deceased", so the profile stays wrong once both are set back in the other order, and nothing tells the office why the status did not change.
2. The notice `distribution_report` reaches only the RPMs of the volunteer's area. The Project Executive who reviews that area's applications hears nothing, and a volunteer with no area on the project sends no notice at all.
3. The report card shows to every official who can open the application, including the Media, Procurement and Finance Teams, although a person's reported death is not their work.

## Requirements

### Setting back one of several confirmed reports

- **R1** Setting back a confirmed report leaves the profile's status unchanged while another confirmed report of the same person stands on another application; when that report gave another status (a relocation standing while a death is set back), the profile takes the status of the report that stands (the owner, 2026-12-03, after review C1).
- **R2** In that case the office is told which application's confirmed report keeps the status: the review page names that application (its number, with a link) when the reader reaches it, and otherwise says only that a report on an application outside the reader's scope keeps the status, without its number.
- **R3** Setting back the last confirmed report of a person gives the profile the status it had before the first of those confirmations (normally "active").
- **R4** Every set-back is audited as today, also when the status stays; a status change is audited only when the status changes.

### Who hears of a report

- **R5** The notice `distribution_report` goes to the RPMs and the Project Executives of the application's area: those whose scope reaches the application and who may decide the report (review C3: the volunteer's own assignment does not choose them, so nobody is told of a record they cannot open).
- **R6** When that area has neither an RPM nor a Project Executive, or the volunteer has no area on the project, the notice goes to the PMs of the project's program; when the program has no PM either, it goes to the oversight roles (the Monitoring Team, the Department Head, an Admin).
- **R7** A report is never sent to nobody: every report raises the notice for at least one official, and the writer of the report does not get their own notice.

### Who reads a report

- **R8** The application's record carries `distributionReport` (and its card shows) only for an official who holds `distribution.update` or `beneficiary.status.confirm` on that application, or who is in an oversight role: the Monitoring Team, the Department Head or an Admin.
- **R9** The Media, Procurement and Finance Teams and a volunteer never receive `distributionReport` (null) or `reportDecisions` (empty), on the screen, in the API, and in the application's PDF if it carries the report.
- **R10** Who may decide stays as D-210 says: confirm or turn down needs `beneficiary.status.confirm` on the application and not being the report's writer; set back needs the same permission. Oversight readers without that permission read the card without its buttons.

## Scope

- In: the set-back rule for a person with several confirmed reports and its message; the recipients of `distribution_report`; the readers of the record's report and its card; the tests, the OpenAPI text, NOTIFICATIONS.md, SCREENS.md and the UAT script lines these touch.
- Out (not now): a new permission for reading reports; notices to beneficiaries; changing who may decide (R10 keeps it); the two small clean-ups the T3.1 review left (the latest-report query written twice in `status-reports.ts`, and the literal decision word in the contract test's path).

## Key decisions

- **Another confirmed report keeps the status**: the owner chose that the profile stays "deceased" while another application's confirmed report stands, the screen names that application (only to a reader who reaches it; in plan review the owner chose a message without the number for the others), and the last set-back restores the status from before the first confirmation. Governs R1 to R4.
- **RPM and Project Executive, else PM**: the owner chose that the area's RPMs and Project Executives hear of a report, and the program's PMs when the area has nobody, so no report goes unseen; in plan review (2026-12-03) the owner added the oversight roles as the last step for a program without a PM. Governs R5 to R7.
- **The people who do the work and oversight**: the owner chose that only those who hold `distribution.update` or `beneficiary.status.confirm` on the application, and the Monitoring Team, the Department Head and an Admin, read the report; the Media, Procurement and Finance Teams do not. Governs R8 to R10.
- **D-210 approved** by the owner in chat on 2026-12-03; these three answers are recorded as D-211.

## Open questions

None.

## Technical decisions

- **Stack profile unchanged**: the one in `CLAUDE.md` (Express 5, Prisma 7 on PostgreSQL 17, React 19). No migration, no new table, no new permission, no new dependency.
- **The status's keeper is read, not stored**: the record's `distributionReport` gains `statusKeptBy` (null, or `{ applicationId, appNo }` where both are null when the reader does not reach that application), the other application whose confirmed report of the same person stands. It is computed when the record is read, so it is right after a set-back and before one, and needs no column. The id and number (`appNo`) are filled only when `reachesApplication` with the record's read permission says the reader reaches the other application, so no number of another region or program leaves the server.
- **The status before the first confirmation** comes from the audit: walk the person's `beneficiary.status_changed` rows newest first while each one set a reported status (`deceased`, `relocated`), and take the old status of the earliest of them; none means `active`. So a status the person already had before the first confirmation comes back. The check "the status changed since the confirmation" (409 `distribution.status_changed`) runs for the last confirmed report only: the latest status change must be a report's and carry the current status.
- **A keeper with another status** (found in review C1): a death set back while only a relocation stands leaves the person `relocated`, the status of the report that still stands, never a death no report holds. A report set back names as keeper only a report confirmed before that set-back.
- **The recipients are the officials who can decide the report** (R5, R6): the holders of `beneficiary.status.confirm` whose scope reaches the application, as the existing `holders` rule of `notifications/recipients.ts` resolves them, with its existing `withoutGlobalRoles: true`. The RPMs and Project Executives it finds are those of the application's area (where the person lives), the only ones who can open and decide it, and a volunteer without an area no longer silences the notice. The rule gains only a role-key filter (keep the candidates of these roles), and a new `firstOf` rule takes the first group that still has someone after the writer is left out: the RPMs and Project Executives, then the PMs, then the oversight roles (`MONITORING`: Admin, Department Head, Monitoring Team), which only a program without any PM reaches (R6, R7).
- **The readers** (R8, R9): `reportForRecord` returns the report when the reader is an official and either holds a GLOBAL-scope role (`principal.globalScope`: Admin, Department Head, Monitoring Team) or reaches the application with `distribution.update` or `beneficiary.status.confirm` (`reachesApplication`, as the decisions already do). The application PDF and the exports do not carry the report (checked: only `applications/view.ts`, `services/status-reports.ts`, `services/distribution-rows.ts` and `notifications/project-events.ts` name it), so R9 needs no change there.
- **Access is enforced on the server** (default deny, `ae-standards` node-express.md and asf-auth.md): the card's visibility follows the API's null; the web app decides nothing by role.

## Implementation units

### U1. Set back one of several confirmed reports

- **Goal:** a set-back leaves the status while another confirmed report of the person stands, names that application on the record, and the last set-back restores the status from before the first confirmation.
- **Requirements:** R1, R2, R3, R4
- **Files:** `apps/api/src/services/status-reports.ts`, `apps/api/src/applications/view.ts` (`statusKeptBy` in the report schema), `docs/api/openapi.yaml` (the record's `distributionReport.statusKeptBy`), `apps/web/src/api/schemas/` (the office record's report), `apps/api/test/integration/distribution-rows.test.ts`
- **Approach:** extend `revert()` and `reportForRecord()` in place; the other confirmed reports are `distribution` rows with `reportState: 'confirmed'` whose activity's application has the same `beneficiaryId` and another `id`; the audit walk replaces the single-row query of `revert()`.
- **Tests:**
  - integration: two applications of one person, both reports confirmed; setting back the first leaves the status `deceased`, audits `distribution.report_reverted` and writes no `beneficiary.status_changed`, and the first record's `distributionReport.statusKeptBy` names the second application's `appNo`; an official who reaches the first application but not the second (the second in another region) gets `statusKeptBy` with a null id and `appNo`; setting back the second then gives `active` and audits the change; the same in the other order; a person `relocated` by one report and `deceased` by another goes back to `active` after both set-backs; a single report still behaves as today
  - existing: covered by `apps/api/test/integration/distribution-rows.test.ts` ("waits for an official, who confirms it…", "sets back only the status its confirmation wrote"); update, don't duplicate
- **Done when:** the new integration cases pass and the earlier report cases still pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** personal data (a person's recorded death)
- **Status:** done

### U2. Only the people who work on a report read it

- **Goal:** the record's report and its decisions go only to the officials who work on it and to oversight.
- **Requirements:** R8, R9, R10
- **Files:** `apps/api/src/services/status-reports.ts` (`reportForRecord`), `apps/api/src/applications/service.ts` (passes the principal), `apps/api/test/integration/distribution-rows.test.ts`
- **Approach:** the read check beside the existing `reachesApplication` call of `reportForRecord`; follows how `decides` is computed there. The `official` guard (the record's audience, as today) stays the first check, so a volunteer, who holds `distribution.update` at SELF scope, never reaches the new rule.
- **Tests:**
  - integration: an RPM and a Project Executive of the area, the program's PM, the Monitoring Team and the Department Head read the report; a Media Team and a Finance Team member who can open the application get `distributionReport: null` and `reportDecisions: []`; a volunteer who reaches the application still gets neither; an RPM or Project Executive of another region reads no report (the record answers 404) and cannot decide or set it back; the Monitoring Team reads the card with its decisions, since it holds `beneficiary.status.confirm` as a global role
  - existing: covered by "shows the report on the office record with the decisions each caller may take" in the same file; extend it
- **Done when:** the reader cases pass; the contract run still validates the record.
- **Depends on:** U1
- **Size:** S
- **Risk area:** permissions
- **Status:** done

### U3. The area's RPMs and Project Executives hear of a report, else the PMs

- **Goal:** every report raises `distribution_report` for the officials who can decide it, never for nobody.
- **Requirements:** R5, R6, R7
- **Files:** `apps/api/src/notifications/recipients.ts` (the role filter of `holders`, the `firstOf` rule), `apps/api/src/notifications/project-events.ts` (`distributionReport` with the new rule, no `regionLocationId`), `apps/api/src/services/distribution-rows.ts` (the notice raised for every report, the area lookup removed), `apps/api/src/notifications/recipients.spec.ts` (new), `apps/api/test/integration/distribution-rows.test.ts`
- **Approach:** the `holders` rule as the other events of `notifications/` use it; `firstOf` resolves its groups in order inside `RecipientResolver.resolve`, leaving out the actor before it decides a group is empty.
- **Tests:**
  - unit (`recipients.spec.ts`, a stubbed `Tx` and `AccessService`): `firstOf` takes the first group with someone left after the actor; the role filter keeps only the named roles
  - integration: a volunteer's report tells the area's RPM and Project Executive and not the RPM of another region nor the PM; an RPM writing the report for a volunteer is left out and the Executive still hears; on a project whose area has no RPM and no Executive (or a volunteer without an area) the program's PM hears; on a program without a PM the Monitoring Team and the Department Head hear; no report ends with zero notices
  - existing: covered by "shows the report on the office record … and tells the area" (`notificationsOf` for `rpmDhaka` and `rpmRangpur`); extend it
- **Done when:** the recipient cases pass and the other notification tests still pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** permissions (who hears of personal data)
- **Status:** done

### U4. The card names the application that keeps the status

- **Goal:** the review page's report card says which application's confirmed report keeps the person's status.
- **Requirements:** R2
- **Files:** `apps/web/src/admin/applications/DistributionReport.tsx`, the `bn` and `en` message files of the namespace the card already uses in `packages/shared/src/i18n/messages/`, `apps/web/src/admin/applications/applications.test.tsx`
- **Approach:** one more row in the card's `DescriptionList` when `statusKeptBy` is set, linking to `/admin/applications/{applicationId}` with the `appNo`; the Bengali through `ae-bangla-copy`.
- **Tests:**
  - component: a reverted report with `statusKeptBy` shows the keeper row (label from `ae-bangla-copy`) with the `appNo` as a link; with a null id and `appNo` it shows the out-of-scope message and no link; without it the row is absent; a record with `distributionReport: null` shows no card
  - e2e: none; `apps/web/e2e/distribution.spec.ts` keeps its single-report flow, and the second report is proved by the integration and component tests
  - existing: covered by the status-report cases near line 2037 of `applications.test.tsx`; extend them
- **Done when:** the component tests pass in both languages and the card reads well at 360 px.
- **Depends on:** U1
- **Size:** S
- **Risk area:** none
- **Status:** done

### U5. Documents and the UAT script

- **Goal:** the documents say what the code now does.
- **Requirements:** R1 to R10 (documentation)
- **Files:** `docs/architecture/NOTIFICATIONS.md` (the `distribution_report` row's recipients), `docs/ui/SCREENS.md` (the card's readers and the keeper row), `docs/api/openapi.yaml` (the description of `distributionReport`: who receives it), `docs/testing/uat/PHASE_3_UAT_BN.md` (who gets the notice, the second report's step), `docs/STATUS.md` (the three issues closed), `CLAUDE.md` only if a file named there changes its role
- **Approach:** edit the existing rows; `pnpm docs:check`.
- **Tests:** `pnpm docs:check`; the OpenAPI drift test of the API
- **Done when:** the checks pass and STATUS no longer lists the three issues.
- **Depends on:** U1, U2, U3, U4
- **Size:** S
- **Risk area:** none
- **Status:** todo

## Checkpoints

- **Mode:** grouped (one by one 3, grouped 12, all at once 3; one by one's score goes to grouped since N is over 4)
- **Signals:** N 5, L 450, R 3, Fd 1, C 3, P 0
- **C1** after U1: foundation for U2, U4 and U5, and personal data
- **C2** after U2: permissions (the readers)
- **C3** after U3: permissions (the recipients)
- **C4** after U5: end

## Verification

- `pnpm typecheck`, `pnpm lint`
- `pnpm test` (the API's `api-db` project holds `test/integration/distribution-rows.test.ts`; the web's component tests)
- `pnpm docs:check`, `pnpm --filter @css/api contract:coverage`
- the web contract run (`CONTRACT_API_URL=http://127.0.0.1:4100 pnpm --filter @css/web test:contract`) for the record's new field
- `pnpm e2e` on `apps/web/e2e/distribution.spec.ts` (`--repeat-each 3 --workers 1`), and the full run before the pull request

## Rollback

Code only: no migration, and no data written in a new shape. Reverting the unit commits restores the earlier behavior. A status that a set-back left in place (R1) stays correct after a rollback.

## Progress

- **Branch:** `feat/distribution-workflow` (before its pull request into `develop`, the owner's choice)
- **Updated:** 2026-12-03 15:25
- **Next:** U5, the documents (NOTIFICATIONS.md, SCREENS.md, the OpenAPI description, the Phase 3 UAT script, STATUS.md), then checkpoint C4
- **Reviewed through:** C3 (fixes in the commit after 73c41dfb)
- **Uncommitted:** none
- **Notes:** the application's number is `appNo` (null before submission), so `statusKeptBy` carries `appNo`, not `code`. The second application of a person must be on another project (one application per person and project); the tests use `world.a2`. The check that the status was not changed by something else now reads the person's latest `beneficiary.status_changed` row: it must be a report's and carry the current status. Review C1: a keeper with another status sets the person to that status (a death set back while a relocation stands leaves them relocated; confirmed by the owner in chat, R1 updated); the walk to the status before the reports stops at the first change that set no reported status; a set-back names a keeper only when it was confirmed before the set-back (the tests' `decide` helper moves the test clock a second, since the test clock stands still). Accepted as before this change: a status changed outside the reports (no report-written latest audit row) refuses the last set-back with 409. U2: the record's official audience already needs the field class `application.official_section`, which the Media and Finance Teams never hold, so the real readers to shut out were the Procurement Team and an Official দায়ী; the test proves it with a Procurement Team member (and a Media Team member) given `application.view` on the project. The Monitoring Team holds `beneficiary.status.confirm` as a global role (no exclusion), so it reads the card with its decisions. U3: the `holders` rule with `roles` asks only for those roles and counts no panel grant; the integration test proves the PM fallback on `world.a2` (no area RPM, no Executive) and the oversight fallback by clearing the program's PM for the run. Review C3: the recipients follow the application's area (the scope that reaches it), not the volunteer's own assignment, so nobody is told of a record they cannot open; R5 and D-211 now say so. The test that clears the program's PM restores it in `finally`; the tests of one file run one after another on their own database, so it was kept.
