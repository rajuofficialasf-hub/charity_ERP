---
title: House construction and the issue log
type: feat
status: in-progress
source: brainstorm
date: 2026-12-15
doc_review: 2026-12-15
---

# House construction and the issue log

## Goal
The department runs a house construction project in the system from the application to the finished house: the office sees every day which stage each house is at, and a problem on site is raised, handed to someone, resolved and seen by everyone on the project.

## Problem
House construction is the second project type of Phase 4 (T4.1, blueprint A8.2, BD-24, BD-25). The workflow template exists and the PM's final approval works, but nothing after the approval is built: the stages refuse to move, and the issue log, the paid volunteer's work and the Procurement Team's part have no screen.

## Requirements

### Who works on a house
- **R1** (exists) Applications come from volunteers and from assigned officials, are reviewed with the score and the quotas, and get their final approval from the PM; a field visit can be recorded before the approval and is optional.
- **R2** After the approval an RPM, or a Project Executive the RPM has allowed to assign volunteers, gives each house one named paid volunteer and one Local দায়ী, for one house or for many houses at once, and can change either later.
- **R3** No progress can be recorded on a house until both the paid volunteer and the Local দায়ী are given; the page says which one is missing.
- **R4** The person given a house is told, and sees the house in their own work.

### Daily progress
- **R5** The house's paid volunteer, an RPM or a Project Executive records on any day the house's current stage as going on, done or stuck, with an optional comment; a stage marked done needs at least one photo, the other two need none; a stage marked stuck always raises an issue of the house with its type and description, in the same step.
- **R6** The stages run in the order of the project's setup; a new construction project starts with: materials arrived, earth filling, foundation, wall, roof, final photo of the beneficiary with the house. The PM adds, removes, renames and reorders them.
- **R7** "Today's construction" lists the houses given to the person with the stage each is at, works at 360 px, and keeps updates and photos without network until they can be sent.
- **R8** A paid volunteer takes back their own "done" on the same day; after that day only an RPM or a Project Executive moves a house back a stage, with a written reason. Every update stays in the history.
- **R9** The office sees on a project how many houses stand at each stage, which are stuck and which have had no update lately, and on one house the stages with their dates, photos, comments and people.

### Issue log
- **R10** An issue carries a type from the project's list, a description, optional photos and an optional house. Paid volunteers, Local দায়ীs, general volunteers, RPMs, Project Executives and the Procurement Team raise issues; volunteers can do so without network.
- **R11** A PM, an RPM or a Project Executive assigns an issue to a person working on the project, a member of its Procurement Team included; the issue is then in progress.
- **R12** A PM, an RPM or a Project Executive resolves any issue in their reach with a written resolution; the Procurement Team resolves those it raised, those a paid volunteer raised and those assigned to it. A volunteer and a Local দায়ী never resolve.
- **R13** A resolved issue is opened again on the same record, with a reason, by the person who raised it or by the office.
- **R14** Everyone working on the project sees its issues with their resolution; a person who may not open the house's application sees its number and not the beneficiary's details.
- **R15** The people concerned are told when an issue is raised, assigned, resolved and opened again.

### The end of a house
- **R16** An official who may review completes the house once every stage is done, the final photo is in and no issue of the house is open; the project's cost per beneficiary is then counted as spent, and the photos can no longer change. The official may be the one who recorded the last stage.
- **R17** Vouchers may be attached to a house; they are not required and change no budget figure.
- **R18** When the beneficiary dies or moves away during the construction, the PM decides with a reason: a named member of the family (from the profile's family list, or by name and relation when the list does not hold them) receives the house and the work goes on from where it was, on the same application, or the house is closed as not built at no cost.
- **R19** (exists) At the project's close, a house that is not completed is closed as not built at no cost, as the other project types do.

### Who sees what
- **R20** The Procurement Team opens the applications of the construction projects it is attached to without any edit, and their issue logs. A paid volunteer reads the project's applications and edits none. NID, bank and the other protected details stay hidden from volunteers and from the Procurement Team.

## Scope
- In: everything above, on the existing workflow engine, with both languages, the tests and the documents.
- Out (not now):
  - Classes, attendance and the exams (Phase 5, T5.1). The Local দায়ী is given to the house now; the classes come then.
  - Safe water, which will use the same stages (T4.3).
  - The real cost of each house (materials, masons): the owner chose the fixed cost per house.
  - Payment of the paid volunteer's and the দায়ী's honorarium.
  - The seven-day "no update" alert of the monitoring centre (Phase 5); R9 only shows it on the project.

## Key decisions
(Owner, in chat, 2026-12-15.)
- **The office divides the houses**: each house has one named paid volunteer, not "anyone of the district". Governs R2, R5, R7.
- **A daily update is stage + state + photo**: going on, done or stuck, written also on days when no stage ends. Governs R5.
- **Both a Local দায়ী and a paid volunteer are needed before the work starts**. Governs R3.
- **Fixed cost per house**: counted when the house is completed, as in distribution. Governs R16, R17.
- **A wrong "done" can be taken back by the volunteer the same day**, later by the office with a reason. Governs R8.
- **A resolved issue is opened again on the same record**. Governs R13.
- **An open issue stops the completion of its house**. Governs R16.
- **Death or moving away: the same application goes on** for a family member named by the PM, or closes as not built. Governs R18.
- **Six starting stages from the blueprint**; the PM may change them. Governs R6.
- **A photo is required only for "done"**. Governs R5.
- **The Procurement Team also resolves what the office assigns to it**, besides its own and the paid volunteers' issues (widens Q-46). Governs R12.

- **An official who recorded the last stage may complete the house too**; the history shows who did both. Governs R16.
- **"Stuck" always raises an issue**, never alone. Governs R5, R10, R16.
- **The receiver after a death or a move** is chosen from the family list, or written by name and relation when missing there. Governs R18.

## Technical decisions
- **Stack profile**: unchanged (ST-43). Express 5 `defineRoute`, Prisma 7 migrations with a hand-written `down.sql` (DB-MIG-05), the storage adapter, Dexie's outbox and photo queue (D-139). No new package.
- **Template version 6**, not an edit of version 5: `syncWorkflowTemplates` (`apps/api/src/workflow/template-sync.ts:79`) adds a missing version and never changes a stored one, and a project keeps the snapshot of its activation. A new project takes version 6. A construction project already active on version 5 stays refused as today; only development data can hold one. Version 6 carries every guard of this plan from the start, `issues.all_resolved` included, so no project runs without the issue block.
- **The PM's stages are read from the project's `stages` component**, which no server code reads today.
  - Version 6 lists the six starting stages. `worker_assigned` stays the entry step of the workflow and is not a stage of the list.
  - The stage transition schema gains an optional `project_stages: true`: one transition stands for every stage of the project's list, and `checkStage` (`apps/api/src/workflow/engine.ts:257`) uses it when the template names no transition to the stage. Their order is checked by the construction service.
  - The last stage is always `final_photo`: it can be renamed, not removed or moved. On an active project a stage that a house has reached can be renamed, not removed or moved; new stages can be added after it.
  - A stage's `key` is made once when the PM adds it (`{ key, label, photo_required }`, the shape the component already has) and never changes when the stage is renamed.
- **A house's two people** are `work_assignments` rows on the application: `local_daee` (as `applications/daee.ts`) and `paid_volunteer`, which the database check already allows. One active row per kind and house, under the application's lock.
  - Permission `volunteer.assign_project`, as the template says. The gender rule of the দায়ী stays.
  - A paid volunteer is a working volunteer of the project marked `is_paid` in the application's region. One person may hold both.
  - `workers.assigned` (`workflow/guards.ts:345`) asks both kinds on construction and stays as it is for self-reliance.
- **ASSIGNED scope**: `taughtApplications` (`access/scope.ts:368`) takes the kinds that count for the permission being resolved: `progress.update` counts `paid_volunteer` only, `issue.raise` and `file.upload` count both kinds, and every other permission keeps `local_daee` only, as today. So a দায়ী cannot write the progress of a house, and self-reliance does not change.
- **What a paid volunteer reads**: every application of the project, without edit, as the permission matrix already grants (`application.view`, PROJECT). It goes through the volunteer's field mask, and so does the Procurement Team's read through its own.
- **A person who no longer holds a house** loses it at once: each record of a batch is checked against the house's current paid volunteer when it arrives and is refused in words; the next snapshot leaves the house out, and the phone then removes its row, its waiting updates' personal details and its queued photos. The logout wipe already covers the rest.
- **An update is an `activities` row** of type `construction` with its stage, outcome `in_progress`, `stage_done` or `blocked`, comment and `client_uuid`; `construction_stages` keeps the current state of each stage.
  - The request names the stage, and a stage that is not the house's current one is refused, so a late offline record never moves the wrong stage.
  - A `blocked` update carries the issue's type and description and creates the issue in the same transaction through the issue service, so both exist or neither. While that issue is open, the next stuck update of the house adds to the history and raises no second issue. The setup keeps the issue log on for construction.
  - Taking back keeps the row: new columns `withdrawn_at`, `withdrawn_by`, `withdrawn_reason`. The volunteer takes back only their own latest update of the same Dhaka day. The office names the stage to go back to; the done updates from that stage on are withdrawn with the reason and the later stages wait again.
  - New column `activities.photos_expected`: a `stage_done` that announces no photo is refused, and the next stage opens at once while the photo is on its way. The house completes only when every stage's photo has arrived.
- **Completion** goes through the template's own move `implementation → completed` by `WorkflowEngine`, with `stages.all_completed`, the final photo, `photos.not_pending_sync` and the new `issues.all_resolved`. The spent row reuses `postDistributionCost` (`services/distribution-ledger.ts`), widened to the final photo's activity; the ledger's unique index keeps one per application.
- **Death or moving away** is decided by whoever gives the final approval on construction (`application.approve` with `house_construction_only`), so no new permission is needed. The decision is kept in a new table `construction_successions` (status, outcome `family_member` or `not_built`, the member's id when the list holds them, their name and relation, the reason, who, when). The beneficiary's profile takes the status as `status-reports.ts` sets it. The application and its BEN-ID do not change.
- **One new permission `issue.view`**, because no permission covers reading the log: the global roles, the PM's program, and everyone attached to the project (RPM, Project Executive, Official দায়ী, Procurement Team on construction, every working volunteer). `issue.raise`, `issue.assign` and `issue.resolve` keep their names and holders; the Procurement Team's condition also accepts an issue assigned to the person. An issue without a house is in reach of every RPM and Project Executive of the project, and anyone working on the project who holds `issue.raise` may raise one; with a house, the house must be in their own reach.
- **Issue history** stays in the audit log (O-37): the timeline of an issue is built from its `issue.*` entries, and the last resolution stays on the row. An issue opened again is `in_progress` when it has an assignee, who is kept and told, and `new` when it has none. Opening again clears the resolution on the row, not in the history. The timeline is a fixed projection (who, what, when, the reason or the resolution), never the raw audit entry.
- **The beneficiary behind an issue** is returned only when the caller's `application.view` reaches the application; otherwise only the application number (R14). Notices carry the application number and no name. The form asks people not to write names or numbers in the description.
- **Vouchers of a house are files** of the kind `voucher` on the application, which the upload rules already allow. They are not rows of `vouchers`, so no ledger bucket moves (R17). Only officials add and read them.
- **Who handles a file**, all through the checked file route with the limits of `KIND_TYPES` (photos 5 MB; a voucher also PDF, 10 MB):
  - a stage's photo: added by the writer of the update or the office in its area; read by whoever may open the application;
  - an issue's photo: added by its raiser, and by whoever resolves it; read by whoever may read the issue.
- **Offline**: two new record kinds, `construction_update` and `issue_raise`, through the existing batch and outbox. Taking back, assigning, resolving and opening again need network.

## Implementation units

Three pull requests: **Part 1** U1 to U4 (the people of a house), **Part 2** U12 and U14 (the issue log), **Part 3** U5 to U11, U15 and U16 (progress to completion). The issue log comes before the progress because a stuck house raises an issue. The units stand in the order they are built.

### U1. Decision and rules
- **Goal:** the owner's eleven answers and the defaults of this plan are recorded before code.
- **Requirements:** all
- **Files:** `docs/DECISION_LOG.md`, `docs/BUSINESS_RULES.md`, `docs/MASTER_SPEC.md`, `docs/STATUS.md`
- **Approach:** D-230 (recheck the number at merge) in the shape of D-227. Update BR-117 to BR-120 and the rules on stages, issues and the Procurement Team; add rules for taking back, opening again, the completion block and the successor.
- **Tests:** none; `pnpm docs:check`
- **Done when:** `pnpm docs:check` passes and D-230 lists every answer.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. Template version 6 and the PM's stages
- **Goal:** a new construction project starts with the six stages, and the engine follows the list the PM writes.
- **Requirements:** R6
- **Files:** `docs/architecture/workflow-templates/construction.yaml`, `docs/architecture/workflow-templates/schema.json`, `docs/architecture/WORKFLOW_ENGINE.md`, `packages/shared/src/jsonb/workflow-definition.ts`, `packages/shared/src/projects/stages.ts` (new), `packages/shared/src/projects/workflow-defaults.ts`, `apps/api/src/workflow/engine.ts`, `apps/api/src/services/project-setup.ts`, `apps/web/src/admin/projects/setup/ComponentDrawer.tsx`
- **Approach:** `projectStages(settings)` in shared beside `identity-rules.ts`. The setup service refuses a change that removes or moves a reached stage or the final photo.
- **Tests:**
  - unit: the defaults, the final photo last, a reached stage kept, a renamed stage keeping its key
  - integration: a new project gets version 6 and the six stages; a renamed and an added stage are saved; removing a reached stage 409
  - existing: `apps/api/src/workflow/engine.spec.ts:74` (version map), `packages/shared/test/projects.test.ts`, `apps/api/test/integration/{project-setup,templates,reference-sync}.test.ts`
- **Done when:** a new construction project shows the six stages and the PM can change them within the rules.
- **Depends on:** U1
- **Size:** M
- **Risk area:** none
- **Status:** done

### U3. The paid volunteer and the দায়ী of a house (API)
- **Goal:** the office gives one or many houses their two people, and each person reaches their own houses.
- **Requirements:** R2, R3, R4, R20
- **Files:** `apps/api/src/applications/house-workers.ts` (new), `apps/api/src/applications/daee.ts`, `apps/api/src/workflow/guards.ts`, `apps/api/src/access/scope.ts`, `apps/api/src/routes/construction.ts` (new), `apps/api/src/notifications/{application-events,catalogue}.ts`, `packages/shared/src/construction/` (new), `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md`, `apps/api/test/integration/house-workers.test.ts` (new)
- **Approach:** `PUT /projects/{projectId}/house-workers` with up to 50 applications and either or both people, a result per row as `applications/bulk.ts`, under an idempotency key; `GET /projects/{projectId}/house-worker-candidates`. The second person given writes the stage `worker_assigned` through `checkStage`. Share the assignment write with `daee.ts`.
- **Tests:**
  - unit: the guard with none, one and both people
  - integration: both given at once and one after the other; changed later; a volunteer not marked paid, of another region, blocked, or a male দায়ী for a woman refused per row; a Project Executive without the grant 403, another region 404; the person gets the notice and reaches only their houses for `progress.update`; a person whose work on the project ended reaches none; the Procurement Team and a paid volunteer cannot edit an application
  - the application, its files and its timeline read by a paid volunteer, a দায়ী and the Procurement Team hold no NID, bank or other protected field, and another project's answer 404
  - a দায়ী who is not the paid volunteer has no reach for `progress.update`
  - existing: `guards.workers.spec.ts:42` (the refusal goes), `access/effective.spec.ts:315`, `access/scope.spec.ts:759`, `daee-assignment.test.ts`, `procurement-applications.test.ts`
- **Done when:** the drift test, the matrix and the new file pass.
- **Depends on:** U2
- **Size:** L
- **Risk area:** auth
- **Status:** done

### U4. The construction tab: houses and their people
- **Goal:** the office sees the approved houses and gives them their people in one go.
- **Requirements:** R2, R3, R9
- **Files:** `apps/web/src/admin/projects/construction/{ConstructionPage,HouseTable,WorkersDialog}.tsx` (new), `apps/web/src/admin/applications/HouseWorkersPanel.tsx` (new), `apps/web/src/admin/projects/frame/tabs.ts`, `apps/web/src/routes/index.tsx`, `apps/api/src/services/construction-list.ts` (new), `packages/shared/src/i18n/messages/{bn,en}/construction.json` (new), `docs/ui/SCREENS.md`, `apps/web/e2e/house-construction.spec.ts` (new)
- **Approach:** a tab "নির্মাণ" at `/admin/projects/:projectId/construction` in place of the distribution tab on a construction session; filters by stage, paid volunteer and area in the address, as `ApplicationsPage`. The dialog follows `DaeeDialog`.
- **Tests:**
  - integration: the list by the caller's scope, the counts per stage
  - component: both people chosen for several houses, the refused rows named, the missing person shown
  - e2e: `/admin/projects/:projectId/construction`, two approved houses ticked, "কর্মী ঠিক করুন", a paid volunteer and a দায়ী chosen, "সংরক্ষণ করুন", both names on both rows
- **Done when:** the spec passes three times in a row at desktop and 360 px.
- **Depends on:** U3
- **Size:** L
- **Risk area:** none
- **Status:** done

### U12. The issue log (API)
- **Goal:** issues are raised, assigned, resolved and opened again under the right permissions.
- **Requirements:** R10 to R15, R20
- **Files:** `docs/security/permissions.yaml`, `docs/security/{RBAC,AUTHORIZATION_MATRIX}.md`, `apps/api/src/access/{conditions,scope}.ts`, `apps/api/src/services/issues.ts` (new), `apps/api/src/routes/issues.ts` (new), `apps/api/src/notifications/{issue-events,catalogue}.ts`, `packages/shared/src/issues/` (new), `docs/api/openapi.yaml`, `apps/api/test/integration/issues.test.ts` (new)
- **Approach:** `GET` and `POST /projects/{projectId}/issues`, `GET /issues/{issueId}`, `POST /issues/{issueId}/{assign,resolve,reopen}` under If-Match; `issueWhere` in `access/scope.ts` beside `problemReportWhere`. The types come from the project's `issue_log` component, else the admin's list. Photos of the kind `issue_photo` follow as uploads (`files/records.ts`). Follow `services/problem-reports.ts` and its events.
- **Tests:**
  - unit: the Procurement Team's condition for own, a paid volunteer's, an assigned and another's issue
  - integration: raised by each role of R10, with a house and without one; a type not in the list 422; another project 404; assigned to a person outside the project 422; resolved by each holder, refused for a volunteer, a দায়ী and the Procurement Team on another's issue; opened again by the raiser and the office, with no reason 422, by another 403; everyone on the project reads it and an outsider gets 404; the person's details only within the caller's reach; the issue, its timeline and its notices hold no beneficiary field for a person without `application.view` on it; assign, resolve, open again and read by an official of another region 404; opened again with and without an assignee; each notice's readers; a photo by the raiser and refused for another volunteer
  - existing: `access/effective.spec.ts:556`
- **Done when:** the matrix shows `issue.*` per role as this plan says.
- **Depends on:** U3
- **Size:** L
- **Risk area:** auth
- **Status:** done

### U14. The issue log in the office
- **Goal:** the office and the Procurement Team work the issues from one tab.
- **Requirements:** R10 to R14
- **Files:** `apps/web/src/admin/projects/issues/{IssuesPage,IssueDetail,IssueDialogs}.tsx` (new), `apps/web/src/admin/projects/frame/tabs.ts`, `apps/web/src/features/home/widgets.ts`, `packages/shared/src/attention.ts`, `apps/api/src/services/attention.ts`, `packages/shared/src/i18n/messages/{bn,en}/issues.json` (new)
- **Approach:** a tab "সমস্যা" at `/admin/projects/:projectId/issues` where the issue log is on; the layout of `admin/problem-reports/`. The home counts the new issues and those assigned to the person.
- **Tests:**
  - component: the filters, each dialog, the buttons per role, the history
  - e2e: the Procurement Team's member opens an issue assigned to them, "সমাধান হয়েছে" with a text; the office "আবার খুলুন" with a reason
- **Done when:** the Procurement Team's home leads to its issues.
- **Depends on:** U4, U12
- **Size:** L
- **Risk area:** none
- **Status:** done

### U5. Recording and taking back progress (API)
- **Goal:** a house's progress is written stage by stage and a mistake can be taken back.
- **Requirements:** R3, R5, R8
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<ts>_construction_progress/{migration.sql,down.sql}`, `apps/api/src/applications/construction-progress.ts` (new), `apps/api/src/routes/construction.ts`, `docs/database/DATABASE_SCHEMA.md`, `docs/api/openapi.yaml`, `apps/api/test/integration/construction-progress.test.ts` (new)
- **Approach:** the four `activities` columns above. `POST /projects/{projectId}/bulk/construction` (already sketched in openapi.yaml), `POST /construction-updates/{activityId}/withdraw`, `POST /applications/{applicationId}/construction/step-back`. The transaction, the day rule and the repeated `client_uuid` follow `services/distribution-rows.ts`.
- **Tests:** integration:
  - stuck without a type or a description 422, with them one issue of the house, again while it is open no second one
  - going on, stuck, done and the next stage; a stage not current 409; done without a photo announced 422; before both people are given 409
  - the same `client_uuid` twice writes once
  - own update taken back the same day; the next day 409; another's update 403; after a later update 409
  - the office steps back two stages with a reason, without one 422; the history keeps all
  - a paid volunteer of another house 404; a দায়ী who is not its paid volunteer 403; the Procurement Team 403
  - an RPM and a Project Executive of another region 404 for recording and for the step back
  - a completed house or a closed project 409; the migration up and down
- **Done when:** the file passes and the matrix is current.
- **Depends on:** U2, U3, U12
- **Size:** L
- **Risk area:** migration
- **Status:** done

### U6. The photos of a stage
- **Goal:** a stage's photos arrive, count and stay protected.
- **Requirements:** R5, R16
- **Files:** `apps/api/src/workflow/guards.ts`, `apps/api/src/workflow/registry.ts`, `apps/api/src/applications/construction-photos.ts` (new), `apps/api/src/applications/construction-state.ts` (new), `apps/api/src/services/{uploads,files}.ts`, `docs/architecture/FILES_AND_DOCUMENTS.md`, `apps/api/test/integration/construction-photos.test.ts` (new)
- **Approach:** kind `construction_proof` on the update's activity, taken with the camera only (existing). Build `stages.all_completed`; `evidence.photo_present` and `photos.not_pending_sync` read the construction photos on this template. A withdrawn update's photos never count. Follow `services/distribution-photos.ts`.
- **Tests:**
  - unit: each guard
  - integration: a photo by the writer and by the office; another volunteer and an official of another region 404; a photo on a withdrawn update or a completed house 409; the photo read by the project's people and refused outside
  - existing: `apps/api/src/workflow/guards.photos.spec.ts`
- **Done when:** the guards tell a finished house from one whose photo is missing.
- **Depends on:** U5
- **Size:** M
- **Risk area:** file storage
- **Status:** done

### U7. Completing a house and its cost
- **Goal:** an official completes a finished house, and its fixed cost is spent once.
- **Requirements:** R16, R17, R19
- **Files:** `apps/api/src/applications/construction-completion.ts` (new), `apps/api/src/workflow/{guards,registry}.ts`, `apps/api/src/services/distribution-ledger.ts`, `apps/api/src/routes/construction.ts`, `docs/api/openapi.yaml`, `apps/api/test/integration/construction-completion.test.ts` (new)
- **Approach:** `POST /applications/{applicationId}/construction/complete` under If-Match, through the engine's manual move. Build the guard `issues.all_resolved` here: it counts the house's open rows of `issues`, The close of an unfinished house exists already (`workflow/project-close.ts`); this unit only proves it for construction. The photo lock of `applications/evidence.ts:846` made shared.
- **Tests:** integration:
  - completes with one spent row of the cost per beneficiary, locked photos and the notice; twice adds nothing; completed by the official who recorded the last stage too
  - a stage open, the final photo missing or still on the phone: 409 naming the reason
  - an open issue of the house 409 with their count; an issue of another house or of none does not stop it; resolved, it completes
  - a paid volunteer 403, another region 404
  - no cost per beneficiary: completes with no ledger row
  - a voucher file added: the account unchanged
  - the project's close: an unfinished house is `not_built` with no cost, and its approved amount is released
- **Done when:** the project's account is right after both ends.
- **Depends on:** U6
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U8. Progress in the office
- **Goal:** the office follows every house and can record, step back and complete.
- **Requirements:** R5, R8, R9, R16, R17
- **Files:** `apps/web/src/admin/applications/{ConstructionPanel,ProgressDialog,StepBackDialog}.tsx` (new), `apps/web/src/admin/projects/construction/HouseTable.tsx`, `apps/web/src/admin/applications/applications-api.ts`, `packages/shared/src/i18n/messages/{bn,en}/construction.json`, component tests
- **Approach:** the stages as the contract's timeline with date, person, comment and photos; photos open large with a download, as `EvidencePanel`. The house's open issues stand beside its stages with a link to the issue tab. The list marks stuck houses and shows the days since the last update.
- **Tests:** component: each state, the step back with its reason, the refusals on completion in words, the voucher upload. The browser test of the whole path is in U10.
- **Done when:** the panel works at desktop and 360 px in both languages.
- **Depends on:** U4, U7
- **Size:** L
- **Risk area:** none
- **Status:** done

### U9. The houses on the phone (sync)
- **Goal:** the paid volunteer's phone holds their houses and sends their updates later.
- **Requirements:** R7
- **Files:** `packages/shared/src/sync/records.ts`, `apps/api/src/sync/{snapshot,sync.service}.ts`, `apps/web/src/offline/{outbox,construction-store,applications-store,photo-queue}.ts`, `docs/architecture/OFFLINE_SYNC.md`, `apps/api/test/integration/construction-sync.test.ts` (new), `apps/web/src/offline/construction-store.test.ts` (new)
- **Approach:** as `distribution_row`: the snapshot gains `construction` per project with the person's houses, the stages and the state of each; only the name, the village and the application number of the person.
- **Tests:**
  - unit (store): two updates of one house keep their order; a refused one stays with its reason
  - integration: the snapshot holds only the person's houses and no protected field; a batch with done and then the next stage; a stage changed by the office meanwhile refused in words; a repeated record
  - a house given to another volunteer, and a person whose work on the project ended: the queued updates refused, the house gone from the next snapshot
  - unit (store): a house missing from the snapshot removes its rows and queued photos
- **Done when:** a batch written offline gives the same rows as the screen online.
- **Depends on:** U5, U6
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U10. "আজকের নির্মাণ" on the phone
- **Goal:** the paid volunteer writes the day's progress of their houses in a few taps.
- **Requirements:** R4, R5, R7, R8
- **Files:** `apps/web/src/features/construction/{TodayConstructionPage,HouseRow,use-houses}.tsx` (new), `apps/web/src/routes/index.tsx`, `apps/web/src/features/home/widgets.ts`, `apps/web/src/features/projects/` (the link), `apps/web/src/features/sync/RecordRow.tsx`, `packages/shared/src/i18n/messages/{bn,en}/construction.json`, `apps/web/e2e/house-construction.spec.ts`
- **Approach:** `/my-projects/:projectId/construction`, after `features/distribution/TodayPage.tsx` with the in-app camera.
- **Tests:**
  - component: the three states, the photo asked only for done, taking back, the empty list
  - e2e (mobile project): "আজকের নির্মাণ", "চলছে" offline, "আটকে আছে" with its problem written, "শেষ" with a photo, network back and sent; "ফিরিয়ে নিন"; the remaining stages; then the office's "ঘর সম্পূর্ণ"
- **Done when:** the spec passes three times in a row at 360 px.
- **Depends on:** U8, U9
- **Size:** L
- **Risk area:** none
- **Status:** done

### U11. When the beneficiary dies or moves away
- **Goal:** the PM decides who receives the house, or closes it as not built.
- **Requirements:** R18
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<ts>_construction_successions/{migration.sql,down.sql}`, `apps/api/src/applications/construction-succession.ts` (new), `apps/api/src/routes/construction.ts`, `apps/web/src/admin/applications/SuccessionDialog.tsx` (new), `docs/api/openapi.yaml`, `docs/database/DATABASE_SCHEMA.md`, `apps/api/test/integration/construction-succession.test.ts` (new)
- **Approach:** `POST /applications/{applicationId}/construction/succession` under If-Match; the family member comes from the profile's family list. Reuse the profile status and the closing move of `services/status-reports.ts:271`.
- **Tests:**
  - integration: a member named and the work going on from its stage; not built closes with no cost; no reason 422; a member of another family 422; a person not in the list kept by name and relation, and without a name 422; an RPM 403; another program's PM 404; a completed house 409; the volunteer's record names the receiver and not the reason; the migration up and down
  - component: the dialog's two outcomes
- **Done when:** the record shows the receiver beside the beneficiary, with the history.
- **Depends on:** U7, U8
- **Size:** L
- **Risk area:** migration
- **Status:** done

### ~~U13. An open issue stops the completion~~ (dropped: built in U7, so that version 6 of the template holds it from the start)

### U15. Raising an issue from the field
- **Goal:** a volunteer, a paid volunteer or a দায়ী reports a problem on site, with or without network.
- **Requirements:** R10, R13, R14
- **Files:** `apps/web/src/features/issues/{ProjectIssuesPage,RaiseIssueForm}.tsx` (new), `packages/shared/src/sync/records.ts`, `apps/api/src/sync/{snapshot,sync.service}.ts`, `apps/web/src/offline/{outbox,issues-store,photo-queue}.ts`, `apps/web/src/features/sync/RecordRow.tsx`, `apps/web/e2e/house-construction.spec.ts`
- **Approach:** `/my-projects/:projectId/issues`; from a house of "আজকের নির্মাণ" the form opens with that house. Follow `features/evidence` and `offline/evidence-store.ts`.
- **Tests:**
  - unit (store), component (the form, the list, opening again)
  - integration: an issue raised in a batch, twice the same once, with its photo after
  - e2e (mobile project): "সমস্যা জানান" offline with a photo, sent with network, resolved by the office, the resolution read on the phone, then the house completed
- **Done when:** the spec passes three times in a row.
- **Depends on:** U9, U10, U12, U14
- **Size:** L
- **Risk area:** personal data
- **Status:** done

### U16. Demo data, the owner's test script and the documents
- **Goal:** the owner can try the whole of a house construction project.
- **Requirements:** all
- **Files:** `apps/api/seed/sets/demo/construction.ts` (new), `docs/testing/DEMO_ACCOUNTS.md`, `docs/testing/uat/PHASE_4_UAT_BN.md`, `docs/ui/SCREENS.md`, `CLAUDE.md`, `docs/STATUS.md`
- **Approach:** a demo session with houses at different stages and three issues, built through the services as the other demo sets are.
- **Tests:** the seed test of the demo set; `pnpm docs:check`
- **Done when:** the script's steps run on the demo data.
- **Depends on:** U11, U14, U15
- **Size:** M
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 10, grouped 7 + 10 = 17, all at once 0; N is over 4, so one by one's score goes to grouped)
- **Signals:** N 15, L 4,400, R 8, Fd 10, C CCOUNT, P 1
- **C1** after U3: the stages and the permission scope that everything later uses.
- **C2** after U4: the end of the first pull request (full test, then ship).
- **C3** after U12: permissions, the foundation of U14, U5 and U15.
- **C4** after U14: the end of the second pull request (full test, then ship).
- **C5** after U5: a migration and the foundation of U6 to U9.
- **C6** after U7: the photos and the money.
- **C7** after U9: the office screen and the data kept on the phone.
- **C8** after U11: a migration, before the size limit.
- **C9** after U16: the data kept on the phone, and the end of the third pull request (full test, then ship).

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`, `pnpm test`
- `pnpm --filter @css/api authz:matrix`, `pnpm --filter @css/api contract:coverage`
- `npx playwright test e2e/house-construction.spec.ts --project=mobile --workers 1 --repeat-each 3` in `apps/web` after the E2E build, then `pnpm e2e` at the end of each part

## Risks and rollback
- **Migrations** (U5, U11) only add columns and a table. Each `down.sql` removes them again; a rollback loses the withdrawals, the expected photo counts and the successor decisions written since.
- **The ASSIGNED scope** (U3) is shared with self-reliance: its existing tests must pass unchanged.
- **The ledger post** (U7) is shared with distribution: the same.
- **After each merge with a migration** the development database needs `pnpm db:migrate` and the client `pnpm --filter @css/api db:generate`.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at every checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/house-progress` (part 3, from `develop`); part 1 merged as PR #115 at `4f2de9b7`, part 2 as PR #116 at `66c9d50d`
- **Updated:** 2026-12-16 22:30
- **Next:** C9, the full test and the review of U15 and U16, then the pull request into `develop`
- **Reviewed through:** C8 at `95e6c900`, with its fixes in the commit that follows (a later decision on a house corrects the profile's status when it differs; a distribution report set back never undoes a death decided elsewhere; an update and its photos are kept in one step; the paid volunteer's phone names who receives a house). Known and left: the distribution row and the purchase evidence still keep their record and photos one after the other
- **Uncommitted:** none of this work; `apps/web/public/fonts/` is untracked and not ours
- **Notes:** U5 writes one house at a time, `PUT /applications/{applicationId}/construction` with the `clientUuid` key, as the day's distribution row does, and not the bulk call the contract sketched: the phone sends through the sync batch and the office records one house, so the bulk call would have no caller, and its sketch left openapi.yaml; it also added `GET /applications/{applicationId}/construction` (the stages and the history with what the reader may do), which U8 and U10 draw; taking back is `POST .../construction/updates/{updateId}/withdraw`; U14 found that no screen or API could put a Procurement Team member on a project, so the staff step of the setup gained it (D-231, approved by the owner on 2026-12-16); U12 added two reads the plan did not name, for U14's form and dialog: `GET /projects/{projectId}/issues/summary` (counts per state, the types, whether the reader may raise) and `GET /issues/{issueId}/assignees` (the people to choose); it also gave the staff handover its issue provider, since an official's unresolved issues have to be handed over before the account closes (BD-08); the volunteer's notices link to `/my-projects` until U15 builds their page; U9 keeps the refused or unsent update of a house the person lost in the sync centre with its reason alone (no photo, no free text) instead of removing the row, so nobody loses work without a word, and keeps the photo of an update the server took, because the server still accepts it from its writer; a person with no work left at all gets 403 from the batch and the snapshot (as before this work), so the phone drops the houses on that answer, while the applications and today's distribution it holds stay until the logout, which is older than this work (told to the owner at the end); the owner approved the plan and gave the last three answers in chat on 2026-12-15; D-229 names a rule BR-379 that `docs/BUSINESS_RULES.md` does not hold (found here, not part of this work, told to the owner at the end); the mark "paid" on a project gave no right before U3: now a volunteer of another type marked paid on a house project also holds the paid volunteer's permission set there (RBAC.md, ASSIGNED); the review of C1 asked to forbid one person as both the paid volunteer and the দায়ী of a house, dismissed, because the plan allows it; C5 kept two things as the owner decided them: the writer takes an update back on the day it is written for (one kept offline and sent the next day is moved back by the office), and the issue of a stuck update stays open when the update is taken back; C2 left one P3: the filters by a person read the ids of the project's active assignments (`construction-list.ts`), fine at the size of a house project
