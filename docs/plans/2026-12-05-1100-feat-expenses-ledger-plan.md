---
title: Volunteer expenses, payments and the project budget ledger (T3.2)
type: feat
status: in-progress
source: brainstorm
date: 2026-12-05
doc_review: 2026-12-05
---

# Volunteer expenses, payments and the project budget ledger (T3.2)

## Goal

The department keeps each project's money in the ERP:
- A volunteer claims their operational expenses with vouchers, an official verifies the claim, and the payment the accounts team made is recorded once with its transaction id.
- Each project shows planned, used and remaining money from a ledger that can be reconciled at any time.
- The cost per beneficiary and the volunteers' expenses are shown apart.
- The Finance Team reads and exports every project's accounts without changing anything.

## Problem

Phase 3 runs the Winter and Iftar pilot. On a distribution day volunteers spend their own money on decoration, transport, food, photocopies and banners, and today those claims and their bKash payments live outside the ERP.

The project budget exists only as planned figures:
- T3.1 posts the cost of each distributed application to the ledger's spent bucket.
- Nothing posts the allocation or the approvals.
- Nothing shows the account.

The tables (`budget_ledger`, `fund_sources`, `expense_claims`, `expense_items`, `payments`, `vouchers`) and the permissions (`expense.claim.submit`, `expense.claim.verify`, `payment.record`, `voucher.submit`, `voucher.verify`, `budget.view`, `ledger.view`, `fund_source.manage`, `export.finance`) exist since T1.2 and T1.8. The rules BR-128 to BR-141 are approved (BD-29, BD-30, BD-31, O-14, O-22, O-24).

## Requirements

### The ledger

- **R1** Every money movement of a project is its own ledger row: project, application if any, fund source if any, bucket, amount, what it refers to, who and when. A row is never changed or deleted; a correction is a new row that reverses the old one (BR-132).
- **R2** The buckets are Allocated, Approved, Spent/Distributed, Beneficiary Support, Advance, Actual Expense, Voucher Submitted, Voucher Verified, Returned, Volunteer Expense Claimed and Volunteer Expense Paid. Remaining is computed: Allocated − Spent, and the reports also show Allocated − Approved (BR-128, BR-129).
- **R3** The Allocated bucket follows the project's planned budget (target beneficiaries × cost per beneficiary). Setting the budget at setup writes it, and a later change to either figure writes the difference.
- **R4** An application's approval writes the project's cost per beneficiary to Approved. A move out of approval (back to review, a cancel, a transfer that undoes it) writes the reversing row, so Approved always equals the approved applications × their cost.
- **R5** A completed distribution keeps writing Spent once per application (built in T3.1). An application closed as "not distributed" writes nothing (BR-140).
- **R6** Advance and Actual Expense stay two buckets. Returned = Advance − Actual Expense, written on reconciliation (BR-130).
- **R7** The projects that already run when this ships get their Allocated and Approved rows written once, so their accounts start correct.

### Fund sources and zakat

- **R8** Every project has exactly one fund source (zakat, sadaqah, general donation or a specific donor's fund), whose amount is the planned budget; every cost of the project is charged to it, and the reports show the account per fund source (BR-133).
- **R9** On a project whose whole fund is zakat, an application can be approved only when its zakat decision is "eligible". Otherwise the approval is refused with a message that names the reason. The check is built now and has effect once the zakat section of Phase 4 exists.
- ~~**R10**~~ (dropped: a project holds one fund only, so no project mixes zakat with other money; owner in chat, 2026-12-05)

### Volunteer expense claims

- **R11** A volunteer, a Local দায়ী or a paid volunteer assigned to an active project submits an expense claim on the phone, with a network connection (not offline). The claim is itemized by category, each item with an amount and a voucher photo. An item without a voucher carries the reason in its description (BR-137).
- **R12** The categories come from the admin's expense category list. Each project ticks which of them apply in its setup (all ticked at first), and a claim offers only the project's categories.
- **R13** A volunteer may make several claims on a project. Each claim writes its total to Volunteer Expense Claimed when submitted.
- **R14** The Project Executive, the RPM and the PM decide a claim within their reach. Each decision is audited:
  - **verify:** with each item's amount as claimed, or lowered with a reason. Verifying corrects Volunteer Expense Claimed to the verified total;
  - **send back for correction:** with a reason. The volunteer edits the claim and sends it again;
  - **reject:** with a reason. A rejected claim is reversed out of Volunteer Expense Claimed.
- **R15** The volunteer sees their claims with each state, the verified amounts and the reasons, and is told by a notice when a claim is verified, sent back, rejected or paid.

### Payments

- **R16** After verification an official (PM, RPM or Project Executive) records the payment the accounts team made. The ERP never pays (O-22).
- **R17** The payment record holds the date, the amount, the method from the admin-editable list (bKash, Nagad, Rocket, bank transfer, cash) and the transaction id (not needed for a cash payment), with an optional copy of the confirmation (BR-136, BR-138).
- **R18** The amount must equal the claim's verified total, and a claim is paid once. A second payment on the same claim is refused, and a transaction id already used anywhere is refused (BR-134).
- **R19** Recording a payment is idempotent: a repeat of the same request (the same idempotency key) answers with the first result and writes nothing again.
- **R20** A payment writes Volunteer Expense Paid, and the claim reads "paid".
- **R21** The beneficiary support payment (self-reliance) and the advance (safe water) can be recorded through the API with the same rules (unique transaction id, idempotency, their buckets), and their reconciliation writes Returned. Their screens come with the Phase 4 projects; their buckets show in the account now.
- **R22** Voucher Submitted and Voucher Verified are written when a voucher of a project is submitted and verified, so the Phase 4 vouchers land in the account without a change to the ledger.

### The accounts screens

- **R23** Each project session gets a tab "হিসাব" (accounts) for the officials who hold `budget.view` or `ledger.view`. It shows:
  - the budget card: planned, used, remaining;
  - the per-beneficiary cost and the volunteers' operational expenses as two separate lines, never added together (BR-131);
  - the buckets, and the account per fund source;
  - the expense claims with their decisions and payments;
  - the ledger rows.
- **R24** The session's summary page shows a small budget card (planned, used, remaining) to the same officials.
- **R25** The Finance Team has its own page listing every project's budget, claims, payments and vouchers, with filters and export to CSV, Excel and PDF through the export service. The Finance Team never enters, edits, verifies or records anything; every write refuses it (BR-139).
- **R26** Every money screen works at 360 px. The volunteer's claim screens are phone-first.

### Closing a project

- **R27** A project cannot be closed while one of its expense claims is submitted, sent back, or verified and unpaid. The close page lists those claims, so no volunteer is left unpaid.

## Scope

- **In:**
  - the ledger and its writers (approval, the reversal of an approval, distribution, claims, payments, vouchers, advance and its return, the budget changes);
  - the opening rows of running projects;
  - the fund-source report and the zakat check;
  - the volunteer's expense claims (online) with vouchers;
  - the office's decisions and payment records;
  - the beneficiary support and advance payments through the API;
  - the "হিসাব" tab, the summary's budget card and the Finance Team's page with exports;
  - the close guard;
  - the notices `expense_claim_submitted`, `expense_claim_verified` and `expense_claim_paid` (plus the send-back and the rejection);
  - the OpenAPI contract, the rules, the decision log and the Phase 3 UAT script.
- **Out (not now):**
  - the budget alert above 90% of use (BR-141): T3.3 with the project dashboard and the monitoring alerts;
  - offline expense claims (the owner's answer: online only);
  - the screens for beneficiary support payments, advances and vouchers: the Phase 4 project workflows;
  - the zakat section of the form and the eligibility decision: Phase 4 (T4.3);
  - paying through the ERP (O-22);
  - the accounts team entering payments itself (O-24; a grantable permission later);
  - a general accounting ledger (constitution §4).

## Key decisions

All of these were made by the owner in chat on 2026-12-05 and are to be recorded as D-212.

- **One fund per project:** a project has exactly one fund source and every cost is charged to it (owner in chat, 2026-12-05, after the brainstorm). Governs R8, R9.
- **Zakat strict on a zakat project:** approval needs the "eligible" zakat decision where the project's fund is zakat. Governs R9.
- **Expense claims online only:** claims are usually written after the distribution day; no outbox and no photo queue for them. Governs R11.
- **Verify, send back or reject, item amounts lowered with a reason:** a small mistake does not force a whole new claim. Governs R14.
- **"হিসাব" tab in each session, and a page of its own for the Finance Team:** the accounts of one project where its officials work, and every project in one place for the viewers. Governs R23 to R25.
- **The payment equals the verified amount, once:** the account always balances; a different amount is refused. Governs R18.
- **A voucher photo is expected but not forced:** an item without one carries the reason, and the office sees which items have none. Governs R11.
- **Beneficiary support and advance as ledger rules and API now, screens in Phase 4:** the ledger is designed once. Governs R21, R22.
- **The close waits for every claim to be settled:** no volunteer is left unpaid when a project becomes read-only. Governs R27.
- **Categories ticked per project from the admin's list:** one set of names across reports; new categories are added by the admin. Governs R12.
- **Nobody decides or pays their own claim** (owner in chat, 2026-12-05, plan review): the claimant of a claim may not verify, send back, reject or record the payment of it, and the submitter of a voucher may not verify it, as an application's creator may not approve it. Governs R14, R16, R22.
- **A cash payment needs no transaction id** (owner in chat, 2026-12-05, plan review): cash joins the method list; every other method needs its id. Governs R17, R18.
- **The fund's kind is fixed at the first approval** (owner in chat, 2026-12-05, plan review): until a project's first application is approved the PM may change the fund's kind; after it only the amount follows the budget. Governs R8, R9.

## Technical decisions

- **Stack profile unchanged** (ST-40, ST-43): every piece is already in the profile in `CLAUDE.md`, and no dependency is added.
  - PostgreSQL through Prisma, with hand-written `down.sql`.
  - Express routes through `defineRoute`.
  - The storage adapter for voucher and payment-copy files.
  - `exceljs` and the Chromium PDF of the export service.
  - pg-boss only through the existing notify queue.
- **Append-only ledger, already enforced in the database** (BR-132):
  - The init migration has the trigger `budget_ledger_append_only` (refuses `UPDATE` and `DELETE`), `budget_ledger_no_truncate`, and the bucket CHECK with the eleven buckets; `apps/api/test/integration/triggers.test.ts` proves them. They stay as they are.
  - U2 adds `reverses_id` (a unique foreign key to the same table, so a row is reversed at most once), `note`, and `amount <> 0`, and widens `budget_ledger_reference_type_check`.
  - A correction is a new row whose `reverses_id` points at the row it cancels. A negative amount appears only on a reversing or difference row.
  - Remaining, Allocated − Approved and Returned to date are computed when the account is read, never stored.
- **What each row refers to** (`reference_type`, `reference_id`):
  - Allocated: `project`, the project.
  - Approved: `application`, the application (a new type).
  - Spent: `activity`, the handover activity (as T3.1 writes it).
  - Volunteer Expense Claimed: `expense_claim`, the claim.
  - Volunteer Expense Paid, Beneficiary Support, Advance, Actual Expense, Returned: `payment`, the payment.
  - Voucher Submitted and Verified: `voucher`, the voucher.
  - The opening rows: `opening`, the project (a new type).
  - A reversing row takes the reference of the row it reverses.
- **Money stays in BigInt paisa in code** (`packages/shared/src/projects/budget.ts`) and `Decimal(14,2)` in the database. The API sends decimal strings. The bucket math (the account from a list of rows) is one pure function in `@css/shared`, used by the API and the web, never computed twice (constitution §13). The database view `project_budget_summary` of the init migration computes the same sums; it stays, and a test proves `accountOf` and the view agree on the same rows.
- **Approved is reconciled per application, not posted per transition.** `syncApproved(tx, scope, actor)` in `apps/api/src/services/budget-ledger.ts`:
  - It runs after every engine move (beside the side effects in `WorkflowEngine`), after the project close and reopen (`closeProjectApplications`, `reopenProjectApplications`), and after a report decision that moves an application.
  - An application "holds" its approval while its state is approved, implementation or completed, while it has a Spent row, or when the close closed it with a handover outcome (distributed, partial).
  - What it holds: its Spent sum once delivered, otherwise the project's current cost per beneficiary (nothing while the cost is unset or 0). When the net Approved differs, the open Approved rows are reversed and the amount posted again, so a change of the cost reprices the undelivered approvals and a delivered one keeps what was spent on it (C2 review).
  - One reconciliation of a project runs at a time (a transaction-scoped advisory lock per project).
  - This covers approve, the pull from the waitlist, bulk approval, a shortage back to the waitlist, a confirmed death, a change of the cost, the close of an undelivered application and the reopen, in one rule.
  - `syncBudget` runs `syncAllocated` and then `syncApproved` for the whole project wherever the cost, the target or the project's state changes.
  - The template effect `ledger.post:approved` becomes a built effect that calls it, so the audit no longer lists it as pending.
- **Allocated follows the planned budget by difference:**
  - `syncAllocated(tx, projectId, actor)` writes `planned − net Allocated` whenever the cost or the target changes: in `replaceFundSources` (`apps/api/src/services/project-setup.ts`) and in the project create and update of `apps/api/src/services/projects.ts`.
  - It writes nothing when the two are equal.
- **One fund source per project** (owner, 2026-12-05):
  - `fundSourcesSchema` takes at most one entry. The setup check asks for exactly one, whose amount equals the planned budget (`packages/shared/src/projects/setup.ts`, `setup-check.ts`).
  - The account per fund source groups each project's rows under the project's one fund. Rows need no fund id of their own, so the Spent rows T3.1 wrote need no backfill (the append-only trigger forbids one anyway); the column stays for later use.
  - The fund is updated in place: its id stays, its kind, label and amount change (`replaceFundSources` no longer deletes and re-creates it, which the ledger's foreign keys would refuse).
  - Its kind may change only until the project's first approval (owner, plan review); after that the setup refuses a change of kind with `project.fund_source_locked` (409), and the amount follows the planned budget.
  - The existing guard `zakat.eligible_if_zakat_fund` (`apps/api/src/workflow/guards.ts`) already refuses an approval on a project whose fund is zakat unless the decision is "eligible". It is kept, given its own refusal message and tested.
- **Opening rows by a data migration** (R7):
  - A second migration inserts the Allocated row of every project with a cost and a target, and the Approved rows of every application that holds its approval. Every row it writes has `reference_type = 'opening'`.
  - Its `down.sql` first writes each opening row still standing again under the writers' own reference (the project for Allocated, the application for Approved), so every account reads as before, then deletes the opening rows and their reversals with the append-only trigger off, in the one transaction of the down (C2 review).
  - A project without a cost or a target gets no Allocated row; it gets one when its budget is set.
  - The Spent rows of T3.1 already exist and stay.
- **Expense claim states:** `draft → submitted → (returned → submitted)* → verified → paid`, or `submitted → rejected`. The existing `expense_claims_status_check` (submitted, verified, paid, rejected) is dropped and recreated with draft, submitted, returned, verified, paid and rejected; the default becomes `draft`.
  - The Volunteer Expense Claimed bucket takes +total at each submit.
  - A send-back or a rejection writes the reversing rows of the open Claimed rows.
  - A verification with lowered items writes the difference (verified − claimed). So the bucket always equals the totals of the claims that are submitted, verified or paid.
  - Each item gets `verified_amount` and `verified_reason`. A CHECK keeps `0 <= verified_amount <= amount` (the existing `expense_items_amount_check` keeps `amount > 0`) and requires the reason when the amount is lowered. A verifier can lower an item, never raise it.
  - There is no "verified" bucket: the account's verified figure is the sum of `verified_total` of the verified and paid claims, read with the buckets.
  - The draft exists so voucher photos can be uploaded against the claim. The record kind `expense_claim` and the file kind `voucher` already exist (`@css/shared/files`, `apps/api/src/files/records.ts`).
- **Payments:**
  - The existing CHECKs stay: `payments_type_check` (`beneficiary_support`, `advance`, `volunteer_reimbursement`), `payments_claim_check` (a claim id exactly on a `volunteer_reimbursement`), `payments_application_check` and `payments_amount_check` (`amount > 0`). The volunteer's payment is a `volunteer_reimbursement`.
  - The transaction id is normalised in the request schema before it is stored: trimmed, upper-cased, inner spaces removed, at most 64 characters. So `tx123 ` after `TX123` is the same id.
  - Cash joins the admin's `payment_method` list (`apps/api/src/services/reference-lists-sync.ts`; its Bengali label "হাতে নগদ", since "নগদ" is the Nagad service). `transaction_id` becomes nullable with a CHECK that only a cash payment may leave it empty; the unique index ignores the empty ones.
  - The existing unique indexes `payments_transaction_id_key` and `payments_expense_claim_id_key` give the two refusals. A violation is read with `isUniqueViolationOf` (`apps/api/src/core/db-errors.ts`) into `payment.transaction_id_used` and `payment.claim_already_paid` (409).
  - Recording needs an `Idempotency-Key` and runs through `IdempotencyService.runWithKey` (`apps/api/src/idempotency/`), as the transfer and bulk-review routes do. A replay answers 200 with `Idempotent-Replay`.
  - An advance is reconciled once with its actual expense. That writes Actual Expense, and Returned = Advance − Actual (BR-130).
- **Vouchers API now, screens in Phase 4** (R21, R22): submitting a voucher writes Voucher Submitted, and verifying it writes Voucher Verified and locks the voucher.
- **Authorization** (NE-SEC-03, TS-13): every route declares its permission and scope with `defineRoute`.
  - A volunteer's own claims use the SELF scope of `expense.claim.submit` plus a working assignment on the project (`workingTeamProjects` in `apps/api/src/access/effective.ts`).
  - The office reaches a claim through the claimant's assignment area with the filters of `apps/api/src/access/scope.ts`, as `files/records.ts` already places an `expense_claim`.
  - `budget.view` and `ledger.view` give the reads. The Finance Team holds only these two and `export.finance`, so every write refuses it. The authorization matrix and an integration test per write route prove this.
  - Nobody decides or pays their own claim (owner, plan review): a claimant who verifies, sends back, rejects or records the payment of their own claim is refused with 403 `expense_claim.own_claim`, and a voucher's submitter verifying it with 403 `voucher.own_voucher`.
  - The field mask (`apps/api/src/access/field-mask.ts`) applies to every response that carries a claimant's mobile, bank details or a payment-copy link: the claim reads, the finance lists, the account tab and the exports alike.
  - Every money write is audited with its amount and, for a payment, its transaction id: each claim step, the payment record, the reconciliation, and the voucher submit and verify (constitution §13).
- **The close guard runs for every project**, not from a template's `project_close_guards`: the workflow snapshots of running projects predate the guard and would never list it. A project with no claims passes. The refusal (409 `project.expenses_unsettled`) lists the unsettled claims.
- **Notices:**
  - `expense_claim_submitted` goes to the Project Executives and RPMs whose reach covers the claimant's assignment area (`docs/architecture/NOTIFICATIONS.md`); the others go to the claimant.
  - `expense_claim_submitted`, `expense_claim_verified` and `expense_claim_paid` join the catalogue (`apps/api/src/notifications/catalogue.ts`), with new `expense_claim_returned` and `expense_claim_rejected` notices to the claimant.
  - They are published in the claim's transaction by a new `notifications/expense-events.ts`, which copies `notifications/media-events.ts`.
  - The texts are synced by `notifications:sync`.
- **Exports:**
  - Four new lists (`project_budgets`, `expense_claims`, `payments`, `vouchers`) go in `EXPORT_LISTS` of `@css/shared/exports`.
  - Their frozen queries are added to `apps/api/src/exports/rows.ts` and their columns to `columns.ts`, under `export.finance`.
  - CSV, Excel and PDF come from the existing writers.
- **No IDs in code** (ORG-CMT-10, ORG-CMT-50): the plan's R, U, BR and D numbers stay in the plan and the docs, and the code says what they mean in words.

## Implementation units

### U1. Decision, rules and money docs
- **Goal:** The owner's decisions of 2026-12-05 and the money rules are recorded before any code.
- **Requirements:** all, as documentation
- **Files:**
  - `docs/DECISION_LOG.md`: D-212 with the Key decisions, the one-fund rule, the reconciled Approved and the close guard for every project.
  - `docs/BUSINESS_RULES.md`:
    - the enforcement and test columns of BR-128 to BR-141;
    - BR-133 says one fund per project;
    - new BRs: the claim states and their ledger rows, the payment equal to the verified total, the append-only ledger, the close waiting for settled claims.
  - `docs/MASTER_SPEC.md`: B6, one fund per project.
  - `docs/STATUS.md`: T3.1 merged as PR #92; T3.2 in progress.
- **Approach:** as D-206 to D-211 were recorded. Recheck the next free D-number on `origin/develop` at the start and again before the merge.
- **Tests:** documents only. `pnpm docs:check` and `pnpm rules:status --phase 3 --report-only` run clean.
- **Done when:** D-212 and the BRs exist, and `pnpm docs:check` passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. Ledger, claim and payment schema
- **Goal:** The database holds an append-only ledger with reversals, plus the states and columns of claims, items, payments and vouchers.
- **Requirements:** R1, R2, R13, R14, R17, R18, R21, R22
- **Files:**
  - `apps/api/prisma/migrations/<ts>_money_ledger/{migration.sql,down.sql}`
  - `apps/api/prisma/schema.prisma`
  - `apps/api/test/integration/{constraints,triggers}.test.ts` (extend)
  - the migration round-trip test where the repo keeps it
  - `docs/database/DATABASE_SCHEMA.md`, `docs/database/ERD.md`
- **Approach:** follow `apps/api/prisma/migrations/20261203150000_distribution_photos/` (header, hand-written `down.sql`, DB-MIG rules). The init migration's trigger, TRUNCATE trigger, bucket CHECK and voucher CHECKs stay untouched.
  - `budget_ledger`: add `reverses_id` (a unique foreign key to the same table) and `note`; add `amount <> 0`; drop and recreate `budget_ledger_reference_type_check` with `application` and `opening` added.
  - `expense_claims`: drop and recreate `expense_claims_status_check` with draft, submitted, returned, verified, paid and rejected; default `draft`; `submitted_at` made nullable; add `returned_reason`, `rejected_reason`, `decided_by`, `decided_at` and `verified_total`.
  - `expense_items`: add `verified_amount` and `verified_reason` with the CHECK of Technical decisions.
  - `payments`: `transaction_id` nullable with the cash CHECK; add `reconciled_at`. The type, claim, application and amount CHECKs stay.
  - `down.sql` restores every recreated CHECK to its init definition.
- **Tests:**
  - integration (api-db):
    - reversing the same row a second time is refused, and a zero amount is refused;
    - an `opening` and an `application` reference are accepted, and an unknown one refused;
    - a verified amount above the claimed one, or lowered without a reason, is refused;
    - a payment by bKash without a transaction id is refused, and a cash one is accepted;
    - `down.sql` returns the schema to what it was.
  - existing: the append-only test in `apps/api/test/integration/triggers.test.ts` and the BR-134 test in `constraints.test.ts` are extended, not duplicated.
- **Done when:** the migration applies on a fresh test database, the constraint tests pass, and `down.sql` undoes it.
- **Depends on:** none
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U3. Ledger service, the Allocated and Approved writers, and the opening rows
- **Goal:** One service writes every ledger row. Allocated follows the planned budget, and Approved follows the applications that hold an approval, also on running projects.
- **Requirements:** R1, R2, R3, R4, R5, R7, R8
- **Files:**
  - `packages/shared/src/projects/account.ts` (+ `account.test.ts`): the buckets and `accountOf(rows)`, with remaining and Allocated − Approved (the returned amount of an advance moves to U7, where the advance is reconciled).
  - `apps/api/src/services/budget-ledger.ts`: `post`, `reverse`, `syncAllocated`, `syncApproved`.
  - the callers: `apps/api/src/workflow/{effects.ts,engine.ts,registry.ts}`, `apps/api/src/applications/side-effects.ts`, `apps/api/src/services/{project-setup.ts,projects.ts,project-lifecycle.ts,status-reports.ts}` and `apps/api/src/container.ts`.
  - `apps/api/prisma/migrations/<ts>_money_opening_rows/{migration.sql,down.sql}`
  - `apps/api/test/integration/budget-ledger.test.ts`
- **Approach:** follow the effect plumbing of `ledger.post:spent` (`side-effects.ts`, `postDistributionCost`) and the rule in Technical decisions. Use set-based SQL for a whole project at close and reopen, and the single application otherwise.
- **Tests:**
  - unit (`accountOf`):
    - each bucket;
    - a reversal netting to zero;
    - remaining = Allocated − Spent, and Allocated − Approved;
    - Returned = Advance − Actual;
    - no paisa is lost.
  - integration:
    - an approval writes +cost once, and a second sync writes nothing;
    - a bulk approval and a pull from the waitlist write it;
    - a shortage back to the waitlist and a confirmed death reverse it;
    - a project close reverses the undelivered applications and keeps the delivered ones, and the reopen restores them;
    - after a random sequence of these moves, net Approved = cost × the applications that hold an approval, and each Spent row is written once;
    - a change of the cost or the target, through the setup and through the project update, writes only the difference to Allocated;
    - `accountOf` over a project's rows equals the view `project_budget_summary`;
    - "not distributed" writes no Spent;
    - the opening-rows migration writes the rows of a running project, and its `down.sql` removes exactly those.
  - existing:
    - Spent once and the settle at close are covered by `apps/api/test/integration/distribution-rows.test.ts` and `stock-account.test.ts`;
    - the engine tests that expect `ledger.post:approved` as pending in the audit are updated.
- **Done when:** the invariant test passes, and an approval's audit no longer lists a pending ledger effect.
- **Depends on:** U2
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U4. One fund per project and the zakat refusal
- **Goal:** A project has exactly one fund source, and a zakat project approves only zakat-eligible applications, with a message that says why.
- **Requirements:** R8, R9
- **Files:**
  - `packages/shared/src/projects/{setup.ts,setup-check.ts}` (+ tests)
  - `apps/api/src/services/project-setup.ts`
  - `apps/api/src/workflow/guards.ts`, and the error texts in `packages/shared/src/i18n/messages/{bn,en}/`
  - `apps/web/src/admin/projects/setup/BudgetSection.tsx` (+ `setup.test.tsx`)
  - `docs/api/openapi.yaml`
- **Approach:**
  - Add `.max(1)` to the schema and keep the setup check's `fund_sources` entry.
  - The budget section shows one fund choice, with its amount filled in from cost × target and no "add another fund" row.
  - The guard keeps its rule and gets a refusal text naming the zakat decision.
  - `replaceFundSources` updates the one fund in place, and refuses a change of its kind after the project's first approval with `project.fund_source_locked`.
  - Before the change, count the projects with more than one fund on css_erp_dev and in the demo seed, and report any to the owner; nothing is changed silently.
- **Tests:**
  - unit: the setup check refuses zero or two funds, and an amount different from the planned budget.
  - integration:
    - two funds answer 400;
    - an approval on a zakat project without an "eligible" decision answers 409 with the zakat message, and passes with "eligible";
    - a sadaqah project approves;
    - the fund's kind changes before the first approval, and after it answers 409 `project.fund_source_locked`, while its amount still follows a budget change.
  - component: the budget section offers one fund and fills its amount.
  - existing: covered by `apps/web/src/admin/projects/setup/setup.test.tsx` and the project setup integration tests; update their multi-fund cases.
- **Done when:** the setup refuses a second fund, and the zakat refusal is tested.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. Volunteer expense claims (API)
- **Goal:** A volunteer drafts, fills, sends and corrects a claim online. An official verifies it (with lowered items), sends it back or rejects it. Each step is audited, with its ledger rows and notices.
- **Requirements:** R11, R12, R13, R14, R15
- **Files:**
  - `packages/shared/src/expenses/{index.ts,requests.ts,states.ts}` (+ tests)
  - `apps/api/src/services/expense-claims.ts`, `apps/api/src/routes/expenses.ts`
  - `apps/api/src/notifications/{catalogue.ts,expense-events.ts}`
  - `apps/api/src/container.ts`, `apps/api/src/app.ts`
  - `docs/security/permissions.yaml`, `docs/api/openapi.yaml`, `docs/architecture/NOTIFICATIONS.md`
  - `apps/api/test/integration/expense-claims.test.ts`
- **Approach:** follow `routes/distribution.ts` and `services/dispatches.ts`.
  - Routes:
    - `POST /projects/{projectId}/expense-claims` creates a draft;
    - `PUT /expense-claims/{claimId}` replaces the items (If-Match; draft or returned only);
    - `POST /expense-claims/{claimId}/submit`;
    - `GET /me/expense-claims`;
    - `GET /projects/{projectId}/expense-claims`;
    - `GET /expense-claims/{claimId}`;
    - `POST /expense-claims/{claimId}/decision`: `verify`, `return` or `reject`, with item amounts and reasons (If-Match).
  - Vouchers upload through the existing upload sessions, onto the record `expense_claim`.
  - The categories offered are the ones the project ticked from the admin's `expense_category` list, or all of them when none is ticked.
  - Submitting needs a working assignment on an active project.
  - The office reaches a claim through the claimant's assignment area.
- **Tests:**
  - unit:
    - the moves each state allows;
    - the verified total of the items;
    - a lowered amount needs a reason.
  - integration:
    - a claim with two items raises Claimed by the total;
    - an item without a voucher needs a description;
    - a category outside the project's list answers 400;
    - submitting on a closed project answers 409;
    - a verification with one item lowered lowers Claimed by the difference;
    - send back, then send again;
    - a rejection reverses Claimed;
    - each decision writes an audit entry and a notice to the claimant;
    - another volunteer gets 404;
    - an RPM of another region gets 404;
    - the Finance Team deciding gets 403;
    - an official deciding their own claim gets 403 `expense_claim.own_claim`;
    - a reader without the class of the claimant's mobile and bank details sees them masked;
    - no login answers 401;
    - a stale If-Match answers 412.
- **Done when:** a claim's whole cycle passes through the API with its ledger rows, audits and notices, and the contract recorder accepts every response.
- **Depends on:** U3
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U6. Expense categories ticked per project
- **Goal:** The PM ticks in the project setup which of the admin's expense categories apply; all are ticked at first.
- **Requirements:** R12
- **Files:**
  - `packages/shared/src/jsonb/component-settings.ts`: `volunteer_expenses.categories` becomes a list of codes.
  - `packages/shared/src/projects/expense-categories.ts` (+ test)
  - `apps/web/src/admin/projects/setup/ComponentDrawer.tsx` (+ its test)
  - i18n `admin.json` in both languages
- **Approach:** follow the identity rules, which are read with their defaults (`packages/shared/src/projects/identity-rules.ts`), and save through the drawer's existing component-settings path. A category the admin switches off later stays on the old claims and is no longer offered.
- **Tests:**
  - unit: no setting means every active category; a ticked subset is kept; an unknown code is dropped.
  - component: the drawer lists the admin's categories ("সাজসজ্জা", "যাতায়াত", "খাবার", "ফটোকপি", "ব্যানার"), all ticked at first, and unticking one saves the rest.
  - existing: covered by the drawer tests in `apps/web/src/admin/projects/setup/setup.test.tsx`.
- **Done when:** the saved selection is what the claim service offers.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U7. Payments, advances and vouchers (API)
- **Goal:** An official records the payment of a verified claim once, idempotently, with its transaction id. Beneficiary support, advances (with their reconciliation) and vouchers write their buckets through the API.
- **Requirements:** R6, R16, R17, R18, R19, R20, R21, R22
- **Files:**
  - `packages/shared/src/expenses/payments.ts` (also the returned amount of an advance: advance − actual expense)
  - `apps/api/src/services/{payments.ts,vouchers.ts}`, `apps/api/src/routes/expenses.ts`, `apps/api/src/services/reference-lists-sync.ts` (cash)
  - `apps/api/src/notifications/expense-events.ts`
  - `docs/api/openapi.yaml`
  - `apps/api/test/integration/payments.test.ts`
- **Approach:** follow `apps/api/src/applications/transfers.ts` for the idempotent replay.
  - Routes:
    - `POST /expense-claims/{claimId}/payment`: `payment.record` in the scope of the claim (the claimant's assignment area), `Idempotency-Key` required;
    - `POST /projects/{projectId}/payments` for `beneficiary_support` and `advance` on one of the project's applications: `payment.record` in the application's scope, with the key;
    - `POST /payments/{paymentId}/reconcile`: `payment.record` in the scope of the payment's application;
    - `GET /projects/{projectId}/payments`: `ledger.view` in the project's scope;
    - `POST /projects/{projectId}/vouchers`: `voucher.submit` on the voucher's application (SELF for a volunteer);
    - `POST /vouchers/{voucherId}/verify`: `voucher.verify` in the application's scope.
  - Each write is audited (`payment.record`, `payment.reconcile`, `voucher.submit`, `voucher.verify`) with the amount and the transaction id.
  - Uniqueness comes from the database indexes, on the normalised transaction id.
  - The payment copy uses the `payment_copy` file kind on the record `payment`.
- **Tests:**
  - integration:
    - a payment equal to the verified total writes Expense Paid, marks the claim paid and notifies the claimant;
    - a different amount answers 422;
    - an unverified claim answers 409;
    - a second payment on the claim answers 409 `payment.claim_already_paid`;
    - a reused transaction id answers 409 `payment.transaction_id_used`, also as `tx123 ` after `TX123`;
    - a cash payment without a transaction id is recorded, and a bKash one without it answers 400;
    - an official recording the payment of their own claim gets 403 `expense_claim.own_claim`, and a voucher's submitter verifying it gets 403 `voucher.own_voucher`;
    - each write leaves its audit entry with the amount and the transaction id;
    - a volunteer gets 403 on the payment, reconcile and voucher-verify routes;
    - the same request under the same key answers 200 with `Idempotent-Replay`, and one payment and one ledger row exist;
    - a missing key answers 400;
    - an advance of 10,000 reconciled with 8,500 writes Actual Expense 8,500 and Returned 1,500, and a second reconciliation answers 409;
    - a voucher submitted and then verified writes each bucket once;
    - the Finance Team gets 403 on each write;
    - an RPM of another region gets 404.
- **Done when:** the payment rules hold under these tests, the replay included.
- **Depends on:** U5
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U8. The close waits for settled claims
- **Goal:** A project cannot close while a claim is submitted, sent back, or verified and unpaid, and the close dialog lists those claims.
- **Requirements:** R27
- **Files:**
  - `apps/api/src/services/project-lifecycle.ts`
  - `apps/api/src/services/expense-claims.ts` (`unsettledClaims`)
  - `apps/web/src/admin/projects/LifecycleActions.tsx` and its close dialog (+ test)
  - i18n `admin.json`
  - `docs/api/openapi.yaml`
- **Approach:**
  - `close()` runs the guard for every project, before the template's guards.
  - The refusal's details name each claim (claimant, total, state).
  - The dialog shows them the way it shows a stock difference.
- **Tests:**
  - integration:
    - a verified unpaid claim answers 409 `project.expenses_unsettled` and names the claim;
    - once that claim is paid or rejected, the project closes;
    - a draft claim does not block.
  - component: the close dialog shows "পরিশোধ বাকি খরচের দাবি" with the claimant and the amount.
  - existing: extend the project close integration tests and the lifecycle component tests.
- **Done when:** the guard refuses with its list, and the close passes once the claims are settled.
- **Depends on:** U7
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U9. The project account read
- **Goal:** One API answers a project's account and its ledger rows to the officials who may see them. The account has the buckets, the two separate lines and the fund.
- **Requirements:** R2, R8, R23, R24
- **Files:** `apps/api/src/services/project-account.ts`, `apps/api/src/routes/expenses.ts`, `packages/shared/src/projects/account.ts` (response schema), `apps/web/src/api/schemas/` (for the contract test), `docs/api/openapi.yaml`, `apps/api/test/integration/project-account.test.ts`.
- **Approach:**
  - `GET /projects/{projectId}/account` (`budget.view`) answers:
    - planned, used (Spent), remaining, and Allocated − Approved;
    - the per-beneficiary line (approved and spent) and the volunteers' operational line (claimed, verified and paid), never added together;
    - every bucket, and the fund.
  - `GET /projects/{projectId}/ledger` (`ledger.view`) answers the rows, keyset-paged, with who wrote each and its reference.
  - Both are read through `accountOf`.
- **Tests:**
  - integration:
    - the figures after a known sequence (setup, two approvals, one distribution, one claim paid) match numbers worked out by hand;
    - a project outside the caller's reach answers 404;
    - a volunteer gets 403;
    - the Finance Team reads any project;
    - the ledger pages are stable;
    - the account tab's claim rows mask the claimant's mobile for a reader without its class.
- **Done when:** the iftar demo's account matches a hand calculation.
- **Depends on:** U3, U7
- **Size:** M
- **Risk area:** none
- **Status:** done

### U10. Finance lists and exports
- **Goal:** The Finance Team and the oversight roles list every project's budget, claims, payments and vouchers with filters, and export them as CSV, Excel and PDF.
- **Requirements:** R25
- **Files:** `apps/api/src/services/finance-lists.ts`, `apps/api/src/routes/finance.ts`, `packages/shared/src/exports/{constants.ts,columns.ts}`, `apps/api/src/exports/{rows.ts,service.ts,heading.ts}` (and `pdf/list-table.ts` if the columns need it), `docs/api/openapi.yaml`, `apps/api/test/integration/finance-lists.test.ts`, the export integration tests (extend).
- **Approach:**
  - Lists: `GET /finance/projects`, `/finance/expense-claims`, `/finance/payments` and `/finance/vouchers`.
    - Filters: program, project, date range, state and method.
    - Paging and scope as the other lists: `/finance/projects` needs `budget.view`; the claims, payments and vouchers lists need `ledger.view`.
  - Exports: the four lists join the export service with their frozen queries and columns under `export.finance`. A claimant's mobile and bank details are masked for a requester who lacks their class (`field-mask.ts`).
- **Tests:**
  - integration:
    - each list's filters;
    - the Finance Team sees every program, and a PM only their own;
    - a volunteer gets 403;
    - each list exports as CSV, Excel and PDF with the right row count;
    - a role without `export.finance` gets 403;
    - the JSON lists mask the claimant's mobile and bank details for a reader without their class, as the exports do.
- **Done when:** each list exports in all three formats with the expected columns.
- **Depends on:** U7, U9
- **Size:** L
- **Risk area:** personal data
- **Status:** done

### U11. The "হিসাব" tab and the summary budget card (web)
- **Goal:** Each session shows its account in a "হিসাব" tab, and its summary shows a small budget card.
- **Requirements:** R23, R24, R26
- **Files:** `apps/web/src/admin/projects/frame/tabs.ts` (a new tab `accounts`), `apps/web/src/routes/index.tsx`, `apps/web/src/admin/projects/accounts/{AccountPage.tsx,BudgetCard.tsx,BucketTable.tsx,LedgerRows.tsx,ClaimsTable.tsx,accounts-api.ts}` (+ tests), the summary card on `ProjectOverviewPage` in `apps/web/src/admin/projects/summary/`, i18n `admin.json`, `docs/ui/SCREENS.md`.
- **Approach:** Model the page on `apps/web/src/admin/projects/distribution/DistributionPage.tsx` and the card on the summary's `FactTile`. Lay out with the contract's `Stack`, `Grid`, `DescriptionList` and its data table. The tab shows to the holders of `budget.view` or `ledger.view` (role lists in `admin/roles.ts`); the budget card and buckets show with `budget.view`, the claims and ledger sections with `ledger.view`.
- **Tests:**
  - component:
    - the card shows "পরিকল্পিত", "ব্যবহৃত" and "অবশিষ্ট";
    - "উপকারভোগীর খরচ" and "স্বেচ্ছাসেবকের পরিচালন খরচ" are separate rows, with no total adding them;
    - the bucket table and the ledger rows render;
    - axe passes;
    - a role without `budget.view` sees no tab.
  - e2e (`apps/web/e2e/expenses.spec.ts`, desktop and 360 px):
    - sign in as the demo PM and open the demo iftar session's `/admin/projects/<id>/accounts`;
    - see the tab "হিসাব" and the headings "বাজেট", "খরচের দাবি" and "লেজার";
    - see the planned figure equal to cost × target.
- **Done when:** the tab and the card show the demo session's figures at 1280 and 360 px.
- **Depends on:** U9, U5
- **Size:** L
- **Risk area:** none
- **Status:** done

### U12. The volunteer's claim screens (web, phone first)
- **Goal:** A volunteer makes, sends, corrects and follows expense claims on the phone.
- **Requirements:** R11, R13, R15, R26
- **Files:** `apps/web/src/features/expenses/{ClaimsPage.tsx,ClaimForm.tsx,ClaimItemRow.tsx,ClaimDetail.tsx,expenses-api.ts}` (+ tests), `apps/web/src/routes/index.tsx`, the link on the volunteer's project page in `apps/web/src/features/projects/`, i18n texts in both languages, `docs/ui/SCREENS.md`.
- **Approach:**
  - Lay out the phone screen like `apps/web/src/features/distribution/ReceivePage.tsx`.
  - Build the form on the contract's `Form` with react-hook-form and the schema from `@css/shared/expenses` (`useSchemaResolver`).
  - Upload voucher photos through `use-file-upload.ts` against the draft claim.
- **Tests:**
  - component:
    - adding or removing an item changes the total;
    - an item without a photo asks for a description;
    - a returned claim shows its reason and opens for editing;
    - the states read "খসড়া", "পাঠানো হয়েছে", "সংশোধনে ফেরত", "যাচাই হয়েছে", "প্রত্যাখ্যাত" and "পরিশোধিত";
    - offline, the send button is off with "নেটওয়ার্ক ছাড়া দাবি পাঠানো যায় না".
  - e2e (`apps/web/e2e/expenses.spec.ts`, mobile project, 360 px):
    - sign in as the demo volunteer and open `/my-projects/<iftar>/expenses`;
    - press "নতুন দাবি" and choose "গাড়ি ভাড়া" with 500 (the base list's name for vehicle hire);
    - press "আরেকটি খাত যোগ করুন", choose "ব্যানার" with 300 and attach a voucher photo;
    - press "দাবি পাঠান", then see the claim with "পাঠানো হয়েছে" and the total 800.
- **Done when:** a claim sent from a phone viewport appears in the office's list.
- **Depends on:** U5, U6, U11
- **Size:** L
- **Risk area:** none
- **Status:** done

### U13. The office's decision and payment record (web)
- **Goal:** An official verifies a claim (lowering an item with a reason), sends it back or rejects it, and records its payment once.
- **Requirements:** R14, R16, R17, R18, R19, R20, R26
- **Files:** `apps/web/src/admin/expenses/{ClaimReviewPage.tsx,DecisionDialog.tsx,PaymentDialog.tsx}` (+ tests), the route `/admin/expense-claims/:claimId` in `apps/web/src/routes/index.tsx`, the link from `apps/web/src/admin/projects/accounts/ClaimsTable.tsx`, i18n `admin.json`, `docs/ui/SCREENS.md`.
- **Approach:**
  - Build the dialogs like `apps/web/src/admin/applications/DecisionDialog.tsx`, with `DialogActions.tsx` as the footer.
  - The payment dialog keeps one `Idempotency-Key` while it is open, so a retry sends the same key, and disables its button while pending (RE-FX-03).
  - The methods come from the admin's `payment_method` list.
  - A claim sent back offers only "প্রত্যাখ্যান করুন", and only while its project is closing (D-214).
- **Tests:**
  - component:
    - an item lowered without a reason blocks the verification;
    - the payment's amount is the verified total and cannot be changed;
    - the API's refusals show "এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।" and "এই দাবির টাকা আগেই পরিশোধ হয়েছে।" (the errors catalogue's words);
    - axe passes.
  - e2e (`apps/web/e2e/expenses.spec.ts`, desktop and 360 px):
    - sign in as the demo PE and open the claim from the "খরচের দাবি" list;
    - press "যাচাই করুন", lower "ব্যানার" to 250 with the reason "ভাউচারে 250 টাকা" and confirm, then see "যাচাই হয়েছে" and the total 750;
    - press "পরিশোধ লিখুন", fill "তারিখ", "পদ্ধতি" (bKash) and "ট্রানজেকশন আইডি" and save, then see "পরিশোধিত";
    - record another claim's payment with the same transaction id and see "এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।".
- **Done when:** the decision and the payment work from the screen, and the refusals read clearly.
- **Depends on:** U7, U11
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U14. The Finance Team's page (web)
- **Goal:** The Finance Team and the oversight roles read every project's budgets, claims, payments and vouchers on one page and export them.
- **Requirements:** R25, R26
- **Files:** `apps/web/src/admin/finance/{FinancePage.tsx,finance-api.ts}` (+ tests), `apps/web/src/admin/navigation.ts` (the destination "হিসাব ও পরিশোধ" for the Finance Team and oversight), the route `/admin/finance` in `apps/web/src/routes/index.tsx`, `apps/web/src/features/exports/ExportButton.tsx` (the four lists), i18n `admin.json`, `docs/ui/SCREENS.md`.
- **Approach:** Lay out the tabs like `admin/staff/StaffPage.tsx`. Keep the filters in the address like `admin/volunteers/` (`list-query.ts`). Use `ExportButton` as the three existing lists do.
- **Tests:**
  - component:
    - the tabs "বাজেট", "খরচের দাবি", "পরিশোধ" and "ভাউচার" render with their filters;
    - the Finance Team sees no write button;
    - axe passes.
  - e2e (`apps/web/e2e/expenses.spec.ts`, desktop):
    - sign in as the demo Finance Team user and open "হিসাব ও পরিশোধ";
    - see the claim paid earlier under "পরিশোধ" with its transaction id;
    - press "এক্সপোর্ট", choose CSV, and see the job finish in "আমার এক্সপোর্ট".
- **Done when:** the page lists and exports, and the Finance Team has no way to write.
- **Depends on:** U10
- **Size:** M
- **Risk area:** none
- **Status:** done

### U15. Demo data, UAT, docs and the whole journey
- **Goal:** The demo shows a project's account and claims, the Bengali UAT script covers the money journey, and the documents match the code.
- **Requirements:** all
- **Files:**
  - `apps/api/seed/sets/demo/`:
    - a Finance Team demo account, if there is none;
    - the iftar session's fund;
    - claims in each state;
    - one payment.
  - Testing docs:
    - `docs/testing/DEMO_ACCOUNTS.md`;
    - `docs/testing/uat/PHASE_3_UAT_BN.md`: scenes for the claim, the decision, the payment, the account, the Finance page and the close.
  - Architecture and project docs:
    - `docs/security/AUTHORIZATION_MATRIX.md` (regenerated);
    - `docs/architecture/WORKFLOW_ENGINE.md`: the built ledger effect and the reconciliation;
    - `docs/ui/SCREENS.md`;
    - `docs/STATUS.md`;
    - the repository map in `CLAUDE.md`: the new services, routes and pages.
  - `apps/web/e2e/expenses.spec.ts`: a last step in which the PM's close is refused while a claim is unpaid, then allowed.
- **Approach:** extend the T3.1 iftar demo of the seed. Write the UAT scenes in the style of T3.1's, with ae-bangla-copy.
- **Tests:**
  - e2e: the whole of `expenses.spec.ts` with `--repeat-each 3 --workers 1`.
  - integration:
    - the seed runs twice with the same result;
    - `pnpm --filter @css/api authz:matrix` shows the Finance Team refused on every money write.
- **Done when:** `pnpm e2e` passes the new spec, and the docs and the matrix are current.
- **Depends on:** U12, U13, U14
- **Size:** M
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 9, grouped 6, all at once 1; N is over 4, so one by one's points go to grouped: 15)
- **Signals:** N 15, L 3900, R 7, Fd 5, C 8, P 0
- **C1** after U2: the migration (with U1's documents)
- **C2** after U3: the foundation of every money writer; payments risk
- **C3** after U5: claims are the base of payments, the close and the screens; payments risk (covers U4)
- **C4** after U7: payments, idempotency and the uniqueness rules (covers U6)
- **C5** after U8: the close guard; payments risk
- **C6** after U9: the foundation of the finance lists and the account screens
- **C7** after U10: personal data in exports and lists
- **C8** after U11: the account tab the claim screens and the payment screens build on
- **C9** after U13: the payment screens; payments risk (covers U12)
- **C10** after U15: the end; a full test run, since this is a payments plan

## Verification
- `pnpm typecheck`, then `pnpm lint` (which includes `pnpm i18n:check`), then `pnpm docs:check`.
- `pnpm --filter @css/api exec vitest run --config vitest.db.config.mts <files>` for each unit's database tests.
- `pnpm --filter @css/api exec vitest run --project api drift` for the OpenAPI drift.
- `pnpm --filter @css/web exec vitest run <files>` for the component tests.
- `pnpm --filter @css/api contract:coverage` and `pnpm --filter @css/api authz:matrix`.
- `pnpm --filter @css/web exec playwright test e2e/expenses.spec.ts --project mobile --project desktop --repeat-each 3 --workers 1`.
- `pnpm --filter @css/web build`, then `pnpm --filter @css/web bundle:report`. The new pages are lazy chunks.
- The web contract test: `CONTRACT_API_URL=http://127.0.0.1:4100 pnpm --filter @css/web test:contract`.
- At C10: the full `pnpm test` and `pnpm e2e`.

## Risks and rollback
- **Migrations:** both have a hand-written `down.sql`, and no business row is deleted.
  - The opening rows carry `reference_type = 'opening'`. The down deletes exactly those rows, with the append-only trigger off for that statement only.
  - The schema down drops the trigger, the CHECKs and the new columns.
- **Ledger correctness:** the reconciliation of Approved is the riskiest logic.
  - The invariant test runs it over a random sequence of moves.
  - The demo account is checked by hand at C6.
- **A zakat project cannot approve until the zakat section exists (T4.3):** the guard already behaves this way today. A zakat-funded distribution project in Phase 3 therefore needs the zakat decision first, or a non-zakat fund. The UAT script and the report say so.
- **Running projects with more than one fund source:**
  - None is expected.
  - U4 checks css_erp_dev and the demo seed.
  - Any found is reported to the owner, not changed silently.
- **After the merge:** the owner pulls and runs `pnpm db:migrate`, then `pnpm db:seed --set demo` for the money demo.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run at every checkpoint, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress

- **Branch:** `feat/expenses-ledger`
- **Updated:** 2026-12-05 20:20
- **Next:** C10: `ae-test` at the full level, `ae-review` on 9906150b..HEAD and `ae-check` on the whole branch, then finish (status done, Progress removed) and report
- **Reviewed through:** C9 at 9906150b
- **Uncommitted:** none
- **Notes:** the migration test round-trips every migration folder by itself, so `migrations.test.ts` needed no change; the init migration already held the append-only triggers and the bucket CHECK. C1 review: a project may have a cost of 0, so `postDistributionCost` now skips it and `amount <> 0` is `NOT VALID` (an older zero row cannot leave the append-only ledger); a trigger ties a reversing row to the row it cancels (same project, application, fund, bucket and reference, amount negated, never a reversal of a reversal), so a writer reverses the open row, never a reversal; a non-cash transaction id must already be in its stored form. The Spent unique index means a Spent row is never reversed with its reference kept; nothing in the plan reverses Spent. U3: Approved is reconciled once per engine move (`run` and `fire` in `workflow/engine.ts`) and after the close and reopen; no other writer changes whether an application holds its approval (the distribution and status-report services move through `engine.move`). The ledger writers are module functions in `services/budget-ledger.ts`, so the container needs no new service. A cancelled draft plans 0, so its cancel gives its Allocated back. A row's id is a uuidv7 made in code; the opening rows' migration uses `gen_random_uuid()`. The bulk approval is tested through its route, since it needs a real device session for its idempotency row. C2 review: Approved now holds the current cost of an undelivered approval and the Spent sum of a delivered one (a cost change reprices through `syncBudget`), a closed application with a handover outcome still holds its approval, the reconciliation takes a per-project advisory lock, and the opening rows' down writes the standing rows again under the writers' references so no account changes. U4: css_erp_dev holds no project with more than one fund (2 funds, one each) and the demo seed writes none; the kind is locked once any application of the project has `approved_at`, which no move clears; a legacy project with several funds keeps the one of the saved kind, or its first, and the setup screen warns about it. U5: the office's reads of one claim are their own routes (`GET /expense-claims/{claimId}` under `ledger.view`, the own read `GET /me/expense-claims/{claimId}` under `expense.claim.submit`), since a route has one permission; the office reaches a sent claim through the claimant's assignment area (a draft stays the volunteer's own) and the office routes use the project scope; the decision is one audit action `expense.claim_decided` with the decision in its values; `syncClaimed` posts the difference and cancels the open rows when nothing is due; the notice of a sent claim goes to the area's RPMs and Project Executives (a new `executives` option of the project recipients), else the program's PM; the notices of a decision never carry the reason; the bank details are marked `volunteer.bank` on the office view and absent from the own view; claim items take ids a millisecond apart so they read back in their order; the volunteer_expenses component's enabled flag is not checked (not in the plan). C3 review (no P0 or P1): a claim sent again drops its earlier send-back reason and decision stamps (the audit log keeps them); a new claim takes described items only, since a voucher is uploaded onto a claim that exists (`newClaimItemSchema`, OpenAPI `ExpenseClaimNewItem`); a verification that allows nothing answers 422 `validation.verified_zero`, so such a claim is rejected and never waits for a payment; the settings' category list is read through zod. Left open as P3: no cap on a volunteer's drafts beyond the default rate limit, and the notice of a sent claim reaches a Project Executive only when the staff row's area equals the assignment's region (the RPM and PM fallback still hears it); revisit the second with U6 or the office screens. U6: the ticked categories are codes (`volunteer_expenses.categories`), read by `projectExpenseCategories` in `@css/shared/projects` in the order of the admin list; none ticked, or none of the ticked still active, offers every active one; migration `20261205130000_expense_category_codes` (data only) turned the stored code-and-label entries (4 projects on css_erp_dev, none in templates) into codes, its down gives the labels back from the list; a running project changes component settings only with its setup whole, so the claim test stores the tick directly and the setup test checks the API takes codes and refuses the old entries; the drawer keeps one category ticked at least; the base list names vehicle hire "গাড়ি ভাড়া", not "যাতায়াত". The shared `test/projects.test.ts` (outside `src/`) still expected two funds; fixed with U6. U7: the payments table's method list column is generated by the database, so a payment is written with `$executeRaw` (Prisma would send the column's default and be refused, as for media works); the payments list names each branch's link (`expenseClaimId`/`applicationId` not null), since an empty relation filter of a global reader drops out of an OR; a used transaction id answers the existing `payment.transaction_id_exists` (not `transaction_id_used`); a missing transaction id and a missing Idempotency-Key answer 422 (the header is validated like the body), not 400; the payment copy is uploaded onto the payment once it is recorded, so the request has no file id (check its upload places at U13: a claim's payment has no application); the base payment method list gains `cash` (seed test counts 5); vouchers have no rule of their own in BUSINESS_RULES beyond BR-349 (the submitter never verifies), so their behaviour is described in the OpenAPI and the service. C4 review (T2, no P0; one P1 fixed): a beneficiary's support, an advance and a voucher need an application that holds its approval (`HOLDING_STATES` of `budget-ledger.ts`, 409 `payment.application_not_approved` / `voucher.application_not_approved`); an advance is reconciled and a voucher verified only while the project is active (a closed project is read-only); the Finance Team's notice of a claim's payment is its own key `expense_claim_paid_office` linking to the office's claim; `reconciledAt` takes the injected clock; the category migration leaves out an entry with no code. The owner answered (D-213, BR-353): a beneficiary's support is paid once per application (a partial unique index `payments_support_application_key`, refused as 409 `payment.support_already_paid`), advances may repeat, and the official who recorded an advance may reconcile it. Left as P3: the replay of a project payment skips the in-transaction scope check (only the same caller and key can replay), the view types are written beside their zod schemas, the list's two scope reads run one after the other, and the categories reader falls back to every active category on an unreadable setting (the U6 design). The migration header's ADR path stays, as in every other down.sql. U8: the close's refusal `project.expenses_unsettled` carries one detail per claim with its own code `expense_claim.unsettled` (in `PUBLIC_PARAMS`, so the volunteer, amount and state reach the dialog; the parent's message needs its count); the guard runs right after the move is checked, for every project type; in a closing project a sent-back claim can neither be sent again (the volunteer's work needs an active project) nor decided (the decision needs a sent claim), so the PM reopens the project to settle it (superseded by D-214 below). C5 review (T2, no P0 or P1, nothing changed): the once-only support index holds no duplicates on css_erp_dev (the payments table is new on this branch, css_erp_test has none), so its migration applies; the support pre-check stays beside the index for a clean 409 before any ledger row; a returned claim in a closing project could only be settled by reopening; the owner decided (D-214, BR-351) that while the project is closing an official other than the claimant rejects it with a reason (`decidedState` takes whether the project is closing). U9: `ProjectAccountService` (`services/project-account.ts`) answers `GET /projects/{projectId}/account` (`budget.view`) and `GET /projects/{projectId}/ledger` (`ledger.view`), both 404 for a project outside `projectWhere` of the caller's scope; the account and the ledger are the whole project's (a row names an application and an amount only), unlike the payments list, which is filtered by the reach of each claim and application; the account's verified figure is the sum of `verified_total` of the verified and paid claims; amounts that may be negative (a reversal row, or more spent than allocated) are the new OpenAPI `SignedMoney`; `LEDGER_REFERENCES` moved to `@css/shared/projects` beside the buckets. Not done here: the web schema for the contract test comes with its first screen in U11; no field class covers a volunteer's mobile (only the bank details, `volunteer.bank`, tested with U5's office claim read), so the plan's line on masking the claimant's mobile in the account tab has nothing to mask. C6 review (T2, no P0 or P1): the ledger pages by `createdAt` then id, newest first, since the opening rows of the data migration carry random (v4) ids that sort above every time-ordered one; a test ties `LEDGER_BUCKETS` and `LEDGER_REFERENCES` to the table's CHECKs; the claimant of a sent-back claim is refused its rejection in a closing project. The ledger of a project is small (a few rows per application), so no `(project_id, created_at, id)` index was added; add one if a project's ledger grows past a few thousand rows. U10 lists: the four lists (`services/finance-lists.ts`, `routes/finance.ts`) read the projects a reader reaches whole: every project for a global reach, the projects of the reader's programs and their own projects otherwise; an official whose reach is only an area (an RPM, a Project Executive) gets empty lists and reads each project's account tab instead (a proposed reading, to confirm with the owner at C7); the claims list leaves out drafts and filters by the day sent, the payments list by the day paid, the vouchers list by the day submitted, the projects list has no day filter; a cursor carries its list, reader and filters, so a cursor moved to other filters answers 422. The global roles (Admin, Head, Monitoring) hold every field class, so the bank mask is tested with a Media Team official given `ledger.view` by an override. U10 exports: the four lists are the export kinds `budgets`, `expense_claims`, `payments` and `vouchers` (`FINANCE_LISTS` in `@css/shared/exports`; migration `20261205150000_export_finance_lists` widens `export_jobs_kind_check`, its down refuses while a money list's job is kept); each needs `export.list`, the list's own read and `export.finance`, and its rows are those of the projects both the list's scope and the `export.finance` scope reach whole, with the filters of its `/finance` list (`FINANCE_FILTERS` and the where builders now live in `services/finance-lists.ts`, the rows in `exports/finance-rows.ts`); the download check asks both reaches again. The bank columns of the claims export keep the existing rule that bank details leave only with `export.volunteers`, so the Finance Team (which sees them on screen) cannot export them and a PM can: a question for the owner at C7. Amounts are written as figures, the codes in words (`admin.money.*` holds the words of the claim, payment and voucher states and kinds, for U11 to reuse). The claimed bucket of a project counts only claims written through the API (the test's claims made in SQL show 0). C7 review (T2, no P0 or P1): the money list filters are read once by each list's own schema and the export reuses them; a reversed day range is an empty list (200), as every range filter of the API; the PDF heading prints a payment method filter by its code. Asked of the owner at C7: the whole-projects reading for area officials, and the Finance Team's bank export. U11: the tab হিসাব (`admin/projects/accounts/`) shows to `ACCOUNT_ROLES` (`budget.view` and `ledger.view` hold the same defaults), inside the session's frame, which the Finance Team does not open (it gets its page in U14); the budget card reads `GET /projects/{id}/account` once under `accountKey` for the card, the cost lines and the buckets, and the summary shows it to the same roles; the web schemas are `api/schemas/money.ts` (reusing `money` of `@css/shared/projects`), with the contract case `tests/contract/money.contract.test.ts` (volunteer 17, Dhaka, used by no other contract case); the e2e opens IFT, found through `GET /projects?status=active`, planned 900 × 1000. A web test run beside a build times out at 5 s; run them alone. C8 review (T2, no P0 or P1): the account's unused `remainingAfterApproved` is gone from the web schema; the claims, ledger and dispatch lists share `admin/use-cursor-list.ts`; each list's more button names its list; the e2e finds the budget by role; the error states and `ACCOUNT_ROLES` have tests. Left as P3 for U13 and the owner: the office's claims list (`officeView` of U5) carries the claimant's mobile and, with `volunteer.bank`, the bank details to every `ledger.view` holder although the tab shows neither; the single-claim read of U13 carries what a payment needs, so the list may drop them then. U12: a volunteer had no read of a project's categories, so `GET /me/projects/{id}` carries `expenseCategories` (null unless the volunteer is assigned and the expenses part is on), through `projectCategories` exported from `services/expense-claims.ts`; the offline copy of a project carries null. The screens are `features/expenses/` at `/my-projects/:projectId/expenses` and `.../expenses/:claimId`; "নতুন দাবি" creates an empty draft first (a voucher is uploaded onto a claim that exists) and opens it, and reuses an empty draft of the project on the next press; save and send each need the network; the claim tones `CLAIM_TONE` moved to `features/expenses/expenses-api.ts` and the office's `ClaimsTable` reuses them. The e2e has the Head assign volunteer 15 to the demo IFT (201 or 409) and consents if needed (recorded in DEMO_ACCOUNTS); a repeat on the same project needs a new voucher photo, since the server refuses a photo the project already holds ("একই ফাইল এই প্রকল্পে আগেই আছে।"), so the journey uploads `freshPng()` of `e2e/support/offline.ts`, a one-pixel PNG of a random colour; its repeats run with `--workers 1`, like every spec on a shared demo account. U13: the office's page `admin/expenses/ClaimReviewPage.tsx` at `/admin/expense-claims/:claimId`, opened by "দেখুন" on a row of the account tab's claims; `GET /expense-claims/{id}` now carries the claim's `payment` (null until paid; OpenAPI `OfficeExpenseClaimDetail`), so a paid claim shows how it was paid; the decision and payment buttons show to `CLAIM_WORK_ROLES` (the global roles, PM, RPM, Project Executive; the Finance Team reads only), the decisions offered are those `decidedState` allows for the project's state, read through the session frame's own reader so the two share one cache entry; the verification's checks are the shared `verifiedTotal`, each problem on its item's field; the payment dialog keeps one key while open and its amount is the verified total, read-only; the methods come from the `payment_method` list through `useReferenceList` (the categories' name hook became `useReferenceName`); the office page has its own stylesheet `claim-review.css`, since a class must come from the page's own area; the e2e (the Executive, desktop and 360 px) verifies a claim the volunteer sent through the API with the banner lowered to 250, pays it by bKash and is refused the same transaction id on a second claim. Not done: the copy of a payment's confirmation (uploaded onto the payment) has no screen yet; the plan did not ask for one. The contract case reads the own project, makes a draft, saves its items by version and reads the claim and the own list. C9 review (T2, no P0 or P1): a decision refused with 412 (someone else decided first) closes the dialog, warns and reads the claim again; `amountOnly`, `typedTotal` and `taka` live once in `features/expenses/amounts.ts`; the office read takes the payment in the claim's own query; `canWorkClaims` has its test. A payment on a closed project needs no guard of its own: the close refuses while a verified claim is unpaid. The e2e keeps the claim link's address as its locator, since every row's link reads "দেখুন". Left as P3: a voucher still uploading when the claim is sent is not on its item (the upload still lands on the claim); the Send button could wait for pending uploads. U14: the page "হিসাব ও পরিশোধ" (`admin/finance/`) at `/admin/finance`, in the sidebar's work group, for the Finance Team and the global roles (`FINANCE_PAGE_ROLES`); the admin area did not open to the Finance Team at all (so U13's claim page refused it too), so its audience `ADMIN_AREA_ROLES` now adds the Finance Team, and every other admin page keeps its own gate (`roles.spec.ts` passes); the PM, the RPM and the Project Executive are left out of the page as the C7 question to the owner stands; one tab per list with the tab and its filters in the address (the state or kind as chips, the day range except on the budgets, the method on the payments) and `ExportButton` with the same filters; no program or project filter, since the Finance Team reads no program list (`/program-cards` refuses it); the web schemas `finance*Schema` in `api/schemas/money.ts` with a contract case; each list's path is written out in `finance-api.ts`, since the contract coverage refuses a path built elsewhere. The e2e run showed that a money list's export notice had no `list_name` and failed to render in the inbox: `export-events.ts` now names every export kind by its file title (fixed in its own commit, with a unit test). U15: the demo money is `seed/sets/demo/money.ts`, called from the iftar part: the fund of IFT (sadaqah, the planned 900,000), the ledger brought to it with the services' own `syncBudget` and `syncClaimed` (each writes only a difference, so a second run writes nothing), six claims of volunteer 7 (one per state; a claim and its items are written once, so a dev database keeps what was done with them) and the bKash payment of the paid one with its `expense_paid` row, posted only when the payment is inserted. The seed test counts the money tables in its two-run hash and checks the buckets (allocated 900,000, approved 3,600, claimed 1,930, paid 380). The account e2e now reads each budget figure beside its term, since with the allocation seeded the remaining figure equals the planned one. The close step is its own e2e on a project of its run (the PM of ERR, desktop only), so the demo IFT stays open for the other journeys; `lifecycleMove` moved from `distribution.spec.ts` to `e2e/support/projects.ts`. The UAT scenes ঞ to ঢ come before the close, which is now scene ণ with the unsettled claims first. The authorization matrix was already current (the Finance Team refused on every money write). One run showed the Executive's account page late on mobile (passed on retry); three runs without retries passed.
