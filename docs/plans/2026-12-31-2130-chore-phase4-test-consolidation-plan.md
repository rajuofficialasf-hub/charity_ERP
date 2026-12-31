---
title: Phase 4 test consolidation (T4.6)
type: chore
status: in-progress
source: plan
date: 2026-12-31
doc_review: 2026-12-31
---

# Phase 4 test consolidation (T4.6)

## Goal
Before the Phase 4 gate (T4.7), every testable Phase 4 rule is proven by a test that runs, or is marked as waiting for the dawah module of Phase 5. The journeys of the gate are asserted end to end in a browser, including the steps that are still missing. Every Phase 4 screen passes the axe check in both languages. A ZAP baseline scan exists, has run once, and its result is recorded.

## Problem
T4.1 to T4.5 built five project types, but the register has not caught up. `node scripts/check-rules.mjs --phase 4` on 2026-12-31 reports:
- 89 rules tested, 12 deferred and 33 untested.
- Most of the untested and deferred ones have tests that prove them. The register lines are missing, or lack the ` — passing (` form. Some still say "deferred to Phase 4, feature not built".
- A few rules have a real gap: the paid volunteer's read of the project's applications (BR-120) and the activity types (BR-125).
- Several M12 rules belong to the dawah module (classes, attendance, call log), which is Phase 5 and not built.

Some steps of the gate's journeys are not asserted in a browser:
- a second volunteer is refused an allocated animal (journey 10);
- payment waits for a passed final exam (journey 9);
- the Procurement Team raises an issue and solves a paid volunteer's (journey 8).

The axe sweep misses several Phase 4 screens:
- the house pages, the issue pages and the self-reliance panels;
- the fund-source tab, the animal allocation on the profile, and the main dialogs.

No ZAP baseline was ever set up, though TEST_STRATEGY §9 asks for it at the Phase 3 and Phase 4 gates.

## Requirements
- **R1** Every Phase 4 rule is tested in the register's form, or deferred with a named task and the reason. The rule check reports no untested Phase 4 rule.
- **R2** BR-120 (the paid volunteer reads every application of the project and edits nothing; both sections when also the Local দায়ী) is proven by an integration test.
- **R3** BR-125 (one activity model with its types and recorded fields) is proven by a test.
- **R4** Journey 10: in the browser, an animal allocated to one volunteer is not offered to another. The API refuses it with `animal.already_allocated`.
- **R5** Journey 9: in the browser, the support payment is not offered while the family has no passed final exam. A verified voucher refuses a change.
- **R6** Journey 8: in the browser, a Procurement Team member raises an issue, and solves an issue a paid volunteer raised.
- **R7** The axe sweep covers every Phase 4 screen in Bengali and English, on the phone and the computer projects.
- **R8** A ZAP baseline scan of the web origin on the local staging copy has a script, a file of accepted warnings with reasons, and a runbook entry. It has run once and its result is recorded.
- **R9** BR-126 records the owner's decision: the tick-and-save list is the pattern of today's distribution; construction progress and field visits keep one form per house or application; classes and follow-ups come with Phase 5.
- **R10** The gate's other runs are recorded in STATUS and TEST_STRATEGY: drift, contract coverage, the authorization matrix and the E2E journeys. k6 is recorded as run before each project type's field rollout.

## Scope
- In: the register, tests that prove built behaviour, the three E2E steps, the axe sweep, the ZAP baseline, the doc tidying left from T4.5. The doc tidying covers the stale Phase 4 UAT line in STATUS's known issues, and the plan files of merged work still marked `in-progress` or `ready`.
- Out: new features, including tick lists for construction or visits, and anything of the dawah module. Out too: an authenticated ZAP scan of the API, the k6 run (at each rollout), and the UAT scripts and sign-off (T4.7).

## Key decisions
- **BR-126 as the owner decided on 2026-12-31** ("আলাদা ফর্মই থাকুক"): construction and visits keep a form per record, because each house or visit has its own photos, stage and recommendation. Recorded as D-241. Governs R9.
- **ZAP baseline now** ("এখনই, baseline"): a passive, unauthenticated baseline of the web origin; an authenticated API scan later with Phase 6 hardening. Recorded in D-241. Governs R8.
- **k6 at rollout** ("রোলআউটের সময়"): Phase 4 adds no new distribution-day load; ROLLOUT_PLAN runs k6 before each project type goes to the field. Recorded in D-241. Governs R10.

## Technical decisions
- **The register is edited by hand, checked by the script.** `scripts/check-rules.mjs` checks the files, not the test names. A small throwaway grep confirms each `file::name` before the commit; nothing is added to the repository for it.
- **Self-reliance data for axe comes from the E2E helpers.** `apps/web/e2e/support/self-reliance.ts` (`approvedSelfReliance`, `passedSelfReliance`) supplies it, as the journey spec does; no new demo seed. The house, issue, Qurbani and safe water pages use the demo sessions `GHR`, `QRB` and `SWT`.
- **ZAP runs from its container.** It runs from `ghcr.io/zaproxy/zaproxy`, pinned to a released version and its digest in the script and the CI step, the version recorded with the result (Apache-2.0, a dev and CI tool, never a dependency of a package). It runs `zap-baseline.py -c infra/zap/rules.tsv -I`: without `-I` the scan exits 2 on a warning; with it, only a FAIL rule (exit 1) or an error fails the run, and the WARN rows are written to the report. The target is the web origin of the local staging copy, which the CI job "Production images and staging drill" already starts. The scan is added there as a step, so it runs on every pull request.
- Tests name behaviour, never rule ids (`ORG-CMT-10`); the ids stay in the register (TEST_STRATEGY §7).

## Implementation units

### U1. The register, BR-126 and the doc tidying
- **Goal:** every Phase 4 rule with a proving test has its register line in the passing form; the dawah rules are deferred to T5.1; D-241 is written.
- **Requirements:** R1, R9
- **Files:** `docs/BUSINESS_RULES.md`, `docs/DECISION_LOG.md`, `docs/STATUS.md`, the plan files under `docs/plans/` whose front matter says `in-progress` or `ready` while their branch was merged into `develop` (checked with `git log origin/develop` for their branch's pull request): set to `done`, or to `superseded` with a line saying by what
- **Approach:** as U2 of `docs/plans/2026-12-08-1642-chore-phase3-test-consolidation-plan.md`:
  - Fix the form of the lines of BR-392, 393, 395, 398, 399 and 400.
  - Add lines for BR-371, 372, 373, 385, 394, 142, 143, 146, 156 and 401 to 412.
  - Replace the stale deferred lines of BR-123, 124, 144 and 147 to 151.
  - Give BR-160 its tested part and T5.1 for the class screens; defer BR-152, 154, 155, 158, 159 and 161 to T5.1.
  - Give BR-126 its distribution line and the D-241 note.
  - Leave BR-120, BR-125 and BR-150 for U2. In STATUS, replace the stale Phase 4 UAT known-issue line with its outcome (fixed in PRs #136, #138, #139 and #140).
- **Tests:** none (documents); `node scripts/check-rules.mjs --phase 4 --report-only` and `pnpm docs:check`
- **Done when:** the rule check lists only BR-120 and BR-125 as untested in Phase 4.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U2. The paid volunteer's read and the activity types
- **Goal:** prove BR-120 and BR-125, and add the donor refusal of the Media and Procurement Teams for BR-150.
- **Requirements:** R1 (BR-150's donor refusal, which U1 leaves to this unit), R2, R3
- **Files:** `apps/api/test/integration/applications.test.ts` or `house-workers.test.ts`, `apps/api/src/applications/activities.spec.ts` (new) or `apps/api/test/integration/constraints.test.ts`, `apps/api/test/integration/donors.test.ts`, `docs/BUSINESS_RULES.md`
- **Approach:** follow the existing cases in `applications.test.ts` ("gives a paid volunteer of the project another volunteer’s application …"). First confirm how a paid volunteer reads the project's applications (the phone's sets, `GET /applications/:id`). If the code does not let them read every application of the project, or lets them edit, **stop and report it to the owner**; this unit does not change behaviour.
- **Tests:**
  - integration:
    - a paid volunteer reads an application of the project another volunteer brought;
    - is refused a change (403);
    - a paid volunteer who is also the Local দায়ী reads both sections;
    - another project's application is 404;
    - the Media and Procurement Teams are refused the donor list.
  - unit or integration: the activity types of the code equal the database check, and an activity records its application, type, stage, actor, time, files, comment and status.
- **Done when:** BR-120, BR-125 and BR-150 have passing register lines (this unit writes those three).
- **Depends on:** U1 (the register edits come one after the other)
- **Size:** M
- **Risk area:** none
- **Status:** done

### U3. Journey 10: an allocated animal stays with its volunteer
- **Goal:** the Qurbani journey asserts the exclusivity.
- **Requirements:** R4
- **Files:** `apps/web/e2e/qurbani.spec.ts`, `apps/web/e2e/support/qurbani.ts`
- **Approach:** extend the existing journey after the RPM gives the cow on the volunteer's profile.
- **Tests:**
  - e2e: on a second volunteer's profile of the same session (`/admin/volunteers/:id?tab=work`), the dialog "পশু বরাদ্দ" does not list the given cow. A direct `PUT` of that animal for the second volunteer through the API answers 409 `animal.already_allocated`.
- **Done when:** the spec passes three times in a row (`--repeat-each 3 --workers 1`).
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U4. Journey 9: the payment waits for the exam, and a verified voucher stays
- **Goal:** the self-reliance journey asserts the exam gate and the lock.
- **Requirements:** R5
- **Files:** `apps/web/e2e/self-reliance.spec.ts`, `apps/web/e2e/support/self-reliance.ts`
- **Approach:** an approved family with no exam (`approvedSelfReliance`) opened on its review page and on the session's account tab.
- **Tests:**
  - e2e:
    - before a passed final, the account tab's support list and the review page offer no payment for the family;
    - the payment API answers 409 with the exam's code;
    - after the voucher is verified, a change to it through the API is refused, and the screen shows "আর বদলানো যাবে না".
  - The exact labels and codes are read from the existing screens and `errors.json` during the unit.
- **Done when:** the spec passes three times in a row.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. Journey 8: the Procurement Team raises and solves
- **Goal:** the issue journey has the Procurement Team raise an issue and solve a paid volunteer's.
- **Requirements:** R6
- **Files:** `apps/web/e2e/house-issues.spec.ts`, `apps/web/e2e/support/houses.ts`
- **Approach:** the existing spec's steps, signed in as the demo Procurement member of `GHR`.
- **Tests:**
  - e2e:
    - the Procurement member tells an issue on the session's সমস্যা tab;
    - a paid volunteer's issue (raised through the API as that volunteer) is given to the Procurement member, who solves it with a comment from their home;
    - the issue shows as solved to the RPM.
- **Done when:** the spec passes three times in a row.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U6. The axe sweep over the Phase 4 screens
- **Goal:** every Phase 4 screen passes axe in both languages on both projects.
- **Requirements:** R7
- **Files:** `apps/web/e2e/a11y.spec.ts`, `apps/web/e2e/support/admin.ts` if a helper is needed
- **Approach:** the existing `signInAs` and `sweep` of `a11y.spec.ts`, finding sessions by code and records by number.
- **Tests:**
  - e2e (axe):
    - `GHR`'s construction tab, a house's review page with its panels and the progress dialog;
    - the volunteer's today's construction and issues pages;
    - the session's issues tab with an open issue;
    - a self-reliance review page with the zakat, দায়ী, exam and evidence panels, the volunteer's placard form and the account tab's support list;
    - the profile's help tab with an exam and a follow-up;
    - `/admin/finance?tab=fund_sources`;
    - a volunteer's animal allocation and its dialog, and the animal detail;
    - the donor import report and the message dialog.
  - Each in `bn` and `en`. A violation is fixed in the screen, never excluded.
- **Done when:** the sweep passes on the `mobile` and `desktop` projects.
- **Depends on:** none
- **Size:** L
- **Risk area:** none
- **Status:** done

### U7. The ZAP baseline
- **Goal:** a baseline scan of the web origin runs locally and in CI, with its accepted warnings explained.
- **Requirements:** R8
- **Files:** `infra/scripts/zap-baseline.sh` (new), `infra/zap/rules.tsv` (new), `.github/workflows/ci.yml` (a step in the staging drill job), `docs/ops/RUNBOOK.md`, `docs/testing/TEST_STRATEGY.md`, `docs/security/SECURITY_POLICY.md`
- **Approach:** new to this repository. The script takes the target address, runs the ZAP container on the same Docker network, writes the HTML and Markdown reports under `test-results/zap/`, and exits non-zero only on a FAIL rule. In CI it runs after the drill's smoke test against the drill's web origin, with the reports uploaded as an artifact. Each IGNORE or WARN row in `rules.tsv` carries its reason. A real finding is fixed in Caddy or the app; if the fix is not small, it is reported to the owner instead.
- **Tests:** the script runs once against the local staging copy (read-only scan); `pnpm infra:check` still passes; the CI step passes on the pull request.
- **Done when:** the first run's result is recorded in TEST_STRATEGY and STATUS.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done (the CI step is proven on the pull request)

### U8. The whole run and its report
- **Goal:** the gate's runs are executed and recorded.
- **Requirements:** R1, R10
- **Files:** `docs/STATUS.md`, `docs/testing/TEST_STRATEGY.md`, `docs/BUSINESS_RULES.md`
- **Approach:** as U6 of the Phase 3 plan: typecheck, lint, the unit, API and database tests, `contract:coverage`, the drift test and the authorization matrix (regenerated if stale). Also the changed E2E specs locally; the whole E2E on CI. Plus `node scripts/check-rules.mjs --phase 4`.
- **Tests:** the commands above.
- **Done when:** the rule check shows no untested Phase 4 rule, and the figures are in STATUS.
- **Depends on:** U1, U2, U3, U4, U5, U6, U7
- **Size:** S
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (scores: one by one 2, grouped 7 + 2 = 9, all at once 5)
- **Signals:** N 8, L 1,150, R 0, Fd 1, C 2, P 1
- **C1** after U1: a foundation unit (U2 and U8 build on the register it writes)
- **C2** after U7: a new pattern (the ZAP scan and its CI step); U2 to U7 come to about 950 lines, under the size limit
- **C3** after U8: end

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`
- `node scripts/check-rules.mjs --phase 4 --report-only`
- In `apps/api`: `npx vitest run --project api`, and `npx vitest run --config vitest.db.config.mts test/integration/<changed files>`, then the whole database project
- `pnpm --filter @css/api contract:coverage`; `pnpm --filter @css/api authz:matrix` if the matrix test fails
- In `apps/web`: `npx playwright test e2e/qurbani.spec.ts e2e/self-reliance.spec.ts e2e/house-issues.spec.ts --repeat-each 3 --workers 1`, and `npx playwright test e2e/a11y.spec.ts`
- `sh infra/scripts/zap-baseline.sh <local staging web origin>`; `pnpm infra:check`

## Risks and rollback
- A test may show that built behaviour breaks a rule, for example BR-120. Stop, report it to the owner, and leave the rule untested with a note; no behaviour change in this task.
- The ZAP step could make CI flaky. It fails only on FAIL rules, and its WARN rows are listed. If the container cannot be pulled in CI, the step is reverted and the local run stays recorded.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `test/phase4-test-consolidation`
- **Updated:** 2026-12-31 23:10
- **Next:** C3, then the owner's word on the push and the pull request
- **Reviewed through:** C2 at a60e08f9 (tier T2, two reviewers: the ZAP rules file unreadable to ZAP's user under the drill's umask 077, fixed; the দায়ী's section of BR-120 waits for T5.1; the card's 0.06 stays apart from the theme token because dark mode keeps 0.08)
- **Uncommitted:** none
- **Notes:** the owner said "শুরু করো" on 2026-12-31 after the plan; the three decisions (ZAP baseline now, a form per record for construction and visits, k6 at each rollout) were answered in chat the same evening. A paid volunteer on no project gets 403, not 404, for an application (they hold no permission at all); BR-120's second section is the দায়ী's class section, left to T5.1. The allocation path takes the person's user id (`GET /volunteers/:id` gives `userId`), not the volunteer id the search returns. The run's project code was three random letters and met an earlier code of the same run (`project.series_code_taken` in the zakat test): it is now six. U5 follows the paid volunteer's issue through the API as that volunteer, and the Procurement member solves it without being given it, as the rule allows. ZAP reaches the copy by its host name mapped to the host (`--add-host …:host-gateway`), not by joining its Docker network; the drill runs the scan itself with `DRILL_ZAP=1`, so the drill still takes the copy down. First scan of the local staging copy: 0 FAIL, 3 WARN (CSP only `frame-ancestors`, no Permissions-Policy, no cross-origin isolation headers, though SECURITY_POLICY §7 lists the full policy: not a small fix, as the full CSP can block the UI's inline styles and the policy governs the camera and the GPS; put to the owner), 5 IGNORE, 60 PASS. The axe sweep of U6 found the secondary grey on a ticked row at 4.47:1 (MUI's selected strength 0.08 on white): the template's light palette now takes 0.06 (4.58:1) for table rows and the card list, dark mode unchanged; an issue open beside the list is a dialog that hides the page heading, so it is scanned as a dialog.
