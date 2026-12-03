---
title: The distribution workflow (winter clothing, iftar, meat)
type: feat
status: in-progress
date: 2026-12-02
source: brainstorm
doc_review: 2026-12-03
---

# The distribution workflow (winter clothing, iftar, meat)

## Goal
For a distribution project, the office records the goods sent to each volunteer and the volunteer confirms receipt. On the day, the volunteer marks each approved beneficiary on the phone's "today's distribution" screen, online or offline, with the photos the project's rule asks for. Each application ends as distributed or as one of the edge outcomes. At the end, the project's stock account balances, or the PM closes it with a written reason that the Monitoring Team sees.

## Problem
Phase 3 is the first field use (constitution §8). The distribution stages, outcomes and guards are declared in `docs/architecture/workflow-templates/distribution.yaml`, but none of them is built. The engine refuses every declared but unbuilt guard and effect, so an approved application of a winter-clothing or iftar project cannot move past approval today. The rules are approved: BD-21, BD-22, BD-23, BR-107 to BR-116, BR-127, BR-140, BR-196, BR-021 and UX-11. What was left open in them is decided below.

## Requirements

Dispatch and receipt (BR-107, BR-127)
- **R1** An RPM or a Project Executive records a dispatch to a volunteer on a distribution project: a number of packages, the date, and the courier address taken from the volunteer's profile, which the official may change for that dispatch.
- **R2** A volunteer may receive several dispatches on one project, and the stock account adds them all up.
- **R3** The volunteer confirms each dispatch as received, with the number received and the planned distribution date. If the number received is lower than the number sent, the volunteer gives a reason, and the gap counts as lost in transit in the damaged/lost cell.
- **R4** A volunteer keeps a courier address (the courier office's name and address) on the profile, written once and editable by the volunteer like the other profile details.

The package
- **R5** In setup, the PM lists the items of the project's package, for example a blanket, or rice, lentils and oil. The list is bilingual data and can change while nothing has been dispatched.

Today's distribution (BR-108, BR-196, UX-11)
- **R6** The volunteer's "today's distribution" screen lists the volunteer's approved applications on the project that still wait for their package. Each row has a received tick, an outcome and the photos the rule asks for, and one save sends every changed row.
- **R7** The screen works offline: rows are kept on the phone through the existing outbox, photos go through the photo queue, text goes before photos, and the server accepts each row once by its client id.
- **R8** An RPM or a Project Executive may record today's distribution for a volunteer of their area. The record names the official who wrote it.
- **R9** The photo rule is enforced per project. Door to door needs one photo per beneficiary, gathered needs one group photo per distribution day of a volunteer, and "both" needs both. No application becomes "completed" without its required photos on the server, and none completes while its photos wait on the phone. A row is written before its photos, because text goes first, so its stage reads distributed while the photos are on their way.
- **R10** Distribution photos are taken through an in-app camera screen when the project's photo source is camera only (the default for distribution proof). Each photo keeps its capture time and GPS. An identical file within the project is refused, and a near duplicate only warns (BR-109, BR-240).

Edge outcomes (BD-23, BR-111 to BR-116, BR-021)
- **R11** Absent: the row is marked "not received, absent" with a reason, and the package returns to remaining.
- **R12** Later: a beneficiary who comes later is distributed on the same application with that date. No new application is needed.
- **R13** Partial: the volunteer ticks the items received from the package list, and the rest can be given later on the same application.
- **R14** Shortage: a beneficiary left without a package because goods ran short goes back to the waitlist. The stock account shows how many applications went back for shortage, and the Monitoring Team is alerted.
- **R15** Damaged or lost: a number, a reason and photos go into the damaged/lost cell, and the Monitoring Team is alerted.
- **R16** Died or left the area: the volunteer reports it with a reason, and the application waits. An RPM or a Project Executive then decides. If they confirm it, the beneficiary's profile status changes to deceased or relocated, the package returns to remaining, and the application closes as "not distributed" with no cost. They may instead turn the report down, and may later set a confirmed status back. A family member needs a new application.
- **R17** Not distributed: when the project closes, every approved application without a distribution closes as "not distributed", with no cost in the budget (BR-113, BR-140).

Stock account (BD-22, BR-110)
- **R18** Each volunteer and the whole project show the stock account: sent, received, distributed, remaining, damaged/lost, and the number of applications sent back for shortage. Distributed is counted from the distribution records, never typed.
- **R19** The volunteer enters what remains and what was done with it, for example returned to the office. An RPM or a Project Executive verifies the remaining figure. The damaged figure comes from the recorded damage and the losses in transit.
- **R20** A project whose sent total differs from distributed + remaining + damaged cannot be completed until the PM writes a reason. The difference and the reason are audited and raise a monitoring alert.

Counts and money
- **R21** Each distribution appears in the beneficiary's profile history, with the project, the date, the volunteer and the outcome.
- **R22** A distribution posts to the project's budget ledger in the "distributed" bucket, at the project's cost per beneficiary, when its application completes with its photos. If a distributed row's photos have not come by the project's close, it posts at the close, and the Monitoring Team is alerted to a distribution without a photo. An outcome without a distribution posts nothing. This uses the ledger table that T3.2 will build on.

Permissions and audit
- **R23** Every new operation declares its permission and scope (`stock.dispatch`, `stock.receive`, `stock.reconcile`, `distribution.update`). A volunteer reaches only their own dispatches and applications, and an official reaches only their area. Every dispatch, receipt, outcome, verification and close reason is audited.

## Scope
- In: R1 to R23. The API with its OpenAPI contract, the database with reversible migrations, the web screens (dispatch on the office's project tab, receipt and today's distribution on the phone, the stock account, the package list in setup, the courier address on the profile), bn/en texts, rules and tests. The tests cover unit, integration and E2E: dispatch → receive → today's distribution with a photo → stock account.
- Out (not now):
  - Volunteer expense claims, vouchers and payments, and the full budget ledger with its bucket list and the finance views (T3.2).
  - The project dashboard and the scheduled monitoring alerts, such as approvals pending or inactive volunteers (T3.3). T3.1 raises only its own alerts: damaged or lost goods, a shortage, and an unbalanced close.
  - The load test (T3.4), Qurbani's donors and animals, and tree planting.
  - A transfer of remaining stock from one volunteer to another.

## Key decisions
Decided by the owner in chat on 2026-12-02:
- **The office records a dispatch as a number of packages per volunteer**, not per application. Packages carry no beneficiary's name until the distribution day. Governs R1, R18.
- **The PM lists the package's items in setup**, and a partial distribution ticks them. Governs R5, R13.
- **A separate courier address on the volunteer's profile**, which the office may change on a dispatch. Governs R1, R4.
- **Several dispatches per volunteer**, each with its own receipt and date. Governs R2, R3.
- **Remaining stock is entered by the volunteer and verified by the office.** There is no transfer between volunteers. Governs R19.
- **An unbalanced stock account blocks the close until the PM writes a reason.** With the reason, the PM may close, and the Monitoring Team is alerted. Governs R20.
- **A death or relocation returns the package to remaining and closes the application** as not distributed. A family member needs a new application. Governs R16.
- **The cost reaches the budget when the photos arrive** (2026-12-03). A distributed row still without photos at the close posts then, with an alert. Governs R22.
- **A volunteer reports a death or relocation, and an RPM or a Project Executive confirms it** before the profile changes (2026-12-03). Governs R16.
- **An RPM or a Project Executive may record today's distribution** for a volunteer of their area. Governs R8.

Proposed by Claude and accepted by the owner in chat on 2026-12-02 ("পরিকল্পনা শুরু করো"):
- **A number received lower than sent counts as lost in transit**, with the volunteer's reason. Governs R3.
- **T3.1's alerts are stored as monitoring alerts and sent as in-app notices** to the Monitoring Team and the project's PM. The dashboard list comes with T3.3. Governs R15, R20.
- **A gathered distribution needs one group photo per volunteer per distribution day.** Governs R9.

## Success criteria
- The PLAN.md check for T3.1 passes:
  - the "today's distribution" phone screen works offline;
  - "completed" is impossible without the photos the rule asks for;
  - a project with an unbalanced stock account cannot be completed without the PM's reason.
- Every listed BR has an automated test, and the screens work at 360 px.

## Technical decisions
- **Stack profile unchanged** (CLAUDE.md "Stack profile"; ST-40 to ST-45): no new dependency. The in-app camera uses the browser's `getUserMedia`, and the device's clock and geolocation, since a canvas frame has no EXIF.
- **Dispatches get their own table; movements stay the record of counts.** A new table `stock_dispatches` holds one dispatch: the project, the volunteer, the number of packages, the date, the courier address and who sent it. Dispatch and receipt are online actions, so their replays use the existing `Idempotency-Key` header alone, and the table has no `client_uuid`. It also holds the receipt: the number received, its date, the planned distribution date, the shortfall reason and who confirmed it. Every count is also written to the existing append-only `stock_movements` (`sent`, `received`, `distributed`, `damaged`), so the movements stay the one record of counts. The init migration's checks and triggers are kept. The item is `package` on every row; the package's contents live in the project's settings.
- **Remaining is a statement, not a movement.** The volunteer's remaining figure can change until it is verified, and an append-only sum cannot change. It lives in a new table `stock_remainders`: project, volunteer, quantity, what was done, who reported it and when, who verified it and when. There is one current row per project and volunteer, and every change is audited. The balance is `sent = distributed + remaining + damaged`, computed by one query service from the movements and this table. U3 replaces the view `stock_balances`, which read the remaining figure from movements of kind `remaining`, so that it reads this table instead, and nothing else computes a balance.
- **The application's stages follow the owner's per-volunteer dispatch.** `distribution.yaml` goes to version 7:
  - `package_sent` and `received` become facts of the volunteer's dispatch, not stages of each application;
  - the guard `receipt.confirmed` asks for a received dispatch of that volunteer on the project;
  - the application's stage becomes `distributed` when its package is given;
  - new transitions `implementation → waitlisted` (shortage) and `implementation → closed` (died or left, the outcome kept), each with its permission and a reason.

  The engine's version pins (`engine.spec.ts` `VERSIONS`) move with it. Projects already started keep their snapshot, and no distribution project has an application in implementation today.
- **One service records a distribution row**, used by the online route, the sync batch and an official. `DistributionService.record` runs in one transaction:
  1. permission and scope;
  2. the application in `implementation`;
  3. the outcome's rules (reason, items, photos);
  4. the activity and its `distributions` row, by `client_uuid`;
  5. the `distributed` or `damaged` movement, since the package leaves the volunteer's hands;
  6. the stage and outcome on the application;
  7. the audit.

  The ledger row is written when the application completes (below).

  Replays:
  - the same `client_uuid` from the same caller for the same application returns the first result;
  - a `client_uuid` already used by another caller or for another application is refused, with 409 (or `sync.not_permitted` in a batch), and never returns that record. This follows `earlier()` in `apps/api/src/applications/service.ts`.
- **Partial, later and the package count.** A package is counted once:
  - the first row that hands anything over (distributed, or partial with some items) writes one `distributed` movement;
  - a later row that completes a partial package writes none;
  - a `later` row hands nothing over and writes nothing.

  At the close, an application still `later` closes as not distributed, and its package counts as remaining. A `partial` one keeps its outcome, and its package counts as distributed.

  It uses the engine's guard and effect registry (`apps/api/src/workflow/registry.ts`, `guards.ts`, `effects.ts`): the declared names become built ones. There is no second set of rules.
- **Completion waits for the photos on the server, and so does the cost.** An application completes (`implementation → completed`) when its row is `distributed` and every photo its rule asks for is uploaded and finalized: its own photo for door to door, the volunteer's group photo of that day for gathered. The engine gains the trigger `photos.synced`. It fires on the upload finalize of a `distribution_proof` file, and on the row itself when its photos are already in. Unlike today's `on_enter_*` moves, this automatic move runs its guards (`photos.required_per_rule`, `photos.not_pending_sync`). Its effect `ledger.post:spent` writes the ledger row.

  A damaged row is also written before its photos. Its damaged movement counts at once, and its alert, raised when the row arrives, says whether the photos have come.
- **A gathered distribution's group photo belongs to its own activity.** Each volunteer and distribution day gets one activity of type `distribution` with no application, which carries the group photos. That day's rows point to it.
- **The ledger posts to `spent`.** The ledger's check has no `distributed` bucket; MASTER_SPEC B6 names it "spent/distributed". Each distributed application gets one row, with `reference_type = 'activity'` and the project's `cost_per_beneficiary` as the amount. An outcome without a package writes nothing (BR-113, BR-140). T3.2 builds its views and the other buckets on these rows.
- **Alerts are rows plus notices.** `AlertsService.raise` (built in U7) writes the `alerts` row under its partial unique index, so a repeat of an open alert is ignored. It also publishes a notice with the same key to the Monitoring roles and the project's PM, following `apps/api/src/notifications/project-events.ts`. Each kind serves as both the alert kind and the notice key: `damaged_goods` (the name the template already uses), `stock_shortage`, `stock_unbalanced` and `distribution_without_photo`.
- **Permissions:**
  - `stock.reconcile` joins the volunteer permission set `application_distribution`, so a volunteer can write their own remaining figure. The verify route needs `stock.reconcile` too, so it refuses with 403 any volunteer, including the volunteer whose figure it is, whatever the scope says.
  - A new permission `beneficiary.status.confirm` lets an official confirm, turn down or set back a reported death or relocation. It goes to the RPM and the Project Executive at REGION, the PM at PROGRAM, and the global roles, and it is part of D-206.
  - A new read permission `stock.view` shows the stock account: PM at PROGRAM, RPM and Project Executive at REGION, Finance at GLOBAL, and the global roles. A new permission needs a decision entry, so it is part of D-206.
  - Every route declares its permission and scope with `defineRoute` (constitution §13), and the authorization matrix is regenerated.
- **Photos are read through the existing file rules.** A `distribution_proof` file on an application or a group activity is read by its volunteer, and by the officials whose scope reaches the project, as `apps/api/src/files/records.ts` decides for activity files today. Another volunteer gets 404. The Media Team reaches it only through a referral, as now.
- **The capture time and position are the phone's claim.** The server keeps its flags (`no_capture_time`, `no_gps`, `stale_capture`, `gallery_under_camera_only`, `duplicate_suspect`), and shows them to the office on the row and in the account.
- **The phone's store stays sealed.** The new rows and photos live in the sealed offline store of T2.7 (D-139), which a logout and a revoked session wipe. For a waiting beneficiary, the snapshot carries only the name, the village and the application's number.
- **The courier address follows the volunteer's change-request flow.** R4 says "like the other profile details". A volunteer's edit is a change request that an RPM or a Project Executive approves (`apps/api/src/services/change-requests.ts`). The office can type an address on a dispatch anyway, so a pending request never holds up a dispatch.
- **The package list lives on the `dispatch_receive` component**, which has no settings today. The `photo_rule` row stays the photo rule that the setup check reads. The list is locked once the project has a dispatch.
- **Offline is for the volunteer.** The sync batch serves volunteers only (`apps/api/src/sync/sync.service.ts`), so an official recording for a volunteer (R8) works online, through the same service.
  - The new record kind `distribution_row` makes `formVersionId` optional for itself.
  - The phone's photo queue keeps each photo's file kind and record type, instead of assuming a form photo.
- **Close with a difference.** `POST /projects/{projectId}/close` takes an optional `stockDifferenceReason`. The close guard `stock.balanced` passes when the account balances, or when the PM gives that reason; then the reason is audited and raises `stock_unbalanced`. While closing, an application in `implementation` without a distribution gets `not_distributed`, and a distributed one keeps its outcome. Today, `apps/api/src/workflow/project-close.ts:72-74` gives every application still in `implementation` the not-delivered outcome. It must keep the outcome of a distributed or partial one.
- **Found on the way, fixed in U7:** the demo IFT project stores the unmerged template as its workflow snapshot (`apps/api/seed/sets/demo/index.ts:623`), so its applications cannot be approved. It must use `mergedWorkflowDefinitions()`.

## Implementation units

### U1. Decision and rules
- **Goal:** record the owner's decisions, and the technical ones that change a rule, before any code.
- **Requirements:** R1 to R23 (documentation)
- **Files:**
  - `docs/DECISION_LOG.md`: D-206 with the per-volunteer dispatch, the package items, the courier address, the rounds, the remaining figure, the close with a reason, death or relocation, an official on a volunteer's behalf, the three accepted proposals, the cost posted when the photos arrive, the volunteer's report of a death or relocation confirmed by the office, template version 7, the `spent` bucket, `stock.view` and `beneficiary.status.confirm`;
  - `docs/BUSINESS_RULES.md`: BR-107, BR-110, BR-021 and BR-127 reworded; new rules for several dispatches, the courier address, the shortfall in transit, the group photo per day, an official recording for a volunteer, and the package list lock;
  - `docs/MASTER_SPEC.md`: a note in A8.1.
- **Approach:** written like D-184 and D-193. The new BRs take the next free numbers on `develop`, checked again at merge.
- **Tests:** none (documents only); `pnpm docs:check`.
- **Done when:** `pnpm docs:check` passes and every requirement maps to a BR.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. Shared rules, schemas and texts
- **Goal:** the pure rules and request shapes both sides use.
- **Requirements:** R3, R5, R9, R11 to R20
- **Files:**
  - `packages/shared/src/distribution/` (new):
    - `stock.ts`: the account and the balance;
    - `photos.ts`: the photos an outcome needs under a rule;
    - `outcomes.ts`: each outcome's reason, items and photo needs;
    - `requests.ts`: the dispatch, receipt, row, remaining and verify schemas.
  - `packages/shared/src/jsonb/component-settings.ts`: `dispatch_receive` settings with `package_items`.
  - `docs/database/json-schemas/project-component-settings.schema.json`.
  - `packages/shared/src/sync/records.ts`: the kind `distribution_row`.
  - `packages/shared/src/i18n/messages/{bn,en}/distribution.json`, with `catalogue.ts`, `bn-rest.ts` and `en-rest.ts`.
  - The tests beside each.
- **Approach:** like `packages/shared/src/projects/identity-rules.ts` and its test. The namespace is added as `docs/ui/I18N.md` says. The Bengali texts follow `ae-bangla-copy`.
- **Tests:**
  - unit:
    - the balance when nothing is sent, when it matches, and when more or less was sent;
    - a shortfall counts as damaged;
    - each outcome's needs under group, individual and both;
    - a partial row needs at least one ticked item, and not all of them;
    - a damaged row without a reason or a photo is refused;
    - the dispatch schema refuses zero and negative numbers;
    - `package_items` accepts bilingual labels and refuses duplicates;
    - the conformance test of the settings JSON schema.
- **Done when:** `pnpm --filter @css/shared test` and `pnpm i18n:check` pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U3. The tables and the template
- **Goal:** the database and the workflow definition the services stand on.
- **Requirements:** R1 to R4, R9, R14, R16, R19, R20
- **Files:**
  - `apps/api/prisma/schema.prisma`.
  - `apps/api/prisma/migrations/20261203100000_distribution/{migration.sql,down.sql}`:
    - `stock_dispatches`, with the checks `quantity > 0` and `received_quantity BETWEEN 0 AND quantity`, a reason when the received number is lower, a unique `client_uuid`, and indexes by project and volunteer;
    - `stock_remainders`, unique per project and volunteer;
    - `volunteers.courier_address` (jsonb);
    - `distributions.group_activity_id`;
    - the view `stock_balances`, replaced so that its remaining figure reads `stock_remainders`;
    - the state of a reported death or relocation waiting for the office, on `distributions`;
    - grants in `prisma/sql/roles.sql`, with no delete.
  - `docs/architecture/workflow-templates/distribution.yaml` (version 7) and `apps/api/src/workflow/engine.spec.ts` (`VERSIONS`).
  - `docs/database/DATABASE_SCHEMA.md`, `docs/database/ERD.md`, `erd.mermaid`.
- **Approach:** the latest migration and its `down.sql` (`apps/api/prisma/migrations/20261124100000_export_with_codes`). The append-only rule of `stock_movements` stays.
- **Tests:**
  - integration:
    - the migration's round trip (up, down, up) on the test template database;
    - the database refuses a dispatch with zero packages, and a received number above the sent one;
    - the database refuses a second `stock_remainders` row for the same volunteer and project;
    - `css_app` cannot delete from either table;
    - the template loads and all its names are known.
  - existing: covered by `apps/api/src/workflow/engine.spec.ts` and `apps/api/test/integration/roles.test.ts`, updated.
- **Done when:** `pnpm db:migrate` applies and `down.sql` reverts on a copy, and the engine specs pass.
- **Depends on:** U2
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U4. The courier address on the volunteer's profile
- **Goal:** a volunteer keeps a courier address that the office sees.
- **Requirements:** R4
- **Files:**
  - `packages/shared/src/registration/index.ts` (`EDIT_FIELD_VALUES`, `REQUEST_FIELD_LABEL`);
  - `apps/api/src/services/volunteer-details.ts`, `apps/api/src/services/registrations.ts` (`applyField`), `apps/api/src/routes/volunteer-details-schema.ts`;
  - `docs/api/openapi.yaml`;
  - `apps/web/src/features/account/{ProfileView,ProfileDetails,ValueEditor}.tsx`, and the address section of the office's volunteer profile;
  - the tests beside each.
- **Approach:** like an existing profile field that goes through a change request, such as the present address (`apps/web/src/features/account/EditSection.tsx`).
- **Tests:**
  - integration:
    - a volunteer asks for a courier address, an RPM of the area approves, and the profile shows it;
    - another volunteer cannot read it;
    - a Media Team member does not receive it.
  - unit (web): the address section shows the courier address, and editing it sends a change request.
  - existing: covered by `apps/api/test/integration/change-requests.test.ts`, extended.
- **Done when:** the flow works on css_erp_dev and the tests pass.
- **Depends on:** U3
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U5. The package list in setup
- **Goal:** the PM lists the package's items.
- **Requirements:** R5
- **Files:**
  - `apps/api/src/services/project-setup.ts`: refuses a change of `package_items` once the project has a dispatch (`project.package_locked`);
  - `apps/web/src/admin/projects/setup/ComponentDrawer.tsx`: a `LISTS.dispatch_receive` entry with `CodeLabelList`;
  - tests.
- **Approach:** the review checklist part of the same drawer (`ReviewChecklistPart`). The test inserts its dispatch directly, since U6 comes later.
- **Tests:**
  - integration:
    - the PM saves the list;
    - a change after a dispatch is refused with 409;
    - a volunteer cannot save it.
  - unit (web): add, rename and remove an item, then save.
- **Done when:** the drawer saves the list and the refusal shows its message.
- **Depends on:** U3
- **Size:** S
- **Risk area:** none
- **Status:** done

### U6. Dispatch and receipt
- **Goal:** the office records dispatches, and the volunteer confirms them.
- **Requirements:** R1 to R3, R23
- **Files:**
  - `apps/api/src/services/dispatches.ts` (new), `apps/api/src/routes/distribution.ts` (new), `apps/api/src/container.ts`;
  - `apps/api/src/notifications/{catalogue.ts,project-events.ts}`, with the template `package_sent` in `packages/shared/src/notifications/templates.ts`;
  - `docs/security/permissions.yaml` (`stock.view`, and `stock.reconcile` in the set), `docs/security/RBAC.md`;
  - `docs/api/openapi.yaml`;
  - `apps/api/test/integration/dispatches.test.ts`.
- **Approach:** routes like `apps/api/src/routes/project-volunteers.ts`, the service like `apps/api/src/services/project-volunteers.ts`. Both writes take an idempotency key (RE-FX-03). The routes:
  - `POST /projects/{projectId}/dispatches` (`stock.dispatch`, project);
  - `GET /projects/{projectId}/dispatches` (`stock.view`, project, cursor pages);
  - `GET /me/projects/{projectId}/dispatches` (`stock.receive`, self);
  - `POST /dispatches/{dispatchId}/receive` (`stock.receive`, self).
- **Tests:**
  - integration:
    - an RPM dispatches 50 to a volunteer of the region, and the volunteer is told;
    - a second round of 20 makes 70 sent;
    - the volunteer confirms 48 with a reason, which writes 48 received and 2 damaged in transit;
    - a lower number without a reason gives 422;
    - a second confirmation gives 409;
    - a replay under the same key answers the first result;
    - an RPM of another region gets 403;
    - an official cannot dispatch to a volunteer of the project who works outside the official's area (403);
    - another volunteer cannot confirm (404);
    - a dispatch to a volunteer not on the project gives 422;
    - a draft or closed project gives 409.
- **Done when:** the tests pass, the OpenAPI drift test passes, and the authorization matrix is regenerated.
- **Depends on:** U3
- **Size:** L
- **Risk area:** permissions and API
- **Status:** done

### U7. Recording a distribution row
- **Goal:** one service records a row with each outcome, online.
- **Requirements:** R6, R8, R11 to R17, R21, R22, R23
- **Files:**
  - `apps/api/src/services/{distribution-rows.ts,status-reports.ts}` (new; the ledger moved to U8 with the cost timing);
  - `apps/api/src/services/alerts.ts` (new), with the notice templates of the four alert kinds;
  - `apps/api/seed/sets/demo/index.ts`: the merged workflow snapshot for IFT, and approved applications with a dispatch, for the screens and the E2E;
  - `apps/api/src/workflow/{registry.ts,guards.ts,effects.ts,engine.ts}`, `apps/api/src/applications/side-effects.ts`;
  - `apps/api/src/routes/distribution.ts`, `docs/api/openapi.yaml`;
  - `apps/api/test/integration/distribution-rows.test.ts`, `apps/api/test/integration/workflow-engine.test.ts`.
- **Approach:**
  - the transaction and refusal style of `apps/api/src/applications/service.ts`;
  - guards and effects registered as the registry describes;
  - the online path is `PUT /applications/{applicationId}/distribution` (`distribution.update`, application scope, with `client_uuid` in the body);
  - an official confirms, turns down or sets back a reported death or relocation with `POST /applications/{applicationId}/distribution/status-report/{decision}` (`beneficiary.status.confirm`, application scope, with a reason).
- **Tests:**
  - integration:
    - a distributed row writes the activity and the movement, and moves the stage; no ledger row (the cost is posted when the photos arrive, U8); a replay changes nothing;
    - a row without a received dispatch is refused;
    - absent needs a reason and writes no movement;
    - later keeps the stage, and the package is given later on the same application;
    - partial needs ticked items, and a later row completes it;
    - shortage moves the application to the waitlist and raises one `stock_shortage` alert;
    - damaged needs a reason, writes a damaged movement, and raises `damaged_goods`, which says whether its photos have come;
    - died or left waits as a report:
      - an RPM's confirmation changes the profile's status, closes the application as not distributed, and writes no ledger row;
      - a report turned down leaves the application waiting for its package;
      - setting a confirmed status back restores the profile's status;
      - a volunteer cannot confirm (403);
    - a partial row writes one distributed movement, and the row that completes it writes none;
    - no ledger row is written when a row is recorded;
    - an RPM records for a volunteer of the region, and the audit names the RPM;
    - an RPM of another region gets 404 on the route (the application is hidden from them), and a PM, who holds no `distribution.update`, gets 403;
    - a volunteer cannot record another volunteer's application (404);
    - a `client_uuid` already used by another caller or for another application is refused and returns nothing of that record;
    - the beneficiary's profile history shows the distribution.
- **Done when:** the tests pass, every engine name in the template is built, and the demo IFT applications can be approved.
- **Depends on:** U3, U6
- **Size:** L
- **Risk area:** money and workflow
- **Status:** done

### U8. Completion by photos
- **Goal:** an application completes only when its required photos are on the server.
- **Requirements:** R9, R10, R15
- **Files:**
  - `apps/api/src/services/distribution-photos.ts` (new): the photos a row needs, the group activity of a volunteer's day, and `DistributionCompletion`; `apps/api/src/services/distribution-ledger.ts` (new): the spent row;
  - migration `20261203150000_distribution_photos`: `distributions.photo_count` and one spent row per application;
  - `apps/api/src/services/uploads.ts`: fires `photos.synced` after a `distribution_proof` file is finalized;
  - `apps/api/src/files/records.ts`: the group activity as an upload record of its volunteer;
  - `apps/api/src/workflow/engine.ts`: automatic moves that run their guards;
  - `apps/api/test/integration/distribution-photos.test.ts`.
- **Approach:** the finalize path of `apps/api/src/services/uploads.ts`, and the duplicate refusal already there (BR-240).
- **Tests:**
  - integration:
    - door to door: a distributed row stays in implementation until its photo is finalized, then completes with one audit entry and one ledger row at the project's cost;
    - gathered: a day's rows complete once that day's group photo is in;
    - both: both photos are needed;
    - the same photo file again in the project gives 409 `file.duplicate`;
    - a gallery photo under camera only is flagged;
    - a damaged row's photos attach to its activity after the row arrives;
    - another volunteer cannot upload to the group activity;
    - another volunteer gets 404 when downloading an application photo or a group photo;
    - an official of the project's area downloads both;
    - a photo whose capture time is far from its upload time carries `stale_capture`.
- **Done when:** the tests pass.
- **Depends on:** U7
- **Size:** M
- **Risk area:** file storage
- **Status:** done

### U9. Stock account, remaining, close and alerts
- **Goal:** the account per volunteer and per project, the remaining statement and its verification, the close guard, and the alerts.
- **Requirements:** R15, R17 to R20, R23
- **Files:**
  - `apps/api/src/services/stock-account.ts` (new): the account query, the remaining figure and its verification, the packages in hand, and the close's balance and settlement;
  - `apps/api/src/services/project-lifecycle.ts`: `stock.balanced` in `CLOSE_GUARDS`, and `stockDifferenceReason`;
  - `apps/api/src/workflow/project-close.ts` and its `project-close.spec.ts`;
  - `apps/api/src/routes/distribution.ts`, `apps/api/src/routes/projects.ts`, and the close request schema in `packages/shared`;
  - `docs/api/openapi.yaml`;
  - `apps/api/test/integration/stock-account.test.ts`, `apps/api/test/integration/project-lifecycle.test.ts`.
- **Approach:** the close guards map in `project-lifecycle.ts`. The routes:
  - `GET /projects/{projectId}/stock` (`stock.view`, project);
  - `GET /me/projects/{projectId}/stock` (`stock.receive`, self);
  - `PUT /me/projects/{projectId}/remaining` (`stock.reconcile`, self, If-Match);
  - `POST /projects/{projectId}/stock/{volunteerId}/verify` (`stock.reconcile`, project).
- **Tests:**
  - integration:
    - the account sums several rounds and rows;
    - the volunteer writes and changes the remaining figure until it is verified, and is refused after that;
    - an official verifies it, and the audit holds the figures;
    - a volunteer calling verify on their own figure gets 403;
    - the account shows the number of applications sent back for shortage;
    - a close with a balanced account passes;
    - an unbalanced account refuses the close with 409, naming the difference;
    - the same close with the PM's reason passes, audits the reason, and raises one alert with notices to the Monitoring Team and the PM;
    - an unbalanced close again after a reopen does not duplicate the open alert;
    - a damaged movement raises its alert;
    - closing:
      - marks waiting and `later` applications not distributed;
      - keeps the outcome of a distributed or partial one;
      - posts the cost of a distributed row still without photos, and raises one `distribution_without_photo` alert;
    - Finance reads the account and cannot verify;
    - an RPM of another region gets 403.
  - existing: covered by `apps/api/test/integration/project-lifecycle.test.ts`; the `stock.balanced` case at :524 changes.
- **Done when:** the tests pass.
- **Depends on:** U6, U7
- **Size:** L
- **Risk area:** money and audit
- **Status:** done

### U10. Offline rows
- **Goal:** the phone sends distribution rows through the outbox, and the snapshot carries what the screen needs.
- **Requirements:** R6, R7
- **Files:**
  - `apps/api/src/sync/{sync.service.ts,snapshot.ts}`, `packages/shared/src/sync/records.ts`;
  - `apps/web/src/api/schemas/sync.ts`, and `apps/web/src/offline/{outbox.ts,photo-queue.ts,snapshot.ts}` with `distribution-store.ts` (new);
  - the tests beside each;
  - `docs/architecture/OFFLINE_SYNC.md`.
- **Approach:** follows the application records of `apps/api/src/sync/sync.service.ts` and `apps/web/src/offline/applications-store.ts`.
  - The snapshot adds, for each distribution project, its photo rule, photo source and package items; the volunteer's waiting applications with the beneficiary's name and village; and the volunteer's dispatches.
  - The photo queue stores `kind` and `entityType` per photo.
  - `purge` treats a confirmed distribution row as done.
- **Tests:**
  - integration (api):
    - a batch with two rows applies both, and its replay applies neither again;
    - a row for another volunteer's application is refused for that record;
    - a row whose `client_uuid` another volunteer used is refused for that record;
    - the snapshot holds the waiting applications and the rule.
  - unit (web):
    - a row queued offline goes out before its photo;
    - the photo waits for the row's server id, then uploads as `distribution_proof` on the activity;
    - a refused row stays failed with its reason;
    - a confirmed row is purged;
    - a logout with rows and photos still queued warns first, and a revoked session wipes them.
- **Done when:** the tests pass.
- **Depends on:** U7, U8
- **Size:** M
- **Risk area:** offline sync
- **Status:** done

### U11. The in-app camera
- **Goal:** a camera piece that takes a photo inside the app and keeps its time and position.
- **Requirements:** R10
- **Files:**
  - `apps/web/src/ui/contract.ts` (`CameraCapture`);
  - `apps/web/src/ui/templates/asf/components/camera-capture.tsx`, `apps/web/src/ui/templates/asf/local.json`;
  - `apps/web/src/ui/ui.local.camera.test.tsx`;
  - `apps/web/src/dev/AsfGallery.tsx`, `docs/ui/asf-pieces/`;
  - `apps/web/playwright.config.ts`: a fake camera and geolocation on the mobile project.
- **Approach:** a new asf piece through `ae-ui`; the repo has no camera example to follow.
  - When the source is camera only, the piece offers no gallery choice.
  - When the camera is refused or missing, the piece says so. It offers the gallery instead only when the source allows it.
- **Tests:**
  - unit (web):
    - with a mocked `getUserMedia`, the shutter returns a JPEG with its capture time and position;
    - a refused camera shows its message;
    - under camera only, no gallery is offered;
    - the piece works by keyboard and is named for screen readers.
- **Done when:** the gallery shows the piece and its tests pass.
- **Depends on:** U2
- **Size:** M
- **Risk area:** file storage
- **Status:** done

### U12. The volunteer's screens
- **Goal:** the volunteer receives goods and distributes them on the phone, offline.
- **Requirements:** R2, R3, R6 to R16, R19
- **Files:**
  - `apps/web/src/features/distribution/` (new): `ReceivePage.tsx`, `TodayPage.tsx` (on the asf `BulkList` and `BulkRow`), `RemainingCard.tsx`, `distribution-api.ts`, and tests;
  - `apps/web/src/routes/index.tsx`: `/my-projects/:projectId/receive` and `/my-projects/:projectId/distribution`;
  - `apps/web/src/features/projects/MyProjectPage.tsx`;
  - `apps/web/src/features/home/widgets.ts`: `today_distribution` goes live;
  - `apps/web/src/features/sync/RecordRow.tsx`;
  - `apps/web/src/api/schemas/distribution.ts`.
- **Approach:** `BulkList` as in `apps/web/src/dev/AsfGallery.tsx`. Saving goes through `distribution-store.ts`, as the application form saves through `applications-store.ts`.
- **Tests:**
  - unit (web):
    - the list shows the waiting applications from the cached data, offline;
    - the received tick with a photo saves a row;
    - absent asks for a reason;
    - partial shows the package items;
    - damaged asks for a reason and a photo;
    - one save sends every changed row;
    - a row whose rule needs a photo it does not have cannot be saved as distributed;
    - the remaining card writes the figure.
  - e2e (`apps/web/e2e/distribution.spec.ts`, mobile project at 360 px):
    1. A volunteer opens `/my-projects/<IFT>/receive` and sees "প্যাকেট এসেছে". They enter 48 of 50 with the reason "পথে দুটো ভিজে নষ্ট", press "রিসিভ নিশ্চিত করুন", and see "রিসিভ হয়েছে".
    2. They go offline and open `/my-projects/<IFT>/distribution` ("আজকের বিতরণ"). They tick "পেয়েছেন" on a row and take a photo with "ছবি তুলুন". They mark a second row "আসেননি" with a reason, press "সংরক্ষণ করুন", and see "অফলাইনে রাখা হয়েছে".
    3. They go online, the rows sync, and the first application reads "সম্পন্ন".
- **Done when:** the unit tests and the spec pass with `--repeat-each 3 --workers 1`.
- **Depends on:** U6, U9, U10, U11
- **Size:** L
- **Risk area:** none
- **Status:** done

### U13. The office's distribution tab
- **Goal:** the office dispatches goods, follows each volunteer's account, verifies remaining figures, records for a volunteer, and closes with a reason.
- **Requirements:** R1, R8, R18 to R20
- **Files:**
  - `apps/web/src/admin/projects/distribution/` (new): `DistributionPage.tsx`, `DispatchDialog.tsx`, `StockTable.tsx`, `VerifyDialog.tsx`, `RecordForVolunteer.tsx`, `distribution-api.ts`, and tests;
  - `apps/web/src/admin/projects/frame/{tabs.ts,ComingSoonPage.tsx,frame.test.tsx}`;
  - `apps/web/src/routes/index.tsx`;
  - `apps/web/src/admin/projects/LifecycleActions.tsx` and `ReasonDialog.tsx`: the difference reason, asked when the server names a difference.
- **Approach:** like `apps/web/src/admin/projects/volunteers/ProjectVolunteersPage.tsx`: the role gate, cursor pages, `DataTable` with phone cards, and `ReasonDialog`.
- **Tests:**
  - unit (web):
    - the tab shows sent, received, distributed, remaining and damaged for each volunteer, and the project's total;
    - the dispatch dialog fills the courier address from the profile and lets the official change it;
    - verifying a remaining figure;
    - a close refused for a difference asks for the reason and sends it.
  - e2e (`apps/web/e2e/distribution.spec.ts`, desktop):
    1. An RPM opens the project's "বিতরণ" tab and presses "মাল পাঠান". They choose the volunteer, enter 50, and see the row with "পাঠানো 50".
    2. After the volunteer's steps, the RPM presses "যাচাই করুন" on the remaining figure.
    3. The PM presses "শেষ করুন" and sees "হিসাব মেলেনি: 2". They write the reason, and the project reads "বন্ধ".
- **Done when:** the unit tests and the spec pass.
- **Depends on:** U6, U9
- **Size:** L
- **Risk area:** none
- **Status:** done

### U14. Demo data, documents and the UAT script
- **Goal:** the demo shows a distribution, and the documents match what was built.
- **Requirements:** R1 to R23 (verification)
- **Files:**
  - `docs/ui/SCREENS.md`, `docs/architecture/WORKFLOW_ENGINE.md`, `docs/architecture/OFFLINE_SYNC.md`;
  - `docs/security/AUTHORIZATION_MATRIX.md` (generated);
  - `docs/testing/uat/PHASE_3_UAT_BN.md`: the distribution scenes;
  - `docs/MODULE_CATALOG.md`, `docs/STATUS.md`, and the repository map in `CLAUDE.md`.
- **Approach:** the seed's existing project blocks; the UAT script follows `docs/testing/uat/PHASE_2_UAT_BN.md`.
- **Tests:**
  - integration: the demo seed runs twice without a change.
  - existing: covered by `apps/api/test/integration/seed.test.ts`, extended.
  - e2e (moved from U12, since it needs this data): `apps/web/e2e/distribution.spec.ts` as U12 and U13 describe (the volunteer's receive and today's pages, then the office's dispatch, verification and the close with a difference), on the demo IFT project, run with `--repeat-each 3 --workers 1`.
  - contract (moved from U12): the web contract test cases of the own dispatches, the receipt, the own stock and the remaining figure, and of the office's stock account and dispatch list.
- **Done when:** `pnpm db:seed` works on a test database, `pnpm docs:check` passes, and the rule register shows every distribution BR as tested.
- **Depends on:** U12, U13
- **Size:** M
- **Risk area:** none
- **Status:** done

### U15. The office decides a reported death or relocation
- **Goal:** an official finds a death or relocation the volunteer reported and decides it on a screen, as R16 asks.
- **Requirements:** R16
- **Why added:** the plan built only the decision's API (U7); with no notice and no screen, a reported application waited unseen. Found while writing the UAT script of U14 (D-210, proposed).
- **Files:**
  - `apps/api/src/services/status-reports.ts` (`reportForRecord`), `apps/api/src/applications/{service.ts,view.ts}`: the record's `distributionReport` and `reportDecisions`;
  - `apps/api/src/services/distribution-rows.ts`, `apps/api/src/notifications/{project-events.ts,catalogue.ts}`, `packages/shared/src/notifications/{templates.ts,links.ts}`: the notice `distribution_report` to the RPMs of the volunteer's area;
  - `apps/web/src/admin/applications/{DistributionReport.tsx,ApplicationReviewPage.tsx,applications-api.ts}`, `apps/web/src/api/schemas/office-applications.ts`, the texts `applications.office.report`;
  - `docs/api/openapi.yaml`, `docs/architecture/NOTIFICATIONS.md`, `docs/ui/SCREENS.md`, `docs/DECISION_LOG.md` (D-210).
- **Tests:**
  - integration: `distribution-rows.test.ts` (the record carries the report and the decisions per caller, none for the volunteer and none for the writer; the RPMs of the area are told, another region's are not);
  - unit (web): `applications.test.tsx` (the card, the confirm with its reason, the waiting text, the set-back of a confirmed report);
  - contract: `distribution.contract.test.ts` (the record with a pending report, the confirm);
  - e2e: `distribution.spec.ts` (the volunteer reports the second person dead on today's page; the RPM confirms it on the application).
- **Depends on:** U7, U12
- **Size:** M
- **Risk area:** permissions (the decisions offered follow `beneficiary.status.confirm` at application scope)
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 10, grouped 17 with one by one's points added because N is over 4, all at once 0)
- **Signals:** N 14, L 3,200, R 8, Fd 4 (U2, U3, U6, U7), C 7 (U2 → U3 → U6 → U7 → U10 → U12 → U14), P 1 (U11)
- **C1** after U2: foundation for U3 and U11
- **C2** after U3: the migration, and foundation for U4, U5, U6 and U7
- **C3** after U4: personal data
- **C4** after U6: permissions and API, and foundation for U7, U9, U12 and U13 (also covers U5)
- **C5** after U7: money and workflow, and foundation for U8 to U10
- **C6** after U8: file storage
- **C7** after U9: money and audit
- **C8** after U10: offline sync
- **C9** after U11: a new pattern
- **C10** after U13: size limit (U12 and U13 touch more than 25 files)
- **C11** after U15: end (U15 was added at U14, so the end checkpoint covers both)

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm docs:check`
- each new integration file, for example `pnpm --filter @css/api exec vitest run --config vitest.db.config.mts test/integration/dispatches.test.ts`
- `pnpm --filter @css/api contract:coverage`, `pnpm --filter @css/api authz:matrix`
- `pnpm rules:status --phase 3 --report-only`
- `pnpm e2e` (with `docker compose up -d`); the new spec also with `--repeat-each 3 --workers 1`
- `pnpm --filter @css/web build`, then `pnpm --filter @css/web bundle:report`: the volunteer screens are lazy chunks, and the first route stays within 400 KB

## Risks and rollback
- **Migration:** `down.sql` drops the two new tables and the two new columns, and no existing row changes. A rollback before field use loses only test dispatches.
- **Template version 7:** a project keeps the snapshot it started with, so a project already active on version 6 with approved applications would keep the old stages. None exists outside the demo, which the seed rewrites.
- **Money:** the ledger is append-only, so a wrong row cannot be edited. Each activity writes its row once by its client id, and the tests prove that a replay writes nothing.
- **Offline:** a phone running an older app version never sends the new record kind, and the server refuses an unknown kind for that record only.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed
- Plan, requirement, BR and decision IDs stay in the plan and the documents; code comments and test names state the meaning in words

## Progress
- **Branch:** `feat/distribution-workflow`
- **Updated:** 2026-12-03
- **Next:** C11, the end checkpoint over U14 and U15 (`9724769f~1..HEAD`): a full ae-test with every E2E spec (the offline and shell specs not run since C10), then ae-review with the whole-branch scripted checks
- **Uncommitted:** none
- **Reviewed through:** C10 at d8247c7c
- **Notes:** U14 found that a reported death had no screen for the office, so U15 was added (D-210, proposed, waiting for the owner); the UAT script's scenes were checked against the code (the shortage alert comes from the template's effect `alert.raise:stock_shortage`, a shortfall at receipt counts lost on the way without an alert, only handover and damaged rows need a package in hand). the owner decided the dispatch, package, courier, rounds, remaining, close, death and on-behalf questions on 2026-12-02, and the cost timing and the confirmed death report on 2026-12-03 (Key decisions). Requirements to rules: R1, R2 BR-107, BR-336; R3 BR-337; R4 BR-338; R5, R13 BR-339, BR-116; R6, R7 BR-126, BR-196; R8 BR-341; R9 BR-108, BR-340; R10 BR-066, BR-109, BR-240; R11 BR-111; R12 BR-112; R14 BR-114; R15 BR-115; R16 BR-021; R17 BR-113, BR-140; R18 to R20 BR-110; R21 BR-019; R22 BR-342; R23 BR-127 and the permission rules; alerts BR-343. BR-338, BR-339 and BR-343 are registered as deferred until their tests land, since their modules count in the Phase 1 check. U2: the sync kind `distribution_row` moves to U10, beside the batch service that reads it, because making `formVersionId` optional changes the record type the application paths of `sync.service.ts` read; the package list is copied with a template like the other settings of a component (BD-10); `package.ts` reads the list, beside the four planned files. C1 review: a receipt over the sent number and the date order have their own messages (no placeholder), and a package item has no on/off switch. U3: `prisma/sql/roles.sql` needed no change, since its grant on all tables leaves out delete and `roles.test.ts` proves it; a dispatch has no `client_uuid`, as it is an online action replayed through `Idempotency-Key`; the death report's move (implementation to closed, permission `beneficiary.status.confirm`) waits for U7, where the permission is added, and template version 7 stays unreleased until then; `qurbani.yaml` goes to version 7 too, because it extends distribution and its merged content changed; the engine spec exempts moves out of `implementation` from the decision check, since a shortage is not a review decision; a group photo activity is unique per volunteer and day through a partial index on `activities`. C2 review: `remaining` left the stock movement kinds, since the account reads it from `stock_remainders` and a movement of that kind would be dropped without a word; the view joins both sides in full, so a remaining figure with no movement still shows as unbalanced; the shortage exemption in the engine spec covers only the move to the waitlist. The decision numbers in the template notes stay, as every template carries them. U4: the edit-request tests live in `apps/api/test/integration/edit-requests.test.ts` (the plan named `change-requests.test.ts`, which does not exist); the courier address is an edit field only, not a registration correction, since the registration form does not ask it, so `applyField` takes every edit field but the contacts (`ValueEditField`); the Media Team and other volunteers have no view of a volunteer's profile at all (403), so the address needs no mask class; BR-338 stays deferred until U6 tests the dispatch default. C3 review: no bug found; the web response schemas reuse the shared courier shape and read a profile kept on the device before the field existed as none. U5: the lock compares the list read through `packageItems` before and after, so saving the same list after a dispatch passes; the check counts the project's dispatches inside the setup transaction, so U6's dispatch must lock the project's `dispatch_receive` component row (or the project) before it inserts, or a list change and the first dispatch could cross; BR-339 stays deferred until U7 tests the partial ticks. U6: the routes carry the openapi tag `activities` (no new tag) and the operation ids `activities.dispatch.*`; a dispatch also needs the project active (409 workflow.guard.project_active) and its `dispatch_receive` component on (409 stock.not_dispatching); a volunteer not working on the project answers 422 volunteer.not_on_project before the area check (403); the official's areas come from `ProjectVolunteersService.reachable`, which the stock account of U9 reads too; the item name `PACKAGE_ITEM` sits in `@css/shared/distribution` stock.ts, beside the view it matches; a role default of stock.receive at SELF reaches no project, so the volunteer's routes check the own working assignment instead of `holdsOnProject`; the receipt's route body is `receiptShape` and the check against the number sent runs in the service; `package_received` (to the RPMs of the volunteer's area and the sender, as NOTIFICATIONS.md lists it) is published with `package_sent`, and each entry is about its dispatch so two rounds never fold into one; the link of `package_sent` opens `/my-projects/<id>/receive`, which U10 builds; `quantity` joined the in-app parameters. The SMTP test of `notifications.test.ts` needs Mailpit, which was not running on this machine (environment). C4 review (T2, three reviewers): a dispatch now needs the volunteer's working assignment (rules accepted), since the receipt and the own list read only that; a receipt is taken while the project is active or closing, whatever the dispatch component says, so packages already sent can always be confirmed; the day of arrival lies between the dispatch day and today in Dhaka (`dhakaDate`); the receipt's row lock joins the caller's volunteer; the shortfall reads `transitLoss`. Left for later: a large shortfall has no review step of its own here, and the damaged-goods alert of U7 is where the office hears of it; the owner then decided (D-207, 2026-12-03) that a blocklisted volunteer receives no dispatch (409 workflow.guard.volunteer_not_blocked); a receipt of packages sent before the block stays open. U7: the services sit in `apps/api/src/services/` beside `dispatches.ts` (`distribution-rows.ts`, `status-reports.ts`, `alerts.ts`); the cost timing the owner decided on 2026-12-03 moves the ledger row to U8, so U7 asserts that no row writes to the ledger and `ledger.post` stays declared; the engine gained `move` (a service's own step through a transition: shortage to the waitlist, a confirmed report to closed), `checkStage` (the guards of a stage transition, so `receipt.confirmed` is checked as the template names it) and `onBehalfOfUserId` on its hooks; the effects `outcome.set`, `alert.raise`, `activity.create`, `stock.recompute` and `profile.status` are built (the last three record nothing in the engine, since the row's or the decision's service writes them); a row is idempotent on the activity's `client_uuid` (the same caller and application replays with `Idempotent-Replay`, anyone else gets 409 distribution.row_taken); a partial package takes only rows that hand over the rest; a set-back report keeps the state `reverted` (migration `20261203120000_distribution_report_revert`) and gives the profile the status it had before the confirmation, read from the confirmation's audit, while the application stays closed (owner question batched: should it reopen?); the photo guards stay declared for U8 and `stock.balanced` for U9; the demo IFT project's snapshot is now the merged distribution definition, so its applications can be approved; approved IFT applications with a dispatch for the screens move to U14 (demo data), where the screens and their E2E need them, so the other E2E specs keep their data. The SMTP test of `notifications.test.ts` failed again only because Mailpit was not running (environment). C5 (U7, T2 review): the reach check now runs before the replay check, so a caller the application is hidden from learns nothing of a phone id; the application lock is one helper `lockApplication` in `help-history.ts`; a turned-down report gives back the outcome of the row before it; a set-back report is refused with 409 distribution.status_changed when the profile status changed again after the confirmation; the row items are parsed with the shared schema. The owner answered the C5 questions on 2026-12-03 (D-208): a first handover or a damaged row needs a package still in the volunteer's hands (received less distributed less damaged in hand, under an advisory lock per project and volunteer; 409 distribution.no_package_in_hand), the official who wrote a report decides neither way on it (403 distribution.report_own), and a set-back report leaves the application closed. U9 must count any returned remaining stock in the same in-hand sum. U8: the photo services sit in `apps/api/src/services/` beside the row service; a row stores `photo_count` (its own photos, the group photo counted apart) so `photos.not_pending_sync` can tell a photo still on the phone; the engine's `fire` runs an automatic move whose guards decide quietly (no move, no error) and is set off by the finalize of a `distribution_proof` photo on an activity and by a distributed row; the gathered rule makes the volunteer's day activity with the day's first handover row (`groupActivityFor`, the row of an official joins the volunteer's day) and the row answers its `groupActivityId`; an activity's file owners now include the doer and the application's volunteer, and a group activity is placed in its volunteer's region; a damaged row's photo marks its alert `photosIn: true`; the ledger's spent row is unique per application, ready for the close's post in U9. The tests were written beside the code rather than before it. C6 (T2, logic, security, standards): a day's group activity is now placed in its volunteer's region and in the places of the day's applications (a region-less volunteer left it open to every area grant on the project), and an application's volunteer owns only its distribution activities; the completion takes the shared `lockApplications`; tests added for a partial first part, a project without a cost and `HANDOVER_OUTCOMES`. Left open: repeated `damaged` rows on one application each take a package from the volunteer's hand (an alert per row; whether to allow one damaged row per application is the owner's question, asked with U9's batch); the two photo guards now carry distribution's meaning wherever a template names them (construction, advance-voucher and open-application-visit are not built yet, so their moves stay refused; give them their own guard names when those templates are built); a photo counts once stored, before its virus scan ends, so completion is final once the photo is on the server; an error inside the completion fails the finalize by design, since the move and its cost post belong to the same transaction, and the shipped template names only built guards; the guards read the photo state twice per move (a small cost, kept for clarity). U9: the stock service sits in `apps/api/src/services/stock-account.ts` beside the row service, which now takes its `lockStock` and `packagesInHand`; a remaining figure the office verified settles those packages, so they no longer count as in hand for a row; the account's version travels as the ETag of the own account, and the first figure needs no If-Match; the verify body is an empty object; the office's total is the sum of the volunteers it reaches, while the close guard reads the whole project from `stock_balances`; the close guard map moved into the lifecycle service, where a guard may refuse with its own error (`stock.unbalanced` with the difference); a distribution project's close posts the cost of every package given without a completed application before the applications close, and the PM who closes is not told of the alerts of their own close (the Monitoring Team is). A damaged movement's alert was already tested with U7 (`distribution-rows.test.ts`), and the shortage count is the applications sent back, read from the rows. C7 (T2, logic, security, standards): the close counts only the remaining figures the office verified (an unverified figure is named apart as `unverifiedRemaining` in the audit of an accepted difference); writing or verifying a figure takes the project row FOR SHARE, so it never crosses the close; the remaining figure's `version` (also the ETag) joins the figure's change and the count of the volunteer's movements, so a verification refuses (412) an account that moved after it was read, and the office reads the version from its own list; the close request's schema has a unit test. Left open: the close posts the cost one application at a time (fine at a project's size; a set-based post if it ever shows in the close time); a shortage after a transfer counts against the volunteer who holds the application now. U10: the sync kind `distribution_row` names its application as `target` and no `formVersionId` (the record schema now asks a form version of the application kinds only), its payload is the row body without the id, and the record's client id is the row's own, so the batch runs the row service of the online route with `distribution.update` at application scope; `distribution.row_taken` answers `sync.not_permitted` in a batch; the row service is now built before the sync service in `container.ts`; the snapshot's `distribution` set reads the dispatches through `dispatchesOf` of `dispatches.ts` (no service dependency) and is sealed whole in the meta row `distribution` on the phone; the web schema defaults it to an empty list while an older server rolls out; a photo row keeps `kind` and `entityType` (absent on older rows, which are form photos); the overview links a row to `/my-projects/<id>/distribution` (U12 builds it); the store's save path is `queueRow` in `apps/web/src/offline/distribution-store.ts`, which drops the row when its photos do not fit the queue. The tests were written beside the code; the whole web suite run at once timed out in three unrelated admin and engine tests, which pass alone (load). C8 (T2, logic, security, standards; offline and shell E2E on the mobile project 12 passed, 1 skipped): the phone's distribution set needs `distribution.update` and reads the waiting applications inside its application scope (a volunteer whose row permission was taken away keeps no names on the phone); the project's chosen photo source has its own test; a distribution row stays off the application screens' sync badge (its server id is the activity); a queued row's outcome is parsed; a row a flush already sent stays when its photos cannot join the queue. Left open: the waiting list has no cap and is rebuilt on every page of a paged pull (a volunteer's approved list is small; send it on the first page only if it ever shows). U11: `CameraCapture` is an app addition to the asf template (contract, `components/camera-capture.tsx`, `local.json`, `ui.local.camera.test.tsx`), an outer dialog around a stage mounted only while it shows, so each opening starts afresh; the shutter hands a JPEG (longest side 2,560 px, quality 0.9) with the press time and the last position of a `watchPosition` kept while open, and the camera stays open for the next photo (the page closes it); the gallery shows only under `camera_or_gallery` and with an `onGallery`; the new words are `ui.asf` keys in both languages; the gallery's camera opens with the other overlays in the axe sweep, and a mobile-only spec takes a photo with Chromium's fake camera and a fixed position in Dhaka, both set on the mobile project of `playwright.config.ts`. C9 (T2, logic, security, standards): the contract and the labels keep the kit's own formatting with only the camera's additions (prettier runs from the repository root only, where `.prettierignore` leaves `src/ui/` alone); a busy or aborted camera says it could not start and offers a retry (only a missing camera offers none); the shutter refuses while the video shows no picture and says the photo was not taken; a position older than two minutes at the shutter is left out; the starting spinner is hidden from screen readers beside its spoken text (the desktop axe sweep caught it); tests prove the exact shutter time, the failures and the starting state. Left open: the capture time and the position come from the device, so they are hints only; the server keeps flagging a photo without a position and a capture time far from the upload, as before. U12: the screens sit in `apps/web/src/features/distribution/` (`ReceivePage.tsx`, `TodayPage.tsx`, `RowDetails.tsx`, `RemainingCard.tsx`, `row-photo.ts`, `use-today.ts`, `distribution-api.ts`); the sync result of a row now names `groupActivityId` (shared `rowResultSchema`, OpenAPI `RowResult`, the outbox keeps it), so a group photo saved offline with the day's first handover row uploads to the day's group activity once the row is sent (a photo row's `onGroup`); the group photo of a day is marked on the phone per project and day, so the page asks it once a day; today's page reads only the phone's data set and its own outbox, and a row saved today leaves the waiting list until the next pull; the receive page falls back to the phone's dispatches without network and offers no confirmation there; the remaining card writes with the account's ETag and reads again on a 412; `today_distribution` on the home is live, listing each distribution set on the phone with its waiting count, and nothing when the phone holds none; the project page links both pages once the phone holds the set; `RecordRow` needed no change (the overview already names a distribution row). Moved to U14, which builds the demo IFT project with approved applications and a dispatch: the E2E spec `distribution.spec.ts` and the web contract test cases of the new calls (dispatches, receive, stock, remaining), since both need that data. The component tests were written beside the code. U13: the tab sits in `apps/web/src/admin/projects/distribution/` (`DistributionPage.tsx`, `StockTable.tsx` with the project's total, `DispatchList.tsx`, `DispatchDialog.tsx`, `VerifyDialog.tsx`, `RecordForVolunteer.tsx`, `distribution-api.ts`); `canWorkStock` in `roles.ts` names the RPM and the Project Executive (and the Admin) for the dispatch, the verification and a row for a volunteer, while the server decides each by area; a dispatch goes out only while the project is active, a figure is verified while active or closing; the dispatch dialog lists only the volunteers who accepted the project's rules and fills the courier office from the volunteer's profile; a row recorded for a volunteer carries no photo (`photoCount` 0), so its application completes once the photos of its rule are uploaded (left open: the office has no photo upload of its own here); the close's `ReasonDialog` asks the difference reason once the server refuses with `stock.unbalanced`, and keeps asking it while the close is sent again; the frame's distribution tab is no longer a coming-soon page (the frame test now opens the reports tab for that). Moved to U14, like U12's: the E2E steps of this unit, since they need the demo IFT project with approved applications and a dispatch. The component tests were written beside the code. C10 (T2, logic, security, standards; web 600 and API 34 tests before the fixes, web 589 of the touched folders after): the dispatch dialog's courier fields follow the chosen volunteer (empty while their profile loads or cannot be read, never a volunteer chosen before), and the send waits for the profile; a row of an earlier day not yet sent keeps its application off today's waiting list and shows among the kept rows; dropping a row that carried the day's group photo clears the day's mark, so the page asks the photo again (`groupPhotoKey` moved to `outbox.ts`); the record dialog reads every page of the volunteer's waiting applications; the outcome casts of the today page became a type guard; tests added for the later and shortage rows and `canWorkStock`. Dismissed: the script's duplicate-code leads, which are the shared composition of `Dialog`, `DialogActions` and `DataTable` across the new dialogs, not repeated logic; the `te.has(issue.message as never)` lookups stay as the repository's existing pattern. Not re-run at C10: the offline and shell E2E specs (the outbox change is covered by its component and store tests); U14's full E2E run covers them.
