---
title: The activity engine and the budget buckets, consolidated (T4.5)
type: refactor
status: in-progress
source: plan
date: 2026-12-31
doc_review: 2026-12-31
---

# The activity engine and the budget buckets, consolidated (T4.5)

## Goal
Every project type keeps its activities and its money through the same shared services. A new type of project, built from the kinds of work the system already knows, needs only a workflow-template file and its project configuration. Officials with the budget view read the money by fund source across the projects they reach whole.

## Problem
T4.5 of `docs/PLAN.md` closes Phase 4's building work. It checks that the six project types share one activity model and one ledger (blueprint B৫, B৬; BD-09, BD-11, BD-29, BD-30). The research on 2026-12-31 found:

- **Activities:** one `activities` table and one type list (`apps/api/src/applications/activities.ts`) for distribution, construction, purchase, visit, payment and voucher. Expense is the volunteer's claim (`expense_claims`), and an issue is its own log (`issues`). Training (dawah classes) is Phase 5 (T5.1). Inspection appears only in the type list.
- **Money:** one ledger (`budget-ledger.ts`) and one pure account (`accountOf`, `usedBucketOf` in `@css/shared/projects` `account.ts`). Advances never count as used. Volunteers' expenses stay in their own two buckets. A project has exactly one fund source (D-212, BR-071, BR-133).
- **What is not yet configuration:**
  - The workflows a project is made from are a closed list in code (`WORKFLOW_KEYS`), with their names in the i18n files, their default components and the "no application limit" rule in `workflow-defaults.ts`.
  - The rule of which bucket counts as used is a list of workflow keys, repeated as a SQL `CASE` in the view `project_budget_summary`.
  - Several screens choose by workflow key what belongs to a component: the donor and animal tabs, the summary's distribution figures, the volunteer's animal allocation.
  - So a seventh type, even a plain one like meat distribution, needs code today.
- **Fund-source report:** no page or report totals the money by fund source. The owner chose on 2026-12-31 to build a small one now ("এখনই, ছোট আকারে"); T6.1's dashboards later reuse it.

## Requirements
- **R1** Every activity type of B৫ and every bucket of B৬ is mapped to the one service that writes it and the one that reads it, in `docs/architecture/WORKFLOW_ENGINE.md` and `docs/MASTER_SPEC.md`, with what is Phase 5.
- **R2** A test proves that every ledger bucket is read by the one account function, and that the database view gives the same account for every workflow.
- **R3** Which bucket counts as used (spent, or the actual expense) is set in the workflow template. No list of workflow keys in code or SQL decides it.
- **R4** The workflows a project can be made from, with their names, default components and whether applications have a per-volunteer limit, come from the workflow templates. A new template file loaded by `reference:sync` is offered in the wizard with no code change.
- **R5** Behaviour that belongs to a component is chosen by the component, not by the workflow key. This covers the donor and animal tabs, the volunteer's animal allocation, the summary's distribution figures and the Qurbani close question. Behaviour that belongs to a kind of staged work (a house, a tube well) stays in the one shared table `stagedWork`.
- **R6** A test adds a throwaway "meat distribution" template from a temporary folder. It runs a project from it through setup, activation, an approved application, a dispatch, its distribution with its photo, the money spent on the ledger, and the dashboard's distribution figures, with no project-specific code.
- **R7** `GET /finance/fund-sources` totals the money of the projects the reader reaches whole by fund source (zakat, sadaqah, general donation, each named donor), filtered by program and year. Each total shows the projects, planned, used and remaining, and the volunteers' expenses claimed and paid apart. Advances are never in used.
- **R8** The Finance page has a tab "উৎস অনুযায়ী" with these totals and their filters. They export to Excel and CSV through the export service.
- **R9** Advance and actual expense, and the volunteers' operational expense and the per-beneficiary cost, are shown apart on the dashboard's budget section, the account tab, the Finance lists and their exports. A test of each guards it.

## Scope
- In: the audit and its documents, the template-driven workflow list and money rule, component-driven tabs and figures, the meat-distribution proof, the fund-source totals with their tab and export.
- Out (not now):
  - the dawah class screen and its Training activity (T5.1);
  - the bulk follow-up screen (T5.3);
  - the program and central dashboards (T6.1, which reuses R7's service);
  - a new kind of staged work (its stages and roles are behaviour, so code);
  - a shipped meat-distribution template (the department's meat distribution runs on the distribution template, as `projects: [... meat_distribution]` in `distribution.yaml` says).
- Bulk screens: verify and document only. Today's distribution, construction, visits and evidence share the outbox, the photo queue, the sync engine and the phone's data sets (`apps/web/src/offline/`). Their rows differ by what each work asks, so no shared row component is extracted.

## Key decisions
- **Fund-source totals now, small** (owner, 2026-12-31, "এখনই, ছোট আকারে"): a tab and its export on the Finance page; T6.1 reuses the service. Governs R7, R8.
- **A new project type of known work is data** (BD-09, BD-11): the template carries its names, default components, application-limit rule and used bucket. Behaviour of a component is read from the component. Governs R3 to R6.
- **Staged work stays code**: a house and a tube well have their own stages, people and money paths. A new kind of staged work is a new kind of work, not a seventh type of a known one. Governs R5.

## Technical decisions
- **The template's new fields** (`docs/architecture/workflow-templates/schema.json`, `@css/shared` `jsonb/workflow-definition.ts`):
  - `components:` the default component keys, which must be known components;
  - `application_limit: true|false`, default true;
  - `money: { used: spent|actual_expense }`, default spent.
  - The six shipped templates carry today's values from `WORKFLOW_COMPONENTS`, `WORKFLOWS_WITHOUT_LIMIT` and `ACTUAL_EXPENSE_WORKFLOWS`, and their versions are raised by one. `reference:sync` names a stored template that differs; it never changes a stored row.
  - Projects already made keep their definition rows. A new version is what new projects take, as every template change has done (D-069).
  - **The stored rows keep today's behaviour:** the migration of U2 writes `money.used`, `application_limit` and `components` into every stored `workflow_definitions` row of the six shipped keys, with today's values; its `down.sql` removes them. A row of any other key reads the defaults. This is the one deliberate change of stored rows; `reference:sync` itself still inserts a row for a key it does not have and leaves a differing stored row alone.
- **`usedBucketOf` reads the definition**, not the key. `accountOf(sums, usedBucket)` takes the bucket. Each caller reads the project's definition already (`workflowDefinition { key }` becomes `{ key, definition }` through one select helper). The web's `CostLines` gets the used bucket from the account response.
- **The view reads the project's own definition row** (`projects.workflow_definition_id`). Migration `budget_used_from_template` backfills the stored rows (above), then makes `project_budget_summary` again, with `used` from `w.definition->'money'->>'used'` (default `spent`), and keeps the `css_readonly` grant. Its `down.sql` makes the current `CASE` view again (DB-MIG-05, ADR-003).
- **Workflow keys are validated by the server.** The request schemas take a key matching the template key pattern (`^[a-z][a-z0-9_]*$`). `projects.ts` refuses a key with no workflow definition as `workflow.unknown` (400). `GET /workflows` lists the current version of every workflow, with key, both titles, `components` and `applicationLimit`, for the holders of `project.create` (the wizard's permission today).
- **The web takes the list from the API.** The wizard and the setup's basics read `GET /workflows`. The names are the template's own titles. The kind of project the part 2 pass added ("ওপেন আবেদন + ভিজিট (বৃক্ষরোপণ)") comes from the template's `projects:` list through the existing i18n keys, with the title alone for a key it doesn't know.
- **Component checks** use the project's enabled components, which the frame already reads (`frame/session-context.ts`). Where the API decides what to offer (the volunteer's animals), it reads `project_components`. **The close guards stay data-based**: `animal_photos.complete` and `donor_photos.accounted` judge the donors and animals stored, whether the component is on or off, so switching `donors_animals` off never lets a session close without its photos. Only the web's close question follows the component.
- **The fund-source totals**: the pure fold `fundTotals` lives in `packages/shared/src/projects/account.ts`; `finance-lists.ts` only selects the projects the reader reaches whole, through the same `budgetsWhere` the budgets list uses. Area-only readers get an empty list, since fund sources show only at program level (BR-071). The ledger sums come from `budgetAccounts`, and each project is folded through `accountOf`, so no second money rule exists. There is no paging: one row per source kind or named donor. The export is a new list `fund_sources` of the export service (`exports/finance-rows.ts`, `service.ts`), with the same permission as the budgets export.
- Stack profile unchanged (CLAUDE.md "Stack profile").

## Implementation units

### U1. The activity and bucket map, locked in tests
- **Goal:** prove and write down that every activity type and bucket has one writer and one reader.
- **Requirements:** R1, R2, R9
- **Files:** `packages/shared/src/projects/account.test.ts`, `apps/api/test/integration/budget-ledger.test.ts`, `apps/api/test/integration/finance-lists.test.ts`, `docs/architecture/WORKFLOW_ENGINE.md`, `docs/MASTER_SPEC.md`
- **Approach:**
  - Extend the view test at `budget-ledger.test.ts:495` from two workflows to every shipped workflow.
  - Add a shared unit test that every `LEDGER_BUCKETS` entry is read by `accountOf`.
  - Add or confirm one test per surface that an advance is not in used and a volunteer claim is not in the beneficiaries' cost.
  - Write the map table in the two documents.
- **Tests:**
  - unit: every bucket of the list moves the account; an advance alone leaves used at zero on every workflow; volunteer expenses never change used or remaining.
  - integration:
    - the view equals `accountOf` on each of the six workflows;
    - the Finance budgets list and its export keep the advance and the volunteers' expenses out of used;
    - the dashboard's budget card is the account response (`BudgetSection` reads `/projects/{id}/account`), so the account case covers it; the dashboard service carries no money.
  - existing: covered by `budget-ledger.test.ts`, `project-account.test.ts`, `finance-lists.test.ts`, `project-dashboard.test.ts`, `accounts.test.tsx`; extend, don't duplicate.
- **Done when:** the new cases pass and the map table names a service for every row, Phase 5 rows marked.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. The used bucket comes from the template
- **Goal:** the money rule of a workflow is a field of its template, read by the code and the view alike; this unit adds all three template fields (`money`, `components`, `application_limit`) and raises the six versions, which U3 then reads.
- **Requirements:** R2, R3
- **Files:**
  - templates and checks: `docs/architecture/workflow-templates/{schema.json,advance-voucher.yaml,implementation-evidence.yaml,*.yaml}`, `packages/shared/src/jsonb/workflow-definition.ts`, `scripts/check-docs.mjs`;
  - shared account: `packages/shared/src/projects/account.ts`;
  - API callers: `apps/api/src/services/{project-account,finance-lists,project-lifecycle,project-quotas,alert-scan}.ts`, `apps/api/src/exports/finance-rows.ts`;
  - web: `apps/web/src/admin/projects/accounts/CostLines.tsx`, `apps/web/src/api/schemas/*` (account);
  - migration: `apps/api/prisma/migrations/<ts>_budget_used_from_template/{migration.sql,down.sql}`;
  - contract: `docs/api/openapi.yaml` (the account's `usedBucket`).
- **Approach:**
  - Follow how `photo_rule` and the guards read the definition (`workflow/registry.ts`).
  - `usedBucketOf(definition)` reads `money.used` with the default `spent`.
  - Every caller passes the definition it already selects.
  - The view migration follows `20261230200000_budget_used`, and first backfills the three fields into the stored rows of the six shipped keys.
- **Tests:**
  - unit:
    - a definition with `money.used: actual_expense` uses the actual expense;
    - one without `money` uses the money spent;
    - the template schema refuses another value.
  - integration:
    - the account, the Finance list, the close's audit and the budget alert read the same used figure on a safe water and a distribution project;
    - the view equals `accountOf` on both (U1's test, now read from the template);
    - a safe water project on a definition row stored before the change keeps its used figure after the migration, and an open application visit project still has no limit.
  - existing: covered by `budget-ledger.test.ts`, `project-account.test.ts`, `finance-lists.test.ts`, `alert-scan` tests, `apps/api/src/workflow/project-close.spec.ts`, `accounts.test.tsx`.
- **Done when:** no code or SQL names a workflow key to choose the used bucket (grep `ACTUAL_EXPENSE_WORKFLOWS`, `IN ('advance_voucher'`), and all the tests above pass.
- **Depends on:** U1
- **Size:** M
- **Risk area:** payments, migration
- **Status:** done

### U3. The workflows come from the templates
- **Goal:** the wizard offers every workflow template that is loaded, with its names, components and limit rule.
- **Requirements:** R4
- **Files:**
  - shared: `packages/shared/src/projects/{workflow-defaults,requests,templates}.ts`;
  - API: `apps/api/src/services/{projects,project-definition}.ts`, `apps/api/src/routes/projects.ts` (`GET /workflows`), `docs/api/openapi.yaml`;
  - web: `apps/web/src/api/schemas/{project-admin,templates}.ts`, `apps/web/src/admin/projects/setup/{CreateStep,BasicsSection,WindowSection,wizard-steps}.tsx|ts`;
  - i18n: `packages/shared/src/i18n/messages/{bn,en}/errors.json` (`workflow.unknown`).
- **Approach:**
  - The definition already carries `title_bn`/`title_en`, and U2 added `components` and `application_limit` beside them.
  - `WORKFLOW_COMPONENTS` and `WORKFLOWS_WITHOUT_LIMIT` go, read from the definition instead.
  - `WORKFLOW_KEYS` stays only as the list of shipped templates for the seed and tests, never in a request schema.
  - The route follows the `defineRoute` pattern of `routes/projects.ts`, with the permission `project.create`.
- **Tests:**
  - unit: a template's components must be known component keys; the request schema accepts a new key and refuses `Bad-Key`.
  - integration:
    - `GET /workflows` lists the six with their titles for a PM, and is refused for a volunteer (403);
    - a project of an unknown key is refused as `workflow.unknown` (400);
    - a project of a template-only key gets the template's components;
    - the limit rule follows `application_limit`.
  - unit (web): the wizard lists what the API returns, with the template's title for a key it has no kind for; the window step asks the limit only where the workflow has one.
  - existing: covered by `apps/api/test/integration/projects.test.ts`, `templates.test.ts`, `apps/web/src/admin/projects/setup/*.test.tsx`; update.
- **Done when:** grep finds `WORKFLOW_KEYS` in no request schema or screen, and the tests above pass.
- **Depends on:** U2
- **Size:** L
- **Risk area:** none
- **Status:** done

### U4. Component behaviour chosen by the component
- **Goal:** the tabs, figures and checks that belong to a component follow the project's components, not its workflow key.
- **Requirements:** R5
- **Files:**
  - web: `apps/web/src/admin/projects/frame/tabs.ts`, `apps/web/src/admin/projects/ProjectOverviewPage.tsx`, `apps/web/src/admin/projects/LifecycleActions.tsx`, `apps/web/src/admin/volunteers/VolunteerProfilePage.tsx`, `apps/web/src/features/projects/MyProjectPage.tsx`, `apps/web/src/admin/projects/accounts/{AccountPage,CostLines}.tsx` (the exam-gated support line, the "built" label by staged work), `apps/web/src/admin/projects/issues/IssuesPage.tsx`;
  - access: `apps/api/src/access/conditions.ts` (checked; the house attach stays, by staged work);
  - API: `apps/api/src/services/qurbani/*.ts` (where a key is checked), `apps/api/src/services/project-dashboard.ts`;
  - tests: their tests.
- **Approach:**
  - List every `workflowKey ===` outside staged work (the research list in this plan's Problem).
  - For each, read the component the behaviour belongs to (`donors_animals`, `distribution`).
  - Keep `stagedWork` for house and tube well.
- **Tests:**
  - unit (web):
    - a session with `donors_animals` on shows "ডোনার" and "পশু" whatever its key, and one without them doesn't;
    - the summary shows the distribution figures where the `distribution` component is on.
  - integration: the volunteer's animals follow the component; with `donors_animals` switched off on a session that has donors without their photo email, the close is still refused.
  - existing: covered by `frame.test.tsx`, `summary.test.tsx`, `qurbani` API tests, `qurbani.test.tsx`; update.
- **Done when:** grep for `workflowKey === '` in `apps/web/src` and `apps/api/src` finds only staged-work and template-loading code; each one left is listed with its reason in `docs/architecture/WORKFLOW_ENGINE.md` (the code comments say the reason in plain words).
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. A seventh project type from a template alone
- **Goal:** prove with a throwaway meat-distribution template that a new type of known work needs no code.
- **Requirements:** R6
- **Files:** `apps/api/test/integration/new-workflow-template.test.ts`, `apps/api/test/fixtures/workflow-templates/meat-distribution.yaml`, `apps/web/src/admin/projects/frame/frame.test.tsx`
- **Approach:**
  - Load the fixture with the templates' loader (`workflow/templates.ts`, `readWorkflowTemplates(dir)`) into the test database, as `reference:sync` does.
  - Then drive the real app as `distribution.test.ts` / `dispatches.test.ts` do.
- **Tests:**
  - integration, one journey on key `meat_distribution`:
    - `GET /workflows` lists it;
    - a PM creates the project with its default components; setup passes and it activates;
    - a volunteer's application is approved;
    - the RPM dispatches and the volunteer receives;
    - the row is distributed with its photo and the application completes;
    - `spent` holds the cost, and the account's used equals it;
    - the dashboard counts it among the distributed.
  - unit (web): a session of key `meat_distribution` with the distribution component shows the "বিতরণ" tab and no "ডোনার" tab.
- **Done when:** the journey passes with no change outside the test folder.
- **Depends on:** U2, U3, U4
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. The money by fund source
- **Goal:** the Finance Team and the program-level officials read the totals of their projects by fund source.
- **Requirements:** R7, R9
- **Files:**
  - API: `apps/api/src/services/finance-lists.ts`, `apps/api/src/routes/finance.ts`, `docs/api/openapi.yaml`;
  - shared: `packages/shared/src/expenses/` (the filter schema), the pure fold in `packages/shared/src/projects/account.ts` (`fundTotals`);
  - tests: `apps/api/test/integration/finance-lists.test.ts`, `packages/shared/test/*`.
- **Approach:** follow `FinanceListsService.projects` (`finance-lists.ts:257`) for the reach, the filters and `budgetAccounts`. Fold each project through `accountOf`, then sum per source kind and per named donor.
- **Tests:**
  - unit: the fold counts the projects and sums planned, used and remaining per source, and keeps the advance and the volunteers' expenses apart; a named donor's fund is its own row.
  - integration:
    - the Finance Team reads every source across programs;
    - a PM reads only their program;
    - the program and year filters narrow the totals;
    - an RPM reaching by area gets an empty list;
    - a volunteer is refused (403);
    - an advance on a safe water project raises no used figure.
- **Done when:** the route answers by the OpenAPI document (the drift test passes) and the cases above pass.
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done

### U7. The "উৎস অনুযায়ী" tab and its export
- **Goal:** the totals show on the Finance page and leave as Excel or CSV.
- **Requirements:** R8
- **Files:**
  - web: `apps/web/src/admin/finance/{FinancePage.tsx,finance-columns.tsx,finance-api.ts}`, `apps/web/src/api/schemas/finance.ts`, `packages/shared/src/i18n/messages/{bn,en}/admin.json`;
  - exports: `apps/api/src/exports/{finance-rows,service}.ts`, `packages/shared` export list names, `docs/api/openapi.yaml`;
  - tests: `apps/web/src/admin/finance/*.test.tsx`, `apps/api/test/integration/exports*.test.ts`.
- **Approach:** a fifth tab beside the four lists, built like the budgets tab (`FinancePage.tsx`), its filters in the address; the export as the budgets list's export.
- **Tests:**
  - unit (web):
    - the tab "উৎস অনুযায়ী" shows a row per source with "প্রকল্প", "পরিকল্পিত", "ব্যবহার", "বাকি", "স্বেচ্ছাসেবকের খরচ (দাবি)", "স্বেচ্ছাসেবকের খরচ (পরিশোধ)";
    - the program and year filters change the request;
    - an empty reach shows the empty state.
  - integration: the export of `fund_sources` writes those columns for the Finance Team; a PM's export holds only their own program, also when the filter names another program; an RPM reaching by area exports no rows; a reader without `budget.view` is refused.
  - e2e: none; the tab follows the budgets tab, whose flow `exports.spec.ts` covers. The UI check is in the component test.
- **Done when:** the tab shows the totals at 1280 and 360 px and the export downloads them.
- **Depends on:** U6
- **Size:** M
- **Risk area:** none
- **Status:** done

### U8. The documents
- **Goal:** the decisions, rules, screens and status say what T4.5 made.
- **Requirements:** R1
- **Files:** `docs/DECISION_LOG.md` (D-240), `docs/BUSINESS_RULES.md` (BR-420 a new type of known work needs only a template and its configuration; BR-421 the money by fund source), `docs/architecture/WORKFLOW_ENGINE.md`, `docs/MASTER_SPEC.md`, `docs/ui/SCREENS.md`, `docs/architecture/workflow-templates/README.md`, `docs/STATUS.md`, `CLAUDE.md`
- **Approach:** as U14 of the last plan: the map lines and each document's own entry.
- **Tests:** `pnpm docs:check`, `pnpm rules:status --phase 1 --report-only`.
- **Done when:** the checks pass and every R names where it is documented.
- **Depends on:** U1 to U7
- **Size:** S
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 5, grouped 12, all at once 2)
- **Signals:** N 8, L 1,250, R 1, Fd 5, C 5, P 0
- Scoring: one by one gets 1 (L) + 2 (Fd) + 2 (C) = 5, and since N is over 4 its points pass to grouped. Grouped gets 2 (N) + 2 (L) + 2 (R) + 1 (Fd) = 7, plus 5 = 12. All at once gets 1 (N) + 1 (P) = 2.
- **C1** after U1: foundation, the tests every money change is measured against.
- **C2** after U2: the money rule and the view migration (risk), which U5 and U6 build on.
- **C3** after U3: foundation of U5, the largest unit.
- **C4** after U4: foundation of U5.
- **C5** after U6: foundation of U7, with the proof U5 in the same group.
- **C6** after U8: end, with the whole-branch check.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, `pnpm docs:check`
- `pnpm test` (with `docker compose up -d` for the `api-db` project)
- `pnpm --filter @css/api contract:coverage`
- the drift test `apps/api/test/api/openapi-drift.test.ts`
- after the migration: `pnpm db:migrate` on css_erp_test through the test template, and on css_erp_dev after the merge (allowed)
- `pnpm e2e` specs touching the wizard and the session tabs: `projects.spec.ts` (the wizard), `distribution.spec.ts`, `qurbani.spec.ts`, `dashboard.spec.ts`

## Risks and rollback
- **The view migration** (U2): `down.sql` makes the `CASE` view again with the grant. Nothing in the API reads the view; the reporting role does.
- **Template versions:** the six shipped templates rise one version. The migration backfills today's values into the stored rows of the six keys, so a project made before keeps its used figure and its limit rule; `down.sql` takes them out again. U2 tests a safe water project made on the earlier row: its used figure is the same before and after the migration.
- **Money figures:** U1's tests are written before U2 changes the code, so any change of a figure fails them.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `refactor/activity-ledger-consolidation`
- **Updated:** 2026-12-31 13:40
- **Next:** the finish: the pre-merge tests, plan `done`, the owner's report; the push only on the owner's word
- **Reviewed through:** C6 at 68d45ebe (+ fixes)
- **Uncommitted:** none
- **Notes:** C6: no findings from the three reviewers (the standards reviewer stopped early and read only the API, the migration and the tab). Script leads: the tab props shared as `FinanceTabProps`; `fundTotalSchema` now checked against the real API in `money.contract.test.ts`; the remaining duplicate lead is the tab's column list, which resembles the budgets list's but has its own figures, left as is. The whole-branch check: `workflowSchema` and `usedBucketsOf` are tested (the projects contract test, `budget-ledger.test.ts`). P3 seen, not fixed: an export of the fund totals reads them once per batch; with a handful of funds a single batch holds them all. U8: D-240, BR-420 (M06 section) and BR-421 (M10 section) with their test lines, WORKFLOW_ENGINE §14 "As built", the templates README, MASTER_SPEC B6, SCREENS SCR-087, STATUS and the CLAUDE.md map; `docs:check` and `rules:status --phase 1` pass. U7 as built: the export list `fund_sources` (shared `FINANCE_LISTS`, its catalogue and bn/en words) reads through `fundSourcesWhere` and `fundTotalRows` of `finance-lists.ts`, shared with the route; its rows are the totals, keyed by the fund (`zakat`, `donor:<name>`), the whole set read once and sliced after the last id; reach as the budgets list (projects reached whole, no protected class). The export job's kind is a CHECK of `export_jobs`, so a small migration `20261231120000_export_fund_sources` (with its down.sql) adds the kind; the deploy note covers it with the other. Web: `FundSourcesTab.tsx` the fifth tab with the program and year filters in the address and the export; the paged lists are `PagedFinanceList`. Existing column words were reused (তহবিল, ব্যবহৃত, বাকি, স্বেচ্ছাসেবকের দাবি, স্বেচ্ছাসেবককে পরিশোধ), so the tab's headers differ from the plan's suggested wording. C5: no findings from the three reviewers; the script's duplicate lead fixed (`PROJECT_FUND` the one-fund select of the budgets list, its export and the totals; `projectMoney` the planned budget and account shared by `budgetFigures` and the totals). The OpenAPI description keeps its rule and decision ids as every other operation there does. For the owner's report: the totals count every project with a fund whatever its state, a draft or a cancelled one included, as the budgets list does without its status filter. U6 as built: `fundTotals` (shared `account.ts`) folds each project's own `accountOf` by its one fund, one row per kind and per named donor (zakat, sadaqah, general, then donors by name), a project without a fund left out; `FinanceListsService.fundSources` selects the projects through `wholeProjects` (so an area-only reader reads an empty list) with the program and year filters (`FUND_SOURCES_FILTER`, kept beside `FINANCE_FILTERS` in the API, not in shared, as the other finance filters are); `GET /finance/fund-sources` (`budget.view`, not paged) answers the totals with the advance as its own figure. U5 as built: the fixture `apps/api/test/fixtures/workflow-templates/meat-distribution.yaml` extends `distribution` with its own key, title and components; the test merges it with the shipped templates, checks its names as the sync does and stores it with its transitions; the whole journey passed on its first run with no change outside the test folders. The web frame test gained a `components` argument on its serve helper. C4: no findings from the three reviewers; the script leads fixed (one shared `ENABLED_COMPONENTS` select, tests of `hasComponent` and `buildsHouses`). Seen in review, not a regression: a PM who switches donors and animals off while donors still wait for their photos keeps the close refused and loses the donor and animal tabs until the component is switched on again (the donor routes already refused a session without it). U4 as built: the official project view and a volunteer profile's projects carry `components` (switched on); the web reads them through `hasComponent` (`lib/components-on.ts`) for the distribution, donors and animals tabs, the animals on the profile, the close notice and the summary's distribution figures; the house checks read `buildsHouses` of `lib/work-kind.ts`; the server's Qurbani checks already read the component and its close guards read the data (a test proves a guard still waits with the component off). Many server rules stay keyed by workflow (house, safe water money paid ahead, tree planting visit, self-reliance exam gate and evidence): they are business rules of those workflows, listed with reasons in WORKFLOW_ENGINE §13.1, and the web's exam-gated support line follows the server's. C3: security no findings; logic found that `/workflows` (project.configure) is closed to an RPM on the setup page, so the limit rule moved onto an official's read of one project (`limitRequired`, from the template version the project was made from, as the activation reads it; the list leaves it out), the basics read the list only where the workflow may change, the new-project step shows a failed list with a retry, the two template screens share `useWorkflowNameByKey`, and `workflows-api` has its own test; dropped `limitRequiredOf`. U3 as built: `GET /workflows` (permission `project.configure`, scope program, as the setup reads it) lists the newest version of every template the database holds, `_common` left out, with its names, `projects`, `components` and `limitRequired`; a key in a request is any `^[a-z][a-z0-9_]*$` of at most 64 (`workflowKeySchema`), an unknown one still refused as `validation.option_unknown`; `WORKFLOW_KEYS` stays for the seed and the tests only, `WorkflowKey` is a string; `WORKFLOW_COMPONENTS` and `WORKFLOWS_WITHOUT_LIMIT` are gone, the starting components and the limit rule come from the template; the official project view gained `workflowTitle` so a project of a new template is named without a new translation (the web's `useWorkflowName` uses the app's text of a shipped workflow first). Two web accessibility tests time out at 5 s only in the full web run under load and pass alone. Deploy note (C2): the migration and this code go out together; code from before it refuses a stored definition carrying `money`, so a rollback of the code runs this migration's `down.sql` first, and a project activated meanwhile has the new fields in its snapshot too. U2 as built: the templates carry `components` and `money` (no `application_limit`, see below); versions raised by one each; `usedBucketOf(money)` and `accountOf(rows, usedBucket)`; the API reads the bucket with `usedBucketsOf`/`usedBucketOfProject` (`services/project-account.ts`) from the definition row the project was made from, as the view does, not from the project's snapshot (the money rule is no project override); the approval room reads `ledgerSums` and needs no bucket; the migration is marked data only (the view keeps its columns) and backfills `money` only into stored safe water and self-reliance rows; the only key names left are in that one-time backfill and its down.sql. `startingComponents` still reads `WORKFLOW_COMPONENTS`, held equal to the templates by a test until U3. Found while reading for U2: the per-volunteer limit is already data (`defaults.limit_counts`, read by `limitRequired`), so no `application_limit` field is added; U3 replaces `WORKFLOWS_WITHOUT_LIMIT` with it. An unknown workflow key is already refused as `validation.option_unknown` (422) by `projects.ts` `workflow()`; U3 keeps that code instead of a new `workflow.unknown`. C1: no P0/P1; the map's spent row described U2's rule early (reworded); a dashboard test was dismissed since its budget card is the account response. U1: much of the unit layer existed (`account.test.ts` sums every bucket, the advance is not used); added the invariant over every workflow, the view test over all six workflows with the account and Finance list readers, and the export of an advance. The dev database container had stopped (Docker restarted, exit 255) and was started again with `docker start`, not recreated. The owner chose the fund-source totals now, small (2026-12-31). The plan review (two reviewers) asked the migration to backfill the stored definition rows and the close guards to stay data-based; both are in the plan.
