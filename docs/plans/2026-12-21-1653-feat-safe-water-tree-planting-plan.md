---
title: Safe water and tree planting
type: feat
status: in-progress
source: brainstorm
date: 2026-12-21
doc_review: 2026-12-21
---

# Safe water and tree planting

## Goal
The department runs a safe water project and a tree planting project in the system from the application to the close. On a tube well the office sees the money sent ahead, the work stage by stage, the vouchers, what was really spent and what has to come back. On tree planting an application from the public link is verified on site by a volunteer, approved for a number of saplings, and the saplings are followed from the dispatch to the hands of each applicant.

## Problem
These are the last two project types of Phase 4 before Qurbani (T4.3, blueprint A8.4 and A8.5, BD-29, Q-10, Q-22). Their workflow templates exist since Phase 0, but they name guards and effects nobody built, so a project of either type refuses its first step after the approval. Most of what they need is already built for another project type (the advance, the stages of a house, the vouchers verified one by one, the public link, the dispatch and the stock account) and is tied to that type.

## Requirements

### Safe water (Part 1)
- **R1** (exists) A volunteer applies on the project's form with where the tube well is needed, for whom and why; the application is reviewed and approved in the common cycle.
- **R2** After the approval an official who records payments (PM, RPM, Project Executive) records each advance sent to the application's volunteer with its date, amount, method and transaction id; an application takes several advances, and the volunteer is told of each and reads them on the phone.
- **R3** No progress is recorded on a tube well before its first advance.
- **R4** The stages are the PM's list from the setup; a new safe water project starts with "work started" and "work finished, with the tube well's photo", and the PM adds, renames and reorders stages before the last one, which stays last.
- **R5** The application's volunteer, a paid volunteer the office gave the tube well, an RPM or a Project Executive records the current stage as going on, done or stuck; done needs a photo, stuck raises an issue, the page works at 360 px and without network, and a wrong update is taken back or stepped back as on a house.
- **R6** The office may give a tube well a paid volunteer, for one tube well or many at once; none is required.
- **R7** From the first advance until the verification the volunteer adds vouchers, each with its kind, amount and photo, also without network; the vouchers with their total are the expense statement.
- **R8** Once every stage is done and a voucher is in, the officials who verify are told; they verify each voucher or send it back with a reason, never one they added themselves, and the volunteer answers a returned voucher with a new one.
- **R9** An official who verifies completes the tube well when every stage is done with its photo, every voucher that was not sent back is verified, no photo waits on a phone and no issue of the tube well is open.
- **R10** The completion is refused while the verified vouchers pass the advances sent, and says how much more has to be sent and recorded first.
- **R11** At the completion the verified vouchers are booked as the actual expense and the rest of the advances as returned; the photos and the vouchers can no longer change and the application is completed as installed.
- **R12** A tube well whose work stops is closed as not installed by the final approver with a reason, once no voucher waits for a decision: its verified vouchers are the actual expense and the rest of its advances is to return, under the rule of R10.
- **R13** The money to return shows on the application, in the session's account and on the volunteer's phone; any official who records payments records each amount that came back (date, amount, method, transaction id) up to what is due, also after the project is closed, with their name in the audit log and the Finance Team's list; the PM cancels a wrong record with a reason.
- **R16** When the advances of a tube well pass the planned cost per tube well, the official is warned before recording and may go on; nothing is refused for it.
- **R14** The PM cannot close the project while a tube well that received an advance is neither completed nor closed as not installed; with money still to come back the PM closes only with a written reason, which raises a monitoring alert that ends when the last of the money is recorded.
- **R15** The session's account and the Finance Team's lists show, per tube well and for the session, the advances, the vouchers submitted and verified, the actual expense, the returned amount, what came back and what is still out.

### Tree planting (Part 2)
- **R20** Applications come through the project's public link only; the form asks the kind (educational institution or private garden), the institution's name where it is one, and how many saplings are wanted; the NID or birth registration number of the person applying is required in both kinds.
- **R21** (exists) A public entry waits for an official, who links it to a person or creates the person, or rejects it with a reason.
- **R22** The office gives applications to a volunteer of the project, one or many at once: that volunteer verifies them on site and later gives them their saplings; the volunteer is told, and the office can move an application to another volunteer.
- **R23** The volunteer records the visit with a comment, at least one photo of the place, the number of saplings they recommend and a recommendation (approve, reject, visit again), also without network.
- **R24** A volunteer whom the RPM gave the direct decision on the project decides with the visit itself: approve with the recommended number, or reject with the comment as the reason.
- **R25** Otherwise the official reads the visit and its photos and approves with the final number of saplings, asks for another visit with a comment, or rejects with a reason; no application is approved without a visit recorded after the last such request. The number of saplings has no limit: the official is warned when the approvals pass the target or the budget, and nothing is refused for it.
- **R26** (exists) The office dispatches saplings to a volunteer by number, and the volunteer confirms what arrived, a shortfall with its reason.
- **R27** On the day the volunteer records each application that got its saplings with the number given and one photo, the group photo at an institution and the garden's photo with the placard at a private garden; fewer than the approved number leaves the application waiting for the rest; absent, later, not distributed and damaged work as in a distribution project.
- **R28** The stock account counts saplings: sent = given + in hand + damaged, per volunteer and for the session, and the close asks the PM for a reason when it does not balance (exists, by packages).
- **R29** The office reads, day by day, which applications got saplings where, from whom and how many.
- **R30** The budget is per sapling: the planned budget is the target number of saplings times the cost per sapling, an approval counts its approved saplings and a distribution the saplings given.
- **R31** (exists) Volunteers claim their expenses, the office verifies and pays them, and the PM closes the project.

## Scope
- In: everything above on the existing workflow engine, in both languages, with the tests, the demo data and the documents. Three pull requests for Part 1 and two for Part 2.
- Out (not now):
  - The document responsibilities of the implementing official in the document register (Phase 5, T5.4).
  - Classes and exams on these two project types (Phase 5).
  - Honorarium of paid volunteers.
  - The `spent` bucket and the budget-use alert on a safe water session: its account reads the advance, the actual expense and the returned amount; bringing every project type under one "money spent" figure is the consolidation task T4.5.
  - Area quotas counted in saplings: quotas keep counting applications.
  - A limit on the saplings of an application or on the advances of a tube well: the owner chose warnings.
  - A schedule of future distribution days: the owner chose the record of the day itself.
  - The registration of institutions as records of their own: the applicant is always a person.

## Key decisions
(Owner, in chat, 2026-12-21, unless marked.)
- **Safe water first, then tree planting.** Governs the order of the parts.
- **The advance goes to the application's volunteer, in as many instalments as needed.** Governs R2.
- **Spending above the advance: the rest is sent and recorded first**, then the tube well is completed; the account always reads advance = actual expense + returned. Governs R10, R12.
- **The returned money is computed, and its receipt is recorded.** Governs R13.
- **Work that stops: what was spent is verified, the rest returns**, and the project does not close before that. Governs R12, R14.
- **The project closes with money still to come back, with the PM's written reason and an alert.** Governs R14.
- **NID or birth registration is required in both kinds of tree planting application.** Governs R20.
- **Saplings: asked by the applicant, recommended by the verifier, fixed at the approval.** Governs R20, R23, R25.
- **"Which day the saplings go where" is the record of the distribution day**, not a schedule made ahead. Governs R27, R29.
- **The budget of tree planting is per sapling.** Governs R30.
- (Confirmed with the plan) **One volunteer per tree planting application does both the site verification and the distribution**; the office moves the application to another volunteer when needed. Governs R22.
- (Confirmed with the plan) **An open issue stops the completion of a tube well and a safe water project keeps its issue log on**, as house construction does (D-230). Governs R5, R9.
- (Confirmed with the plan) **The tube well's photo is the photo of the last stage**, which the PM may rename and never remove. Governs R4.
- (Confirmed with the plan) **A voucher may be added from the first advance on**, not only after the last stage, because materials are bought while the work goes on. Governs R7.
- (Asked after the plan's review) **No limit on the saplings of an application, a warning only.** Governs R20, R23, R25.
- (Asked after the plan's review) **Any official who records payments records returned money; the name stays in the audit log and the Finance Team's list, and the PM cancels a wrong record with a reason.** Governs R13.
- (Asked after the plan's review) **No limit on the advances of a tube well; a warning when they pass the planned cost per tube well.** Governs R16.

## Technical decisions
- **Stack profile**: unchanged (ST-43). Express 5 `defineRoute`, Prisma 7 migrations with a hand-written `down.sql` (DB-MIG-05), the storage adapter, Dexie's outbox and photo queue. No new package.
- **New template versions, never an edit of a stored one**: `advance_voucher` and `open_application_visit` become version 6; `syncWorkflowTemplates` adds a missing version and a project keeps the snapshot of its activation. No project of either type can be active today, since their first step is refused.
- **Staged work is one mechanism for two workflows.** `construction-progress.ts`, `construction-state.ts`, `construction-list.ts`, `sync/construction-set.ts` and the guards `stages.all_completed`, `evidence.photo_present`, `photos.not_pending_sync` serve `construction` and `advance_voucher`. A shared table in `@css/shared/construction` says per workflow: the entry step (`worker_assigned` or `fund_sent`), the last stage that stays last (`final_photo` or `work_completed`), the people a unit of work needs before it starts (both on a house, none on a tube well) and the kinds the office may give (`paid_volunteer` and `local_daee`, or `paid_volunteer` alone). The routes keep their `/construction` address; the texts say "tube well" by workflow.
- **Who writes a tube well's progress**: the permission matrix already gives `progress.update` at SELF to general volunteers under `safe_water_only` (`permissions.yaml:1111`), so the application's own volunteer writes. A paid volunteer given to it writes through the ASSIGNED scope as on a house; `paidOnHouses` (`access/effective.ts:314`) becomes "paid on staged work".
- **The first advance opens the work**: `PaymentsService.recordProject` (`services/payments.ts:286`) runs `engine.checkStage(…, 'fund_sent')` and sets the stage on an `advance_voucher` application, as it does for the support of self-reliance. `payment.recorded` (`workflow/guards.ts:416`) counts an advance on `advance_voucher`. The payee is the application's volunteer, so no payee column is added; an application without a volunteer takes no advance.
- **One settlement per application, not per advance**: a new module `applications/advance-settlement.ts` computes, under the application's lock, advances − verified vouchers, refuses a negative result with the missing amount in the error's details, posts `actual_expense` and `returned` with the application as reference, and stamps `reconciled_at` on its advances. The completion and the "not installed" close both call it. The manual reconciliation of one advance (`PaymentsService.reconcile`) is refused on an `advance_voucher` application.
- **Vouchers follow the purchase evidence of self-reliance** (`applications/evidence.ts`): the same per-item decision, the same lock, the same notices. `EvidenceStages.assertOpen` and `advance` take a per-workflow shape: with or without a placard, the stages a voucher may be added in, and the stage that means "sent" (`purchase`, or `voucher_submitted` once every stage of the work is done and a voucher with its photo is in). A step back of the work returns the stage to the project's stage and the evidence is sent again when the work is done again.
- **Completion and "not installed" are the template's own moves** fired by the settlement: `implementation → completed` (trigger `on_stage_verified`) and `implementation → closed` by `application.approve` with a reason, as the house's "not built" (`construction.yaml`).
- **Money that came back is a payment of a new type `advance_return`** on the application (`payments_type_check` widened by a migration): same fields and the same unique transaction id, recorded by `payment.record`, at most what the application has to return, allowed on a closing or closed project. It writes no ledger row: BD-29 names no such bucket, so "still out" is read as returned − received. A wrong record is cancelled, never deleted: three columns on the payment (`cancelled_at`, `cancelled_by`, `cancel_reason`), set once under If-Match by a holder of the new permission `payment.cancel_return` (the Program Manager at PROGRAM, and the Admin who holds every permission), audited as `payment.return_cancelled`; a cancelled record no longer counts as received, and on a closed session the `return_outstanding` alert opens again.
- **Two close guards** in `project-lifecycle.ts` beside `stock.balanced`: `advances.settled` (no application in `implementation` holds an advance) and `returns.received` (passes with nothing out, or with `returnOutstandingReason`, which raises the new alert kind `return_outstanding`; recording the last return closes it).
- **A tree planting application belongs to a volunteer through `owner_volunteer_id`**, which the verification of a public entry can already set (`applications/service.ts:2190`). The distribution set of the phone, `receipt.confirmed` and `assertInHand` already key on it, so the dispatch, the receipt and the day's rows work unchanged. A new batch gives applications without a volunteer to one; moving one later is the existing transfer.
- **Permissions**: the volunteers' defaults of `site_verification.record` and `site_verification.decide` move from ASSIGNED to SELF under `tree_planting_only` (the application's own volunteer; `decide` keeps `if_rpm_grants`, given through the existing project grants). The authorization matrix is regenerated. One new permission name in the whole plan, `payment.cancel_return` (safe water, U7).
- **Kind and numbers are columns of the application**: `kind_code`, `requested_units`, `approved_units`, written from the form's answers `application_kind` and `saplings_requested` at the public submission and whenever those answers change, and `approved_units` by the approval. The field library gains these two questions and `institution_name`; the setup check of an `open_application_visit` project asks that its published form holds the first two. `site_verifications` gains `recommended_units`.
- **Another visit asked by the official** is three columns on the application (`revisit_requested_at`, `revisit_requested_by`, `revisit_comment`), written under If-Match with an audit entry by a holder of `application.approve` on the application (the action `request_revisit`); the new guard `site_verification.recorded` passes when a visit was recorded after the last request, its recommendation is not `revisit` and at least one of its photos is stored on the server.
- **The approval carries the number**: `applicationActionSchema` gains `approvedUnits`, required on `open_application_visit` and refused elsewhere. The three numbers of saplings are whole numbers from 1 to 100,000, the bound a dispatch's quantity already has, a limit of the field and not a rule of the business; the owner set no limit. The approval room warns the official; a direct decision made on a phone carries no warning, and the session's quota bars and account show what passed. The direct decision of a volunteer is a pair of template transitions under `site_verification.decide`: the visit carries the decision, and it is applied once the photos the visit announced are stored (at the visit's request when they already are, otherwise when the last one arrives, as the purchase evidence moves on `photoArrived`).
- **No identity number on the volunteer's phone**: the set of applications that wait for a visit, and the volunteer's view of such an application, carry the name, the mobile, the place, the kind and the saplings asked, never the NID or birth registration number, which the volunteer did not enter (constitution §5). The public route keeps its `public-form` rate limit (20 an hour per address) and the logs their redaction.
- **Budget per unit**: a shared `budgetsPerUnit(workflowKey)` is true for `open_application_visit`. Then `cost_per_beneficiary` and `target_beneficiaries` are read as cost per sapling and target saplings (the labels change, the columns stay), `approvedAmount` (`services/budget-ledger.ts:180`) multiplies by `approved_units`, the spent row by the saplings given, and the approval room (D-225) counts saplings.
- **A day's row gives a number**: `rowFields` gains `units` on `open_application_visit`; the stock movement takes that quantity instead of 1, `assertInHand` asks for that many in hand, and the application is handed over when the sum of its rows reaches `approved_units`. Package items are not used there. The stock keeps its one item `package` in the tables (`PACKAGE_ITEM`, read by four services); version 6 of the template keeps `stock_item: sapling` as its description, which no code reads, and the screens say "sapling" by workflow.
- **Offline**: one new record kind, `site_visit`, through the existing batch and outbox with its photos in the photo queue; a tube well's vouchers reuse `evidence_voucher`, its progress `construction_update`.

## Implementation units

Five pull requests. **Part 1, safe water**: PR A = U1 to U4 (the advance and the work), PR B = U5 to U7 (vouchers, settlement, returned money), PR C = U8 to U10 (screens, demo, E2E). **Part 2, tree planting**: PR D = U11 to U15 (entry, visit, approval, saplings on the server), PR E = U16 to U19 (screens, demo, E2E). The units stand in the order they are built.

### U1. Decision, rules and the safe water template
- **Goal:** The owner's answers are a decision, the rules have numbers, and `advance_voucher` version 6 names only what this plan builds.
- **Requirements:** R1 to R16
- **Files:** `docs/DECISION_LOG.md` (the next free number, D-234 today; check `develop` again at merge), `docs/BUSINESS_RULES.md` (new rules from BR-386, BR-191's note), `docs/MASTER_SPEC.md` (A8.4, A8.5 notes), `docs/architecture/workflow-templates/advance-voucher.yaml`, `docs/architecture/workflow-templates/schema.json` (only if a key is missing), `docs/architecture/WORKFLOW_ENGINE.md` (guard and effect catalogue), `packages/shared/src/projects/workflow-defaults.ts` (`issue_log` among the starting components, the two starting stages), `packages/shared/src/projects/stages.ts` and `stages.test.ts` (the last stage per workflow), `packages/shared/src/construction/` (the per-workflow table of staged work), `apps/api/src/workflow/registry.ts`, `apps/api/src/services/project-setup.ts` (the issue log stays on for staged work)
- **Approach:** As U1 of `docs/plans/2026-12-15-2328-feat-house-construction-plan.md`. Version 6: entry step `fund_sent` (`payment.record`; guards `project.active`, `payment.recorded`), one `project_stages: true` transition (`progress.update`), `voucher_submitted`, `verified`; `implementation → completed` with `stages.all_completed`, `evidence.photo_present`, `vouchers.verified`, `photos.not_pending_sync`, `issues.all_resolved`, `advance.covers_expense`; `implementation → closed` with a reason, guarded by `vouchers.decided` and `advance.covers_expense`; `project_close_guards: [advances.settled, returns.received]`. Effects that the settlement writes itself are not named as effects. The four new names (`advance.covers_expense`, `vouchers.decided`, `advances.settled`, `returns.received`) join `DECLARED_GUARDS` here; U6 and U7 move them to built. Until then a declared guard refuses, so between PR A and PR B a tube well cannot be completed and a safe water session cannot be closed on `develop`; nothing is released between them.
- **Tests:**
  - unit: `stagesRefusal` keeps `work_completed` last and still keeps `final_photo` last; the staged-work table answers for both workflows and for none other.
  - integration: the template loader accepts version 6 and the registry knows every guard and effect it names (`apps/api/src/workflow/*.spec.ts`).
  - existing: `packages/shared/src/projects/stages.test.ts` covered; update, do not duplicate.
- **Done when:** `pnpm docs:check` passes and a new safe water project starts with the two stages and the issue log on.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U2. The advance on the application
- **Goal:** An advance recorded on an approved tube well opens its work, and the application shows its advances.
- **Requirements:** R2, R3, R16
- **Files:** `apps/api/src/services/payments.ts`, `apps/api/src/workflow/guards.ts` (`payment.recorded`), `apps/api/src/applications/service.ts` and `view.ts` (the record's `advances`: list, total, the planned cost per tube well, `mayRecordAdvance`), `apps/api/src/notifications/` (the event `advance_sent` to the volunteer, its template in both languages), `packages/shared/src/expenses/payments.ts`, `docs/api/openapi.yaml`, `apps/api/test/integration/payments.test.ts`
- **Approach:** The self-reliance branch of `recordProject` (`payments.ts:323-398`) is the example: check the stage through the engine, set it, publish the event. An advance on `advance_voucher` needs `owner_volunteer_id` and an application in `approved` or `implementation` (the shared `HOLDING_STATES` also hold `completed`, which is refused here: a settled tube well takes no more money); `reconcile` answers `payment.settled_with_application` there.
- **Tests:**
  - integration: the first advance sets `fund_sent` and notifies the volunteer; a second advance adds to the total and moves no stage; an advance before the approval is refused (409); an advance on a completed tube well or one closed as not installed is refused (409); a repeated transaction id is refused (409); an RPM of another region is refused (404); a volunteer is refused (403); `reconcile` on such an advance is refused (409); the record shows the advances to its volunteer and to the office, and the planned cost to the office; advances above the planned cost are accepted.
  - existing: `payments.test.ts` covers advances on other workflows; keep them passing.
- **Done when:** the integration tests pass and the contract recorder accepts the new fields.
- **Depends on:** U1
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U3. The stages of a tube well
- **Goal:** The progress of staged work serves a tube well: its own volunteer writes it after the first advance.
- **Requirements:** R3, R4, R5
- **Files:** `apps/api/src/applications/construction-progress.ts`, `construction-state.ts`, `house-workers.ts` (`isHouse` becomes the staged-work check), `apps/api/src/workflow/guards.ts` (`ctx.house()` for both workflows), `apps/api/src/access/scope.ts`, `apps/api/src/access/effective.ts`, `apps/api/src/services/construction-list.ts`, `apps/api/src/sync/construction-set.ts` (a volunteer's own tube wells in work), `apps/api/src/services/issues.ts` (a tube well as the issue's unit), `apps/api/test/integration/construction-progress.test.ts`, a new `safe-water-progress.test.ts`
- **Approach:** Replace each `=== 'construction'` of these files (`guards.ts:125`, `house-workers.ts:433`, `construction-list.ts:271`, `effective.ts:314`, `scope.ts:178`) by the shared table of U1; the one in `project-setup.ts` is U1's. `standsAt` answers the workflow's entry step. Nothing else in the write path knows a house.
- **Tests:**
  - integration: the application's volunteer records "going on", then "done" with a photo count, on the current stage; an update before the first advance is refused (409); another volunteer is refused (404); a stage out of order is refused (409); stuck raises an issue in the same transaction; the same-day take-back and the office's step back work; the snapshot lists the tube well for its volunteer and not for another; every house test still passes.
  - existing: `construction-progress.test.ts` covered.
- **Done when:** both test files pass and BR-191's note no longer says "follows with T4.3".
- **Depends on:** U1, U2
- **Size:** L
- **Risk area:** permissions
- **Status:** done

### U4. A paid volunteer on a tube well
- **Goal:** The office gives tube wells a paid volunteer in one step, and that person writes their progress.
- **Requirements:** R5, R6
- **Files:** `apps/api/src/applications/house-workers.ts`, `work-assignments.ts`, `apps/api/src/routes/construction.ts`, `packages/shared/src/construction/workers.ts` and `requests.ts`, `apps/api/test/integration/house-workers.test.ts`
- **Approach:** `PUT /projects/{projectId}/house-workers` keeps its shape; on `advance_voucher` it takes `paidVolunteerUserId` only and refuses `daeeUserId` (422). The kinds come from the table of U1.
- **Tests:**
  - integration: an RPM gives two tube wells a paid volunteer under one idempotency key; the paid volunteer then records a stage; a দায়ী is refused on a tube well (422); an Executive of another region is refused (404); a tube well with no paid volunteer still takes its own volunteer's update.
  - existing: `house-workers.test.ts` covered.
- **Done when:** the tests pass.
- **Depends on:** U3
- **Size:** S
- **Risk area:** permissions
- **Status:** done

### U5. The vouchers of a tube well
- **Goal:** The volunteer adds vouchers while the work runs, the office decides each one, and the officials hear when the statement is ready.
- **Requirements:** R7, R8
- **Files:** `apps/api/src/applications/evidence.ts`, `apps/api/src/services/vouchers.ts`, `apps/api/src/services/uploads.ts` (a voucher photo on a tube well), `apps/api/src/routes/applications.ts` or the evidence routes, `packages/shared/src/expenses/`, `docs/api/openapi.yaml`, `apps/api/test/integration/evidence.test.ts`, a new `safe-water-vouchers.test.ts`
- **Approach:** Give `EvidenceStages` the per-workflow shape named in the technical decisions; `EvidenceService.read` and the item decision (`evidence.ts:632-760`) then serve a tube well with no placard. The application's record gains the same `evidence` block it has on self-reliance. A voucher's photo keeps the rules of every upload (`files/policy.ts`: the type read from the bytes, the size limit, the key made by the server, the scan) and attaches only to a voucher of an application the uploader reaches; it is read through the application's scope.
- **Tests:**
  - integration: a voucher before the first advance is refused (409); vouchers during the work are accepted and leave the stage alone; the last stage done plus a voucher with its photo moves the stage to `voucher_submitted` and notifies the verifiers; a returned voucher is locked, leaves the total, and a new one answers it; an official who added a voucher cannot decide it (403); a volunteer cannot decide (403); another region's official gets 404 on the voucher, its photo and its decision; a volunteer cannot add a photo to another volunteer's voucher (404); a voucher after the verification is refused (409); the self-reliance tests still pass.
  - existing: `evidence.test.ts` covered.
- **Done when:** the tests pass.
- **Depends on:** U3
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U6. The settlement: completed, or not installed
- **Goal:** Completing a tube well, or closing it as not installed, books what was spent and what returns, once and exactly.
- **Requirements:** R9, R10, R11, R12
- **Files:** `apps/api/src/applications/advance-settlement.ts` (new), `apps/api/src/applications/evidence.ts` (`complete`), `apps/api/src/applications/service.ts` (the "not installed" action), `apps/api/src/workflow/guards.ts` (`advance.covers_expense`, `vouchers.decided`), `apps/api/src/workflow/registry.ts`, `packages/shared/src/expenses/` (the settlement's pure math and its test), `packages/shared/src/workflow/actions.ts`, `docs/api/openapi.yaml`, a new `apps/api/test/integration/safe-water-settlement.test.ts`
- **Approach:** `EvidenceService.complete` (`evidence.ts:761`) is the example for the lock, If-Match, the "never one's own" rule and the fired move; the house's "not built" (`construction-succession.ts`, `construction.yaml`) for the close with a reason.
- **Tests:**
  - unit: settlement math: advances 30,000 and verified 26,500 give actual 26,500 and returned 3,500; equal amounts give returned 0; verified above the advances is short by the difference; a returned voucher is not counted.
  - integration: completion posts `actual_expense` and `returned`, locks photos and vouchers, completes the application as installed, stamps the advances; completion with a stage open, a voucher undecided, a photo waiting or an issue open is refused (409) with its own code; verified above the advances is refused (409) with the missing amount, and passes after one more advance; a second completion changes nothing; "not installed" with no voucher returns every advance; with verified vouchers it returns the rest; with a voucher undecided it is refused (409); only the final approver closes (an Executive gets 403); a PM of another program gets 404 on both moves.
- **Done when:** the tests pass and the account of the test project reads advance = actual expense + returned.
- **Depends on:** U2, U5
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U7. Money that came back, and the close
- **Goal:** The office records returned money, and the project closes only with its tube wells settled.
- **Requirements:** R13, R14, R15
- **Files:** `apps/api/prisma/schema.prisma` and a migration with `down.sql` (`payments_type_check` with `advance_return`; the three cancel columns of a payment with a CHECK that only an `advance_return` carries them), `docs/security/permissions.yaml` and `docs/security/RBAC.md` (`payment.cancel_return`), `apps/api/src/routes/expenses.ts` (`POST /payments/{paymentId}/cancel`), `apps/api/src/services/payments.ts`, `apps/api/src/services/project-lifecycle.ts`, `apps/api/src/services/alerts.ts` (the kind `return_outstanding` and its severity; the column has no CHECK), `apps/api/src/notifications/catalogue.ts`, `apps/api/src/workflow/registry.ts`, `apps/api/src/services/project-account.ts`, `apps/api/src/services/finance-lists.ts`, `apps/api/src/exports/finance-rows.ts`, `packages/shared/src/expenses/payments.ts`, `packages/shared/src/projects/alerts.ts` and `account.ts`, `docs/database/DATABASE_SCHEMA.md`, `docs/api/openapi.yaml`, `apps/api/test/integration/payments.test.ts`, `project-lifecycle.test.ts`
- **Approach:** `balanceAtClose` (`services/stock-account.ts:228`) is the example for a close guard that passes with a reason and raises an alert. The account's view gains, for a staged-money session, the rows per application and the totals: advance, vouchers submitted and verified, actual expense, returned, received, still out.
- **Tests:**
  - integration: a return above what is due is refused (422); two returns add up; a return on a closed project is accepted; a repeated transaction id is refused (409); the close is refused while a tube well in work holds an advance (409, `advances.settled`); with money out the close is refused without a reason (409) and passes with one, raising the alert; the last return closes the alert; the PM cancels a return with a reason, it stops counting, and on a closed session the alert opens again; an RPM cannot cancel (403); a payment of another type cannot be cancelled (409); a second cancel is refused (409); a Finance Team member reads the rows with the recorder's name and records nothing (403); an RPM of another region gets 404 on recording a return and reads none of the session's rows; the migration's `down.sql` restores the check.
- **Done when:** the tests pass and `pnpm --filter @css/api authz:matrix` is committed.
- **Depends on:** U6
- **Size:** L
- **Risk area:** payments, migration, permissions
- **Status:** done

### U8. The office's screens for safe water
- **Goal:** The office runs a tube well from the advance to the settlement on the session's pages and the review page.
- **Requirements:** R2, R6, R8 to R16
- **Files:** `apps/web/src/admin/projects/frame/tabs.ts` (the work tab for both workflows, labelled by workflow), `apps/web/src/admin/projects/construction/` (`ConstructionPage`, `StageCounts`, `HouseTable`, `WorkersDialog` with one person on a tube well), `apps/web/src/admin/applications/` (a new `AdvancePanel` with the existing `PaymentDialog`, `EvidencePanel` without a placard, `ConstructionPanel`, a `SettlementSummary`, the "not installed" dialog), `apps/web/src/admin/projects/accounts/` (`AccountPage`, a table per tube well, the return dialog), `apps/web/src/admin/projects/LifecycleActions.tsx` and `ReasonDialog` (the reason for money still out), `apps/web/src/admin/finance/`, `apps/web/src/admin/alerts/alert-look.ts` and `AlertRow.tsx`, `apps/web/src/api/schemas/`, `packages/shared/src/i18n/messages/{bn,en}/`, `apps/web/test/msw/`, the component tests beside each file
- **Approach:** Every piece exists for a house or for self-reliance; add the workflow's variant and its texts, no new layout pattern. The settlement summary reads advance, verified, actual, returned from the record.
- **Tests:**
  - unit (component, MSW): the advance panel lists the advances and opens the payment dialog only for a holder of `payment.record`; the dialog warns "পরিকল্পিত খরচের বেশি অগ্রিম হচ্ছে" with both amounts when the total would pass the planned cost, and still records; a returned amount shows who recorded it, and "বাতিল করুন" with its reason only to a holder of `payment.cancel_return`; the completion button is off with its reason while a voucher waits, and shows "আরও পাঠাতে হবে" with the amount when the server refuses for a short advance; the "not installed" dialog needs a reason; the account shows what is still out and the return dialog refuses more than that; the close dialog asks the reason when money is out; the tab reads "কলের কাজ" on a safe water session and "নির্মাণ" on a house session.
  - e2e: in U10.
- **Done when:** the component tests pass, `pnpm --filter @css/web bundle:report` stays under 350 KB, and the pages read well at 1280 and 360 px in light and dark.
- **Depends on:** U7
- **Size:** L
- **Risk area:** none
- **Status:** done

### U9. The volunteer's phone for safe water
- **Goal:** The volunteer keeps a tube well's progress and vouchers on the phone, with or without network, and reads the money on it.
- **Requirements:** R2, R5, R7, R8, R13
- **Files:** `apps/web/src/features/construction/` (`TodayConstructionPage`, `HouseRow`, `HouseForm`, `use-houses.ts`: texts and the money line by workflow), `apps/web/src/features/evidence/` (`EvidencePage`, `EvidenceForm` without a placard), `apps/web/src/offline/construction-store.ts`, `evidence-store.ts`, `snapshot.ts`, `apps/web/src/features/projects/MyProjectPage.tsx` (the two entries on a safe water project), `packages/shared/src/i18n/messages/{bn,en}/`, the component tests beside each file
- **Approach:** The field screen look of the UI overhaul (D-232) as the house and the evidence pages already carry it. A tube well's card shows "অগ্রিম", "ভাউচার" and, after the completion, "ফেরত দিতে হবে".
- **Tests:**
  - unit (component, fake-indexeddb): the page lists the volunteer's own tube wells from the phone's store; an update and a voucher made offline wait in the outbox and their photos in the queue; a tube well with no advance says so and offers no update; a returned voucher shows its reason and "নতুন ভাউচার দিন"; the amount to return shows once the tube well is completed.
  - e2e: in U10.
- **Done when:** the component tests pass and the pages work at 360 px.
- **Depends on:** U5, U6
- **Size:** M
- **Risk area:** none
- **Status:** done

### U10. Safe water: demo data, journey and documents
- **Goal:** The demo opens with a safe water session, the journey runs end to end in a browser, and the documents describe it.
- **Requirements:** R1 to R16
- **Files:** `apps/api/seed/sets/demo/safe-water.ts` (new) and `index.ts`, `apps/web/e2e/safe-water.spec.ts` (new), `apps/web/e2e/support/safe-water.ts` (new), `apps/web/e2e/a11y.spec.ts`, `docs/testing/DEMO_ACCOUNTS.md`, `docs/ui/SCREENS.md` (SCR-083 and the pages of U8 and U9), `docs/architecture/WORKFLOW_ENGINE.md`, `docs/security/AUTHORIZATION_MATRIX.md`, `docs/testing/uat/PHASE_4_UAT_BN.md`, `docs/STATUS.md`, `CLAUDE.md`
- **Approach:** `seed/sets/demo/construction.ts` and `e2e/house-construction.spec.ts` with `e2e/support/houses.ts` are the examples: a session with a tube well at each step (approved, advance sent, in work, statement sent, completed with money to return, not installed).
- **Tests:**
  - e2e (`mobile` project, 360 px for the volunteer; desktop for the office): the RPM opens an approved tube well and records an advance through "পেমেন্ট লিখুন"; the volunteer on `/my-projects/{id}/construction` marks "কাজ শুরু" done with a photo offline, goes online, adds two vouchers on `/my-projects/{id}/evidence`; the RPM sends one voucher back with a reason and the volunteer answers it; the RPM presses "সম্পন্ন করুন", is told how much more to send, records it, completes, and the account shows "ফেরত"; the RPM records the money that came back; the PM closes the session after giving the reason for another tube well's money still out. The accessibility sweep covers the new pages in both languages.
- **Done when:** the spec passes three times in a row with `--repeat-each 3 --workers 1`, and `pnpm docs:check` passes.
- **Depends on:** U8, U9
- **Size:** L
- **Risk area:** none
- **Status:** done

### U11. The tree planting template, permissions and form questions
- **Goal:** `open_application_visit` version 6 names only what this plan builds, the volunteer's verification permissions fit the application's own volunteer, and the form library holds the three questions.
- **Requirements:** R20 to R31
- **Files:** `docs/architecture/workflow-templates/open-application-visit.yaml`, `docs/security/permissions.yaml` (`site_verification.record`, `site_verification.decide`), `docs/security/RBAC.md`, `docs/BUSINESS_RULES.md`, `docs/architecture/WORKFLOW_ENGINE.md`, `apps/api/src/workflow/registry.ts`, `apps/api/src/services/form-library.ts` and its seed list (`application_kind` with the options of the list `application_kind_default`, `institution_name` shown for an institution, `saplings_requested`), `packages/shared/src/projects/setup-check.ts` (the two questions in the published form), `packages/shared/src/projects/budget.ts` (`budgetsPerUnit`), their tests
- **Approach:** Version 6 takes from `distribution.yaml` the stage guards (`project.active`, `receipt.confirmed`), `ledger.post:spent` at the completion and the shortage and deceased moves; it adds the guard `site_verification.recorded` to the approval and the two direct-decision moves under `site_verification.decide`.
- **Tests:**
  - unit: the setup check names a missing kind question and a missing saplings question; `budgetsPerUnit` is true for this workflow only.
  - integration: the registry knows every guard and effect of version 6; the access registry loads the changed defaults and a volunteer holds `site_verification.record` on their own application of a tree planting project and on no other project type.
- **Done when:** `pnpm docs:check` passes and the authorization matrix is regenerated.
- **Depends on:** none
- **Size:** M
- **Risk area:** permissions
- **Status:** done

### U12. Kind and numbers on the application, and giving applications to a volunteer
- **Goal:** A public entry keeps its kind and the saplings asked, and the office gives many applications to a volunteer at once.
- **Requirements:** R20, R21, R22
- **Files:** `apps/api/prisma/schema.prisma` and a migration with `down.sql` (`applications.kind_code`, `requested_units`, `approved_units`, the three revisit columns; `site_verifications.recommended_units`), `apps/api/src/services/public-forms.ts`, `apps/api/src/applications/answers.ts` and `service.ts` (the columns follow the answers; the list filter and column `kind`), `apps/api/src/applications/owner-batch.ts` (new: `PUT /projects/{projectId}/application-volunteers`), `apps/api/src/routes/applications.ts`, `packages/shared/src/workflow/`, `docs/database/DATABASE_SCHEMA.md`, `docs/api/openapi.yaml`, `apps/api/test/integration/public-forms.test.ts`, a new `application-volunteers.test.ts`
- **Approach:** The batch follows `HouseWorkersService.assign` (`house-workers.ts:76`): `volunteer.assign_project`, a required Idempotency-Key, a result per application, each under If-Match; it takes applications without a volunteer in `submitted` or `under_review` on this workflow and a working, unblocked volunteer of the project, and notifies the volunteer once.
- **Tests:**
  - integration: a public entry stores the kind and the number asked; a kind outside the project's list is refused (422); a number below 1 is refused (422); an entry with no identity number is refused (422) under the project's default rule; the batch gives three applications to one volunteer and answers per application; an application that has a volunteer is refused in its own row; a blocked volunteer is refused (422); an Executive of another region gets 404 rows; a volunteer cannot call it (403); `down.sql` drops the columns.
  - existing: `public-forms.test.ts` covered.
- **Done when:** the tests pass.
- **Depends on:** U11
- **Size:** L
- **Risk area:** migration, personal data
- **Status:** done

### U13. The volunteer's site verification and the decision on it
- **Goal:** The application's volunteer records the visit, decides directly when allowed, and the official cannot approve without a visit.
- **Requirements:** R23, R24, R25
- **Files:** `apps/api/src/applications/visits.ts`, `apps/api/src/services/uploads.ts` (a visit photo from the volunteer who made the visit), `apps/api/src/workflow/guards.ts` (`site_verification.recorded`), `apps/api/src/applications/service.ts` and `view.ts` (`approvedUnits` at the approval, the action `request_revisit`, `mayVisit`, `visits` for the application's volunteer), `apps/api/src/sync/` (a new set of the applications waiting for the volunteer's visit, and the record kind `site_visit` in the batch), `packages/shared/src/workflow/visit.ts` and `actions.ts`, `apps/api/src/notifications/`, `docs/api/openapi.yaml`, `apps/api/test/integration/visits.test.ts`, a new `site-verification.test.ts`
- **Approach:** `ApplicationVisitsService.record` (`visits.ts:99`) keeps its shape; the staff-only refusal (`visits.ts:106`) becomes "staff, or the application's volunteer on this workflow", `submitted` joins the states, and the request gains `recommendedUnits` and `photoCount`. A holder of `site_verification.decide` on the application sends the decision with the visit; `uploads.ts` applies it when the last announced photo is stored. A visit's photo keeps the rules of every upload and attaches only to a visit its uploader made; it is read through the application's scope.
- **Tests:**
  - integration: the application's volunteer records a visit with a number and a photo count; a visit with no photo announced is refused (422); another volunteer gets 404; a volunteer on a self-reliance project is still refused (403); the approval without a visit, or with a visit whose photo has not arrived, is refused (409, `workflow.guard.site_verification_recorded`); with a visit it needs `approvedUnits` of at least 1 (422) and stores it; "request another visit" needs a comment, notifies the volunteer, and the approval is refused again until a new visit; a volunteer with the grant approves with the visit and the application holds the recommended number, but only once the visit's photo is stored (before that the application stays where it was); without the grant the same request only records; a rejection by the visit keeps the comment as the reason; the phone's batch accepts a `site_visit` once per client id; the volunteer's set and view of the application hold no identity number; a photo for another volunteer's visit is refused (404); an official of another region gets 404 on the visit's photo, on `request_revisit` and on the approval, and a volunteer gets 403 on `request_revisit`; after the application moved to another volunteer, a queued `site_visit` of the first one is refused (404) and the next snapshot no longer lists it.
  - existing: `visits.test.ts` covered.
- **Done when:** the tests pass.
- **Depends on:** U12
- **Size:** L
- **Risk area:** permissions
- **Status:** done

### U14. The budget per sapling
- **Goal:** A tree planting session plans, approves and spends by saplings.
- **Requirements:** R30
- **Files:** `apps/api/src/services/budget-ledger.ts` (`syncApproved`, `approvedAmount`), `apps/api/src/services/distribution-ledger.ts` (`postFixedCost` by the saplings given), `apps/api/src/services/project-quotas.ts` (the approval room in saplings), `apps/api/src/services/project-account.ts`, `packages/shared/src/projects/budget.ts`, `apps/api/test/integration/budget-ledger.test.ts`, `project-quotas.test.ts`
- **Approach:** One branch on `budgetsPerUnit` at each of the three places that multiply by one application today; the ledger rows keep their reference and their unique index.
- **Tests:**
  - unit: the per-unit amounts: 40 saplings at 25.00 are 1,000.00; no approved number is 0.
  - integration: an approval of 40 posts 1,000.00 to `approved`; a later change of the number through a field unlock is not possible (the column is not an answer); the approval room warns when the saplings about to be approved pass the target; a distribution project's amounts do not change.
  - existing: `budget-ledger.test.ts` covered.
- **Done when:** the tests pass.
- **Depends on:** U13
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U15. Saplings given on the day
- **Goal:** A day's row gives a number of saplings, and the stock, the hand-over and the cost follow that number.
- **Requirements:** R26, R27, R28, R29
- **Files:** `apps/api/src/services/distribution-rows.ts`, `distribution-photos.ts`, `stock-account.ts`, `dispatches.ts` (only where a text says package), `apps/api/src/sync/snapshot.ts` (the waiting application's approved and given numbers and its kind), `apps/api/src/services/distribution-days.ts` (new: `GET /projects/{projectId}/distribution-days`), `apps/api/src/routes/distribution.ts`, `packages/shared/src/distribution/requests.ts`, `outcomes.ts`, `photos.ts`, `docs/api/openapi.yaml`, `apps/api/test/integration/distribution-rows.test.ts`, a new `sapling-distribution.test.ts`
- **Approach:** `DistributionRowsService.record` (`distribution-rows.ts:114`) with `units` on this workflow: the movement's quantity, `assertInHand` for that many, hand-over when the rows' sum reaches `approved_units`, the photo needed once per application. The day list reads the hand-over rows inside the reader's `distribution` scope, newest day first, with paging.
- **Tests:**
  - unit: `keepsWaiting` with a number given below the approved one; `photosNeeded` for `per_application_type` asks one photo for either kind.
  - integration: a row of 25 of 40 leaves the application waiting with 15 to give; a second row of 15 hands it over and, once its photo is in, completes it and posts 40 × cost to `spent`; a row above what is left is refused (422); a row above what the volunteer holds is refused (409); `units` on a distribution project is refused (422); the stock account balances by saplings and the close asks a reason when it does not; the day list shows the two rows on their days for the RPM, shows none of them to an RPM of another region and is refused to a volunteer (403); a distribution project's rows do not change.
  - existing: `distribution-rows.test.ts` covered.
- **Done when:** the tests pass.
- **Depends on:** U14
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U16. The office's screens for tree planting
- **Goal:** The office takes a public entry to an approved number of saplings and follows the saplings.
- **Requirements:** R20 to R22, R25, R28 to R30
- **Files:** `apps/web/src/admin/applications/` (`ApplicationsPage`: the kind and saplings columns, the kind filter, "স্বেচ্ছাসেবককে দিন" for chosen rows with a new `GiveToVolunteerDialog`; `VisitsPanel` with the recommended number; `DecisionDialog` with the final number; the "আবার যাচাই করুন" action), `apps/web/src/admin/projects/distribution/` (`DistributionPage`, `StockTable`, `DispatchDialog`: saplings by workflow; a new `DistributionDays` table), `apps/web/src/admin/projects/setup/BudgetSection.tsx` (cost per sapling, target saplings), `apps/web/src/admin/projects/volunteers/ProjectVolunteersPage.tsx` and `project-volunteers-api.ts` (a switch "সরাসরি সিদ্ধান্ত" beside each volunteer of a tree planting session, through the existing `setProjectGrants`; today the page offers one such switch, for officials only), `apps/web/src/api/schemas/`, `packages/shared/src/i18n/messages/{bn,en}/`, `apps/web/test/msw/`, the component tests beside each file
- **Approach:** `WorkersDialog` is the example for the batch dialog and its result per row; the rest are new fields and texts on existing pieces.
- **Tests:**
  - unit (component, MSW): the list filters by kind and shows the saplings asked and approved; the batch dialog lists the rows that were refused with their reason; the approval dialog requires a number and starts from the recommended one; the approval is off with "সরেজমিন যাচাই বাকি" while no visit counts; the budget section reads "চারাপ্রতি খরচ" on this workflow and "উপকারভোগীপ্রতি খরচ" elsewhere; the day table pages and filters by date; the switch "সরাসরি সিদ্ধান্ত" shows only on a tree planting session and only to a person who may give project permissions, and asks the reason the grant needs.
  - e2e: in U19.
- **Done when:** the component tests pass, the bundle stays under 350 KB, and the pages read well at 1280 and 360 px in light and dark.
- **Depends on:** U15
- **Size:** L
- **Risk area:** none
- **Status:** done

### U17. The volunteer's phone: the visit
- **Goal:** The volunteer sees the applications given to them, visits and records, with or without network.
- **Requirements:** R22, R23, R24
- **Files:** `apps/web/src/features/visits/` (new: `VisitsPage` at `/my-projects/:projectId/visits`, `VisitForm` at `…/visits/:applicationId`, `visits-api.ts`), `apps/web/src/offline/visits-store.ts` (new), `apps/web/src/offline/snapshot.ts`, `sync-engine.ts`, `apps/web/src/routes/index.tsx`, `apps/web/src/features/projects/MyProjectPage.tsx`, `apps/web/src/features/sync/` (the new record kind in the sync centre), `packages/shared/src/i18n/messages/{bn,en}/`, the component tests beside each file
- **Approach:** `features/evidence` (`EvidencePage`, `EvidenceForm`, `offline/evidence-store.ts`) is the example: a list from the phone's store, a form with the in-app camera, the outbox and the photo queue.
- **Tests:**
  - unit (component, fake-indexeddb): the page lists the applications that wait for a visit with their kind, place and saplings asked; the form needs a comment, a number, a recommendation and a photo; a visit made offline waits in the outbox; "আবার যাচাই চাওয়া হয়েছে" shows the official's comment; with the direct decision the button reads "অনুমোদন করুন" or "বাতিল করুন" and without it "সুপারিশ পাঠান".
  - e2e: in U19.
- **Done when:** the component tests pass and the pages work at 360 px.
- **Depends on:** U13
- **Size:** L
- **Risk area:** none
- **Status:** done

### U18. The volunteer's phone: saplings on the day
- **Goal:** Today's distribution asks how many saplings were given and names the right photo.
- **Requirements:** R26, R27
- **Files:** `apps/web/src/features/distribution/` (`TodayPage`, `RowDetails`, `ReceivePage`, `RemainingCard`: saplings by workflow, the number given, the photo's label by kind), `apps/web/src/offline/distribution-store.ts`, `packages/shared/src/i18n/messages/{bn,en}/`, the component tests beside each file
- **Approach:** The page keeps its shape; a tree planting row replaces the package checklist by a number field that starts at what is left to give.
- **Tests:**
  - unit (component, fake-indexeddb): a row starts with the saplings left to give; a lower number says how many will wait; a higher number is refused in the field; an institution's row asks "গ্রুপ ছবি" and a private garden's "প্ল্যাকার্ডসহ বাগানের ছবি"; a distribution project's page does not change.
  - e2e: in U19.
- **Done when:** the component tests pass.
- **Depends on:** U15
- **Size:** M
- **Risk area:** none
- **Status:** todo

### U19. Tree planting: demo data, journey and documents
- **Goal:** The demo opens with a tree planting session, the journey runs end to end in a browser, and the documents describe it.
- **Requirements:** R20 to R31
- **Files:** `apps/api/seed/sets/demo/tree-planting.ts` (new) and `index.ts`, `apps/web/e2e/tree-planting.spec.ts` (new), `apps/web/e2e/support/tree-planting.ts` (new, with a helper that sends a public form), `apps/web/e2e/a11y.spec.ts`, `docs/testing/DEMO_ACCOUNTS.md`, `docs/ui/SCREENS.md` (SCR-082 and the pages of U16 to U18), `docs/security/AUTHORIZATION_MATRIX.md`, `docs/testing/uat/PHASE_4_UAT_BN.md`, `docs/STATUS.md`, `CLAUDE.md`
- **Approach:** The public part follows `e2e/form-builder.spec.ts:239-305`, the distribution part `e2e/distribution.spec.ts`.
- **Tests:**
  - e2e (`mobile` project): a signed-out visitor opens `/apply/{token}`, chooses "শিক্ষাপ্রতিষ্ঠান", asks 40 saplings and presses "আবেদন জমা দিন"; the Executive verifies the entry and gives it to a volunteer with "স্বেচ্ছাসেবককে দিন"; the volunteer on `/my-projects/{id}/visits` records the visit offline with a photo and 30 recommended, then sends it; the RPM approves 30; the RPM dispatches 30 saplings and the volunteer confirms them; the volunteer gives 30 with "গ্রুপ ছবি"; the application is completed and the account's "খরচ" reads 30 × the cost; a second volunteer with the direct decision approves a private garden from the phone. The accessibility sweep covers the new pages in both languages.
- **Done when:** the spec passes three times in a row with `--repeat-each 3 --workers 1`, and `pnpm docs:check` passes.
- **Depends on:** U16, U17, U18
- **Size:** L
- **Risk area:** none
- **Status:** todo

## Checkpoints
- **Mode:** grouped (one by one 8, added to grouped; grouped 17; all at once 0)
- **Signals:** N 19, L 5,700, R 10, Fd 8, C 10, P 0
- **C1** after U1: the foundation of Part 1
- **C2** after U2: payments, and U3 and U6 build on it
- **C3** after U4: permissions (U3, U4); end of PR A
- **C4** after U5: payments, and U6 builds on it
- **C5** after U6: payments, the settlement
- **C6** after U7: payments and a migration; end of PR B
- **C7** after U10: the screens and the journey of safe water; end of PR C (split after U8 if the size limit is passed)
- **C8** after U11: permissions, the foundation of Part 2
- **C9** after U12: a migration and personal data
- **C10** after U13: permissions
- **C11** after U15: payments (U14, U15); end of PR D
- **C12** after U19: the screens and the journey of tree planting; end of PR E (split after U17 if the size limit is passed)

## Verification
- `pnpm typecheck`
- ESLint and Prettier on the changed paths, `node scripts/check-i18n.mjs`, `pnpm docs:check`
- `pnpm --filter @css/shared test`
- `pnpm --filter @css/api test` (unit) and the database tests of the touched services (`apps/api/vitest.db.config.mts`; needs `docker compose up -d postgres`)
- `pnpm --filter @css/api contract:coverage`, `pnpm --filter @css/api authz:matrix`, `pnpm --filter @css/api openapi:generate`
- `pnpm --filter @css/web test` for the touched folders, the whole suite before each pull request
- `pnpm --filter @css/web build` and `bundle:report` (350 KB)
- `pnpm e2e` for `safe-water.spec.ts`, `tree-planting.spec.ts`, `house-construction.spec.ts`, `self-reliance.spec.ts`, `distribution.spec.ts`, `a11y.spec.ts`

## Risks and rollback
- **Two migrations** (U7, U12), each additive with a hand-written `down.sql`: U7 widens one CHECK constraint, `payments_type_check`, and adds three nullable columns (its `down.sql` restores the check, drops the columns, and fails on purpose if a row of the new type exists); U12 adds nullable columns.
- **Shared code is widened under three working project types** (house construction, self-reliance, distribution). Each such unit names the existing test file that must keep passing, and the E2E specs of those types run before each pull request.
- **Money**: the settlement runs once under the application's lock and is tested for a second call; the ledger stays append-only (`post`, `reverse`).
- **Permissions**: two defaults change scope (U11); the authorization matrix test fails if the committed report is stale.
- **Rollback**: each pull request is one squash commit on `develop`; reverting PR C or PR E removes screens only, reverting PR B or PR D needs its migration's `down.sql` first (`infra/scripts/rollback-migration.sh`).

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at every checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed
- BUSINESS_RULES, the OpenAPI document, the authorization matrix, SCREENS, STATUS and CLAUDE.md describe what was built

## Progress
- **Branch:** `feat/tree-planting` (U11 onward, cut from `develop` after part 3, PR #130, was squash-merged at d2a08b19). Parts 1 to 3 (safe water) are merged.
- **Updated:** 2026-12-22
- **Next:** U18 (the phone's saplings on the day) on branch `feat/tree-planting-screens`: `features/distribution` `RowDetails` with a number field that starts at what is left to give, which also gives the office's `RecordForVolunteer` its sapling number; `record_dialog.none` still says প্যাকেট; then U19 and checkpoint C12.
- **Uncommitted:** none
- **Reviewed through:** C11 at the commit after 4be28ce6 (end of PR D).
- **Notes:** U17: the phone could not tell whether the volunteer holds the direct decision, so the phone's visit set gained `decides` per application (true where the volunteer holds `site_verification.decide` in reach and the application is still submitted or under review, as the visit service judges it). A visit kept on the phone stands for the visit on the list until the next pull; a refused one offers the form again. U16 part 3: the distribution tab names saplings on tree planting (the texts choose by `unit`), and `DistributionDays` lists what was given out by day with its pages and a span of days, for which the day list gained `from` and `to` (`validation.date_range` when they are the wrong way round); the budget names the cost and the target per sapling; the volunteers page has a "সরাসরি সিদ্ধান্ত" switch per volunteer on tree planting for a person who gives project permissions, which keeps the volunteer's other extras (the volunteer list now carries `extraPermissions`). The office's `RecordForVolunteer` still asks no sapling number: it shares `RowDetails` with the phone, so it comes with U18. U16 part 2 (the list): on tree planting the list shows the kind and the saplings asked and approved, filters by kind and by "no volunteer", and the ticked rows (at most 50, from the page) go to one volunteer through `GiveToVolunteerDialog`, which offers only the volunteers who accepted the project's rules; the refused rows are told with their reason and stay ticked. The bulk approval and the one-click pull are hidden there. The project volunteer list now carries each volunteer's `userId`, which the batch request names. U16 part 1 (the review page): the record carries `visitRecorded` (null off tree planting, which is how the screen tells the session counts saplings) and `mayAskRevisit`, and each visit its `recommendedUnits`, since the actions the record offers do not read the guards. The approval and the pull from the waitlist stay off with "সরেজমিন যাচাই বাকি" while the visit is pending, and ask the saplings starting from the newest approving visit's number; the approval room counts them as typed. The office's own visit on tree planting names its photos (1 to 10) and, with an approval, its saplings, as the server asks of every visit there. C11 (logic, security, standards on `66440f52..4be28ce6`): saplings lost in the volunteer's hands after a part was given are recorded (they were refused as not waiting), on more than one day, and keep the application waiting for the rest; a package keeps its one damaged row. A number on a row that neither gives nor loses is refused in the service as well as in the request schema. The phone's sync centre named no `site_visit` record (the web typecheck caught it); it now reads "সরেজমিন পরিদর্শন". Left: the project's workflow key read twice in a request (waitlist and the approval room), a small extra read. The full web run timed out 37 tests across unrelated screens under load; the 18 files pass on their own. U15: the phone sends `distributed` with `units`; the server records it as `partial` while it gives fewer than the application still waits for (`unitsOutcome` of `@css/shared/distribution`, the template's own partial outcome) and as `distributed` when it gives the rest, refuses more (`validation.units_over_left`) and package items; every such row moves its number out of the volunteer's hands, and a damaged row its number. The row keeps its number in the new column `distributions.units` (migration `20261222120000_distribution_units`), which the row view and the day list read. One photo serves the application: the completion counts the own photos over all its rows and waits for every photo a row announced, so the phone announces it on the row that gives the rest (U18). The day list `GET /projects/{projectId}/distribution-days` is read under `stock.view` (the office's right of the stock account; a volunteer has none, so 403) inside its application scope, newest day first, by page number. The close's stock balance runs on the same sums as the account, which its own tests cover; this unit reads the account in saplings rather than closing a session. U14: `applicationCostPaisa` of `@css/shared/projects` is the one rule of what an application costs (per unit on tree planting, the approved saplings times the cost; nothing before a number); `syncApproved` and `postFixedCost` use it (the fixed cost in SQL by `PER_UNIT_WORKFLOWS`), and the approval room counts the approved saplings against the target. The planned budget was already target × cost, so the account needed nothing. The one-click pull of the next waitlisted person is refused on such a project (`workflow.pull_needs_units`, 409), since its number is fixed at the approval and the next person is not known yet; the office pulls one application through `pull_from_waitlist` with `approvedUnits`. The office's screens (U16) hide the one-click pull there. A field unlock opens only form questions (the existing "unknown answer" case), and `approved_units` is no answer. C10 (logic and security on sonnet, standards on haiku; each stopped at its turn limit and reported what it had read): no P0 or P1. Fixed: a direct decision is flagged only where it can apply (`submitted`, `under_review`), so a reviewed application's visit only records; a refused decision is kept in the audit log as `application.visit_decision_refused` with its code (the office's timeline shows none yet: a label for the screens unit); a visit sent offline dates from its corrected device time, so one made before a revisit request never counts; a visit takes no more photos than it named (`file.photos_complete`); the phone's set passes the revisit time it read; one constant for the states. Left as known: the revisit request checks `application.approve` and its scope, not a template's final-approver override (the tree planting template has none); the phone's set reads each application's visit one by one, bounded by the volunteer's own waiting applications; scripted duplicate-code leads are the repo's usual two-line access check and query shapes. U13 part 3: the phone's set is `visits` of the snapshot (`sync/visit-set.ts`), the given applications still waiting for their approval with the mobile and the village from the profile; a queued `site_visit` after a transfer answers `sync.not_permitted`, the batch's word for every refusal of reach. U13 part 2: the direct decision is `site_verifications.direct_decision` (added to the unmerged U12 migration), set at the visit when its volunteer holds `site_verification.decide` on the application; `ApplicationVisitsService.photoArrived` runs in the upload's transaction and moves through the template's own visit transitions (`engine.move`), inside a savepoint, so a refused move leaves the application for the office and never fails the photo; the visit must still be the newest. A volunteer on another workflow gets 403, a volunteer of the project on another volunteer's application 404 (the visit and its photo alike). The record's `visits` stay official-only (the field mask of the official section), so the volunteer does not read an official's visit comment; the phone keeps its own visits. A visit is now taken from `submitted` on, on every workflow. U13 part 1: the engine adds the template's `pre_approval.approval_guards_add` to every move to Approved under `application.approve`; the guard `site_verification.recorded` (`visitRecorded` in `visits.ts`) reads the newest visit after `revisit_requested_at`; an approval of work counted in units must hold `approvedUnits` (the move's, else an earlier approval's), so the bulk approval and the one-click pull of a tree planting application are refused there (422 on `approvedUnits`) until a screen gives them a number; elsewhere the number is refused. The request for another visit is `POST /applications/{applicationId}/revisit-request` (not an action of the table: it moves no state), with the notice `visit_requested`. C9 (three reviewers, no P0 or P1): the batch refuses a project that does not run (409 `workflow.guard.project_active`, as the transfer does), the units answer is read through a schema, and tests cover the request rules (422), no session (401) and a closing project; the 1 to 100,000 bound stays, as it is the plan's bound of a dispatch, not a limit of saplings. Left as known: tree planting applications made before the migration keep no kind or numbers (none exist outside tests), and an earlier answer outside the bound would refuse a later edit of that application. U12: the kind and the units asked follow the answers through `unitColumnsOf` in `answers.ts` (the public submission and `writeAnswers`, which every edit and unlock uses, only on a version asking either question); a number outside 1 to 100,000 is refused there even where a form sets no bound, since the column's CHECK holds it. The batch (`owner-batch.ts`, `PUT /projects/{projectId}/application-volunteers`) follows the house batch: `volunteer.assign_project`, a result per application, the volunteer refused as a whole (`application.volunteer_unfit`, 422) and each row refused on its own (not waiting for review, already given, stale, another area, the volunteer's own mobile as the person's: the database's own-mobile trigger is deferred to the commit and would fail the whole request, so the row checks it first); no application limit is counted, as the template counts none. It reuses the notice `workers_assigned` (its text names applications). The list gained `withoutVolunteer` and `kind`, and its rows `kindCode`, `requestedUnits` and `approvedUnits`. C8 (three reviewers, no P0 or P1): the project grant branch of the scope now applies to `site_verification.decide` alone; decision ids left the comments; the test of the decision checks that the volunteer holds no grant before the RPM gives it. Left for later units: the official's approval does not yet need a visit (U13 builds `site_verification.recorded` and reads `approval_guards_add`; PR D does not merge before it), and the volunteer's decision answers `workflow.guard_not_built` until then; the batch of U12 should refuse to give an application to a volunteer who is its own beneficiary (the own mobile rule), so a volunteer never decides on their own application; the activation check reads the keys of every published application form and does not ask that the two questions be required (a project has one such form; the form's own required flag stays the PM's), and the web wizard passes no keys (U16). U11: version 6 of `open-application-visit.yaml` has one stage, `distributed`, as distribution version 7 (the dispatch and the receipt are facts of the volunteer's dispatch), its shortage and deceased moves, and the volunteer's direct decision as two transitions from `submitted` or `under_review` under `site_verification.decide` (with `actor.not_creator`, as every decision); the official's approval gets `site_verification.recorded` through `overrides.pre_approval.approval_guards_add`, which the engine does not read yet: U13 reads it, as it reads `overrides.approval`, and builds the guard. The template names no identity settings: the defaults of a workflow that names none already ask both and hold a repeat. `site_verification.record` of a volunteer is SELF under `tree_planting_only` (in the set `application_distribution`), resolved in `scope.ts` to the tree planting applications the volunteer's own volunteer holds where they still work; `site_verification.decide` of a volunteer is SELF under `if_rpm_grants`, and a SELF project grant on the application entity (only this one exists) reaches the volunteer's own applications of that project alone, not every own application. The setup check takes `publishedFormKeys` and names `form_kind` and `form_units` on a session counting units; the web's wizard does not read the form's questions, so its summary may say ready while the server names those two (U16 may pass the keys). The library's three questions are in the seed list (`seed/sets/base/forms.ts`), which only the tests read: the Monitoring Team builds the real library, so U19's demo form holds them itself. The tree planting rules are BR-396 to BR-400; the authorization matrix did not change (the visit routes are still the office's until U13). C7 (three reviewers, two stopped at their turn limit and reported on request, each on part of the diff; no P0 or P1): a tube well closed as not installed left its volunteer's phone with money still to give back, against R13: the phone's set now keeps a closed tube well while money of it is still out (the contract's `status` of a phone row takes `closed`), and its row says it was not installed, with what to give back and no update or problem to tell; the close dialog forgot to drop the question of the returned money when it was closed and opened again; the evidence panel reads the tube well from `workOfRecord`; the demo's two sessions share the writing of their updates and stages (`seed/sets/demo/stage-updates.ts`); `paidAheadOf` says that it checks no reach of its own. The web suite in one run timed out 29 tests across unrelated files under the machine's load; each of those files passes on its own and with two workers. U10: the demo session SWT has four tube wells, of beneficiaries 61 to 64 written with their tube well alone, at four steps (no advance, advance sent, in work with a voucher, both stages done with two vouchers); no record of returned money (the `down.sql` of `payment_returns` refuses one) and no completed or not-installed tube well, since no demo voucher has its photo. The holder is volunteer 13, not 11: `admin.spec.ts` switches volunteer 11's saved language, so no other spec signs in with it. The journey's `decide` waits for the evidence card before it reloads the page: a reload while the page still restores the session through its refresh cookie loses the session (the rotated cookie never reaches the browser) and the page lands on the login. The photo helpers of the house journey (`eachPictureItsOwn`, `photograph`) moved into `e2e/support/houses.ts` for both journeys. The PM's close in a journey waits for the badge "বন্ধ হচ্ছে" between the two moves, as the distribution journey does. The look at 1280 and 360 px in light and dark was checked on the E2E data; seen there and older than this plan: the ledger's "লিখেছেন" reads "System" in English for the seed's rows without a person, and the review page's "আবেদনের তথ্য" card cuts its "মিডিয়া টিমে পাঠান" button at 360 px. U9: the phone's data set says the work of each construction set (`stagedWork`) and gives each tube well its money (`money`: advances, vouchers sent and not sent back, what is still to give back; null for a house), an additive change of the contract's `SnapshotConstruction`; the web schema defaults both, so an older server's answer still reads. `paidAheadOf` of `project-account.ts` is the one reading of that money for the account tab and the phone. `work-kind.ts` moved to `apps/web/src/lib/` for the phone's pages. The phone's evidence list holds a tube well from its first advance on, read from the construction set (`useEvidenceWork`), and its form has no placard; the server's phone voucher goes through the same `VouchersService.submit` as the online route, so nothing changed there. The look at 360 px is checked in U10 with the demo's safe water session. U8: the first load measured 336.6 KB gzip of 350 KB; the pages' look at 1280 and 360 px in light and dark is checked in U10, where the demo seed first gives a safe water session (no data to look at before). The account tab's return dialog reuses the review page's texts (`applications.office.advances.returns`). The record's `stagedWork` gates the office's tube-well panels (`work-kind.ts`). The owner said "কাজ শুরু করো" on 2026-12-21 after the plan's review. Each part is its own pull request into `develop` (PR A = U1 to U4), merged after a green CI run (pre-authorized). The repo keeps no diagrams (`docs/diagrams/` does not exist), so the diagram step is skipped. Stage transitions' effects are descriptive (the service writes them, declared names pass); only the effects of `transitions` must be built. From C1's review: U2 also refuses a `beneficiary_support` payment on a safe water application (its money goes as advances), beside making `payment.recorded` count advances there; U6 refuses the completion to an official who added one of the counted vouchers, as the self-reliance evidence does; between PR A and PR B a safe water session cannot be closed (the two close guards are declared, not built) and they are never added to `CLOSE_GUARDS_NOT_BUILT_YET`; a draft safe water project made before version 6 keeps its old stage list until its PM removes the three workflow steps (report under Remaining issues). U3: a volunteer reaches their own tube wells through `assignedApplicationIds` of the scope (the SELF grant `safe_water_only` of `progress.update`, resolved in `resolveInstances`), only while they work on the project; the office's completion and succession of a house answer 404 for a tube well (`lockedHouse`, `completedByOffice` of the shared table); the record's `isHouse` stays for houses only, so the review page shows no house panels on a tube well until U8. U4: its tests are in `safe-water-progress.test.ts`, whose world is a safe water project (`house-workers.test.ts` keeps the houses); the notice `workers_assigned` and the texts `house.not_approved` and `house.worker_other_area` now speak of the work, not of a house. C3 (T2, logic and standards reviewers): fixed the houses list's `missing=local_daee`, which listed every tube well, and added the test of a closed tube well; a reviewer's lead that `daeeUserId` is not refused on a tube well was wrong (refused 422 at the top of `assign`, tested). For U5 and U6: the office summary counts a tube well only at `null`, the entry stage or a stage of the PM's list, so one at `voucher_submitted` or `verified` falls in no count until those units give them one. U5: `EvidenceStages` holds a shape per workflow (`evidenceShape`), and `ConstructionProgressService.settle` asks it to send the statement after every change of a tube well's work; the verifiers get the new notice `statement_submitted` (the self-reliance text names the placard and is quoted by its tests, so it stays); the same news about one tube well within 15 minutes is told once, which is how the notifications collapse; the application record gained no evidence block: as on self-reliance the evidence is read at `GET /applications/{id}/evidence`; `EvidenceService.complete` still asks a placard, so a tube well answers `evidence.not_all_verified` until U6. C4 (three reviewers, no P0 to P2): a decision on a tube well whose work ended without a verification is refused as `evidence.locked` and its buttons are hidden; U6 documents that in the contract together with the close as not installed, and gives `complete` its branch without a placard (until then it answers `evidence.not_all_verified` on a tube well, and `mayComplete` is false). U6: the close as not installed is a route of its own, `POST /applications/{applicationId}/evidence/not-installed` (permission `application.approve`, the service `NotInstalledService` in `applications/advance-settlement.ts`), not an entry of the shared `APPLICATION_ACTIONS`: a general action would be offered on a house too, whose template also has `implementation → closed`, and would pass the decision on who receives it. A voucher of a tube well is verified or sent back at any stage of its work from the first advance on (the shape's `decidedIn`), because the vouchers of work that stops could not be decided otherwise and the close asks that none waits; `evidence.statement_not_sent` now refuses only the completion, and the verifiers are still told when the statement is sent. The refusal of a short advance is `payment.advance_short` with `params.amount`. The evidence view carries `settlement` (advances, verified, actual expense, returned, short, settled) for the volunteer who holds the tube well and a reader of the money, and `mayCloseNotInstalled`: U8 draws both. A PM or an Executive without the grant answers 404 on the close, a person without the permission 403. The office's list and its counts hold a finished tube well that waits for its completion at the last stage of the list (`stagesHeldAt` of `@css/shared/construction`). For `ae-compound`: the audit log's columns are `old` and `new`; a second sign-in of one account in a test ends the first session, so a test keeps one session per person. C5 (three reviewers, each stopped at its turn limit and reported on request; no finding): no general action of `APPLICATION_ACTIONS` reaches `closed`, so a tube well closes only through the settlement or, with U7, the project's close; the stale version of the close as not installed has its test; the approval permission comes from the engine's constant. From U7: a record of returned money is a payment of the type `advance_return` through `POST /projects/{projectId}/payments`; its cancel (`POST /payments/{paymentId}/cancel`) carries no If-Match, a deviation from this plan: a payment has no version, so the cancel is set once under the row lock like the reconciliation of an advance, and a second one answers 409 `payment.return_already_cancelled`. The two close guards stay in the registry's declared list, as `stock.balanced` does: close guards are built in the map of `project-lifecycle.ts`, not among the transition guards. `returns.received` asks nothing while `advances.settled` refuses the close, since what is still out is final only once every advance is settled. The alert `return_outstanding` keeps `amount` (a string) and `count` in its details; its notice and its sentence name the count only, the amount is read on the account. The alert kinds are split in `@css/shared/projects`: `SCAN_CLOSED_KINDS` for the daily scan, `SYSTEM_CLOSED_KINDS` those and `return_outstanding`. A completed tube well goes to `closed` with the session and keeps its outcome `installed`. For U8: the application record's `advances.returns` (items, returned, received, outstanding, `mayRecord`, `mayCancel`), the account's `paidAhead` and `GET /projects/{projectId}/account/applications` are ready and the web reads none of them yet; the Finance list already marks a cancelled record and the payments export has the column `cancelled`. For U10: the round trip of the migrations runs every `down.sql` on the demo seed, and the `down.sql` of `20261221180000_payment_returns` refuses while a record of returned money is kept, so a demo seed with such a record needs that test or that `down.sql` looked at first. C6 (three reviewers, two stopped at their turn limit and reported on request; each read part of the diff): the volunteer who holds a tube well no longer reads who cancelled a record of returned money nor the office's reason; a record of returned money takes its locks only after the caller's reach is checked; the third finding, that a cancelled record kept its transaction id used so the corrected record could not carry the real one, went to the owner, who decided that a cancelled record gives its id back (D-235): the unique index `payments_transaction_id_key` now covers the rows not cancelled, in the same migration, and the lookup leaves cancelled records out.
