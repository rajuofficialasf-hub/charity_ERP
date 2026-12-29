---
title: Fix the three Phase 4 UAT blockers (B-01, B-06, B-07)
status: in-progress
source: plan
date: 2026-12-29
---

# Fix the three Phase 4 UAT blockers

## Goal

The three blockers the Phase 4 UAT found (docs/testing/uat/UAT_RESULTS_PHASE4_2026-12_BN.md on the
branch `docs/uat-phase4-run`) are closed: a form built on the screens carries the zakat assessment
and the tree planting questions the system reads, a zakat-funded session cannot start without the
zakat totals on its form, and a session whose areas are districts gives its houses their paid
volunteer and দায়ী and its applications their volunteer.

## Requirements

- **R1 (B-07).** Where a project's area is a district, an application in that district matches the
  volunteers assigned on that district: the house's paid volunteer and Local দায়ী (candidates and
  the batch), the family's দায়ী (candidates and the choice) and the volunteer an application is
  given to (tree planting). An application outside the project's district areas matches on its
  division, as today. The rule is the one the assignment already uses for a volunteer.
- **R2 (B-01, B-06).** The builder offers "fixed questions" beside the library: the zakat
  assessment (the money questions, gold and silver, the debts with the total loan, and the
  calculated totals `zakat_total_assets`, `zakat_total_debts`, `zakat_net_assets` with the system's
  suggestion) and the tree planting application (`application_kind` with the system's two kinds,
  the institution's name shown for an institution, `saplings_requested`). They come with the
  system, so they work while the question library is empty; their keys are fixed, their texts can
  be changed. A whole part or one question is added the way a library section is.
- **R3 (B-01).** A session with a zakat fund source is refused at activation while its published
  application form lacks any of the three zakat totals (`form_zakat`), as a tree planting session
  is refused without its two questions.
- **R4.** One source for the fixed questions: the base seed's library takes the same definitions.

## Scope

In: R1 to R4, their tests, DECISION_LOG D-237, BUSINESS_RULES BR-413, STATUS.
Out: B-08 and F-23 (the owner's decisions), the F findings and UI proposals, any API contract change.

## Technical decisions

- R1: `projectAreaOf(db, projectId)` in `applications/work-assignments.ts` reads the project's
  areas once and returns the area of a place: its district when the district is one of the
  project's areas, its division otherwise. The assignment of a volunteer in
  `services/project-volunteers.ts` uses the same function, so the two can never drift apart.
  Applications already store `districtId`; no migration.
- R2: `packages/shared/src/forms/ready-sets.ts` holds the two sets as `LibraryField` data
  (bilingual data, as the notification templates are) and `readySections()` turns them into form
  sections through `fieldFromLibrary`. The builder merges them into the library it shows, under
  their own heading, only on a beneficiary application form; the existing library add keeps the
  keys. The tree planting kinds are inline options with the system's codes
  (`educational_institution`, `personal_garden`).
- R3: `setupCheck` gains `form_zakat`; the web wizard maps it to the form step.

## Implementation units

### U1. Area of an application on a district project (R1)
- **Files:** `apps/api/src/applications/work-assignments.ts`, `house-workers.ts`, `daee.ts`,
  `owner-batch.ts`, `apps/api/src/services/project-volunteers.ts`
- **Tests:** integration in `apps/api/test/integration/` (house workers on a district area,
  candidates and batch; a দায়ী; tree planting give), existing suites stay green.
- **Done:** a district project gives workers; a division project behaves as before.
- **Status:** done · **Size:** M · **Risk area:** access · **Depends on:** none

### U2. Fixed question sets in shared, seed from them (R2, R4)
- **Files:** `packages/shared/src/forms/ready-sets.ts` (+ test, index export),
  `apps/api/seed/sets/base/forms.ts`
- **Tests:** unit: the sets pass `checkDefinition` when added to a form; the zakat totals compute.
- **Status:** done · **Size:** S · **Risk area:** none · **Depends on:** none

### U3. Activation refused without the zakat totals (R3)
- **Files:** `packages/shared/src/projects/setup-check.ts` (+ test),
  `apps/web/src/admin/projects/setup/wizard-steps.ts`, i18n `admin.json` bn/en
- **Tests:** unit setup-check; integration `project-lifecycle.test.ts`.
- **Status:** done · **Size:** S · **Risk area:** none · **Depends on:** U2

### U4. Fixed questions in the builder (R2)
- **Files:** `apps/web/src/admin/forms/AddPane.tsx`, `FormBuilderPage.tsx`, `draft.ts` (helper),
  i18n `forms.json` bn/en, component tests
- **Tests:** component: the fixed parts show on an application form with an empty library, a press
  adds the zakat part with its keys, a second press adds nothing; e2e `form-builder.spec.ts` adds
  the tree planting part and publishes.
- **Status:** done · **Size:** M · **Risk area:** none · **Depends on:** U2

### U5. Documents
- DECISION_LOG D-237, BUSINESS_RULES BR-413 and BR-414, SCREENS, STATUS.
- **Status:** done · **Size:** S · **Risk area:** none · **Depends on:** U1 to U4

## Checkpoints

One checkpoint after U5 (five units, one access-touching unit with its own integration tests).

## Verification

`pnpm typecheck`, `pnpm lint`, `pnpm test` (touched packages), the api-db project for U1 and U3,
`pnpm e2e` for `form-builder.spec.ts`, `pnpm docs:check`.

## Progress

- **Branch:** fix/phase4-uat-blockers
- **Next:** checkpoint C1 (test and review of the whole branch)
