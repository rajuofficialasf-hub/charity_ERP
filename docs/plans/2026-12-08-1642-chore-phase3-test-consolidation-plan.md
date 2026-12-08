---
title: Phase 3 test consolidation (T3.5)
type: chore
status: in-progress
source: brainstorm
date: 2026-12-08
doc_review: 2026-12-08
---

# Phase 3 test consolidation (T3.5)

## Goal
Before the pilot gate (T3.6), every testable Phase 3 rule is proven by a test that runs, and the critical Phase 3 journeys run end to end in a browser. That includes a distribution taken offline and the dashboard's figures after the work. Every Phase 3 screen passes the axe check in both languages. The rules register says, for each rule, which test proves it.

## Problem
T3.1 to T3.4 built the distribution workflow, the money, the dashboard and the alerts, but the register has not caught up. `pnpm rules:status --phase 3` on 2026-12-08 reports:
- 79 rules tested, 19 deferred and 13 untested.
- Four rules still say "deferred to Phase 3, feature not built": BR-017, BR-138, BR-192 and BR-225. BR-241 says the same.
- The untested ones are BR-121, BR-123, BR-125, BR-128 to BR-130, BR-132, BR-133, BR-136, BR-137, BR-229, BR-347 and BR-352. Several of them are the ledger and payment rules of T3.2, which do have tests; those tests are not named in the register.

The E2E specs also leave gaps:
- `distribution.spec.ts` covers one online run, and no spec takes today's distribution offline.
- `expenses.spec.ts` and `dashboard.spec.ts` stand apart; none checks the dashboard's figures after a flow.
- The axe sweep `a11y.spec.ts` covers no Phase 3 screen.

## Requirements

### Business rules
- **R1** Every Phase 3 rule whose feature is built is marked tested in `docs/BUSINESS_RULES.md`, naming the tests that prove it. This covers the photo rules, the distribution edge states, the stock reconciliation, the ledger buckets, the fund-source rule, the unique transaction id, the dashboard and the alerts. A rule with no proving test gets one.
- **R2** A rule tagged Phase 3 whose feature is not built is marked deferred to the phase that builds it, with the reason. This applies to self-reliance payment (BR-121), safe water (BR-123) and the activity engine (BR-125). No rule stays untested.
- **R3** `pnpm rules:status --phase 3` passes, with 0 untested.

### API
- **R4** Every Phase 3 operation is answered by a test validated against `docs/api/openapi.yaml`: dispatch, receipt, distribution rows, stock account, status reports, alerts, expenses, payments, vouchers, finance lists and the dashboard. `contract:coverage` reports every operation answered, and the OpenAPI drift test passes.

### Journeys in the browser (Playwright)
- **R5** Distribution:
  1. The office dispatches packages and the volunteer receives them.
  2. The volunteer gives today's distribution with photos, both online and with the network off on a phone. The rows and photos reach the office once the network returns.
  3. The office checks the stock account.
  4. The session's completion is refused while the account does not balance, and allowed once it balances or once the PM gives a reason.
- **R6** Money: a volunteer's expense claim is verified by the office and its payment is recorded with a transaction id. A second use of that transaction id is refused. The Finance Team finds the payment and exports the list.
- **R7** After the R5 and R6 flows, the session's dashboard shows figures that match what was done: the applications by state, the distributed and the remaining, the budget's spent and the expense paid.
- **R8** The axe sweep covers every Phase 3 screen in Bengali and English with no violation:
  - the volunteer's receive, today's distribution and expense claim pages;
  - the session's distribution and account tabs;
  - the claim review page;
  - the Finance page;
  - the alerts page;
  - the dashboard on the session summary.

### Defects found on the way
- **R9** A defect the new tests find is fixed in this task, with a test, whatever its size. Where a fix would change a business rule, the owner is asked first.

### Report
- **R10** The task ends with a report of the commands executed and their summary output: the rules status, `pnpm test`, `contract:coverage`, the Phase 3 E2E specs and the axe sweep. Every defect found is listed with its fix. `docs/STATUS.md` records the run.

## Scope
- In: tests, the rules register, the fixes of the defects these tests find, and the axe sweep's Phase 3 screens.
- Out (not now):
  - the staging run and NFR-02, which wait for T3.0;
  - the real 2 GB phone check;
  - the Bengali UAT scripts and training pack, which belong to T3.6;
  - visual regression baselines;
  - Phase 4 features (self-reliance payment, safe water, the activity engine);
  - the batch-read speed-up of LOAD_TEST 8.2.

## Key decisions
- **Every defect found is fixed here** (the owner, 2026-12-08: "সব এখানেই ঠিক"). A fix that would change a business rule is asked first. Governs R9.
- **Rules of features not built are deferred, not tested** (constitution §2: no untested claims). Governs R2.
- **Phase 3 features only.** The Phase 1 and Phase 2 rules keep their status; the whole suite still runs at the end. Governs R1 and R10.

## Technical decisions
- **Stack profile unchanged** (CLAUDE.md "Stack profile", ST-43): Vitest with the `api-db` project for the rules, Playwright with axe for the journeys and screens. Nothing is added.
- **Prove rules at the lowest layer that can** (TS-01): money and ledger rules in `apps/api/test/integration/`, against the real database. A journey goes to Playwright only when it crosses screens or the phone.
- **The register is read by `scripts/lib/rules-status.mjs`:** a line `- BR-nnn: <test path>::<test name> — passing (<date>; <note>)` counts as tested, and `deferred to Phase n (<reason>)` counts as deferred. A rule's phase comes from `docs/MODULE_CATALOG.md`'s phase map. A missing test file fails the check, so every named path must exist.
- **A rule built in part gets one passing line** naming the built part's tests, with the rest named in its note ("…; the photo-quality alert in Phase 5"), as BR-224's line does. The parser ranks passing above deferred, so such a rule counts as tested; a rule with nothing built gets only a deferred line.
- **Built rules still marked "deferred to Phase 3":**
  - BR-138 becomes passing on `payments.test.ts` "refuses a volunteer, the Finance Team and an RPM of another region".
  - BR-192 becomes passing on `project-dashboard.test.ts` "refuses a volunteer, hides a session outside the reach and asks for a login" and "refuses the Finance Team, which reads the money and not the work".
- **The finance export's rights are D-215's** (`export.finance` for the PM, the Finance Team and the global roles; each export is audited as `export.requested`). U2's refusal check covers them; nothing new is decided here.
- **What is deferred, and why:**
  - **BR-121** goes to Phase 4: the self-reliance exam and payment are not built.
  - **BR-123** goes to Phase 4: safe water is not built. The generic advance is proven under BR-130.
  - **BR-125** goes to Phase 4: this is the activity engine of T4.5.
  - **BR-241's photo-quality alert** goes to Phase 5: D-216 (3) built seven alerts and kept the others in their phases. Its flags stay proven by `file-process.test.ts`.
  - **BR-017 across projects** goes to Phase 6, where the program and central reports are built. Inside one session it is held by the unique index `applications_project_id_beneficiary_id_key`.
  - **BR-225's program, central and dawah levels** go to Phase 6.
- **Offline distribution** follows `e2e/offline.spec.ts`. It uses `goOffline` and `goOnline` of `e2e/support/offline.ts` (the browser context offline), after the service worker controls the page and the data set has arrived (`dataSetArrives`).
- **The journey to the dashboard runs on a project of its own run**, made the way `distribution.spec.ts` makes one (`distributionProject`). That way the figures are exact and no other spec's data moves them; the demo iftar session stays for `dashboard.spec.ts`.
- **A defect found is fixed in the unit that finds it**, with the test that found it (the owner's decision, R9). A fix that would change a business rule stops the unit and is asked first.

## Implementation units

### U1. The money rules proven by integration tests
- **Goal:** each money rule of Phase 3 that its tests only partly prove gets the missing cases, and any defect they find is fixed.
- **Requirements:** R1, R9
- **Files:** `apps/api/test/integration/budget-ledger.test.ts`, `payments.test.ts`, `expense-claims.test.ts`, `project-account.test.ts` (the vouchers' cases live in these, there is no voucher test file of its own). Fixes, if a test finds one, go in `apps/api/src/services/{budget-ledger,payments,vouchers,expense-claims,project-account}.ts`.
- **Approach:** add cases beside the existing ones in each file, through the real app (`test/integration/support/auth-app.ts`), as `payments.test.ts` "reconciles an advance once" does.
- **Tests:**
  - integration:
    - BR-128: the Voucher Submitted and Voucher Verified buckets move when a voucher is sent and verified.
    - BR-129: on a session's account, Remaining equals Allocated minus Spent, and the not-yet-approved figure equals Allocated minus Approved.
    - BR-132: each ledger row carries its project, application, bucket, amount, reference, who and when.
    - BR-347: a row reversed once cannot be reversed again.
    - BR-133: the finance lists and the account name each session's fund source, and a zakat session refuses to approve an application whose zakat decision is not eligible.
    - BR-136: a payment records its date, amount, method and transaction id, and a method outside the list is refused. The rule says the list is admin-editable (defaults bKash, Nagad, Rocket, bank transfer); if it is not, that is a defect against the approved rule, fixed here with its test (R9). Only a fix that would change the rule is asked.
    - BR-137: one volunteer holds several claims in one session, a claim's items keep their categories, and verification and payment are two separate calls.
    - BR-229: no operation in the route registry (`src/openapi/registry.ts`) sends money anywhere; the payment operations only record.
    - A volunteer and the Finance Team are refused every money write with 403; another region's RPM gets 404.
    - Another volunteer: volunteer B is refused volunteer A's claim, its items, its payment and its voucher photo (read, download and write), and so is a volunteer not on the session. A voucher photo comes only through the API's streaming route, never as a storage address.
  - existing: covered by `apps/api/test/integration/{budget-ledger,payments,expense-claims,project-account}.test.ts`, so these cases go beside them.
- **Done when:** the new cases pass, and every defect they found is fixed with its test.
- **Depends on:** none
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U2. The register and the contract
- **Goal:** the rules register names a test for every built Phase 3 rule and defers the rest with its reason, and every Phase 3 operation is answered against the contract.
- **Requirements:** R1, R2, R3, R4
- **Files:** `docs/BUSINESS_RULES.md`. Any operation found unanswered gets its case in the matching `apps/api/test/integration/*.test.ts`.
- **Approach:**
  - Rewrite the register lines in the format of the register's tested lines (BR-224 shows a rule partly left for a later phase). The lines: BR-017, BR-121, BR-123, BR-125, BR-128 to BR-130, BR-132, BR-133, BR-136 to BR-138, BR-192, BR-225, BR-229, BR-241, BR-347 and BR-352.
  - Read the whole output of `pnpm --filter @css/api contract:coverage` and list every Phase 3 operation it reports unanswered (the operations of `routes/{distribution,expenses,finance,alerts,project-dashboard}.ts`, which hold the dispatches, receipts, rows, stock account, status reports, alerts, claims, payments, vouchers, finance lists and dashboard).
  - For every Phase 3 operation, find the test where a caller who must not reach it is refused; add the case where none exists. The callers: a volunteer not on the session, a volunteer of another session, an RPM of another region, and for the money the Finance Team on a write. Photos of the rows come only through the streaming route.
- **Tests:**
  - checks: `pnpm rules:status --phase 3` reports 0 untested and no "deferred to Phase 3" left; `pnpm docs:check` passes.
  - integration: a case for any Phase 3 operation the coverage reports as unanswered, and a refusal case for any operation that has none, in `dispatches`, `distribution-rows`, `distribution-photos`, `stock-account`, `alerts`, `project-dashboard` or `finance-lists` `.test.ts` (the status reports' cases sit in `distribution-rows.test.ts`).
- **Done when:** `rules:status --phase 3` passes with 0 untested, `contract:coverage` lists no Phase 3 operation as unanswered, and every Phase 3 operation has a refusal case.
- **Depends on:** U1
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U3. Today's distribution offline, and a balanced close
- **Goal:** a volunteer gives today's distribution with the network off and it reaches the office when the network returns; a session whose account balances closes with no reason asked.
- **Requirements:** R5, R9
- **Files:** `apps/web/e2e/distribution.spec.ts`, plus `apps/web/e2e/support/offline.ts` if a helper is missing. Fixes, if the spec finds a defect, go in `apps/web/src/features/distribution/` or `apps/web/src/offline/`.
- **Approach:** a second test in `distribution.spec.ts` on its own project (`distributionProject`), on the mobile project, with the offline steps of `offline.spec.ts`.
- **Tests:**
  - e2e (mobile):
    1. The RPM sends 2 packages at `/admin/projects/:id/distribution` ("মাল পাঠান").
    2. After `dataSetArrives`, the volunteer confirms them at `/my-projects/:id/receive` ("রিসিভ নিশ্চিত করুন").
    3. `goOffline`. At `/my-projects/:id/distribution` ("আজকের বিতরণ") the volunteer ticks both people in "প্যাকেটের অপেক্ষায়" and presses "বাছাই করা সবাই পেয়েছেন". Then "দলীয় ছবি তুলুন", "ছবি তুলুন" and "সংরক্ষণ করুন".
    4. Both people stand in "এই ফোনে সংরক্ষিত" without "পাঠানো হয়েছে".
    5. `goOnline`. Both read "পাঠানো হয়েছে" within 30 s.
    6. The volunteer submits 0 left on the receive page ("অবশিষ্ট জমা দিন").
    7. On the desk, the volunteer's row of the RPM's stock account shows it balanced, and the RPM verifies it ("যাচাই করুন").
    8. The PM presses "প্রকল্প বন্ধ করুন". The session closes with no "হিসাব না মেলার কারণ" field shown, and the state reads "বন্ধ".
  - existing: `distribution.spec.ts` "packages go out, are received, given and counted…" covers the online run and the unbalanced close, where the close asks for its reason before it goes; `stock-account.test.ts` "refuses an unbalanced close until the PM gives the reason, and alerts once" proves the server's refusal. Both stay as they are.
- **Done when:** the new test passes three times on one worker (`--repeat-each 3 --workers 1`).
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U4. One session's work read back on its dashboard
- **Goal:** after a session's distribution and an expense paid, the summary dashboard shows exactly what was done.
- **Requirements:** R6, R7, R9
- **Files:** `apps/web/e2e/phase3-journey.spec.ts` (new), plus `apps/web/e2e/support/distribution.ts` (new) for the steps moved out of `distribution.spec.ts` and `expenses.spec.ts`. Fixes, if the figures are wrong, go in `apps/api/src/services/{project-dashboard,project-account}.ts` or `apps/web/src/admin/projects/summary/`.
- **Approach:** the steps of `distribution.spec.ts` and `expenses.spec.ts` composed on one fresh session. Helpers used by more than one of the three specs, `distributionProject` among them, move to `e2e/support/` after U3's test is in. The figures are read from the summary's regions as `dashboard.spec.ts` reads them.
- **Tests:**
  - e2e (the mobile project, whose fake camera takes the group photo, with the office's steps on a desktop context as `distribution.spec.ts` does):
    1. A fresh session with 3 approved applications and a cost per beneficiary.
    2. 3 packages are sent and received, 2 people are given, and 1 package is left, submitted and verified.
    3. The volunteer writes a claim of 2 items. The office verifies it and records its payment with a transaction id. A second payment with the same transaction id is refused with the message `expenses.spec.ts` asserts.
    4. The Finance Team finds the payment at `/admin/finance` and exports the payments list.
    5. The PM opens `/admin/projects/:id` and checks the figures:
       - under "অগ্রগতি": "আবেদন" 3, "অনুমোদিত" 3 and "বিতরণ সম্পন্ন" 2;
       - under "বিতরণ": "অনুমোদিত" 3 and "বিতরণ সম্পন্ন" 2; under "মজুদের হিসাব": "পাঠানো" 3, "বিতরণ" 2 and "অবশিষ্ট" 1;
       - under "বাজেট": spent equals 2 × the cost per beneficiary, and the volunteer expense paid equals the paid total.
- **Done when:** the spec passes three times on one worker, and every figure matches the work done.
- **Depends on:** U3
- **Size:** L
- **Risk area:** none
- **Status:** done

### U5. The axe sweep over the Phase 3 screens
- **Goal:** every Phase 3 screen passes axe in Bengali and English.
- **Requirements:** R8, R9
- **Files:** `apps/web/e2e/a11y.spec.ts`. Fixes go in the screens the sweep flags: `apps/web/src/features/{distribution,expenses}/` and `apps/web/src/admin/{projects/distribution,projects/accounts,expenses,finance,alerts,projects/summary}/`.
- **Approach:** add the pages to the sweep's lists as its project pages and volunteer test do, with the project from `projectWithVolunteer`. The claim pages come from one claim the test makes through the API (`apiAs`).
- **Tests:**
  - e2e, both languages, 0 violations on each:
    - the volunteer's `/my-projects/:id/receive`, `/my-projects/:id/distribution`, `/my-projects/:id/expenses` and `/my-projects/:id/expenses/:claimId`;
    - the office's `/admin/projects/:id/accounts`, `/admin/expense-claims/:claimId`, `/admin/finance` and `/admin/alerts`;
    - the session summary with the demo iftar session's dashboard figures.
  - existing: `a11y.spec.ts` covers the Phase 1 and Phase 2 screens and `/admin/projects/:id/distribution`; the new pages join its lists.
- **Done when:** the sweep passes with every Phase 3 page in both languages.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. The whole run and its report
- **Goal:** the whole suite runs, and its results and the defects fixed are written down.
- **Requirements:** R10
- **Files:** `docs/STATUS.md`, and `docs/testing/TEST_STRATEGY.md` if its Phase 3 section names the specs
- **Approach:** as the Phase 1 report (U7 of `docs/plans/2026-10-18-1642-chore-phase1-test-consolidation-plan.md`) and T2.9's line in STATUS: each command with its summary output.
- **Tests:** the Verification commands below, executed.
- **Done when:** STATUS records the run with its date and figures, and lists every defect found in U1 to U5 with its fix.
- **Depends on:** U1, U2, U3, U4, U5
- **Size:** S
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 4, grouped 9, all at once 2; N is over 4, so one by one's 4 goes to grouped: 13)
- **Signals:** N 6, L 1,050, R 2, Fd 2, C 3, P 0
- **C1** after U1: the payments risk, which U2 builds on
- **C2** after U2: the refusal cases of the personal-data operations
- **C3** after U3: the offline test and the distribution spec, which U4 builds its helpers from
- **C4** after U6: end

## Verification
- `pnpm rules:status --phase 3` (0 untested) and `pnpm docs:check`
- `pnpm typecheck` and `pnpm lint`
- `pnpm test`, and `pnpm --filter @css/api contract:coverage`
- after `pnpm --filter @css/shared build` and `pnpm --filter @css/api build`: `pnpm --filter @css/web exec playwright test e2e/distribution.spec.ts e2e/phase3-journey.spec.ts e2e/expenses.spec.ts e2e/dashboard.spec.ts --repeat-each 3 --workers 1`
- `pnpm --filter @css/web exec playwright test e2e/a11y.spec.ts`
- `pnpm e2e` once, whole, before the pull request

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Every defect the tests found is fixed with a test, or was asked as a business-rule change

## Progress
- **Branch:** `chore/phase3-test-consolidation`
- **Updated:** 2026-12-08 20:45
- **Next:** C4: `ae-test` (full, done in U6) and `ae-review --range 608910cb..HEAD` with the whole-branch `ae-check.mjs`, then finish the plan
- **Reviewed through:** C3 at 8787cea5
- **Uncommitted:** none
- **Notes:** the owner's decision of 2026-12-08: every defect the new tests find is fixed in this task; a change to a business rule is asked first.
- **Notes (U1):** one defect found and fixed: the payment methods were not on the settings page's editable lists, against BR-136, O-22 and BR-213; `payment_method` is now in `EDITABLE_LISTS` (cash stays as a system entry), proven by `payments.test.ts` "takes the methods the admin keeps on the list, and keeps cash on it". Already proven, so cited by U2 rather than added: BR-128 (`payments.test.ts` "is submitted on an own application and verified once..."), BR-129 and the fund on the account (`project-account.test.ts` "matches the figures worked out by hand"), BR-133 (`finance-lists.test.ts` "gives each project's budget..." and `budget-ledger.test.ts` "approves on a zakat project only..."), BR-347 (`constraints.test.ts` "reverses a row at most once"). Added: BR-132 in the ledger list test, BR-137 in `expense-claims.test.ts` "holds several claims of one volunteer in one session...", BR-229 in `test/api/payments-record-only.test.ts`, the other-volunteer reach in `expense-claims.test.ts` "keeps a claim, its items, its payment and its voucher photo from another volunteer of the same session", the voucher and reconcile refusals in `payments.test.ts`.
- **Notes (C1):** review T2, three reviewers, no P0 or P1. Fixed: the payment method test restores the list in a finally (a method a payment names can only be switched off, never deleted), the ledger row's time compared with the stored row, every money write pinned in `payments-record-only.test.ts`, the owner's voucher submit as a positive check, and the settings intro now says only the expense categories and issue types are copied to new projects. Left: the name denylist of the registry test stays beside the pinned list.
- **Notes (U2):** the register names a test for every built Phase 3 rule: tested 93, deferred 18, untested 0. A read-only audit of the 32 Phase 3 operations found 13 without a refusal of the wrong caller; the cases were added in `dispatches`, `stock-account` and `expense-claims` `.test.ts`. A volunteer with no assignment is refused the own dispatches and a receipt with 403 (the receive right comes only with an assignment), not 404. A first coverage run reported 11 Phase 2 operations unanswered because database tests ran beside it and emptied its folder; it is run again alone at C2.
- **Notes (C2):** review T1, no findings above P3; the own-read status asserted and a local renamed. `contract:coverage` run alone: 290 of 290 operations answered, API 659 passed and 1 skipped, database 1978 passed. Every test name the new register lines cite was checked to exist. A side run of database tests sets `CONTRACT_COVERAGE_DIR` to a scratch folder so it never empties the coverage run's.
- **Notes (U3):** the offline test opens today's list with the network on and cuts it there, as a volunteer reaches the gathering, so the waiting list comes from the page already open; the rows are kept on the phone without "পাঠানো হয়েছে" and both reach the office within 30 s of the network's return. No defect found. `distribution.spec.ts` on the mobile project, `--repeat-each 3 --workers 1`: 6 of 6 passed.
- **Notes (C3):** review T1: the balanced close's "no reason asked" check ran after the dialog had closed, so it could not fail; the reason field shows only after the server refuses an unbalanced account, so the proof is now the first confirm closing the dialog, the state reading বন্ধ and the summary's alerts reading "খোলা সতর্কবার্তা নেই". The courier fields always show (filled from the profile when it keeps an office), so they are filled with no branch. `distribution.spec.ts` mobile, `--repeat-each 3 --workers 1`: 6 of 6 passed.
- **Notes (U4):** the journey runs on the mobile project (its fake camera takes the group photo) with the office's steps on desktop contexts; the shared steps (`distributionProject` taking the people's names, `accountOf`, `sentClaim`, `verifiedAsClaimed`, `paidClaim`, the demo accounts of volunteer 15) moved to `e2e/support/distribution.ts`, and `distribution.spec.ts` and `expenses.spec.ts` use them. Every dashboard figure matched the work on the first run: no defect. `phase3-journey.spec.ts` and `distribution.spec.ts` mobile, `--repeat-each 3 --workers 1 --retries 0`: 9 of 9 passed; `expenses.spec.ts` on both projects: 7 passed, 3 skipped by width.
- **Notes (U5):** one sweep test per language makes a project with volunteer 3 and one claim through the API, sweeps the volunteer's receive, distribution, expenses and claim pages, then as the Head the accounts tab, the claim review page, `/admin/finance`, `/admin/alerts` and the demo iftar session's summary. 0 violations on both projects in both languages, no fix needed. `ae-run` joins its arguments into a shell line, so a `--grep` with `|` or spaces breaks; run a test by `file:line` instead.
- **Notes (U6):** the whole `pnpm e2e` (376 tests: 304 passed, 69 skipped, 3 failed in other areas, passing alone) showed in its server log the alerts list answering 500 under load: its transaction outlived the 5 s default. Fixed with `boundedRead` and a 503 declared on both alerts lists, proved by a test that holds the table from the harness's own connection (it failed with 500 before the fix). STATUS carries the run, the two defects fixed and three open points for the owner (the lockout counter's window in AUTH.md against the code, the stock account's plain read transactions, journey 6 on WebKit).
