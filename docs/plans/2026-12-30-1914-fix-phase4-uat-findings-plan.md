---
title: The rest of the Phase 4 UAT findings and its UI proposals
type: fix
status: in-progress
source: plan
date: 2026-12-30
doc_review: 2026-12-30
---

# The rest of the Phase 4 UAT findings and its UI proposals

## Goal
Every finding of the Phase 4 UAT that is still open is fixed, explained or written into the script, and the eight UI proposals are built:
- the medium findings B-02 to B-05;
- the small findings F-02 to F-22;
- the known notice gap of a district area.

Officials then see correct money, photos, names and messages on every Phase 4 project type, and the UAT script matches the app.

## Problem
The Phase 4 UAT (`docs/testing/uat/UAT_RESULTS_PHASE4_2026-12_BN.md`) left findings open after PRs #136 and #138 fixed the blockers (B-01, B-06, B-07) and the owner's two questions (B-08, F-23).
- One of them is a real money bug: F-21, the account's "used" is ৳0 on safe water and self-reliance, so the budget-use alert never fires there.
- Others are access bugs (B-02), offline gaps (B-03), wrong words or raw keys, and script lines that no longer match the app.
- The owner asked on 2026-12-30 to fix them before T4.5: "হ্যাঁ, আগে UAT-এর বাকি সমস্যা ঠিক করো". They also asked to build the eight UI proposals in the same work ("সবগুলো একসাথে").

The research for this plan found four more bugs:
- the "কাজ শুরুর অপেক্ষায়" count on a safe water session filters to the wrong stage, so the list goes empty;
- the self-reliance evidence says "photos not in yet" after a placard is sent back, too;
- the Qurbani photo email cannot be sent while the session is closing, although the close waits for it;
- a pending cash donor can never be approved in the app.

## Requirements

### Money
- **R1** The account's "used" counts the money that was really spent:
  - the distribution or construction cost (`spent`) on the project types that book it;
  - the actual expense (`actual_expense`) on safe water and self-reliance;
  - never an advance itself.

  "Remaining", the budget passed mark, the budget-use alert, the close's audit, the Finance Team's list and its export all follow the same figure.
- **R2** On a tube well whose verified vouchers pass its advances, "কাজ সম্পূর্ণ" is not offered. The existing line says how much more advance must go.

### Access and notices
- **R3** An Official দায়ী who reads an application opens its field visit photos, and its photos and files of the official section.
- **R4** The RPM of a session whose area is a district receives the notices meant for the RPM of an application's area. The exam results are the known case.

### Qurbani close
- **R5** A refused close names each animal and each donor that blocks it, and says what to do. For example:
  - "গরু-2: কাউকে দেওয়া হয়নি";
  - "ছাগল-1: ছবি বাকি";
  - a donor's name with "ছবি যায়নি, কারণ লেখা হয়নি".

  It names the way back ("আরও কাজ" › "আবার খুলুন"). The other template guards name themselves, not only "the close's conditions".
- **R6** "বন্ধ শুরু করুন" says beforehand what stops (new donors, placement, allocation) and what goes on (photos, the photo email, the reasons).
- **R7** While a Qurbani session is closing, the photo email and the send-again of a failed message still work.

### Offline and the volunteer's phone
- **R8** A voucher or placard whose photo the server refused shows "ছবি যায়নি" with the reason, not "যাচাইয়ের অপেক্ষায়". The volunteer takes a new photo for it from the evidence page and from the sync centre.
- **R9** A volunteer who has accepted no project yet makes no request for the phone's data set, so no 403 reaches the console.

### Beneficiary profile
- **R10** The beneficiary's "বিতরণ ও বাস্তবায়ন" lists every kind of help with its kind and date:
  - distribution;
  - the self-reliance support paid;
  - the purchase evidence completed;
  - a house's or tube well's completion.

  It shows no amount.

### Demo data and the UAT script
- **R11** The demo house GHR-2026-00004 is at work and waiting for its people, as real work leaves an approved house. The demo cash donor who waited for approval is approved.
- **R12** The UAT script scenes ক-3, গ-2, ফ-2, ম-6 and য-2 match the app. The results file marks each finding fixed, explained or left, with the reason.

### Words and display
- **R13** No raw key shows on screen: the tube well stage "fund_sent" and the volunteer's permission set.
- **R14** The "কাজ শুরুর অপেক্ষায়" count and filter of a safe water session list the wells waiting for work.
- **R15** A self-reliance session has no "বিতরণ" tab.
- **R16** The role is spelled "অফিসিয়াল দায়ী" everywhere.
- **R17** Money answers read the same on the form, the read-through, the office review and the volunteer's page ("৳ 50,000"), calculated money included.
- **R18** The office's evidence card says "যাচাইয়ের অপেক্ষায় কোনো ভাউচার নেই।" when nothing waits, not "photos not in yet". This holds also after the placard is sent back.
- **R19** The second close step starts with the reason written at the first.
- **R20** Deleting an application already sent to the office asks with a line that says it is in the office and will be gone for the office too.
- **R21** A completed house's cost reads "নির্মাণে খরচ". A tree planting account reads "চারাপ্রতি খরচ" and "লক্ষ্য (চারা)".
- **R22** A finished tube well says "কাজ সম্পূর্ণ হয়েছে।".
- **R23** A photo whose scan was skipped in development shows no "স্ক্যানের অপেক্ষায়" chip.
- **R24** A public link never made reads "লিংক বন্ধ।".

### UI proposals
- **R25** The workflow choices in the new project wizard and the setup basics name the project kind, for example "ওপেন আবেদন + ভিজিট (বৃক্ষরোপণ)".
- **R26** The wizard's "copy from a previous project" and the new-session dialog list what comes and what does not:
  - the application form comes as a draft to publish;
  - a placed ready form must be placed again;
  - the Qurbani prices and the public link are made again.
- **R27** "মাল পাঠান" fills the courier office and address from the volunteer's last dispatch on the session when the profile has none.
- **R28** The "কলের কাজ" list shows each tube well's advances, verified vouchers and the money still to come back, only to readers who hold the ledger.
- **R29** A succession decision shows its success message where the official is looking.
- **R30** In the hand donor entry, the amount proposes the cow shares or goats from the session's prices. The official may change the proposal.

## Scope
- In: everything above, with tests, docs and the UAT script.
- Out (not now):
  - F-02: the PM sees every program's cards with counts. This is the owner's D-176; it is explained in the results, not changed.
  - F-08's rule: a volunteer may delete an application until review starts (the owner kept it on 2026-12-30); only the confirmation's words change.
  - The real-phone checklist of the results stays with the owner and the team.
  - Courier addresses from other sessions: R27 uses this session's dispatches only.
  - An approve button for pending donors: the owner chose to change the demo instead.

## Key decisions
- **"Used" = spent + actual expense, an advance never** (owner, 2026-12-30: "বিতরণ + প্রকৃত খরচ"). Self-reliance counts when its evidence completes, not at the payment. Governs R1. Recorded as D-239.
- **The deletion rule stays**, with a clearer confirmation (owner, 2026-12-30). Governs R20.
- **The demo cash donor becomes approved** and the script follows the real placement (owner, 2026-12-30). Governs R11, R12.
- **The photo email and the send-again work while closing** (owner, 2026-12-30). New donors, placement and allocation stay closed. Governs R7.
- **F-02 stays as D-176 decided.** Governs scope.

## Technical decisions
- **"Used" by project type.** One shared function `usedOf(account, workflowKey)` in `packages/shared/src/projects/account.ts`:
  - the actual expense on the workflows that book their beneficiary money as actual expense: `advance_voucher` and `implementation_evidence`;
  - `spent` on the others.

  So the API-only advance reconciliation on a distribution or construction session (BR-353) never counts the same money twice: there the per-beneficiary cost is already in `spent`. `remaining = allocated − used`, and `budgetExceededBy` uses `max(approved, used)`. Every reader goes through it:
  - `project-account.ts`;
  - `alert-scan.ts` `budgetUse`;
  - the close audit in `project-lifecycle.ts`;
  - `finance-lists.ts`;
  - `exports/finance-rows.ts`.

  The view `project_budget_summary` is read by no code. A migration recreates it with `used` and `remaining` worked out the same way (a join to the workflow definition's key), with a hand-written `down.sql` (ADR-003, DB-MIG-05). BR-129 and BR-395 and MASTER_SPEC B6 are amended.
- **File reach for an application permission** (B-02): `FilesService.linkedReach`, `recordFiles` and `readsOfficialSection` also accept a link whose record's application passes `reachesApplication(access, principal, effective, permission, applicationId)` (`apps/api/src/applications/callers.ts`). This resolves ASSIGNED on the application entity, as the review page does. Follows `readsHousePhotos` in `construction-photos.ts`. No permission changes.
  - The new path serves only `application.view_official_section` and `application.view`, and only the kinds the review page draws: `visit_photo`, the form's photos and the official section's photos (owner, 2026-12-30: "শুধু পরিদর্শন আর আবেদনের ছবি").
  - An NID photo still needs `beneficiary.view_nid`. The money papers keep their own rule (`application.review`, `budget.view`).
- **Region notices by the session's areas** (R4): `ProjectRule.regionLocationId` takes a list. `publishExam` passes `projectAreaOf(tx, projectId)(applicationPlace(...))` from `applications/work-assignments.ts`. A grep for other callers that pass an application's `regionLocationId` makes the same change.
- **Close refusal details** (R5):
  - The Qurbani guards collect their blockers instead of throwing one at a time. The lifecycle throws one combined refusal with every failing guard's details: the animals, then the donors, then the other guards. Each list names its first 50 with the whole count (owner, 2026-12-30: "সব বাধা একসাথে").
  - The animal and donor guard details carry `params` (`type`, `number`, `given`; the donor's `name`). Their codes join `PUBLIC_PARAMS` in `apps/api/src/http/errors.ts`. The PM and RPM who close already read donors and animals.
  - A failed template guard gets its own detail code `workflow.guard.<guard_key>`, which already has messages.
  - The web lists them through `errorDetails`, as `UnsettledClaims` does in `LifecycleActions.tsx`.
- **The photo email while closing** (R7): `donor-messages.ts` uses a new `donorSession` use `'finish'`, allowed in `draft`, `active` and `closing`, for the photo email (line 174) and the send-again of a failed message (line 128). The advance notice keeps `'write'`, because a closing session places and allocates nothing new.
- **Refused evidence photos** (R8) follow the construction pattern:
  - `photoQueue.photosLeft()` in `queuedEvidence`;
  - `replaceRefused` for the retake;
  - `retakeHref` for `evidence_voucher` and `evidence_placard`;
  - `construction-store.ts` and `ProjectIssuesPage.tsx` as the examples.
- **The phone's data set request** (R9): `snapshotIfDue` reads `/me/projects` first when the phone holds no cached project, and skips the pull with no accepted project. It then forgets the houses as the 403 branch does today. No server change.
- **The help rows of a beneficiary** (R10): the profile's distribution query widens to the activities `purchase` and `construction` beside those with a `distributions` row, plus the support payments not cancelled. Each row carries `kind: distribution | support | purchase | construction` (API schema, `openapi.yaml`, web schema). Visits stay out (`beneficiary-tab.test.ts` keeps its 25-visit case).
- **The closing reason** (R19): `ProjectsService.get` returns `closingReason` from the newest `project.closing` audit row while the status is `closing`, and only to a caller who holds `project.close` on the project; others get null (owner, 2026-12-30: "শুধু যাঁরা বন্ধ করতে পারেন"). `ReasonDialog` takes an `initialReason`.
- **Tube well money in the list** (R28): `construction-list.ts` calls `paidAheadOf` for the page's ids only on `advance_voucher` and only when the reader holds `ledger.view` on the project. This follows `applications/advances.ts`. Each row carries `money: { advances, vouchersVerified, outstanding } | null`.
- **Prices for the hand entry** (R30): `pricesOf` moves to `@css/shared/qurbani` as `sessionPricesOf(settings)`. The dialog reads the components the setup already serves and calls the shared `donorCounts`. A ref keeps the official's own count from being overwritten.
- **The workflow option labels** (R25) are a new key group `admin.projects.workflow_option.*`. The facts, templates and other places keep `admin.projects.workflow.*`. The e2e helper constants change with them.
- **The copy lists** (R26) move out of `NewSessionDialog` into a shared `CopyLists` component, also drawn by `CreateStep` for a copy.
- **No permission name changes.** The authorization matrix is regenerated only if a route's access changes; none is planned. The contract changes are:
  - `closingReason` on the project;
  - `kind` on the profile's help rows;
  - `money` on the house list rows;
  - the new detail params.

## Implementation units

### U1. "Used" counts the real expense
- **Goal:** the account, the alert, the close audit and the Finance lists read one "used" that counts the actual expense on safe water and self-reliance.
- **Requirements:** R1
- **Files:**
  - `packages/shared/src/projects/account.ts` and `account.test.ts`
  - `apps/api/src/services/project-account.ts`
  - `apps/api/src/services/alert-scan.ts`
  - `apps/api/src/services/project-lifecycle.ts`
  - `apps/api/src/services/finance-lists.ts`
  - `apps/api/src/exports/finance-rows.ts`
  - `apps/api/src/routes/finance.ts`
  - `apps/api/prisma/migrations/<new>_budget_used/{migration.sql,down.sql}`
  - `apps/web/src/admin/projects/accounts/CostLines.tsx`
  - `apps/web/src/admin/finance/finance-columns.tsx`
  - `apps/web/src/api/schemas/money.ts`
  - i18n `{bn,en}/admin.json`
  - `docs/api/openapi.yaml`
  - `docs/BUSINESS_RULES.md` (BR-129, BR-395 amended)
  - `docs/MASTER_SPEC.md` B6
  - `docs/database/DATABASE_SCHEMA.md`
  - `docs/DECISION_LOG.md` (D-239, the owner's decisions of 2026-12-30 for this work)
  - `docs/BUSINESS_RULES.md` BR-417 ("used" by project type) with its test lines
  - tests: `apps/api/test/integration/{project-account,alert-scan,project-lifecycle,finance-lists,safe-water-settlement}.test.ts`, `apps/web/src/admin/projects/accounts/accounts.test.tsx`, `apps/web/src/admin/finance/finance.test.tsx`
- **Approach:**
  - `usedOf` beside `accountOf`; every reader passes the project's workflow key.
  - The alert scan's SQL sums both buckets and picks by the key.
  - CostLines adds a line "প্রকৃত খরচ" on the two workflows.
  - The Finance list adds a used column, with remaining following it.
- **Tests:**
  - unit: `usedOf` for each workflow; an advance alone is never used; remaining and passed by used.
  - integration:
    - a safe water session after a settlement shows used = the verified vouchers;
    - a self-reliance session counts the support once its evidence completes, not at the payment;
    - a distribution session with a reconciled API advance counts `spent` only;
    - the budget-use alert opens on a safe water session above the threshold;
    - the close audit records the passed amount by used;
    - the Finance list and export show used and remaining the same way;
    - the migration applies and its `down.sql` undoes it.
  - existing: covered by the tests named above and `dashboard-seed.test.ts` (seeded used stays as today on the iftar session). Update them, don't duplicate.
- **Done when:** the tests pass and the demo safe water session's account shows its verified vouchers as used.
- **Depends on:** none
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U2. The Official দায়ী opens the visit photos
- **Goal:** the files of an application open for every reader the application's own scope lets in.
- **Requirements:** R3
- **Files:**
  - `apps/api/src/services/files.ts`
  - `apps/api/test/integration/application-visits.test.ts`
  - `apps/api/test/integration/files.test.ts`
- **Approach:** add the `reachesApplication` path to `linkedReach`, `recordFiles` and `readsOfficialSection`, as `readsHousePhotos` does.
- **Tests:**
  - integration:
    - an Official দায়ী with a staff area of the application opens its visit photo (200), its official-section photo and its file list;
    - an Official দায়ী of another area gets 404;
    - a volunteer still gets 404 on the visit photo;
    - the same Official দায়ী gets 404 on the application's NID photo and on a payment's copy, on the download and in the file list;
    - a volunteer gets 404 on another volunteer's application photos, on the download and in the file list.
  - existing: `application-visits.test.ts` "takes photos the office reads and the volunteer never does" is extended.
- **Done when:** the tests pass and the authorization matrix test still passes.
- **Depends on:** none
- **Size:** M
- **Risk area:** auth
- **Status:** done

### U3. Notices reach the RPM of a district area
- **Goal:** the notices addressed to an application's area find the session's area that serves it.
- **Requirements:** R4
- **Files:**
  - `apps/api/src/notifications/recipients.ts`
  - `apps/api/src/notifications/application-events.ts`
  - `apps/api/src/applications/exams.ts`
  - `apps/api/test/integration/exams.test.ts`
- **Approach:** a list of areas in `ProjectRule`, from `projectAreaOf` and `applicationPlace`. Grep `regionLocationId:` in `src/notifications` for every caller passing an application's region, and change those the same way.
- **Tests:**
  - integration: an exam result on a session whose area is a district tells that district's RPM; the division case stays as today.
  - existing: `exams.test.ts:150-227` updated.
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U4. The close says what blocks it, and the photo email works while closing
- **Goal:** a refused close names its animals, donors and guards with what to do. "বন্ধ শুরু করুন" warns beforehand, and the photo email still goes out while closing.
- **Requirements:** R5, R6, R7
- **Files:**
  - `apps/api/src/services/project-lifecycle.ts`
  - `apps/api/src/services/qurbani/donors.ts`
  - `apps/api/src/services/qurbani/session.ts`
  - `apps/api/src/services/qurbani/donor-messages.ts`
  - `apps/api/src/http/errors.ts`
  - `apps/web/src/admin/projects/LifecycleActions.tsx`
  - a new `apps/web/src/admin/projects/CloseBlockers.tsx`
  - i18n `{bn,en}/{admin,errors}.json`
  - `docs/api/openapi.yaml` (detail params)
  - `docs/BUSINESS_RULES.md` BR-418 (the combined close refusal and the photo email while closing) with its test lines
  - tests: `apps/api/test/integration/{animal-photos,project-lifecycle,donor-messages}.test.ts`, `apps/web/src/admin/projects/frame/frame.test.tsx`
  - `apps/web/e2e/qurbani.spec.ts`
- **Approach:**
  - Server:
    - the guards select the animal's type, number and volunteer, and the donor's name;
    - the detail codes join `PUBLIC_PARAMS`;
    - failed template guards map to their own codes;
    - `donorSession(..., 'finish')` allows `closing` for the photo email and the send-again.
  - Web: `CloseBlockers` follows `UnsettledClaims`. The animal line reads "গরু-2: কাউকে দেওয়া হয়নি। 'আরও কাজ' › 'আবার খুলুন' চেপে বরাদ্দ দিন, তারপর আবার বন্ধ করুন।" or "ছাগল-1: তিনটি ছবি বাকি।". The donor line reads "<name>: ছবি যায়নি, কারণ লেখা হয়নি।".
  - The start-closing notice reads: "বন্ধ শুরু হলে নতুন ডোনার, ভাগ বসানো আর পশু বরাদ্দ বন্ধ হবে। ছবি তোলা, ছবির ইমেইল আর কারণ লেখা চলবে। ফিরতে চাইলে 'আরও কাজ' › 'আবার খুলুন'।"
- **Tests:**
  - integration:
    - one refusal carries both kinds at once: each animal's type, number and given flag, and each donor's name, with their counts (a session with an animal and a donor blocking);
    - more than 50 blockers name 50 with the whole count;
    - a failed `advances.settled` guard names itself;
    - the photo email is sent while closing;
    - a failed message is sent again while closing;
    - the advance notice is still refused while closing;
    - a closed session refuses all of them.
  - component: the refused close lists "গরু-2: কাউকে দেওয়া হয়নি" and a donor's line; "বন্ধ শুরু করুন" shows the notice.
  - e2e: in `qurbani.spec.ts`'s refused close step, the dialog names the donors; the PM's close then passes as today.
  - existing: `animal-photos.test.ts:533-538` and `:613-619`, and `frame.test.tsx:371` are extended.
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U5. No completion of a tube well while its vouchers pass the advances
- **Goal:** the server offers no "কাজ সম্পূর্ণ" while the settlement is short.
- **Requirements:** R2
- **Files:**
  - `apps/api/src/applications/evidence.ts`
  - `apps/api/test/integration/safe-water-settlement.test.ts`
  - `apps/web/src/admin/applications/applications.test.tsx`
- **Approach:** compute `readSettlement` once and add `short === 0` to `mayComplete` (`evidence.ts:1213-1221`).
- **Tests:**
  - integration: the evidence read shows `mayComplete: false` while short, and true after the next advance.
  - component: a short settlement shows the short line and no "কাজ সম্পূর্ণ".
  - existing: `safe-water-settlement.test.ts:142` and `applications.test.tsx:4044` describe, extended.
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U6. A refused evidence photo is retaken
- **Goal:** a voucher or placard whose photo the server refused says so, and the volunteer takes a new one.
- **Requirements:** R8
- **Files:**
  - `apps/web/src/offline/evidence-store.ts` and a new `evidence-store.test.ts`
  - `apps/web/src/offline/applications-store.ts`
  - `apps/web/src/features/evidence/EvidenceForm.tsx`
  - `apps/web/src/features/evidence/evidence.test.tsx`
  - `apps/web/src/features/sync/sync.test.tsx`
  - i18n `{bn,en}/evidence.json` (or the namespace the evidence screens use)
- **Approach:**
  - `queuedEvidence` adds `photosWaiting` and `photosRefused`. `retakeEvidencePhoto` calls `replaceRefused` with the voucher or placard place, then flushes.
  - `VouchersCard` and `PlacardCard` match the server row to its queued row by `serverId`, and show "ছবি যায়নি" with the failure reason and "আবার ছবি তুলুন". A voucher without its photo is left out of the total, with a line saying so.
  - `retakeHref` links the two record kinds to the evidence page with `?retake=`.
  - Follows `construction-store.ts` `retakeHousePhoto` and the `?retake=` handling of `ProjectIssuesPage.tsx`.
- **Tests:**
  - unit: `queuedEvidence` reports a refused photo; `retakeEvidencePhoto` replaces it in the queue.
  - component:
    - the evidence page shows "ছবি যায়নি" and "আবার ছবি তুলুন" for the voucher, and leaves it out of the total;
    - a retake sends the new photo;
    - the sync centre offers "আবার ছবি তুলুন" for an evidence photo.
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** L
- **Risk area:** none
- **Status:** done

### U7. No data-set request before any consent
- **Goal:** a volunteer with no accepted project makes no snapshot request.
- **Requirements:** R9
- **Files:**
  - `apps/web/src/offline/sync-engine.ts`
  - `apps/web/src/offline/sync-engine.test.ts`
- **Approach:** in `snapshotIfDue`, with no cached project, read `myProjects()` first. With no `accepted` project, skip the pull and forget the houses.
- **Tests:**
  - unit:
    - no accepted project means no snapshot request, and the houses are forgotten;
    - an accepted project pulls as today;
    - a cached project pulls without the extra read.
  - existing: `construction-store.test.ts:397-409` keeps passing.
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U8. Every kind of help on the beneficiary's profile
- **Goal:** "বিতরণ ও বাস্তবায়ন" lists distribution, support, purchase evidence and completed construction with their kind.
- **Requirements:** R10
- **Files:**
  - `apps/api/src/services/beneficiaries.ts`
  - `apps/api/src/routes/beneficiaries.ts`
  - `docs/api/openapi.yaml`
  - `apps/web/src/api/schemas/beneficiaries.ts` (or the profile schema file)
  - `apps/web/src/admin/beneficiaries/BeneficiaryProfilePage.tsx`
  - i18n `{bn,en}/admin.json`
  - `docs/BUSINESS_RULES.md` BR-419 (the help rows of the profile) with its test lines
  - tests: `apps/api/test/integration/beneficiary-tab.test.ts`, `apps/web/src/admin/beneficiaries/beneficiaries.test.tsx`, `apps/web/src/admin/beneficiaries/duplicates/duplicates.test.tsx` fixtures
- **Approach:**
  - Widen the activity filter to `purchase` and `construction`, and merge the support payments not cancelled.
  - Newest first, at most 20, each row with `kind`.
  - The web labels each row: "বিতরণ", "সহায়তা দেওয়া", "কেনাকাটার প্রমাণ", "নির্মাণ সম্পূর্ণ". No amount.
- **Tests:**
  - integration:
    - a self-reliance family shows its support and its completed purchase;
    - a completed house shows;
    - 25 visits still do not push a distribution out;
    - a reader outside the person's reach is refused as today;
    - a project-scoped reader (the Procurement Team) who reaches the person through one project gets no support, purchase or construction row of another project (the support payments' query takes the same `inProjects` filter as the activities).
  - component: the help tab labels each kind.
- **Done when:** the tests pass and the contract test validates the new field.
- **Depends on:** none
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U9. The demo house and the demo donor
- **Goal:** the demo data matches real work.
- **Requirements:** R11
- **Files:**
  - `apps/api/seed/sets/demo/construction.ts`
  - `apps/api/seed/sets/demo/qurbani.ts`
  - `apps/api/test/integration/seed.test.ts`
  - `docs/testing/DEMO_ACCOUNTS.md`
- **Approach:**
  - House 49 becomes `implementation` with no stage and no people, by a `given` flag beside `working`, as `safe-water.ts` writes a well without its volunteer.
  - The cash donor cash-2 becomes `approved`.
- **Tests:**
  - integration: `seed.test.ts:535` expects `['implementation', null, 0]`; `:614-624` expects both cash donors approved.
- **Done when:** the seed test passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U10. Raw keys, tabs, spellings and words
- **Goal:** the small display findings are fixed.
- **Requirements:** R13, R14, R15, R16, R21, R22, R23, R24
- **Files:**
  - `apps/web/src/admin/projects/construction/HouseTable.tsx`
  - `apps/web/src/admin/projects/construction/StageCounts.tsx`
  - `apps/web/src/admin/volunteers/VolunteerProfilePage.tsx`
  - `apps/web/src/admin/projects/frame/tabs.ts`
  - `apps/web/src/admin/projects/accounts/{CostLines,AccountPage}.tsx`
  - `apps/web/src/admin/projects/summary/BudgetSection.tsx`
  - `apps/web/src/admin/projects/ProjectOverviewPage.tsx`
  - `apps/web/src/admin/applications/ApplicationReviewPage.tsx`
  - `apps/web/src/admin/projects/qurbani/PhotosReview.tsx`
  - `apps/web/src/admin/forms/PublicLinkPanel.tsx`
  - i18n `{bn,en}/{admin,applications,errors,issues}.json`
  - `apps/web/e2e/projects.spec.ts:145`
  - their component tests: `construction.test.tsx`, `volunteer-profile.test.tsx`, `accounts.test.tsx`, `applications.test.tsx`, `animals.test.tsx`, `public.test.tsx`
- **Approach:**
  - HouseTable and StageCounts use `work.staged.entryStage` for the label, the count's filter and the filter option.
  - The profile uses `admin.projects.volunteers.set.*`.
  - The distribution tab is left out on `implementation_evidence`.
  - The four "অফিশিয়াল" strings change.
  - CostLines takes `workflowKey`: "নির্মাণে খরচ" on a house, `budgetsPerUnit` for the sapling words.
  - `evidence.done.complete` becomes a select on the work kind.
  - `skipped` counts as cleared in PhotosReview, as `lib/uploads.ts` does.
  - PublicLinkPanel's `on` needs a token and a form.
- **Tests:**
  - component:
    - a `fund_sent` row reads "কাজ শুরুর অপেক্ষায়", and its count filters to it;
    - the profile reads "অনুমতির সেট: আবেদন ও বিতরণ";
    - `tabsFor` leaves out distribution on self-reliance;
    - a house account reads "নির্মাণে খরচ";
    - a tree planting account reads "চারাপ্রতি খরচ" and "লক্ষ্য (চারা)";
    - a completed tube well's notice reads "কাজ সম্পূর্ণ হয়েছে।";
    - a skipped photo has no chip;
    - a link never made reads "লিংক বন্ধ।".
- **Done when:** the tests pass and `pnpm i18n:check` passes.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U11. Money answers, the evidence line, the closing reason and the delete question
- **Goal:** answers, messages and dialogs read right.
- **Requirements:** R17, R18, R19, R20
- **Files:**
  - `apps/web/src/features/applications/AnswerList.tsx`
  - `apps/web/src/features/forms/FieldInput.tsx` (the calculated display moved to a shared helper)
  - `apps/web/src/admin/applications/EvidencePanel.tsx`
  - `apps/api/src/services/projects.ts`
  - `apps/api/src/routes/projects.ts`
  - `docs/api/openapi.yaml`
  - `apps/web/src/api/schemas/project-admin.ts`
  - `apps/web/src/admin/projects/{ReasonDialog,LifecycleActions}.tsx`
  - `apps/web/src/features/applications/ApplicationDetailPage.tsx`
  - i18n `{bn,en}/applications.json`
  - tests: `answer-list.test.tsx`, `renderer.test.tsx`, `applications.test.tsx`, `frame.test.tsx`, `apps/api/test/integration/project-lifecycle.test.ts`, the volunteer's application detail test
- **Approach:**
  - `answerText` formats `money` with `formatTaka`, and calculated money through the helper the form uses.
  - EvidencePanel works out missing photos itself and shows "যাচাইয়ের অপেক্ষায় কোনো ভাউচার নেই।" when nothing waits.
  - `closingReason` comes from the audit row; `ReasonDialog` takes `initialReason`.
  - The delete confirmation for a submitted application reads: "আবেদনটি অফিসে পাঠানো হয়েছে। মুছে ফেললে অফিসও আর দেখবে না। মুছে ফেলবেন?"
- **Tests:**
  - component:
    - a money answer reads "৳ 50,000" on the list and the read-through;
    - a calculated money answer reads the same;
    - a sent-back voucher or placard shows no "সব ছবি এখনো সার্ভারে আসেনি" line;
    - the close dialog starts with the first reason;
    - a submitted application's delete asks with the office line.
  - integration: the project read carries `closingReason` while closing for a holder of `project.close`, null for a reader without it, and null when not closing.
- **Done when:** the tests pass and the contract test validates `closingReason`.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U12. The wizard names the kind, and the copy says what comes
- **Goal:** a PM chooses the right workflow and knows what a copy brings.
- **Requirements:** R25, R26
- **Files:**
  - `apps/web/src/admin/projects/setup/{CreateStep,BasicsSection}.tsx`
  - `apps/web/src/admin/projects/NewSessionDialog.tsx`
  - a new `apps/web/src/admin/projects/CopyLists.tsx`
  - `apps/web/src/admin/projects/cards.css`
  - `packages/shared/src/projects/templates.ts` (the stale comment)
  - i18n `{bn,en}/admin.json`
  - `apps/web/e2e/support/{projects,houses,safe-water,tree-planting,qurbani}.ts`
  - tests: `setup.test.tsx`, `series.test.tsx`
- **Approach:**
  - `admin.projects.workflow_option.*` in the two selects:
    - "বিতরণ (শীতবস্ত্র, ইফতার)";
    - "নির্মাণ (ঘর নির্মাণ)";
    - "অ্যাডভান্স + নির্মাণ + ভাউচার (নিরাপদ পানি)";
    - "বাস্তবায়ন + এভিডেন্স + ফলো-আপ (স্বাবলম্বী)";
    - "ওপেন আবেদন + ভিজিট (বৃক্ষরোপণ)";
    - Qurbani as it is.
  - `CopyLists` draws the comes and comes-again lists, with the new items:
    - "আবেদন ফর্ম (খসড়া হয়ে আসে, প্রকাশ করতে হবে)";
    - "বসানো তৈরি ফর্ম (আবার বসাতে হবে)";
    - "কুরবানির দাম";
    - "পাবলিক লিংক".
- **Tests:**
  - component:
    - the wizard's options name the kinds;
    - a copy shows both lists;
    - the session dialog's lists keep working.
  - e2e: the helpers pick the new option names, and the five journeys that create a project still pass (run `projects.spec.ts` and one journey per changed helper).
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U13. The courier's last address, the succession message and the proposed shares
- **Goal:** three small time savers.
- **Requirements:** R27, R29, R30
- **Files:**
  - `apps/web/src/admin/projects/distribution/DispatchDialog.tsx`
  - `apps/web/src/admin/applications/ConstructionPanel.tsx` (or `SuccessionDialog.tsx`)
  - `apps/web/src/admin/projects/qurbani/DonorDialog.tsx`
  - `packages/shared/src/qurbani/shares.ts` and `shares.test.ts`
  - `apps/api/src/services/qurbani/session.ts`
  - i18n `{bn,en}/{distribution,construction,admin}.json`
  - tests: `distribution.test.tsx`, `applications.test.tsx`, `qurbani.test.tsx`
- **Approach:**
  - The dispatch dialog reads the loaded dispatch list of the session from the query cache and takes the volunteer's newest courier address when the profile has none. The hint reads "আগের বার এই ঠিকানায় পাঠানো হয়েছিল; দরকার হলে বদলান।"
  - The succession decision shows a toast (`useToast().success`, as `ProjectFrame.tsx` does) that names the decision.
  - `sessionPricesOf` in shared, used by `session.ts` and the dialog. The dialog proposes the counts with "টাকা থেকে প্রস্তাব" and never overwrites a count the official typed.
- **Tests:**
  - unit: `sessionPricesOf` reads both prices and none.
  - component:
    - the courier fields fill from the last dispatch and not from another volunteer's;
    - the profile's address still comes first;
    - the succession toast shows;
    - the amount proposes 1 cow share at the share price and 2 goats at twice the goat price;
    - a typed count stays.
- **Done when:** the tests pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U14. The UAT script, the results and the decisions
- **Goal:** the script and the docs match the app.
- **Requirements:** R12, and the docs of every unit
- **Files:**
  - `docs/testing/uat/PHASE_4_UAT_BN.md` (ক-3, গ-2, ফ-2, ম-6, য-2 and the Qurbani intro line)
  - `docs/testing/uat/UAT_RESULTS_PHASE4_2026-12_BN.md` (each B and F finding and each proposal marked)
  - `docs/DECISION_LOG.md` (D-239 gains the part 2 points: the demo donor, the deletion wording, F-02 kept)
  - `docs/ui/SCREENS.md`
  - `docs/STATUS.md`
  - `CLAUDE.md` (map lines for `CloseBlockers`, `CopyLists`, `usedOf`)
- **Approach:**
  - ক-3 becomes two steps: the Head builds the ready form with "নির্দিষ্ট প্রশ্ন" › "যাকাত মূল্যায়ন"; the PM places it with "তৈরি ফর্ম বসান".
  - গ-2 drops the line about the checklist.
  - ফ-2 reads "অনুমোদনের জন্য পাঠান" (or "অনুমোদন করুন").
  - ম-6 and য-2 follow the placement with both cash donors approved: গরু-1 full.
- **Tests:** `pnpm docs:check` and `pnpm rules:status --phase 1 --report-only`.
- **Done when:** the checks pass.
- **Depends on:** U1–U13, U15 (built last, after U15)
- **Size:** S
- **Risk area:** none
- **Status:** done

### U15. Money columns on the tube well list
- **Goal:** the RPM sees each tube well's money on the list.
- **Requirements:** R28
- **Files:**
  - `apps/api/src/services/construction-list.ts`
  - `apps/api/src/routes/construction.ts`
  - `docs/api/openapi.yaml`
  - `apps/web/src/api/schemas/construction.ts`
  - `apps/web/src/admin/projects/construction/HouseTable.tsx`
  - i18n `{bn,en}/construction.json`
  - tests: `apps/api/test/integration/safe-water-progress.test.ts`, `construction.test.tsx`
- **Approach:**
  - `houseProject` returns the workflow key. `list` calls `paidAheadOf` for the page's ids on `advance_voucher` when `holdsOnProject(..., 'ledger.view', projectId)`.
  - HouseTable adds "অগ্রিম", "যাচাই করা ভাউচার" and "ফেরত বাকি" when rows carry money, in the table and the card.
- **Tests:**
  - integration:
    - an RPM reads each well's advances, verified vouchers and outstanding;
    - an Official দায়ী or Procurement Team member reading the same list gets `money: null`;
    - a house list carries no money.
  - component: the three columns show for a reader with money and not without.
- **Done when:** the tests pass and the contract test validates the row.
- **Depends on:** none
- **Size:** M
- **Risk area:** auth
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 5, grouped 5, all at once 5). N is over 4, so one by one's 5 goes to grouped (10).
- **Signals:** N 15, L 2,350, R 5, Fd 0, C 1, P 0
- **C1** after U1: payments and a migration.
- **C2** after U2: auth.
- **C3** after U4: personal data in the close's details (covers U3, U4).
- **C4** after U8: personal data on the profile (covers U5 to U8); the end of part 1, its pull request.
- **C5** after U11: size limit, over 25 files since C4 (covers U9 to U11).
- **Run order:** U14 is built last, after U15.
- **C6** after U15: auth on the money columns (covers U12, U13, U15).
- **C7** after U14: the end; the end of part 2, its pull request.

## Verification
- `pnpm typecheck`
- `pnpm lint`
- `pnpm i18n:check`
- `pnpm docs:check`
- `npx vitest run --project shared`, `--project api`, `--project web`
- the api-db files each unit names (`npx vitest run --config apps/api/vitest.db.config.mts <files>`)
- `pnpm --filter @css/api contract:coverage --no-run` after the API runs
- the web contract test against the E2E API
- `pnpm --filter @css/api authz:matrix` (no change expected)
- e2e on the mobile and desktop projects: `qurbani.spec.ts`, `projects.spec.ts`, `safe-water.spec.ts`, `house-construction.spec.ts`, `tree-planting.spec.ts`, `self-reliance.spec.ts`
- `pnpm db:migrate` on css_erp_dev after each merge with a migration

## Risks and rollback
- **The view migration** (U1): its `down.sql` restores the view of the init migration exactly. No table changes, so no data is touched.
- **Money figures change on screen** (U1): only safe water and self-reliance sessions read a different used, and only upward. The demo's iftar figures stay as today.
- **Close details expose names** (U4): only to callers who may close the session, who already read donors and animals.
- **Money on the house list** (U15): only for `ledger.view` holders on that project, the same rule as the tube well's advances.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `fix/phase4-uat-findings`; part 2 on `fix/phase4-uat-findings-2` from `544ed6ea` (part 1 is PR #139)
- **Updated:** 2026-12-30 23:55
- **Next:** the pull request of part 2 into develop, on the owner's word
- **Reviewed through:** C7 at 92c429e6
- **Uncommitted:** none
- **Notes:** C7: `pnpm test` 6530 passed, 1 skipped, 2 failed, both on sending to Mailpit (`smtp ESOCKET`: no dev Mailpit container on this machine, only the staging one; no notification code changed); the whole-branch `ae-check` found only the two duplicate-code leads dismissed at C6; the documents reviewed at T0, ক-3 corrected to the setup's "আবেদন ফর্ম". U14: ক-3 stays one row (the Head builds the ready form with "নির্দিষ্ট প্রশ্ন" › "যাকাত মূল্যায়ন", the PM places it), so the results' scene numbers keep; ম-6's figures come from running the shared planner on the demo's animals (cow 1 full with 1 + 1 + 2, the five shares in a new cow 3); the map names `usedBucketOf` (there is no `usedOf`). C6: the related tests (2016) passed; the security review found nothing; the logic review found that a second proposal kept the first one's counts, that a failed prices read read as "no counts", that a whole cow's mismatch went unsaid, and that the courier office was searched only in the dispatch pages already loaded: the list now takes a `volunteerId` filter (in the contract) and the dialog asks for that volunteer's newest dispatch; the standards review moved the money helpers off the table's comment. Part 1 (PR #139) was squash-merged into develop and merged here; its migration was applied to css_erp_dev. U15: the list's money is read only on a safe water session and for a holder of `ledger.view` on that project (the Official দায়ী and the Procurement Team never read the list of tube wells at all, so the test takes the ledger away from the Project Executive through the panel instead); a house carries `money: null`; the web draws the three columns only when a row has money. U13: the dispatch dialog takes the last dispatch only once the volunteer's profile is read (filled while the fields were hidden, the value was lost); the succession toast names the decision from the dialog itself (the page's notice sits at the top); the proposal fills only an empty count and never a zero, from `donorCounts` at the prices of the components read the setup already keys. U12: the long names are `admin.projects.workflow_option.*`, used only in the wizard's and the basics' selects (the short `workflow.*` names stay everywhere else); `CopyLists` loads `cards.css` itself, since the wizard page does not; the copy hint under the field is gone, the lists say it. The e2e of the project-creating journeys passed (25) apart from `self-reliance.spec:128`, which failed on `auth.token_stale` with two workers sharing the demo accounts and passed alone. C5 (U9 to U11): T2 review, the three reviewers found nothing; each unit's tests had run. U11: the calculated display moved to `features/forms/computed-text.ts` (`computedText`, `moneyText`), shared by the form and the answer list; the evidence card works out a missing photo from the placard that stands and the vouchers not sent back, and says 'যাচাইয়ের অপেক্ষায় কোনো ভাউচার নেই।' when none waits; `closingReason` is read only on `GET /projects/{id}` (not the list), from the newest `project.closing` audit row, for a holder of `project.close` whose scope reaches the project; the delete line is left off a draft and a record still only on the phone. PR #139's shell e2e: the two sync tests sign in as volunteer 12 (16 has no accepted project, so no pull); the layout test answers `/locations/all` with none, because a desktop WebKit takes longer than the test to store the whole master. U10: the public link counts as on only with a form, and for its managers a token (others never receive the token); the safe water e2e now expects 'কাজ সম্পূর্ণ হয়েছে।'. C4: the logic review caught a server-held voucher with a refused photo still showing 'waiting', and the help list missing the applications a merge left behind (now read from the person's whole application set); the help kinds are one shared list; the evidence page reuses the distribution page's retake texts. Left: the three help queries stay sequential inside one transaction (one connection). Self-reliance, safe water and offline e2e passed on the phone project (13). U8: a completed house or tube well is listed from its application's `completed_at` (kind `construction`), not from the `construction` activities, which are the daily stage updates; a support payment can never be cancelled (the database allows that only for a returned advance), so no cancelled filter. BR-419 checked free on develop. U7: the web tests answer `GET /me/projects` by default with one accepted project (`DEFAULT_MY_PROJECT` in `test/msw/handlers.ts`), since many tests pull a data set with no project in it; the whole web suite passed apart from four 5-second timeouts under its load, which pass alone. U6: a component test cannot `outbox.update` a sealed record and read it back (fake-indexeddb hands back typed arrays the web crypto refuses), so the evidence test sends the voucher through a batch answer and marks only the photo refused, as the construction test does. C3: resend while closing only for a photo email (a reviewer caught a failed advance notice being sent again); the Qurbani e2e passed on the phone project. U4: every guard runs and returns its lines (true, false or details); detail params are strings for the contract; the guard line's path is the guard name, so the web groups by a dot in the path. Animal photo uploads have no state check of their own, so BR-418 claims nothing about photos on a closed session. U3: only the exam notice passed an application's division; the other region notices already pass a project area. The Mailpit test of notifications.test.ts fails locally while Mailpit is down (environment). U2: the new path is officials only (never a volunteer) for `visit_photo` and `form_photo`; the files test shows the money papers stay closed, the visit test fails without the fix. U1 named the shared helper `usedBucketOf` (the bucket) and put `used` on the account itself, instead of a `usedOf` function; the account card and the Finance list show the used figure, and `CostLines` already takes `workflowKey` for U10. The owner said "শুরু করো" on 2026-12-30. D-239 and BR-417 to BR-419 are the next free ids (recheck at merge).
