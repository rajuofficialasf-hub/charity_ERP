---
title: The re-check's open findings before the Phase 2 gate
status: done
source: plan
date: 2026-12-02
---

# The re-check's open findings before the Phase 2 gate

## Goal

Every finding the re-check of 2026-12-02 left partly done, and every new problem it met, is fixed or explained, so the owner can sign the Phase 2 gate (the owner's word in chat, 2026-12-02: fix them first, then the sign-off).

## Problem

`docs/testing/uat/UAT_RECHECK_2026-12_BN.md`: 65 of the 72 UAT findings are fixed; six are partly done (B-03, B-04, U-04, U-17, U-26, U-51), one could not be seen (U-52), and ten new problems were met (N1 to N10 below, numbered as in that file).

## Requirements

- **R1** (U-04) A rejected volunteer reads as rejected on the profile, and the registration history ends with the rejection: when, by whom and why.
- **R2** (U-17) A date typed at the speed people type fills the field everywhere, the filters bound to the address included.
- **R3** (U-26) The export file kind on the system health page has a name.
- **R4** (N1) Switching off a component of a session that is not a draft asks first.
- **R5** (N2) "আরেকটি আবেদন" opens with the limit's count as it is after the send.
- **R6** (N3) The list of export jobs answers 403 to a caller who may export nothing, as the list's own page does.
- **R7** (N4) The note after an official's own request names the Admin and the Department Head.
- **R8** (N5) The page of a used or unknown set-password link says once whom to ask.
- **R9** (N7) The audit detail names a project, and an item added to or taken from a list reads as words, not JSON.
- **R10** (N8) A volunteer's own profile, while the office asks for corrections, says so above the details.
- **R11** (N9) The volunteer list's search box at 360 px fits its place. The builder's two longest type names (তালিকা থেকে একটি, তালিকা থেকে কয়েকটি) stay on two lines at 1280 px: a shorter name would change the words the builder and its tests use for a small gain.
- **R12** (N10) The runbook says to rebuild the Prisma client and restart the API container after a migration in the Docker development stack.

## Scope

- In: R1 to R12; a re-check of U-51 and U-52 on css_erp_dev once merged.
- Explained, no code: B-03 (NODE_ENV has three values and staging runs as production, so the guard already covers every environment but development and test); N6 (the agent's script sent `/evil`: in a JavaScript string `'/\evil'` the backslash escapes the `e`).
- Owner's word: B-04 needs `pnpm db:seed --set demo` on css_erp_dev (the seed updates only differing values, but it brings the demo rows back to the seed's values).

## Key decisions

- **R6:** the list asks for `export.list` at the access layer, as the page does (U-50 of the fix plan). Every role that holds `report.beneficiary_journey` by default also holds `export.list`; a person left with only the profile PDF follows that job from its own dialog (`GET /exports/{jobId}` is open to every signed-in person for their own jobs). Accepting either permission would need a route rule the access layer and the authorization matrix do not have.
- **R2:** the date field holds a date still being typed (a part empty, a year of fewer than four digits) on the field itself and sends an empty value until it is whole, so the form never keeps an old date the field no longer shows; the values it sent are not taken back as a change when the page hands them back late, so a parent that writes each change to the address never resets the typing.

## Implementation units

### U1. A rejected volunteer reads as rejected
- **Files:** `apps/api/src/services/volunteer-profile.ts` (a `rejected` block from the account's state, its approval and the `auth.rejected` audit row: time, who, reason), `docs/api/openapi.yaml`, `apps/web/src/api/schemas/volunteers.ts`, `apps/web/src/admin/volunteers/VolunteerProfilePage.tsx` (the state chip and the timeline's last step), i18n.
- **Tests:** integration `volunteer-profile.test.ts` (a rejected registration carries the block, an approved one none); web `volunteer-profile.test.tsx` (chip "প্রত্যাখ্যাত", the step with who and why).
- **Status:** done

### U2. A date typed at speed fills the field
- **Files:** `apps/web/src/ui/templates/asf/components/pickers.tsx`, `local.json`.
- **Tests:** `ui.local.fields.test.tsx`: a parent that keeps only what the field sends, typing 23112026 key by key, ends with 2026-11-23; nothing is sent while the year has fewer than four digits.
- **Status:** done

### U3. Names and words
- **Files:** `apps/web/src/admin/system/HealthPage.tsx` (the export kind), `packages/shared/src/i18n/messages/{bn,en}/registration.json` (R7), `apps/web/src/features/auth/InvitePage.tsx` (R8), `apps/web/src/features/account/*` (R10), the volunteer list's placeholder and the builder's type names (R11).
- **Tests:** the pages' own tests (`system.test.tsx`, `InvitePage` test, the account profile test).
- **Status:** done

### U4. Switching off a component asks first
- **Files:** `apps/web/src/admin/projects/setup/ComponentsSection.tsx`.
- **Tests:** `setup.test.tsx`: an active session asks before it switches a component off and writes nothing on "ফিরে যান"; a draft switches at once.
- **Status:** done

### U5. The count after another application, and the export list
- **Files:** `apps/web/src/features/applications/ApplicationFormPage.tsx` (the projects' query refreshed after a send), `apps/api/src/exports/service.ts` (R6), `docs/api/openapi.yaml`.
- **Tests:** web `application-form` test (the limit after "আরেকটি আবেদন"); integration `exports.test.ts` (a volunteer 403, an official 200).
- **Status:** done

### U6. The audit detail reads as words
- **Files:** `apps/api/src/services/audit-log.ts` (project names), `apps/web/src/admin/audit/AuditDetail.tsx` (an object item as its fields).
- **Tests:** integration `audit-log.test.ts` (a project entry carries its name); web `audit.test.tsx`.
- **Status:** done

### U7. Runbook, plan and status
- **Files:** `docs/ops/RUNBOOK.md`, `docs/testing/uat/UAT_RECHECK_2026-12_BN.md` (B-03 and N6 explained), `docs/STATUS.md`.
- **Status:** done

## Checkpoints

One checkpoint after U7 (a small plan of fixes in known areas): `ae-test` on the branch, then `ae-review`.

## Verification

`pnpm lint`, `pnpm typecheck`, the touched unit and integration tests, the OpenAPI drift test, `pnpm docs:check`; Playwright: `registration.spec.ts`, `exports.spec.ts`, `projects.spec.ts`, `admin-settings.spec.ts`, `volunteers.spec.ts`.

## Risks and rollback

Each unit is a small change behind its own test; a revert of the squash commit undoes all of them. No migration.
