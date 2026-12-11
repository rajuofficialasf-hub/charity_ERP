---
title: The owner's four pilot decisions from the Phase 3 UAT
type: feat
status: in-progress
source: plan
date: 2026-12-11
doc_review: 2026-12-11
---

# The owner's four pilot decisions from the Phase 3 UAT

## Goal
Before the pilot:
- a volunteer still finds a closed project and reads their own work on it;
- an approver is warned before approving past the target or the budget;
- the office can record damaged goods for a volunteer;
- today's distribution list keeps every application that still waits for its package.

## Problem
The Phase 3 UAT (`docs/testing/uat/UAT_RESULTS_2026-12_BN.md`) left three proposals for the owner and one bug:
- **Proposal 17:** a closed project disappears from the volunteer's "আমার প্রকল্প". The "খরচের টাকা পরিশোধ হয়েছে" notice's link then opens nothing.
- **Proposal 28:** 116 applications were approved against a target of 100 and a budget of ৳ 1,50,000 with no warning. Nothing marks the overrun, neither on the account tab nor at the close.
- **Proposal 31:** the office's "<নাম>-এর হয়ে বিতরণ লিখুন" lacks the outcome "নষ্ট বা হারানো".
- **Part 1, bug 5:** a row saved today hides its application from the waiting list all day, even when the server still has it waiting for a package. So damaged goods cannot be replaced the same day.

The owner decided all four in chat on 2026-12-11.

## Requirements
**Proposal 17, closed projects**
- **R1** A closed project stays in the volunteer's "আমার প্রকল্প" with a "বন্ধ" mark, if the volunteer had accepted its rules and their assignment or team place was never ended.
- **R2** On a closed project the volunteer reads, and cannot change:
  - their own expense claims and payments;
  - their dispatches and stock account;
  - their applications, with each application's distribution outcome.
- **R3** On a closed project the volunteer gets no new application, no team change, no receipt, no remaining figure and no distribution row. The server already refuses each of these writes.
- **R4** A notice link to a closed project (`/my-projects/<id>/expenses`, `/my-projects/<id>/receive`, `/my-projects/<id>`) opens its read-only page.
- **R5** A closed project carries nothing into the phone's offline data set and counts nothing on the home's attention list.

**Proposal 28, the budget**
- **R6** Before an approval that takes the approved applications past the project's target, or the approved cost past its allocated budget, the approver sees a warning. A reason can be written but is optional, and the approval is never refused for it. This holds for a single approval and for a bulk approval.
- **R7** The account tab's budget card, and the session summary's budget card, mark a budget exceeded with the amount over.
- **R8** The close dialog warns when the budget is exceeded, and the close's audit entry records the amount over.

**Proposal 31, the office's "নষ্ট বা হারানো"**
- **R9** The office's "<নাম>-এর হয়ে বিতরণ লিখুন" offers "নষ্ট বা হারানো" under the volunteer's rules:
  - a reason, and at least one photo of the damage, chosen on the computer;
  - once per application;
  - recorded under the office's name, for the volunteer, and audited.
- **R9a** A damaged row whose photo never arrived keeps its "নষ্ট মাল" alert open with "ছবি আসেনি" and a "ছবি যোগ করুন" button. The official who wrote the row, or an official of the area, adds the photo there (owner, 2026-12-11).

**Bug 5, today's list**
- **R10** On the volunteer's "আজকের বিতরণ", an application whose row saved today leaves it still waiting stays in the waiting list, with today's outcome shown beside it. Those outcomes are later, absent, shortage, damaged, and partial (the rest still waits).
- **R11** A row that hands the whole package over, or reports a death or relocation, still moves its application to the saved list. "নষ্ট বা হারানো" is not offered again once today's row or the server says the application already had one.

## Scope
- In:
  - the four decisions;
  - their decision entry and business rules;
  - the tests, the screens' documents and the UAT script steps they change.
- Out (not now):
  - a required reason for an over-target approval (the owner chose optional);
  - refusing an approval past the budget;
  - the nightly budget alert's reach into closed projects;
  - a server list of a volunteer's own distribution rows (R2 reads each application's outcome on "আমার আবেদন");
  - offline reading of a closed project.

## Key decisions
- **Decision log:** the four owner answers of 2026-12-11 go into one entry, D-225, with four parts. Governs every requirement.
- **Closed means read-only:** BD-20 says a closed project is read-only except follow-ups. So the volunteer keeps reading it, and every write stays refused. Governs R1–R5.
- **Warn, never block:** an approval past the target or budget only warns, and the reason is optional (owner, 2026-12-11). Governs R6.
- **The office's photo source:** a photo the office chooses on the computer for damaged goods is taken from the gallery. Under a camera-only project it is accepted and carries the existing "gallery under camera only" flag; only an application form's pending photo is refused for that flag (`applications/pending-photos.ts:143`), a distribution row's photo never is. Owner answer "হ্যাঁ, একই নিয়মে": photo, once. Governs R9.
- **A missing damage photo:** the "নষ্ট মাল" alert is the control, and the photo is added from it (owner, 2026-12-11). Governs R9a.

## Technical decisions
- **The volunteer's project list** (`apps/api/src/services/my-projects.ts:23`):
  - `SHOWN` becomes `active`, `closing`, `closed`. `my-projects.ts` exports `RUNNING` (`active`, `closing`) and `SHOWN`, so `attention.ts` and `snapshot.ts` import them.
  - A closed project is listed only with an accepted consent and an assignment or team place with no end (`endedAt: null`, `removedAt: null`, as `links()` already asks). A pending consent on a closed project stays hidden, since there is nothing left to accept.
  - `attention.ts` `consentPending` and `sync/snapshot.ts` keep only `RUNNING` projects.
  - The status enum gains `closed` in `docs/api/openapi.yaml` (`GET /me/projects` and `GET /me/projects/{projectId}`) and in the web schema `apps/web/src/api/schemas/projects.ts:17`, in the same change.
  - The reads behind R2 are not gated on the project's state today: `expense-claims.ts` `own`/`ownList`, `dispatches.ts` `own`, `stock-account.ts` `own`. They only need the page to open. The writes are already refused off `active` (`expense-claims.ts:228`, `dispatches.ts:135`, `distribution-rows.ts:202`, `stock-account.ts:384`).
- **The approval room:** one read, `GET /projects/{projectId}/approval-room` (operationId `projects.approval_room.read`).
  - Same access as `GET /projects/{projectId}/quotas`: permission `project.view`, scope project, officials only (`routes/project-setup.ts:148`).
  - It takes `count` (1 to 100000, default 1; ~~1 to 500~~ raised at C3, so a bulk approval of a whole list is judged on its real number), the approvals about to be made. It answers the target, the approved count (approved as the quotas count it, `project-quotas.ts:150`), the room under the target, and the warnings for that count: `over_target`, `over_budget`. It never answers a budget figure or a budget room, so an approver without `budget.view` cannot work out the remaining budget.
  - `over_budget` holds when the approved bucket plus `count` × the cost per beneficiary passes the allocated bucket.
  - The math lives in one pure function in `@css/shared/projects` (the domain logic in one place, constitution §13). The review page and the bulk dialog both read it.
  - A new route rather than a field on `GET /projects/{projectId}/quotas`: that read answers an array, so a new field would change its shape.
- **No workflow change:** the warning is not a guard and not a comment reason (`decision-rules.ts` `COMMENT_REASONS` stays). Running projects' workflow snapshots therefore need nothing. The optional reason travels in the existing `comment` of the move and of the bulk request (`applications/bulk.ts:35`).
- **The amount over budget:** `budgetExceededBy(account)` in `packages/shared/src/projects/account.ts` returns the larger of approved and spent, minus allocated, or zero. `ProjectAccountService.account` returns it as `exceededBy`, an additive field (API standards: additive change, OpenAPI updated).
- **The office's damaged row:** record the row with `photoCount` = the photos chosen, then upload each photo to the row's activity.
  - The upload uses the chunked client `apps/web/src/lib/uploads.ts`, kind `distribution_proof`, record type `activity`.
  - A distribution row already belongs to its volunteer for files (`files/records.ts:69`), and the damaged alert turns `photosIn` once the photo arrives (`distribution-photos.ts:217`).
  - The server already accepts a damaged office row with a photo count of at least 1 (`packages/shared/src/distribution/requests.ts:135`, `distribution-rows.ts:200`).
  - The office writes the row through the route every office row uses: `POST /applications/{applicationId}/distribution`, permission `distribution.update`, scope application. No new permission; the damaged outcome is open to whoever may write an office row today, inside the application's reach. The row and its audit name the official, and the volunteer reads it as written by the office.
- **Today's list:**
  - A shared rule `keepsWaiting(outcome)` in `packages/shared/src/distribution/outcomes.ts`: true for later, absent, shortage, damaged and partial.
  - `TodayPage.tsx:174` hides only the applications whose row today does not keep them waiting.
  - "নষ্ট বা হারানো" is left out of a row's choices when today's saved row or the server's outcome is damaged (`TodayPage.tsx:463`).
  - `HANDOVER_OUTCOMES` stays as it is (`distributed`, `partial`) for its other callers. `partial` both hands a part over and keeps the application waiting for the rest; `TodayPage` reads `keepsWaiting` alone for the list.
- **Stack profile:** unchanged (CLAUDE.md "Stack profile"). No new dependency, no migration.

## Implementation units

### U1. Decision entry and business rules
- **Goal:** record the owner's four answers before any code.
- **Requirements:** R1–R11
- **Files:** `docs/DECISION_LOG.md`, `docs/BUSINESS_RULES.md`
- **Approach:**
  - D-225, in the shape of the recent entries (D-222 to D-224), with parts (1) to (4) and the optional reason.
  - BR updates:
    - BR-056 (the closed-project rule BD-20 cites) gains the volunteer's read-only view, and BD-20's row cites it;
    - a new BR for the approval warning;
    - BR-115 gains the office row;
    - BR-111, BR-112 and BR-115 gain the list rule.
  - Check `pnpm docs:check`.
- **Tests:**
  - unit: none (documents);
  - `pnpm docs:check` passes.
- **Done when:** D-225 and the BR rows are in, and `pnpm docs:check` passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. Closed projects in the volunteer's project list (API)
- **Goal:** the list and the project read answer a closed project; the offline data set and the attention count keep to running ones.
- **Requirements:** R1, R4, R5
- **Files:** `apps/api/src/services/my-projects.ts`, `apps/api/src/services/attention.ts`, `apps/api/src/sync/snapshot.ts`, `apps/api/src/routes/my-projects.ts` (the status enum of the response), `apps/api/test/integration/my-projects.test.ts`, `apps/api/test/integration/sync-snapshot.test.ts`, `docs/api/openapi.yaml` (the status enum of `GET /me/projects` and `GET /me/projects/{projectId}`)
- **Approach:**
  - Widen `links()` to `SHOWN` with the closed-consent rule: `{ OR: [{ status: { in: RUNNING } }, { status: 'closed' }] }`, and drop a closed row whose consent is not accepted.
  - Filter `snapshot.ts:167` and `attention.ts:285` by `RUNNING`.
- **Tests:**
  - integration:
    - a volunteer whose project closed lists it with `status: 'closed'`, and `GET /me/projects/{id}` answers it;
    - a closed project whose consent was pending is not listed (404 on the read);
    - a cancelled project stays hidden;
    - an ended assignment on a closed project stays hidden;
    - the snapshot holds no closed project and no form of one;
    - `GET /me/attention` counts no pending consent of a closed project;
    - another volunteer gets 404 on the closed project, and reads none of the first volunteer's claims, dispatches or stock on it (`GET /me/expense-claims?projectId=` answers an empty list; own dispatches and own stock answer 404);
    - a volunteer whose assignment ended on the closed project gets 404 on it and on its own dispatches and stock;
    - the closed project's own claims (`GET /me/expense-claims?projectId=`), own dispatches and own stock still answer 200;
    - creating a claim and confirming a receipt are still refused with `workflow.guard.project_active`.
  - existing: covered by `apps/api/test/integration/my-projects.test.ts` (the list's states); update its "closed is hidden" case rather than adding a second one.
- **Done when:** the integration tests pass and the contract recorder raises no violation.
- **Depends on:** U1
- **Size:** S
- **Risk area:** auth
- **Status:** done

### U3. Closed projects on the volunteer's screens
- **Goal:** the volunteer opens a closed project read-only.
- **Requirements:** R1–R4
- **Files:**
  - `apps/web/src/api/schemas/projects.ts` (the status enum gains `closed`);
  - `apps/web/src/features/projects/MyProjectsPage.tsx`, `apps/web/src/features/projects/MyProjectPage.tsx`, `apps/web/src/features/projects/projects.test.tsx`;
  - `apps/web/src/features/distribution/ReceivePage.tsx`, `apps/web/src/features/distribution/RemainingCard.tsx`, `apps/web/src/features/distribution/distribution.test.tsx`;
  - `packages/shared/src/i18n/messages/{bn,en}/projects.json`, `packages/shared/src/i18n/messages/{bn,en}/distribution.json`;
  - `apps/web/e2e/distribution.spec.ts`.
- **Approach:**
  - The list's chip reads "বন্ধ" (tone neutral) for a closed project.
  - The project page shows an info alert: "প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।"
  - It hides "নতুন আবেদন" (already active-only), "টিম" and "আজকের বিতরণ".
  - It keeps "আমার আবেদন", "প্যাকেট রিসিভ" and "খরচ".
  - `ReceivePage` hides the receive buttons, and `RemainingCard` its report, unless the project is active; the page reads the project's status through `myProjectKey`.
  - Claims are already read-only off active (`ClaimsPage.tsx:81`, `ClaimDetail.tsx:71`).
  - The other readers of the list offer no work on a closed project (found at checkpoint C1): the home's team widget (`features/home/HomeWidgets.tsx:141`) leaves it out, and the new-application choices of `MyApplicationsPage` and `ApplicationFormPage` take only running projects.
  - "প্যাকেট রিসিভ" on a closed project does not wait for the phone's data set (a closed project is no longer in it): it shows when the volunteer's own dispatches list is not empty.
  - Write the texts with `ae-bangla-copy`.
- **Tests:**
  - component:
    - a closed project in the list shows "বন্ধ";
    - its page shows the alert, "আমার আবেদন", "প্যাকেট রিসিভ" and "খরচ", and no "নতুন আবেদন", "টিম" or "আজকের বিতরণ";
    - the receive page of a closed project lists the dispatches with no "রিসিভ নিশ্চিত করুন" and no remaining form.
  - e2e: in `distribution.spec.ts`, after the PM closes the project (the spec's last part), the volunteer (mobile project) opens `/my-projects`.
    - The project's card shows "বন্ধ".
    - On its page they see "প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।".
    - ~~They open "খরচ" and see their claim's state chip.~~ (dropped: the spec's project carries no claim; the claims page was already read only off active and the component test covers the link)
    - They open "প্যাকেট রিসিভ" and see no "রিসিভ নিশ্চিত করুন".
  - existing: covered by `apps/web/src/features/projects/projects.test.tsx` (the 404 text of a closed project); change that case to the closed view.
- **Done when:** the component tests and the spec pass (`--repeat-each 3 --workers 1`).
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done

### U4. The approval room (shared rule and API read)
- **Goal:** one read tells an approver how many more approvals fit the target and the budget.
- **Requirements:** R6
- **Files:**
  - `packages/shared/src/projects/approval-room.ts` and its `.test.ts`, `packages/shared/src/projects/index.ts`;
  - `apps/api/src/services/project-quotas.ts` (or a new `approval-room.ts` beside it), `apps/api/src/routes/project-setup.ts`, `apps/api/src/container.ts` if a new service;
  - `apps/api/test/integration/project-quotas.test.ts` (or a new `approval-room.test.ts`);
  - `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md` (`pnpm --filter @css/api authz:matrix`), `apps/web/src/api/schemas/` (the response schema).
- **Approach:**
  - Copy the quotas read (`routes/project-setup.ts:148`, `project-quotas.ts:140-185`) for the access and the approved count.
  - Read the allocated and approved buckets as `project-account.ts:80` does, with `accountOf`.
  - `approvalRoom({ target, approved, allocatedPaisa, approvedPaisa, costPaisa }, count)` returns `{ target, approved, targetRoom, warnings }`. `targetRoom` is null without a target; `warnings` lists `over_target` and `over_budget` for the count, and `over_budget` never shows without an allocation and a cost.
- **Tests:**
  - unit: `approvalRoom` covers:
    - no target or cost (null room, no warning);
    - room 0 and a count of 1 (`over_target`);
    - a count of 3 with room 2 (warns);
    - a budget that runs out before the target (`over_budget` alone);
    - an allocated budget already passed (room 0, never negative).
  - integration:
    - the PM reads target 3 with 2 approved (room 1, no warning for `count=1`, `over_target` for `count=2`);
    - an RPM of the project's region reads it, and the response carries no money figure;
    - `count=0` and `count=501` answer 422;
    - an RPM of another region gets 404;
    - a volunteer gets 403;
    - a project without a cost per beneficiary never warns `over_budget` (there is no budget room in the answer).
- **Done when:** the tests pass, `authz:matrix` is current and the contract recorder raises no violation.
- **Depends on:** U1
- **Size:** M
- **Risk area:** auth
- **Status:** done

### U5. The warning before an approval (single and bulk)
- **Goal:** the approver is warned before approving past the target or budget, and may write a reason.
- **Requirements:** R6
- **Files:**
  - `apps/web/src/admin/applications/ApplicationReviewPage.tsx`, `apps/web/src/admin/applications/DecisionDialog.tsx`, `apps/web/src/admin/applications/ApplicationsPage.tsx`, `apps/web/src/admin/applications/applications-api.ts`, `apps/web/src/admin/applications/applications.test.tsx`;
  - `apps/web/test/msw/` (the handler);
  - `packages/shared/src/i18n/messages/{bn,en}/applications.json`;
  - `apps/web/e2e/application-rules.spec.ts`.
- **Approach:**
  - When "অনুমোদন করুন" is available, the review page reads the room with `count=1`. If its warnings are not empty, the press opens `DecisionDialog` with a warning alert and the optional comment, even with no comment reason. Today it opens only for `decisionHints` (`ApplicationReviewPage.tsx:207-213`).
  - The bulk approve confirmation (`ApplicationsPage.tsx`) reads the room with the ticked count and shows the warnings above its existing comment field; "{over}টি" is the count minus `targetRoom`.
  - Warning texts:
    - "অনুমোদিত আবেদন লক্ষ্যের {target} জন ছাড়িয়ে যাবে।"
    - "অনুমোদনের খরচ প্রকল্পের বাজেট ছাড়িয়ে যাবে।"
    - bulk: "বাছাই করা {count}টির মধ্যে {over}টি লক্ষ্যের বাইরে যাবে।"
  - Write the texts with `ae-bangla-copy`.
- **Tests:**
  - component:
    - with room 0 the approve press opens the dialog with the target warning, and "অনুমোদন করুন" without a comment sends the move;
    - with room left it approves at once as today;
    - the bulk dialog with 3 ticked and room 1 shows "বাছাই করা 3টির মধ্যে 2টি লক্ষ্যের বাইরে যাবে।" and sends without a comment.
  - e2e: in `application-rules.spec.ts`, after the waitlist part:
    - the PM sets the project's target to the approved count through the API, keeping cost × target equal to the fund sources (the setup refuses a budget that differs from them);
    - the RPM opens a reviewed application at `/admin/applications/<id>` and presses "অনুমোদন করুন";
    - the dialog shows "অনুমোদিত আবেদন লক্ষ্যের … জন ছাড়িয়ে যাবে।";
    - the RPM confirms without a comment and the state chip reads "অনুমোদিত".
  - existing: covered by `apps/web/src/admin/applications/applications.test.tsx` (the decision dialog for comment reasons, the bulk approve); add cases beside them.
- **Done when:** the component tests and the spec pass.
- **Depends on:** U4
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. The "budget exceeded" mark on the account and at the close
- **Goal:** an exceeded budget is marked with its amount on the budget cards and named at the close.
- **Requirements:** R7, R8
- **Files:**
  - `packages/shared/src/projects/account.ts` and its test;
  - `apps/api/src/services/project-account.ts`, `apps/api/src/services/project-lifecycle.ts`, `apps/api/test/integration/project-account.test.ts`, `apps/api/test/integration/project-lifecycle.test.ts`;
  - `docs/api/openapi.yaml`;
  - `apps/web/src/api/schemas/` (the account schema), `apps/web/src/admin/projects/accounts/BudgetCard.tsx`, `apps/web/src/admin/projects/LifecycleActions.tsx` (and `ReasonDialog` if it takes a notice), their tests;
  - `packages/shared/src/i18n/messages/{bn,en}/admin.json` (the `money.account.budget` keys).
- **Approach:**
  - `budgetExceededBy(account)` in `account.ts`, returned as `exceededBy` (a decimal string) by the account read.
  - The close writes `budgetExceededBy` into the audit entry's `new`.
  - `BudgetCard` shows a warning alert "বাজেট ছাড়িয়েছে · ৳ {amount}" (the contract's `Chip` has no icon, so the alert carries the status icon, DESIGN_BRIEF) when the amount is above zero.
  - The close dialog reads the account through `useAccount` when the person may view budgets (`budget.view`, else nothing), and shows a warning alert: "এই প্রকল্পের খরচ বাজেট ছাড়িয়েছে ৳ {amount}। বন্ধ করলেও এই হিসাব থেকে যাবে।"
- **Tests:**
  - unit: `budgetExceededBy`:
    - zero within the budget;
    - the approved overrun;
    - the spent overrun;
    - no allocation.
  - integration:
    - the UAT case (target 100, cost 1,500, so ৳ 1,50,000 allocated, and 116 approved) answers `exceededBy: "24000.00"` (the approved bucket holds every approval at its cost or its spent amount, `budget-ledger.ts:180`);
    - a closed project with the overrun writes `budgetExceededBy` in the close's audit;
    - the Finance Team reads the field.
  - component:
    - the card shows "বাজেট ছাড়িয়েছে · ৳ 24,000" for that overrun and nothing otherwise;
    - the close dialog shows the warning for an overrun.
  - existing: covered by `apps/api/test/integration/project-account.test.ts` and `project-lifecycle.test.ts`; add cases there.
- **Done when:** the tests pass and the contract recorder raises no violation.
- **Depends on:** U1
- **Size:** M
- **Risk area:** none
- **Status:** done

### U7. The office records damaged goods with a photo
- **Goal:** the office's row offers "নষ্ট বা হারানো" with a reason and the damage photo, once.
- **Requirements:** R9, R9a
- **Files:**
  - `apps/web/src/admin/projects/distribution/RecordForVolunteer.tsx` and its test (in `apps/web/src/admin/projects/distribution/`);
  - `apps/web/src/features/distribution/RowDetails.tsx` (only if the photo slot needs a file mode);
  - `apps/web/src/admin/alerts/AlertRow.tsx`, `apps/web/src/admin/alerts/alerts.test.tsx`, `apps/web/src/admin/alerts/alerts-api.ts` (the alert's `photosIn` and its activity), `apps/api/src/services/alert-list.ts` and `apps/api/test/integration/alerts.test.ts` if the alert's view lacks them;
  - `apps/api/test/integration/distribution-rows.test.ts`, `apps/api/test/integration/distribution-photos.test.ts`;
  - `packages/shared/src/i18n/messages/{bn,en}/distribution.json`;
  - `apps/web/e2e/distribution.spec.ts`.
- **Approach:**
  - Drop the `!OUTCOME_RULES[o].damages` filter (`RecordForVolunteer.tsx:76-80`), and leave damaged out when the chosen application's outcome is already damaged.
  - For damaged, show the contract's file upload field: images only, up to `ROW_PHOTOS_MAX`, at least 1. The save sends `photoCount`, then uploads each photo with `lib/uploads.ts` to `{ type: 'activity', id }` of the row the response returns.
  - A failed upload keeps the dialog open on that row with "আবার পাঠান", and never records the row twice: the same `clientUuid` answers the first.
  - Follow the voucher photo upload of `features/expenses/ClaimDetail.tsx` for the upload calls.
  - The "নষ্ট মাল" alert row shows "ছবি আসেনি" while `photosIn` is false, and "ছবি যোগ করুন" for a reader who may upload to its activity (the writer, or an official of the area: the upload's own reach, `files/records.ts:69`); the photo goes to the same activity, and the alert reads "ছবি এসেছে" after.
- **Tests:**
  - integration:
    - an RPM of the area records damaged for the volunteer with `photoCount: 1`;
    - uploads a photo to the row's activity (201);
    - the damaged alert's `photosIn` turns true;
    - the audit names the official with the volunteer;
    - a second damaged row on that application answers 409 `distribution.damaged_once`;
    - an RPM of another region gets 404 on the row and on the upload;
    - a damaged row with `photoCount: 0` answers 422;
    - on a camera-only project the office's gallery photo is accepted and flagged `gallery_under_camera_only`;
    - the office's upload of a file that is not an image, or over the size limit, is refused, as for any caller;
    - a damaged office row without its photo leaves the alert with `photosIn` false; a later upload to the row's activity by an official of the area turns it true, and an official of another region is refused.
  - component:
    - "নষ্ট বা হারানো" is offered;
    - saving without a photo shows the damage-photo message;
    - with a photo it records, then uploads;
    - an application whose outcome is damaged is not offered it;
    - the "নষ্ট মাল" alert row shows "ছবি আসেনি" and "ছবি যোগ করুন", and after an upload "ছবি এসেছে".
  - e2e: in `distribution.spec.ts`'s office part, the RPM (desktop project) opens "<নাম>-এর হয়ে বিতরণ লিখুন" on the distribution tab.
    - They choose an application and "নষ্ট বা হারানো", write the reason and choose a photo file.
    - ~~They press "সংরক্ষণ করুন", and the volunteer's row shows the outcome "নষ্ট বা হারানো".~~ They press "লিখুন" (the dialog's own button), read "<নাম>-এর আবেদনের বিতরণ লেখা হয়েছে।", and the session's damaged-goods alert on `/admin/alerts` reads "ছবি এসেছে" with no "ছবি যোগ করুন" (the stock table shows no per-row outcome). The journey runs in the mobile project, since the volunteer confirms the receipt on the phone; the office part is on a desk page.
  - existing: covered by `apps/api/test/integration/distribution-rows.test.ts` (office rows) and the dialog's test in `apps/web/src/admin/projects/distribution/`; extend both.
- **Done when:** the tests and the spec pass.
- **Depends on:** U1
- **Size:** L
- **Risk area:** file storage
- **Status:** done

### U8. Today's list keeps the applications that still wait
- **Goal:** a row saved today with an outcome that keeps the application waiting leaves it in the list with today's outcome.
- **Requirements:** R10, R11
- **Files:**
  - `packages/shared/src/distribution/outcomes.ts` and its test;
  - `apps/web/src/features/distribution/TodayPage.tsx`, `apps/web/src/features/distribution/distribution.test.tsx`;
  - `packages/shared/src/i18n/messages/{bn,en}/distribution.json`;
  - `apps/web/e2e/distribution.spec.ts`.
- **Approach:**
  - `keepsWaiting(outcome)` beside `HANDOVER_OUTCOMES`.
  - `open` keeps a waiting application whose saved row today keeps it waiting, and shows a chip "আজ: {outcome}" from the saved row.
  - The saved list shows only rows whose application left the open list.
  - The choices drop damaged when today's row is damaged.
  - Script step ঙ-7: "আবেদনটি তালিকায় থেকে যায়".
- **Tests:**
  - unit: `keepsWaiting` for every outcome (true for later, absent, shortage, damaged, partial; false for distributed and deceased_relocated).
  - component:
    - after saving "নষ্ট বা হারানো" for one person, they stay in the waiting list with "আজ: নষ্ট বা হারানো", and their menu offers no "নষ্ট বা হারানো";
    - after "দেওয়া হয়েছে" the person leaves the list for the saved list;
    - after "আসেননি" they stay, with "আজ: আসেননি";
    - "এই প্রকল্পে প্যাকেটের অপেক্ষায় কেউ নেই।" does not show while a waiting row remains.
  - e2e: in `distribution.spec.ts`'s today part (mobile project), the volunteer saves "নষ্ট বা হারানো" with its photo for the fourth person.
    - The person stays under the waiting list with "আজ: নষ্ট বা হারানো".
    - The volunteer then records "দেওয়া হয়েছে" for the same person with a new package. Built in the refused-photo journey (its project takes a group photo): the office sends one more package, the volunteer confirms it, presses "পেয়েছেন" with the day's group photo, and the person moves to "এই ফোনে সংরক্ষিত" with "এই প্রকল্পে প্যাকেটের অপেক্ষায় কেউ নেই।" shown. Without the new package the server refuses the row, as it should.
  - existing: covered by `apps/web/src/features/distribution/distribution.test.tsx` (the saved rows hide their application); change that case to the new rule.
- **Done when:** the tests and the spec pass (`--repeat-each 3 --workers 1`).
- **Depends on:** U1
- **Size:** M
- **Risk area:** none
- **Status:** done

### U9. Documents and the UAT script
- **Goal:** the screens' documents, the UAT script and the status describe the new behavior.
- **Requirements:** R1–R11
- **Files:** `docs/ui/SCREENS.md`, `docs/testing/uat/` (the Phase 3 script's steps ঙ-7, দ-8 and the office's damaged step), `docs/testing/uat/UAT_RESULTS_2026-12_BN.md` (mark proposals 17, 28, 31 and bug 5 as decided and built), `docs/STATUS.md`, `CLAUDE.md` (the repository map's mention of the approval room)
- **Approach:** edit in place; no prettier on docs; `pnpm docs:check`.
- **Tests:** `pnpm docs:check` passes.
- **Done when:** the documents match the built behavior.
- **Depends on:** U3, U4, U5, U6, U7, U8
- **Size:** S
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 0, grouped 12, all at once 3; one by one's 5 points went to grouped, since N is over 4)
- **Signals:** N 9, L 1,300, R 3, Fd 0, C 3, P 0
- **C1** after U2: risk (access to a closed project's reads), and U3 builds on it
- **C2** after U4: risk (a new endpoint with its permission), and U5 builds on it
- **C3** after U7: risk (file upload by the office)
- **C4** after U9: end

## Verification
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm docs:check`
- `pnpm --filter @css/api contract:coverage`
- `pnpm --filter @css/api authz:matrix`
- `pnpm e2e` for the specs `distribution.spec.ts` and `application-rules.spec.ts` (`--repeat-each 3 --workers 1`), with `docker compose up -d`

## Risks and rollback
- No migration. Every API change is additive for the server: a new read, a new response field and a new `closed` value in the volunteer's project status. The web schema takes the new value in the same change, since it parses a closed enum. Rolling back is a revert of the merge.
- Widening the volunteer's list to closed projects must not widen any write. The writes keep their `project_active` refusal, which U2 tests.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/pilot-decisions`
- **Updated:** 2026-12-11 08:55
- **Next:** checkpoint C4 (full test, `ae-review` on the C3 commit..HEAD, the whole branch's `ae-check`), then finish and ship
- **Reviewed through:** C3 at 298776c7
- **Uncommitted:** none
- **Notes:**
  - U8: `keepsWaiting` in `@css/shared/distribution`. A kept row shows "আজ: …" only when it was saved today; an older row not yet sent shows its outcome plainly. The kept row's send state and a refusal's reason show on the waiting row, so the saved list holds only the rows whose application left the list. The component tests wait for the saved outcome (the phone's list reloads after the save).
  - C3 (U5–U7): three reviewers, no P0–P2. Applied: the pull approval warns as well (the intent said single, bulk and pull, and only two warned); the approval room takes up to 100000, so a select-all bulk approval names its real overshoot; the alert list looks up the upload only for an open damaged alert; the damage-photo field is one piece `RowPhotosField` in `row-photos.tsx`, used by both dialogs; a closed session's alert offers no photo add (tested). Left: the per-row lookup of open damaged alerts stays sequential (few in practice).
  - U7: the API already took a damaged row from an official of the area with its photo count and the photo upload to the row; the new integration tests prove it, and the only server change is the alert's `photos` part (`activityId`, `in`, `mayAdd`, the last by the upload's own reach on an open session). The office's picked photos go up after the row is written (`admin/projects/distribution/row-photos.ts`, shared with the alert's `AddPhotoDialog`); a part that does not go is retried from the dialog, and the row is never written twice. Under the full web run several unrelated files hit the 5 s test timeout; each passed alone. U5: the room is read when the approval dialog opens (not when the page loads), by the hook `useRoomWarnings` in `admin/applications/room-warnings.ts`; the pull from the waitlist, also an approval, shows the same warnings. C2 review (T2): the room is answered only to a reader of the project's budget (stepping `count` would tell the remaining budget), so the approver without `budget.view` gets no warning; the own-project read is one hook `useMyProject`; the packages page writes nothing while the project is being read. U3: the closed page's packages link reads the dispatches under the packages page's own key and shape (`{ dispatches, fromPhone }`); a different shape under the same key broke the page (found by the e2e). Bengali e2e strings: copy them from the app's texts, since "য়" comes in two encodings. C1 review: no security finding; the web app must read `closed` (moved into U3); BR-054 updated. `RUNNING` reuses `AT_WORK_STATUSES` of `@css/shared/projects`; the own dispatch, stock and claim reads needed no change (bound to the working assignment or the user, never to the project's state). New rules BR-371 (approval warning), BR-372 (budget mark, module M10 only, or the Phase 1 rules check counts it), BR-373 (today's list); BR-056, BR-115 and BR-341 changed. The owner chose, in chat on 2026-12-11: the over-target reason is optional; a missing damage photo is added from the "নষ্ট মাল" alert.
