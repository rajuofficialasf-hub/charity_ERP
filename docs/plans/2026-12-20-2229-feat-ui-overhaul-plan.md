---
title: A world-class, easy UI for the everyday work (design direction, foundation and the four core journeys)
type: feat
status: in-progress
source: brainstorm
doc_review: 2026-12-20
date: 2026-12-20
---

# A world-class, easy UI for the everyday work

## Goal
A volunteer on a phone and an official on a phone or a computer find what needs them at once and finish their everyday work in fewer steps. The owner judges the look and the ease of every changed page as world-class, page by page.

## Problem
Everything works, but the owner is not satisfied with the UI (2026-12-20): the work is hard to do (hard to find things, too many steps, unclear what comes next), it does not look good, and it is hard to use on a phone. An earlier visual redesign (`2026-11-01-1549-feat-visual-redesign-plan.md`) and the move to the asf UI system (`2026-11-03-1200-migrate-asf-ui-plan.md`) changed the look of pages one by one. They did not rework how the work flows, and that is where most of the dissatisfaction sits.

## Requirements

### Stage A: the design direction
- **R1** Before any page of the app changes, the owner sees 2 or 3 clickable samples of the same three screens: an official's home, the office's application list with one application open, and a volunteer's phone screen for the day's work. Each sample is shown on a computer and at 360 px, in light and dark.
- **R2** The samples differ in layout, navigation, density and the way a task is presented. All of them keep the asf colours, fonts, radius and icons (`apps/web/src/ui/tokens.ts`).
- **R3** The owner picks one sample, or parts of several, and the choice is written in DECISION_LOG before Stage B starts.

### Stage B: the foundation every page stands on
- **R4** The app shell follows the chosen direction: the sidebar and top bar on a computer, the bottom tabs and the "আরও" sheet on a phone. Every page gets the new shell without code of its own.
- **R5** Each role reaches its everyday tasks within two presses from its home. The menu shows a role only what that role can open.
- **R6** Each role's home starts with what needs that person now, as a list of tasks with a direct action on each, before any figures or links.
- **R7** The shared pieces take the new direction in one place, the asf template and its contract: page header, cards, lists and tables, filters, forms, dialogs, status marks, timelines, and the empty, loading and error states. Pages built from them change without code of their own.
- **R8** On a phone every control is at least 44 px, the main action of a form stays within reach of the thumb at the bottom of the screen, lists show as cards, and nothing scrolls sideways at 360 px.
- **R9** A form has one clear main action, says what is wrong next to the field in plain words, and shows how far along a form of several parts is.

### Stage C: the four core journeys, one at a time
- **R10** The volunteer's phone: the home, a new application with the identity lookup, "আমার আবেদন", the day's distribution and the day's construction.
- **R11** The office's application review: the official's home, the application list of a project, and one application with its decision.
- **R12** The project pages: finding a program and a project, the session's frame with its tabs, the summary, and the distribution, construction, issue and account tabs.
- **R13** Profiles and registration: the beneficiary's 360° profile, the volunteer's profile, and a volunteer's registration.
- **R19** (owner, 2026-12-21, after the pictures of journey 4) The profile of a beneficiary, a volunteer and an official reads at a glance with little scrolling: a short head, a few figures, and the rest in tabs that each fit about one screen, opening on a summary of what matters now.
- **R14** Each journey ends with pictures at 1280 px and 360 px in light and dark, and the owner's yes, before the next journey starts.

### What every stage keeps
- **R15** No feature, field, permission, workflow step or business rule is removed or changed. The API stays as it is; a journey that needs a new read records it in DECISION_LOG first.
- **R16** Bengali and English, English digits, light and dark, keyboard use and the accessibility sweep stay as they are on every changed page.
- **R17** The first load stays within the 350 KB budget. Going over it means splitting or loading later, never removing a feature.
- **R18** Every changed page keeps its component and E2E tests passing; a spec changes only where the owner's chosen design changes a label or a step.

## Scope
- In: the design samples, the foundation (shell, navigation, homes, shared pieces, phone and form rules) and the four journeys of R10 to R13.
- Out (not now): the setup and administration pages (form builder, project setup, permission panel, settings, nisab, audit, system health), the Finance Team's page (`/admin/finance`), media, exports, the alerts page (`/admin/alerts`) and the app's problem reports (`/report-problem`, `/admin/problem-reports`) beyond the new shell and shared pieces they inherit; a later stage once the four journeys are approved.
- Out: new features, a change of the asf colours or fonts, changes of business rules or of the API contract.

## Key decisions
- **What is wrong (owner, 2026-12-20):** the work is hard to do, it does not look good, and it is hard to use on a phone. Governs R5 to R9.
- **The foundation first, then the core journeys one by one (owner, 2026-12-20).** Governs R4 to R14.
- **Samples first, then the owner's choice (owner, 2026-12-20).** Governs R1 to R3.
- **Everything inside asf (owner, 2026-12-20):** the samples and the work keep the asf colours and fonts (D-150, ADR-016); the change is in layout, navigation, density and flow. Governs R2.
- **All four journeys are in (owner, 2026-12-20):** the volunteer's phone, the application review, the project pages, profiles and registration. Governs R10 to R13.
- **The owner judges success (owner, 2026-12-20)**, at each journey's end, not a timed test with users. Governs R14.
- **Built through the assunnah-engineering skills:** `ae-ui` for any piece the asf template lacks (listed in `local.json`), `ae-work` unit by unit with `ae-review` at the checkpoints, `ae-e2e` and `ae-test` for the specs, `ae-bangla-copy` for every Bengali word.
- **The direction (owner, 2026-12-20, D-232, UX-27):** the first two samples merged into one standard, sample ঘ of `docs/ui/mockups/2026-12-overhaul/index.html`, written out in `docs/ui/DESIGN_SYSTEM.md` §4.5: the light grouped sidebar kept; a home with the welcome band, the task list with large counts and direct actions, and project cards; a list beside its open record from 900 px; green field screens with one large green action for a volunteer; the office's main button dark. Governs R4 to R13.
- **Profiles at a glance (owner, 2026-12-21, D-233, UX-28):** after journey 4 the owner asked for profiles that are easier to read with less scrolling and a modern look, was shown a sample canvas (https://claude.ai/artifact/4PVNtmJXFRPas9gSZceRgT, the owner's own artifact) and said "আপাতত যা করেছ ঠিক আছে চালিয়ে যাও". The standard is in `docs/ui/DESIGN_SYSTEM.md` §4.5. The figures come only from what each profile already receives; a figure that needs a new read (the money a person received, a volunteer's counts of applications) waits for its own decision. Governs R19.
- **Phase 4 waits (owner, 2026-12-20):** T4.3 (safe water, trees) and the later Phase 4 tasks start only after this overhaul, so the new pages are built in the new design from the start.

## Technical decisions
- **Stack profile unchanged** (`ST-40` to `ST-44`): the CLAUDE.md profile stays as it is. No new library is planned; a piece that turns out to need one is added only after its licence check, through `ae-ui` (`RE-UI-01` to `RE-UI-05`).
- **The samples are static clickable HTML** (Stage A), kept in `docs/ui/mockups/2026-12-overhaul/` like the earlier `docs/ui/mockups/programs-projects.html`, with the asf values copied from `apps/web/src/ui/tokens.ts`. They are shown to the owner as a private Claude artifact (it loads fast over the Tailscale relay) and are never part of the app's build. They use made-up names and numbers only, no demo or real person.
- **One place changes every page** (`RE-UI-01`, `RE-UI-02`): the look goes into the asf template (`theme/theme.ts`, `theme/overrides.ts`, `theme/shadows.ts`, `components/*`) and the page tokens (`src/styles/tokens.css`). Pages keep importing only `@/ui`; MUI stays inside the template folder (`test/template-boundary.test.ts`).
- **A piece the template lacks is built with `ae-ui`**: added to `contract.ts`, tested in `ui.local.<piece>.test.tsx`, listed in `local.json` with its picture in `docs/ui/asf-pieces/`, and shown in `src/dev/AsfGallery.tsx`.
- **The menu only reflects access** (`RE-SEC-*`): which destinations a role sees stays computed in `src/admin/navigation.ts` from the same role lists; the server still decides every request. No permission name or rule changes.
- **Labels and steps stay where the design allows** (`TS-15`, `TS-24`): a spec changes only where the chosen design changes a label or a step, and that change is written in the unit's commit. Every touched page keeps its component tests; the e2e specs listed per unit run at the unit's end.
- **Words through `ae-bangla-copy`**: every new or changed Bengali text is a bn/en key (`pnpm i18n:check`, the lint rule against literal UI text), English digits.
- **Pull requests**: PR 1 = U1–U2 (the samples and the decision, docs only); PR 2 = U3–U6 (the foundation); then one PR per journey (U7, U8, U9, U10). Each goes into `develop` after a green CI run.
- **Decision ids**: the owner's choice becomes the next free D-number on `develop` (D-232 today; checked again before the merge) and the next free UX-number in `docs/ui/DESIGN_BRIEF.md` (UX-27 today, the brief already runs to UX-26; checked again before the merge).

## Implementation units

### U1. Three design samples for the owner
- **Goal:** the owner can click through 2 or 3 directions of the same three screens and pick one.
- **Requirements:** R1, R2
- **Files:** `docs/ui/mockups/2026-12-overhaul/index.html` (one self-contained page: the three directions, their three screens, and the switches)
- **Approach:** follow `docs/ui/mockups/programs-projects.html` (static HTML, inline CSS on the asf values). Each direction shows the official's home, the application list with one application open, and the volunteer's day-work phone screen, with a width switch (1280 / 360) and a light-dark switch. The directions differ in navigation (sidebar, top bar, bottom tabs), density, and how a task is presented (task list first, cards, a step-by-step phone flow). Bengali text through `ae-bangla-copy`.
- **Tests:**
  - e2e: none (not part of the app). A one-off browser check: each page opens at 360 px and 1280 px in light and dark without sideways scrolling, and every switch works.
- **Done when:** the samples are created as a private artifact and the owner has picked a direction, or parts of several, in chat.
- **Depends on:** none
- **Size:** L
- **Risk area:** none
- **Status:** done

### U2. Record the owner's choice
- **Goal:** the chosen direction is written down so every later unit follows it.
- **Requirements:** R3
- **Files:** `docs/DECISION_LOG.md`, `docs/ui/DESIGN_BRIEF.md` (the next free UX-number, UX-27 today), `docs/ui/DESIGN_SYSTEM.md` (the direction: navigation, density, page anatomy, phone rules), `docs/STATUS.md`, this plan (U3–U10 details adjusted to the choice, without changing the requirements)
- **Approach:** the earlier entries of the brief and D-150. The entry gives the owner's words, the chosen sample (A, B or C, or which parts of which), the direction's navigation, density, page anatomy and phone rules, and the earlier UX rows it amends, marked as the brief's amend convention says.
- **Tests:**
  - unit: `pnpm docs:check` passes.
- **Done when:** the decision is in DECISION_LOG with the owner's words, and PR 1 is open.
- **Depends on:** U1
- **Size:** S
- **Risk area:** none
- **Status:** done

### U3. The template's new look: theme and shared pieces
- **Goal:** every page built from the asf pieces takes the chosen look without code of its own.
- **Requirements:** R7, R8, R16, R17
- **Files:** `apps/web/src/ui/templates/asf/theme/{theme,overrides,shadows}.ts`, `apps/web/src/ui/templates/asf/components/{page,data-table,filter-bar,dialog,drawer,states,status,stats,record,tabs,form,form-parts,fields,button}.tsx`, `apps/web/src/ui/contract.ts` (new props only), `apps/web/src/styles/{tokens,base,globals}.css`, `apps/web/src/dev/AsfGallery.tsx`, `apps/web/src/ui/templates/asf/ui.contract.test.tsx`, `ui.extended.test.tsx`, `ui.local.*.test.tsx`, `docs/ui/asf-pieces/*`, `docs/ui/DESIGN_SYSTEM.md`
- **Approach:** follow `docs/ui/DESIGN_SYSTEM.md` §4.5 and the sample ঘ. The theme overrides already set every MUI piece in one place (`theme/overrides.ts`); change the knobs there (type scale, spacing, radius, surfaces, density) inside the asf tokens. A data table shows its rows as cards under 600 px through the table's own prop, not per page.
- **Tests:**
  - baseline: before the first change of this unit, run `e2e/screens.spec.ts` and keep its pictures outside the repository as the "before" set for the comparison at C2.
  - unit: a control (button, field, tab, chip that acts) is at least 44 px tall at phone width; a data table with the card prop draws cards under 600 px and a table above; the page header shows title, purpose line and actions; the empty, loading and error states keep their accessible names.
  - e2e: `e2e/asf-gallery.spec.ts` (every piece in light and dark), `e2e/a11y.spec.ts`, `e2e/theme.spec.ts`.
  - existing: covered by `ui.contract.test.tsx`, `ui.extended.test.tsx`, `ui.local.*.test.tsx`, `e2e/asf-gallery.spec.ts`; update them, don't duplicate.
- **Done when:** the gallery shows every piece in the new look at 1280 and 360 px in both themes, the tests pass, and `bundle:report` stays under 350 KB.
- **Depends on:** U2
- **Size:** L
- **Risk area:** none
- **Status:** done

### U4. The shell and the navigation
- **Goal:** each role reaches its everyday tasks within two presses from its home, on a computer and on a phone.
- **Requirements:** R4, R5
- **Files:** `apps/web/src/components/shell/{AppShell,AppBar,MoreSheet,ProfileMenu,breadcrumb}.tsx`, `apps/web/src/components/shell/shell.css`, `apps/web/src/admin/navigation.ts`, `apps/web/src/components/shell/shell.test.tsx`, `apps/web/src/admin/navigation.test.ts`, `apps/web/e2e/shell.spec.ts`, `apps/web/e2e/roles.spec.ts`, i18n `shell`/`nav` keys
- **Approach:** keep `sidebarFor`, `tabsFor` and `moreFor` as the one source of each role's destinations; the sidebar stays light and grouped as the asf shell draws it; regroup its destinations by everyday task and keep the counts the app already knows (§4.5 "Navigation").
- **Tests:**
  - unit: for every role in `roles.ts`, each of its everyday destinations is a sidebar item or a phone tab, or one press inside one; no role is offered a destination its role lists do not allow.
  - e2e: `/` for a volunteer at 360 px shows the bottom tabs with "আমার প্রকল্প" and "আমার আবেদন"; the Monitoring Team reaches the alerts from the menu in one press at 1280 px and two at 360 px (the RPM's two presses to a project's applications wait for the project cards of U5's home); `roles.spec.ts` keeps each role's refusals.
  - existing: covered by `shell.test.tsx`, `navigation.test.ts`, `e2e/shell.spec.ts`, `e2e/roles.spec.ts`, `e2e/role-change.spec.ts`.
- **Done when:** the shell tests and the role specs pass, and the shell matches the chosen direction in both widths and themes.
- **Depends on:** U3
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. Each role's home starts with its work
- **Goal:** a person's home opens with what needs them now, each item with its direct action.
- **Requirements:** R6
- **Files:** `apps/web/src/features/home/{MyWorkPage,AttentionList,HomeWidgets,TodayBanner}.tsx`, `widgets.ts`, `home.css`, `MyWorkPage.test.tsx`, `apps/web/e2e/home.spec.ts`, i18n `home` keys; as built also `ProjectTile.tsx`, `Loaded.tsx`, `home-api.ts`, the template's `AttentionCard` and `SummaryBanner` with the contract, their test, the gallery and `local.json`, `e2e/house-construction.spec.ts`
- **Approach:** `GET /me/attention` already gives the counted items and their routes (`ATTENTION_ROUTES` of `@css/shared`); the welcome band comes first, then the task list with a large count and a direct action per row, then the person's projects as cover cards, then the role's other widgets (§4.5 "A home"). No new read.
- **Tests:**
  - unit: the attention items render before the widgets; each item has one action that opens its route; with no item the home says so in one line.
  - e2e: an RPM at 1280 px reaches a project's applications in two presses from the home (the project's card, then its applications tab); the procurement member's home shows the issue item and opens it in one press (as in `house-issues.spec.ts`); the volunteer's home at 360 px shows today's work first.
  - existing: covered by `MyWorkPage.test.tsx`, `e2e/home.spec.ts`, `e2e/dashboard.spec.ts`.
- **Done when:** every role's home shows its tasks first, and the tests pass.
- **Depends on:** U3, U4
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. Phone and form rules as template pieces
- **Goal:** a form shows one main action within thumb reach on a phone, its errors beside the fields, and its progress when it has parts.
- **Requirements:** R8, R9
- **Files:** `apps/web/src/ui/contract.ts`, `apps/web/src/ui/templates/asf/components/{form,form-parts,progress}.tsx`, a new `ui.local.form-bar.test.tsx`, `local.json`, `AsfGallery.tsx`, `docs/ui/asf-pieces/form-bar.png`; as built the piece `FormBar` is in `form-parts.tsx`, the focus on the first wrong field in `form.tsx`, the tabs' height handed down by `shell/app-shell.tsx` (`ui.local.shell.test.tsx`), and `features/forms/FormRenderer.tsx` and `features/distribution/TodayPage.tsx` use the piece in place of their own bars (`forms.css`, `distribution.css`), with `e2e/asf-gallery.spec.ts`
- **Approach:** through `ae-ui`: a form's action bar that sticks to the bottom under 600 px (with the safe-area inset) and sits at the form's end above it; the existing `Stepper` shows the parts of a long form.
- **Tests:**
  - unit: under 600 px the main action stays visible at the bottom while the form scrolls; a field's error is tied to its field (`aria-describedby`) and the first error gets focus on submit; the Stepper names the current part.
  - e2e: `e2e/registration.spec.ts` and `e2e/form-logic.spec.ts` keep passing.
- **Done when:** the piece is in the gallery and `local.json`, and the forms of the app use it through `Form`.
- **Depends on:** U3
- **Size:** M
- **Risk area:** none
- **Status:** done

### U7. Journey 1: the volunteer's phone
- **Goal:** a volunteer does the day's work on a phone without hunting or extra steps.
- **Requirements:** R10, R14, R15, R18
- **Files:** `apps/web/src/features/projects/MyProjectsPage.tsx` and the project page, `features/applications/{ApplicationFormPage,MyApplicationsPage,ApplicationDetailPage}.tsx`, `features/distribution/{TodayPage,ReceivePage}.tsx`, `features/construction/{TodayConstructionPage,HouseRow,HouseForm}.tsx`, `features/issues/ProjectIssuesPage.tsx`, their `*.test.tsx`, `e2e/screens.spec.ts`, `docs/ui/SCREENS.md`
- **Approach:** the pieces of U3–U6 and §4.5 "A volunteer's field screen": a green header with the progress, one card per person or house, one large green main action; no new read.
- **Tests:**
  - unit: the touched pages' component tests updated where a label or order changed.
  - e2e: `applications.spec.ts`, `identity-rules.spec.ts`, `distribution.spec.ts`, `house-construction.spec.ts`, `offline.spec.ts` on the mobile project; `screens.spec.ts` writes the pictures at 360 and 1280 px in light and dark.
  - existing: covered by those specs and the pages' component tests.
- **Done when:** the specs pass and the owner says yes to the pictures.
- **Depends on:** U5, U6
- **Size:** L
- **Risk area:** none
- **Status:** done

### U8. Journey 2: the office's application review
- **Goal:** an official finds the applications that need them and decides each one quickly, on a computer and on a phone.
- **Requirements:** R11, R14, R15, R18
- **Files:** `apps/web/src/admin/applications/{ApplicationsPage,ApplicationReviewPage,DecisionDialog,Signals,ChangeLog,QuotaBars}.tsx` and the review panels, their tests, `docs/ui/SCREENS.md`
- **Approach:** the list with the open application beside it from 900 px, rows as cards and the application on the whole screen below that, the decision in a footer that stays in view (§4.5 "A list and its record", "A record").
- **Tests:**
  - e2e: `applications.spec.ts`, `application-rules.spec.ts`, `self-reliance.spec.ts`, `screens.spec.ts`.
  - existing: covered by those specs and `admin/applications/*.test.tsx`.
- **Done when:** the specs pass and the owner says yes to the pictures.
- **Depends on:** U7
- **Size:** L
- **Risk area:** none
- **Status:** done

### U9. Journey 3: the project pages
- **Goal:** an official finds a project and reads or works on any of its tabs without getting lost.
- **Requirements:** R12, R14, R15, R18
- **Files:** `apps/web/src/admin/projects/{ProgramsProjectsPage,ProgramPage,ProjectSeriesPage}.tsx`, `frame/{ProjectFrame,tabs}.ts*`, `summary/*`, `distribution/*`, `construction/*`, `issues/*`, `accounts/*`, their tests, `docs/ui/SCREENS.md`
- **Approach:** the session frame stays the one layout route; only its look and the tabs' layout change.
- **Tests:**
  - e2e: `projects.spec.ts`, `program-pages.spec.ts`, `dashboard.spec.ts`, `distribution.spec.ts`, `house-construction.spec.ts`, `house-issues.spec.ts`, `expenses.spec.ts`, `screens.spec.ts`.
  - existing: covered by those specs and the folders' component tests.
- **Done when:** the specs pass and the owner says yes to the pictures.
- **Depends on:** U8
- **Size:** L
- **Risk area:** none
- **Status:** done

### U10. Journey 4: profiles and registration
- **Goal:** a person's profile reads at a glance, and a volunteer registers on a phone without confusion.
- **Requirements:** R13, R14, R15, R18
- **Files:** `apps/web/src/admin/beneficiaries/BeneficiaryProfilePage.tsx` and its sections, `admin/volunteers/VolunteerProfilePage.tsx`, `features/account/*` (own profile), `features/registration/{RegisterPage,ContactStep,FormSteps}.tsx`, their tests, `docs/ui/SCREENS.md`, `docs/STATUS.md`
- **Approach:** the profile as a summary on top with the sections below; registration on the U6 form pieces.
- **Tests:**
  - e2e: `registration.spec.ts` (also in the `iphone` Playwright project of `apps/web/playwright.config.ts`), `profile.spec.ts`, `official-profile.spec.ts`, `beneficiaries.spec.ts`, `volunteers.spec.ts`, `screens.spec.ts`, `a11y.spec.ts`.
  - existing: covered by those specs and the pages' component tests.
- **Done when:** the specs pass, the owner says yes to the pictures, and STATUS names the next stage.
- **Depends on:** U9
- **Size:** L
- **Risk area:** none
- **Status:** done

### U11. The shared pieces of a profile at a glance
- **Goal:** one head, one row of figures, one "what to know now" list and one layout that the three profiles share.
- **Requirements:** R19, R7, R8, R16
- **Files:** `apps/web/src/ui/contract.ts`, `apps/web/src/ui/templates/asf/components/people.tsx`, `ui.local.people.test.tsx`, `local.json`, `apps/web/src/dev/AsfGallery.tsx`, `docs/ui/asf-pieces/gallery-people.png`, `apps/web/src/components/ProfileGlance.tsx` (new), `apps/web/src/components/profile-glance.css` (new), `apps/web/src/components/ProfileGlance.test.tsx` (new), `packages/shared/src/i18n/messages/{bn,en}/common.json`, `docs/DECISION_LOG.md`, `docs/ui/DESIGN_BRIEF.md`, `docs/ui/DESIGN_SYSTEM.md`
- **Approach:** `ProfileBanner` gains `narrow`: its phone form at every width, for the person's card in a column beside the page (the form U10 built; `compact` of the application panel is the example of such a switch). The app's own pieces on the tokens, as `components/PersonPhoto.tsx` is one: `ProfileGlance` (from 1024 px the person's card in a column that stays in view and the page beside it; one column below), `ProfileFigures` (up to four figures as a definition list, three across on a phone) and `ProfileNow` (a card of marks, each a tone icon, a line and an optional second line or link; a quiet line when there is none).
- **Tests:**
  - unit: `ui.local.people.test.tsx`: the narrow banner keeps the phone form on a computer. `ProfileGlance.test.tsx`: the figures are a list of terms and values and a figure without a value is left out; the marks are a list with their words, a link where one is given, and the quiet line when empty.
  - existing: `ui.local.people.test.tsx` covers the banner's two forms.
- **Done when:** the tests pass and the gallery shows the narrow banner.
- **Depends on:** U10
- **Size:** M
- **Risk area:** none
- **Status:** done

### U12. The beneficiary's profile at a glance
- **Goal:** the 360° profile opens on a summary and keeps every section, in tabs.
- **Requirements:** R19, R15, R16, R18
- **Files:** `apps/web/src/admin/beneficiaries/BeneficiaryProfilePage.tsx`, `admin/beneficiaries/ProfileSummary.tsx` (new), `admin/beneficiaries/beneficiaries.test.tsx`, `admin/admin.css`, `packages/shared/src/i18n/messages/{bn,en}/admin.json`, `apps/web/e2e/{beneficiaries,self-reliance,media,a11y,screens}.spec.ts` and the helpers that open a profile's section, `docs/ui/SCREENS.md`
- **Approach:** the tabs in the address (`?tab=`) as `VolunteerProfilePage.tsx` keeps them. Summary: the marks (blocked with its reason, no identity document, no mobile, waiting corrections, helped more than once in a year or a project), the key details with their copy and call on a phone, and the three newest applications with their states. Details: basic, address, family, contact. Help: how often, applications, distributions, projects by year, exams, dawah, follow-ups. Files: files and media. History: corrections, contact log, blocks, merges, the trail. A tab whose every section the server left out is not shown. The figures: times helped, applications, people of the family, each only when the server sent it.
- **Tests:**
  - unit: `beneficiaries.test.tsx`: the summary is the first tab and shows the marks of a blocked person and a waiting correction; each tab holds its sections; `?tab=help` opens the help tab; a limited view (the Media Team's) shows only the tabs it has something in; the figures leave out what the server did not send.
  - e2e: `beneficiaries.spec.ts`: route `/admin/beneficiaries/:id`, the tabs "সারাংশ", "তথ্য", "সহায়তা", "নথি", "ইতিহাস"; the specs that read a section open its tab first.
  - existing: covered by `beneficiaries.test.tsx` and the specs above; their steps gain the tab.
- **Done when:** the tests and the specs pass, and the pictures at 360 and 1280 px show the summary in the first screen.
- **Depends on:** U11
- **Size:** L
- **Risk area:** none
- **Status:** done

### U13. The volunteer's profile at a glance
- **Goal:** an approved volunteer's profile opens on a summary; a registration under review still opens on its details.
- **Requirements:** R19, R15, R16, R18
- **Files:** `apps/web/src/admin/volunteers/VolunteerProfilePage.tsx`, `admin/volunteers/volunteers.test.tsx`, `packages/shared/src/i18n/messages/{bn,en}/admin.json`, `apps/web/e2e/volunteers.spec.ts` and the specs that read a volunteer's details, `docs/ui/SCREENS.md`
- **Approach:** a first tab "সারাংশ" where the profile is not a registration under review: the marks (blocked with its reason, rejected, a closed account, marked inactive), the contacts, the projects of the newest year and the team. The figures: projects, team members, and the category where the server sent it. The layout of U11.
- **Tests:**
  - unit: `volunteers.test.tsx`: the summary is first for an active volunteer with its marks and figures; a pending registration opens on the details and has no summary; the category figure is absent when the server left the category out.
  - e2e: `volunteers.spec.ts`: the specs that read the details open "তথ্য" first.
  - existing: covered by `volunteers.test.tsx` and `volunteers.spec.ts`.
- **Done when:** the tests and the specs pass.
- **Depends on:** U11
- **Size:** M
- **Risk area:** none
- **Status:** done

### U14. The official's profile at a glance
- **Goal:** an official's profile in tabs, opening on a summary.
- **Requirements:** R19, R15, R16, R18
- **Files:** `apps/web/src/admin/staff/StaffProfilePage.tsx`, `admin/staff/staff.test.tsx`, `packages/shared/src/i18n/messages/{bn,en}/admin.json`, `apps/web/e2e/{official-profile,extra-areas,role-change}.spec.ts`, `docs/ui/SCREENS.md`, `docs/STATUS.md`
- **Approach:** tabs in the address. Summary: the marks (waiting for a password, a closed account, the Main Admin), the place of work (role, program, supervisor), the contacts, and the last sign-in. Details: identity and place. Work: extra areas, the projects with the figures, the roles held. Account: state, last sign-in, devices. The figures from the work read where the viewer may see it: projects, decisions, volunteers.
- **Tests:**
  - unit: `staff.test.tsx`: the summary first with its marks; the work tab holds the extra areas, the projects and the roles held; a viewer without the work read sees no figures.
  - e2e: `official-profile.spec.ts`, `extra-areas.spec.ts`, `role-change.spec.ts`: the steps open the tab they read.
  - existing: covered by `staff.test.tsx` and those specs.
- **Done when:** the tests and the specs pass, the pictures of the three profiles are taken in light and dark, and STATUS names the next stage.
- **Depends on:** U11
- **Size:** M
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped. Table scores: one by one 5, grouped 7, all at once 2. One by one is only for 4 units or fewer, so its 5 is added to grouped (12).
- **Signals:** N 10, L 2,900, R 0, Fd 2 (U3, U4), C 9, P 1 (U6)
- **C1** after U2: the owner's choice of direction; PR 1
- **C2** after U3: foundation for U4–U10
- **C3** after U4: foundation for U5 and U7
- **C4** after U6: a new template piece; end of the foundation, PR 2
- **C5** after U7: the owner's yes on journey 1; its PR
- **C6** after U8: the owner's yes on journey 2; its PR
- **C7** after U9: the owner's yes on journey 3; its PR (split at the 25-file limit if its files pass it)
- **C8** after U10: the owner's yes on journey 4; end
- **Scored again on 2026-12-21 for U11 to U14** (the owner's feedback on journey 4): grouped. One by one 1, grouped 7, all at once 6; one by one is added to grouped (8). Signals: N 4, L 850, R 0, Fd 1 (U11), C 2, P 1 (U11)
- **C9** after U11: foundation for U12 to U14, and new pieces
- **C10** after U14: end

## Verification
- `pnpm typecheck`
- `pnpm lint` (ESLint with the literal-text rule, Prettier, `i18n:check`)
- `pnpm test`
- `pnpm --filter @css/web build` then `pnpm --filter @css/web bundle:report` (350 KB)
- `pnpm e2e` (the unit's specs first: `pnpm --filter @css/web exec playwright test e2e/<spec>.ts`)
- `pnpm docs:check`

## Risks and rollback
- No database, API or permission change; each PR is undone by reverting its squash commit on `develop`.
- The look changes for every page at U3; pages not yet in a journey keep working on the same pieces. The screens spec's pictures before and after are compared at C2.
- Many specs read labels: a label changed for the design is changed in its spec in the same commit, never loosened (`TS-15`).

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/profile-at-a-glance` (U11 to U14; from `develop` at 61af3daa, where pull request 6, #125, merged U10)
- **Updated:** 2026-12-21 10:30
- **Reviewed through:** C9 at b8e657e0
- **Next:** Checkpoint C10 on the range since C9: the whole web suite, the Playwright specs of the three profiles with the pictures at 360 and 1280 px in light and dark, the gallery picture of the narrow banner, the bundle report, then the review.
- **Uncommitted:** none
- **Notes:** U4 found that every page had two gutters, the shell's and its own frame's (`admin-content`, `account-page`), which left 296 of 360 px on a phone; the shell now keeps the only one (328 px on a phone, 936 instead of 872 px at 1280). The sidebar is on the paper colour, its groups are work, people, accounts, and setup and administration, and the monitoring alerts, which had no destination of their own, sit in the work group with their open count. On this machine Vitest runs with `--maxWorkers 3` (about 14 minutes for the web app); with the default it times out. `pnpm lint` fails here on three scratch scripts in the ignored `.ae/` folder, which CI does not have: run `prettier --check .` and `node scripts/check-i18n.mjs` after ESLint by hand. The owner approved the merged sample ঘ on 2026-12-20 ("হ্যাঁ কর") and then said to push and to finish the units one by one without asking ("কর। তুমি তোমার মত করে একটি একটি করে শেষ করে ফেল"); D-232 and UX-27 record the direction (check both ids again before a merge). What the "before" pictures showed: the app already has the light grouped sidebar and a green band on the home since the asf move, so the overhaul is about hierarchy, density and layout, not a new palette: the page and its cards were the same white, the page header took a third of the first screen, the filters were taller than their search box, and a home put its tasks in a narrow side column. U3 therefore changed less than its file list allowed: the page ground (neutral 100 under white cards), a tighter page header, compact fields inside a filter bar (`FieldSizeContext`), buttons 40 px (small 32, large 52), and on a phone every control at least 44 px (theme overrides under the sm breakpoint; the switch, the flip card's turn button, the collapsible card's heading and the segmented control grown in their own files), proven by a new check in `e2e/asf-gallery.spec.ts` on the mobile project. The data table already draws cards under md through `cardRenderer`, so no new prop was needed. The "before" pictures of `e2e/screens.spec.ts` are kept outside the repository in the session's scratchpad (`screens-before`, `screens-after-u3`); they are gone after a restart of the machine, so take them again from `develop` if a comparison is needed later. `bundle:report`: 336.0 KB of 350 KB, so 14 KB of room for U4 to U10. Run the Playwright specs and Vitest one after the other, never together: together they time out. CI's audit job fails on every branch since 2026-12-20 for a new critical advisory on vite 8.3.0 to 8.3.6 (GHSA-p4f5-76q4-ffq7); the fix is its own pull request (vite 8.3.8), and #119 merges after it. The owner's remote preview (port 3002, 8445) serves a copy of the build in `apps/web/node_modules/.remote-dist`, so a rebuild here does not change what they see; refresh the copy when a finished step should be shown. U5: the attention list gives a count and a route per kind and no context (how old, which project), so a task row carries a context line only where a page passes one, and the band's action opens the first row instead of "the most urgent"; an official's project cards take their figures from the cards of the projects tab (`GET /project-series`, the same query key), so the home adds no read of its own kind; the global roles' shortcuts card is gone because the sidebar of U4 holds those destinations; an empty home widget is one line instead of an empty-state picture, which had pushed a volunteer's cards two screens down a phone. U6: two pages had each made a sticky bar by hand with the tabs' 64 px written into their CSS; the piece takes the height from the shell instead, so a page without the shell (the public application link) no longer leaves a gap under its bar. The bar is for a page's one form: the forms that sit inside a card (the receipt, the claim, the house update) take it in U7 with their pages. The fields already tied their error to themselves; what was missing was the move to the first wrong field, which `Form` now does for every kind of field. C4 (logic, security and standards reviewers; security found nothing): the band counted only the server's items while its action and the list also took the phone's own, so it could say "nothing waits" above a waiting record (fixed: one list for the count, the words and the action); the form bar stuck under 600 px while the application form goes part by part up to 767 px (fixed: the renderer asks for the bar wherever it is in parts); the reviewer's third point, a test of the phone's jump to the first wrong part at the send, is about code this change did not touch and is left for U7, which works on that form. Never run Vitest beside Playwright on this machine: both runs lose tests to timeouts. U7: the field screen's head is a named region and not a `header`, because the app bar is the page's banner and a second one breaks the shell's tests and the landmark rule. The head shows only what the phone itself holds, so it is right offline: the stock in hand stays on the packages page (the phone's data set carries no stock figure, and U7 adds no read), and the sync state stays in the app bar's chip. A way to change a row already kept is not built: it would be new behaviour, to be decided by the owner. The back links of the expenses, the evidence and the team pages are still plain links. C5 found that a page drawn under its own head must keep the order of its states (waiting, failed, data, empty) as it was, and that an action which does two things in one press (the outcome and the camera) must stay pressable until the second is done. U8: the panel beside the list opens from 1200 px of screen, not 900, because the sidebar leaves 936 px of content at 1280; a row's name stays a link to the record's page, so a new tab and a narrower screen open the page, and the specs that pressed a row and expected the page go through `openRecord` of `e2e/support/applications.ts`. The bulk bar's buttons carry the same names as the panel's moves, so a spec names the panel (`openPanel`) before it presses one. A tint behind the open row failed axe (the quiet line fell to 4.09:1), so the row carries an edge. The panel is a named `section`: an `aside` inside `main` fails axe's landmark rule. The status tabs with counts are not built: the list has no read of counts per state, and the dashboard's counts are refused to some readers of the list; it is a decision for the owner. C6 (three reviewers, no P0 or P1): a refusal stayed in the next move's dialog, so a move now starts by clearing the last one; the address's `open` value opens the panel only when it is an id; `useMedia` reads a changed query at once. Left for U9, whose pages they are: `usePhone` of `admin/projects/setup/ProjectSetupPage.tsx` and the media reads of `features/forms/FormRenderer.tsx` repeat `lib/use-media.ts`. After a delete in the panel the panel closes and offers no next application. U9 changed what the pictures of the project pages showed as hard to use: the session header filled the first screen of a phone, the row of tabs hid tabs without a sign (the first of nine was cut at 1280 px), the summary's filters stood as five stacked selects, the claims table was cut in a half column, a sixth state card stood alone on a second row, and the stage counts and the distribution tables read as bare lines. Left as they are: the program cards keep their height, because a flip card needs one height for both faces and the back would be cut; a select without a value draws 5 px taller than one with a value in the template, which the summary's filter row shows side by side; the mockup has no sample of a project page, so U9 followed the direction's general rules. C7 found no P0, P1 or P2; the row of tabs now measures its fade again when a record gains or loses a tab, and the stacked form of the cost cards keeps the account page's test as its cover. U10: the pictures at 360 px showed the banner alone filling the first screen of every profile and a beneficiary's page 3,800 px long, most of it sections that say "nothing yet"; the banner now has a phone form in the template (not a page option, so the review page and the panel gain it too wherever they are not compact), and the page closes its empty sections on a phone (2,800 px). `ProfileSection` names its button by the title alone and reads the note as its description, so a test that finds a section by its name is not changed by a note. The registration's band is CSS only, told the step by one attribute; its line and note are hidden from the second step under 1024 px. Left as they are: the eight fields of the identity step stay on one step (splitting it changes the step count of SCR-002: the owner's decision), and the official's own profile keeps its page title above the banner. C8 (three reviewers, no P0, P1 or P2): the fade of the own profile's row was not measured again when only the names of the sections changed, as with the language (now it is, with a test); a fallback the type made needless was dropped.
  - U12 as built: the family figure counts the known members (not one more), and is left out while none is known; on a narrow screen the head keeps the BEN number in its line and the summary's card holds the copied numbers and the call, on a wide one the person's card keeps its band and the details tab keeps the contact section.
