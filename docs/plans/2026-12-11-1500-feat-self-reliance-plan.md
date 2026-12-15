---
title: The self-reliance (স্বাবলম্বী) workflow
type: feat
status: in-progress
source: brainstorm
date: 2026-12-11
doc_review: 2026-12-11
---

# The self-reliance (স্বাবলম্বী) workflow

## Goal

A self-reliance project runs end to end in the system:
1. A volunteer brings the application with its zakat assessment.
2. The Official দায়ী decides zakat eligibility against the nisab in force, and that nisab value stays on the application.
3. The office visits, then approves.
4. A দায়ী of the right gender is assigned, and the initial and final exams are recorded.
5. The support money goes to the beneficiary only after they pass the final exam.
6. The volunteer sends the placard photo and the vouchers, even without network.
7. An official verifies them and locks them.
8. Officials keep adding follow-up evaluations to the beneficiary's profile, also after the project closes.

## Problem

Phase 4 starts with self-reliance (D-226, the owner in chat on 2026-12-11). Some pieces already exist:
- the template `docs/architecture/workflow-templates/implementation-evidence.yaml`;
- the zakat calculations in the form engine (`packages/shared/src/forms/srp26.test.ts`);
- the nisab versions (`apps/api/src/services/nisab.ts`);
- the beneficiary support payment, once per application (T3.2, `apps/api/src/services/payments.ts`);
- the tables `exams`, `exam_results`, `followup_evaluations` and `work_assignments`.

What is missing:
- no screen or service records the zakat decision with its nisab snapshot (`applications/service.ts` refuses `zakatDecision` as not built);
- nothing assigns a দায়ী, records an exam, gates the payment on it, takes the purchase evidence, locks it, or adds a follow-up.

BR-121 and BR-157 are deferred to Phase 4 for that reason.

## Requirements

### Part 1: zakat assessment, field visit and approval

- **R1** The application form of a self-reliance project shows the zakat assessment:
  - total assets, total debts and net assets, computed by the shared evaluator from the answers, loans counted as debts (BR-212);
  - the nisab version in force;
  - the system's proposal, eligible or not eligible.
- **R2** The Official দায়ী assigned to the project records the zakat decision (eligible or not eligible, with an optional comment).
  - The nisab value in force at that moment is stored on the application with the decision, the decider and the time.
  - A later nisab change never changes it (BR-211).
  - The decision is audited.
- **R3** In a project whose fund source is zakat, an application cannot be approved without a zakat decision of "eligible".
  - In any other project the assessment is shown and the decision is optional.
- **R4** The names and mobiles of the implementing officer and of the approving আলেম on the application come from the project's assignments and the recorded decider, never from typed text (Q-30).
- **R5** An official may record a field visit on an application under review: a comment, photos and a recommendation. The visit shows on the record's timeline.
- **R6** Approval follows the existing review flow. The approval date is set by the system.

### Part 2: the দায়ী and the exams

- **R7** The RPM, or an official with the right, assigns a Local দায়ী to an approved application; the দায়ী's classes cover the whole family.
  - A female beneficiary can only be given a female দায়ী. The server refuses a দায়ী who is male, or whose gender is not yet on the profile (R19).
- **R19** A volunteer's profile carries their gender.
  - New registrations answer it.
  - The office can set it on an existing volunteer's profile.
  - A volunteer changes it through the usual edit request.
  - It is personal data, shown to officials and to the volunteer themself.
- **R8** The Official দায়ী records an exam for an approved application's beneficiary and, optionally, family members:
  - type initial or final;
  - date, score, and pass or fail chosen by the দায়ী (the score decides nothing by itself).
  - The RPM may give a Local দায়ী the exam duty (BR-157).
- **R9** The initial and final results show side by side on the application and on the beneficiary's profile.
- **R10** A failed final exam may be taken again. Every result stays visible, and the latest final result of the beneficiary decides.

### Part 3: the money, the evidence, the lock and the follow-up

- **R11** The support payment is recorded only when the beneficiary's latest final exam is passed (BR-121).
  - The money goes directly to the beneficiary.
  - The amount is the project's cost per beneficiary, the same for everyone.
  - Date, method and a unique transaction id are stored on the application, and the beneficiary support bucket of the ledger receives it.
- **R12** The office sees the list of passed beneficiaries waiting for their payment, and records each payment from that list.
- **R13** After the payment, the volunteer sends the purchase evidence: the placard photo of the beneficiary with the materials, and all vouchers with their amounts.
  - Both can be taken without network and are sent when the network returns, through the existing outbox and photo queue.
- **R14** A Project Executive, or an RPM or above, verifies the evidence. After verification the photos and vouchers can no longer be changed or deleted, by anyone, through any route.
- **R15** At verification the screen shows the difference between the vouchers' total and the payment. The difference never changes the budget:
  - less spent: the rest is the beneficiary's personal spending, and nothing is returned;
  - more spent: the beneficiary added their own money.
- **R16** Verification completes the application.
- **R17** An official, or the Official দায়ী, adds a follow-up evaluation whenever they check on a beneficiary, with no schedule and no reminder, also after the project closes. The evaluation records:
  - date, who checked, method (visit or phone);
  - the project's follow-up questions (default: business started, current income, business running, profit, main problem; O-23);
  - an optional photo.
  It is stored on the beneficiary's profile (BR-070).
- **R18** Only officials see the system's zakat proposal against the nisab and the zakat decision, in screens and exports.
  - The volunteer still answers the asset and debt questions.
  - The volunteer's form keeps showing "the office works out" for the comparison with the nisab, as it does today.
  - The payment's transaction id follows the existing payment rules.

## Scope

**In:**
- the three parts above on the `implementation_evidence` template;
- the screens for the office, the Official দায়ী and the volunteer at 360 px;
- notifications where the template names them;
- the bn and en texts;
- the E2E: application → zakat suggestion → decision → visit → approval → দায়ী → exams → payment → evidence offline → verification and lock → follow-up.

**Out (not now):**
- daily dawah classes, attendance, syllabus progress, the call log and the দায়ী's tracking view (Phase 5, T5.1, which reuses the exams of R8 unchanged);
- offline exams, visits and follow-ups;
- editing the follow-up questions per project (the five default questions of O-23 are used for now);
- a gender on officials' profiles (an Official দায়ী takes exams and is not bound by the gender rule);
- the exam PDF by দায়ী or area;
- house construction and the other Phase 4 types.

## Key decisions

All answered by the owner in chat on 2026-12-11, to be recorded as one decision in the decision log.

| Decision | Choice | Governs |
|---|---|---|
| Pass or fail | The দায়ী chooses it; the score decides nothing | R8 |
| Who must pass before the payment | Only the beneficiary; family members' exams are recorded but do not gate it | R8, R11 |
| A failed final exam | May be taken again; the latest final result decides | R10 |
| Zakat decision | Required only when the project's fund is zakat; otherwise optional | R3 |
| Who receives the money | The beneficiary directly, not the volunteer. This differs from blueprint A8.3's wording ("with the money the volunteer buys"); the owner's word wins (constitution §0) | R11 |
| Amount | The same for everyone: the project's cost per beneficiary | R11 |
| Vouchers below the payment | Nothing is returned; zakat money is not taken back; the difference stays as the beneficiary's personal spending | R15 |
| Vouchers above the payment | Shown only | R15 |
| Female beneficiary | Gets only a female দায়ী; enforced, not a warning | R7 |
| A দায়ী's gender | A new gender field on the volunteer profile, asked at registration and set by the office for existing volunteers | R19 |
| Is that gender checked? | No. The volunteer's own answer stands. Later changes go through the usual edit request, like the other personal details (the owner's answer to the plan review) | R19 |
| One person on the whole money path | Allowed: the same official may record the payment and verify the evidence. The audit log keeps every step (the owner's answer to the plan review; recorded as a deliberate stance) | R11, R14 |
| What works offline | The volunteer's evidence only; exams, visits and follow-ups need network for now | R13 |
| Who verifies the evidence | A Project Executive, an RPM or above | R14 |
| Delivery | Three pull requests in order: Part 1, Part 2, Part 3, each tested and merged on its own | — |

**Before the first zakat assessment** (an operating step, not code): a PM or above sets the current nisab value in the system (`nisab.set`, BD-28, O-15).

## Technical decisions

- **Stack profile**: unchanged; it stays as CLAUDE.md records it (ST-43). The work uses:
  - Express 5 routes declared with `defineRoute`;
  - Prisma 7 migrations, each with a hand-written `down.sql` (ST-03, DB-MIG-05);
  - the storage adapter for photos;
  - Dexie's outbox and photo queue for the offline evidence (D-139).
  Nothing new is added to the stack.
- **The zakat decision is its own route**, not an answer of the form, to replace the "not built" refusal (`applications/service.ts:979`).
  - It writes `nisab_version_id`, `nisab_value`, `zakat_decision`, `zakat_decided_by` and a new `zakat_decided_at` in one transaction with the audit.
  - The approval guard `zakat.eligible_if_zakat_fund` already exists and is tested (`test/integration/budget-ledger.test.ts:415`); it is reused unchanged.
  - The official section's form answer `zakat_eligibility` stays as the office's note. The record shows the stored decision.
- **The nisab reaches the form only for officials.**
  - The review page passes the nisab in force (`GET /nisab-versions/in-force`) to `FormRenderer`, as the builder's preview does (`admin/forms/PreviewPane.tsx:72`).
  - The volunteer's form gets no nisab, so the proposal stays "the office works out" there (R18).
  - The server computes the proposal with `nisabOption` (`applications/answers.ts:54`) and returns it inside the official-only `zakat` part of the record (`access/field-mask.ts`).
- **Who decides zakat**: `zakat.decide` (`docs/security/permissions.yaml:1351`), and only an official holding the project's Official দায়ী access (`project_staff`, role `official_daee`).
- **Names from the assignments** (R4):
  - the implementing officer is the project's Project Executive holding the application's area (`project_staff.area_location_id`), else the project's Project Executive (D-162);
  - the approving আলেম is the recorded zakat decider.
- **The field visit** writes two rows in one transaction:
  - an `activities` row of type `visit` (with the `client_uuid`);
  - a `site_verifications` row linked to it by `activity_id`, holding the comment and the recommendation `approve` / `reject` / `review_again`, checked by a zod schema in `@css/shared`.
  - Its photos are files of a new upload kind linked through `files/records.ts`, as `services/distribution-photos.ts` links the rows' photos. File kinds are code, not a database check; U5 confirms this first.
  - `site_verification.record` also reaches assigned volunteers (`permissions.yaml:1026`, needed for tree planting in T4.3), so the self-reliance visit route also requires the caller to be an official.
- **Workflow guards**: the template's stage guards `workers.assigned`, `exam.passed`, `payment.recorded`, `evidence.photo_present` and `vouchers.verified` are declared but not built (`workflow/registry.ts:33-48`), and the engine answers `workflow.guard_not_built` for them.
  - Each unit that moves a stage builds its guards in `workflow/guards.ts` and moves them to `BUILT_GUARDS`, with a unit test of each.
  - `checkStage` (`engine.ts:253`) only checks the guards; the stage's effects are written by the service that owns the work, as the engine's comment says. So the effects (`ledger.post`, `lock:*`, `activity.create`) are written by the services, and `DECLARED_EFFECTS` stays as it is.
  - U14 checks whether the auto transition `implementation → completed` runs, and builds it if not.
- **Notifications** named by the template are sent by the unit that owns the step:
  - `classes_started` (U8);
  - `exam_results` (U9);
  - `support_paid` (U12);
  - `vouchers_submitted` and `application_completed` (U14).
  Each gets a catalogue entry and bn and en texts through `notifications/catalogue.ts` and `notifications:sync`.
- **Timeline privacy**: the audit entries `application.zakat_decided` and `application.visit_recorded` are official-only. `applications/history.ts` gives the volunteer's timeline no entry for them, and a test proves it.
- **What a Local দায়ী reads**: the assigned দায়ী reads the application through the volunteer audience's mask (no `zakat` part, no official section), plus the exam results.
- **The দায়ী assignment** is a `work_assignments` row:
  - kind `daee`, target the application;
  - the দায়ী is a project volunteer of type Local দায়ী or both;
  - one active row per application.
  - The gender rule compares the beneficiary's `gender_code` with the new `volunteers.gender_code`.
- **An exam sitting is one `exams` row** per project, type, date and conductor (found or created), and each person's result is an `exam_results` row, so Phase 5 reuses them unchanged.
  - "The latest final result" is the beneficiary's own final result (no family member), in this project's sittings only, with the greatest `held_on`, then `created_at`.
  - It is a pure function in `@css/shared`, used by the server and the screen.
  - A migration adds a unique index on the sitting (project, type, date, conductor) so the find-or-create cannot race.
  - A second result for the same person in one sitting answers `exam.result_exists`, 409. A retake is a sitting on a later date.
  - `heldOn` may not be in the future, nor before the application's approval.
  - A mistaken result is corrected only by a later result; there is no edit route.
- **Who records an exam**: `exam.record` and one of:
  - the project's `official_daee` access;
  - for a Local দায়ী, being the application's active দায়ী (the `work_assignments` row) with the RPM's grant.
- **The payment gate** sits in `PaymentsService.recordProject` (`services/payments.ts:282-296`), for `beneficiary_support` on an `implementation_evidence` project:
  - the latest final result must be passed;
  - the amount must equal `projects.cost_per_beneficiary`.
- **The evidence and its lock**:
  - The placard is an `activities` row of type `purchase` (with the `client_uuid`); its photo is a file of kind `placard_photo` linked to that activity. The vouchers are `vouchers` rows of the application with their photos.
  - The database already refuses an UPDATE or DELETE of a locked voucher: `vouchers_locked` in the init migration, tested in `test/integration/triggers.test.ts:328`. That is reused.
  - The marker for the whole evidence set is the application's stage `verified`. At verification, the service sets `locked_at` on the vouchers and on the evidence files (`files.locked_at` exists).
  - A new migration adds what is missing: a trigger that refuses a new voucher, or a new file link to the application's purchase activity, once the stage is `verified`; and a trigger that refuses unlinking or changing a locked file.
  - The services check the same first and answer `evidence.locked`, 409.
  - No cleanup job removes a locked file; U14 checks the sweeps.
- **The evidence offline**: the placard photo and the vouchers are outbox records with a `client_uuid`, and their photos go through the photo queue, exactly as the distribution rows do (`apps/web/src/offline/outbox.ts`, `photo-queue.ts`, `features/distribution`).
- **Follow-ups** are `followup_evaluations` rows on the beneficiary:
  - `project_id` optional;
  - the answers are the five default questions of O-23, kept in `@css/shared`;
  - an optional photo is linked through the file records;
  - allowed whatever the project's state (BR-070);
  - a `projectId`, when given, must be a project where the beneficiary has an application, inside the caller's reach (else 422);
  - the list is read with the beneficiary profile's own read permission and reach, and the answers follow the profile's mask.
- **Volunteer gender**: a nullable `volunteers.gender_code` on the `gender` reference list. Registration requires it for new submissions, and the office sets it through the profile edit of `services/volunteer-details.ts`.
- **Three pull requests**, each from `develop`:
  - Part 1 on `feat/self-reliance` (this branch);
  - Part 2 on `feat/self-reliance-exams`;
  - Part 3 on `feat/self-reliance-evidence`.
  Each is merged after a green CI run before the next starts.

## Implementation units

### Part 1: zakat, visit and approval (first pull request)

### U1. Record the decisions and the rules
- **Goal:** the owner's answers of 2026-12-11 are in the decision log and the rules register before any code.
- **Requirements:** all (Key decisions)
- **Files:** `docs/DECISION_LOG.md`, `docs/BUSINESS_RULES.md`
- **Approach:**
  - Add D-227 (approved by the owner in chat 2026-12-11) with every Key decisions row, including the money going to the beneficiary against blueprint A8.3's wording.
  - Update BR-121, BR-157 and BR-212.
  - Add rules for R7, R10, R11, R15 and R19.
  - Follow the shape of D-225.
- **Tests:** none (documents); `pnpm docs:check`.
- **Done when:** `pnpm docs:check` passes and D-227 lists every answer.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. The zakat decision with its nisab snapshot (API)
- **Goal:** the Official দায়ী records the zakat decision, and the application keeps that moment's nisab for good.
- **Requirements:** R2, R3, R18
- **Files:**
  - API: `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<ts>_application_zakat_decided_at/{migration.sql,down.sql}`, `apps/api/src/applications/zakat.ts` (new), `apps/api/src/applications/service.ts`, `apps/api/src/applications/view.ts`, `apps/api/src/routes/applications.ts`;
  - shared: `packages/shared/src/workflow/zakat.ts` (new);
  - contract and docs: `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md`;
  - tests: `apps/api/test/integration/zakat-decision.test.ts` (new).
- **Approach:**
  - Add `PUT /applications/{applicationId}/zakat-decision` with body `{ decision: 'eligible' | 'not_eligible', comment? }` under If-Match.
    - Permission `zakat.decide`; the caller must hold the project's `official_daee` access.
    - Allowed in submitted, under_review and reviewed; after approval `zakat.decision_closed`, 409.
    - With no nisab in force, `nisab.not_set`, 409.
  - One transaction writes the nisab version and value in force, the decision, the decider, the time and the audit `application.zakat_decided` (before and after). A second decision before approval replaces the first.
  - The record's official-only `zakat` part gains the proposal from the answers and the nisab in force (while undecided), the decider's name, the time and the comment.
  - The refusal at `service.ts:979` goes.
  - Follow `services/payments.ts` for the transaction-and-audit shape.
- **Tests:**
  - integration:
    - an eligible decision stores the nisab in force;
    - a later nisab version leaves it unchanged (snapshot);
    - a second decision replaces the first, with two audits;
    - after approval: 409;
    - without the project's Official দায়ী access: 403;
    - outside the reach: 404;
    - a volunteer: 403, and the volunteer's record has no `zakat` part and no timeline entry for the decision;
    - no nisab: 409;
    - a stale version: 412;
    - on a zakat project, approval is refused until eligible and allowed after.
  - existing: the guard is covered by `apps/api/test/integration/budget-ledger.test.ts:415`; the record's `zakat` view has none, so characterize it first.
- **Done when:** the route passes the drift test and the authorization matrix, and the integration file passes.
- **Depends on:** U1
- **Size:** L
- **Risk area:** migrations, personal data, permissions
- **Status:** done

### U3. The officer's and the আলেম's names from the assignments
- **Goal:** the record names the implementing officer and the approving আলেম, never from typed text.
- **Requirements:** R4, R6
- **Files:** `apps/api/src/applications/service.ts`, `apps/api/src/applications/view.ts`, `docs/api/openapi.yaml`, `apps/api/test/integration/zakat-decision.test.ts`
- **Approach:** the official part of the record gains `implementingOfficer` and `approvingAlem` (name and mobile), read as Technical decisions says. The approval date is the existing `approvedAt`.
- **Tests:** integration:
  - a Project Executive on the area is named;
  - after the decision, the আলেম is the decider;
  - a volunteer's record has neither.
- **Done when:** officials see both names.
- **Depends on:** U2
- **Size:** S
- **Risk area:** none
- **Status:** done

### U4. The zakat panel on the review page
- **Goal:** the office sees the totals against the nisab with the proposal, and the Official দায়ী decides there.
- **Requirements:** R1, R2, R18
- **Files:**
  - `apps/web/src/admin/applications/{ZakatPanel,ZakatDialog}.tsx` (new), `ApplicationReviewPage.tsx`, `applications-api.ts`;
  - `apps/web/src/api/schemas/office-applications.ts`;
  - `packages/shared/src/i18n/messages/{bn,en}/applications.json`;
  - `apps/web/src/admin/applications/applications.test.tsx`, `apps/web/test/msw/`.
- **Approach:**
  - The review page passes the nisab in force to `FormRenderer`, for officials only.
  - The panel shows the three totals, the nisab with its date, and the proposal; once decided, the decision with who and when.
  - "যাকাতের সিদ্ধান্ত দিন" opens a dialog with two choices and an optional comment, on the contract's `Form` with `useSchemaResolver`, like `DecisionDialog.tsx`.
  - Works at 360 px; the Bengali goes through ae-bangla-copy.
- **Tests:** unit (component):
  - the totals and proposal;
  - the dialog sends the choice;
  - the decided state;
  - the "nisab not set" message;
  - the volunteer's page has no panel.
- **Done when:** the component tests pass.
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. The field visit
- **Goal:** an official records a visit (comment, photos, recommendation) on an application under review, and it shows on the timeline.
- **Requirements:** R5
- **Files:**
  - API: `apps/api/src/applications/visits.ts` (new), `apps/api/src/routes/applications.ts`, `apps/api/src/files/{policy,records}.ts`;
  - shared: `packages/shared/src/files/`, `packages/shared/src/workflow/visit.ts` (new);
  - contract: `docs/api/openapi.yaml`;
  - web: `apps/web/src/admin/applications/VisitDialog.tsx` (new), the timeline, i18n;
  - tests: `apps/api/test/integration/application-visits.test.ts` (new), `applications.test.tsx`.
- **Approach:**
  - `POST /applications/{applicationId}/visits` takes `{ comment, recommendation, clientUuid }` and writes the activity and its `site_verifications` row; the photos of kind `visit_photo` link to the activity afterwards.
  - Permission `site_verification.record` in the project's scope, for officials only, in under_review and reviewed.
  - Audit `application.visit_recorded`.
  - A replayed `clientUuid` answers 200 with `Idempotent-Replay`.
  - Photos follow `distribution-photos.ts`.
- **Tests:**
  - integration:
    - saved and shown on the record;
    - a replay gives the same row;
    - in submitted or approved: 409;
    - another region: 404;
    - a volunteer, even one assigned to the project: 403;
    - the volunteer's timeline has no visit entry;
    - the photo links and streams to an official.
  - unit (component): the dialog sends the three fields and lists the photos.
- **Done when:** the visit shows on the timeline with its photo.
- **Depends on:** U1
- **Size:** M
- **Risk area:** file storage
- **Status:** done

### U6. Part 1's end-to-end journey and documents
- **Goal:** the zakat and visit flow is proven in a browser, and the documents match.
- **Requirements:** R1 to R6, R18
- **Files:** `apps/web/e2e/self-reliance.spec.ts` (new), `apps/web/e2e/support/self-reliance.ts` (new), `docs/ui/SCREENS.md`, `docs/STATUS.md`, `CLAUDE.md` (the map)
- **Approach:** `selfRelianceProject` makes a project for the run, as `e2e/support/distribution.ts` `distributionProject` does:
  - the `implementation_evidence` workflow;
  - the self-reliance ready form;
  - the zakat fund;
  - an Official দায়ী on its staff;
  - a nisab in force.
- **Tests:** e2e, mobile project:
  1. A volunteer sends an application with gold and cash answers.
  2. The Project Executive opens `/admin/applications/:id` and sees the card "যাকাতের হিসাব" with the net assets, the proposal "যাকাত পাওয়ার যোগ্য" and "এখনো সিদ্ধান্ত হয়নি", and no "যাকাতের সিদ্ধান্ত দিন".
  3. The Project Executive presses "পরিদর্শন লিখুন", chooses "অনুমোদনের পরামর্শ", writes what they found, presses "জমা দিন", adds a photo in "পরিদর্শনের ছবি", and the steps show "সরেজমিন পরিদর্শন"; then "অনুমোদনের জন্য পাঠান".
  4. The RPM's "অনুমোদন করুন" is refused with the zakat message.
  5. The Official দায়ী presses "যাকাতের সিদ্ধান্ত দিন", chooses "যাকাত পাওয়ার যোগ্য", presses "সিদ্ধান্ত দিন", and sees "যাকাতের সিদ্ধান্ত রাখা হয়েছে।".
  6. The RPM's approval goes through.
  7. The volunteer's `/my-applications/:id` has no "যাকাতের হিসাব" and no "সরেজমিন পরিদর্শন".
- **Done when:** the spec passes with `--repeat-each 3 --workers 1`, and `pnpm docs:check` passes.
- **Depends on:** U3, U4, U5
- **Size:** M
- **Risk area:** none
- **Status:** done

### Part 2: the দায়ী and the exams (second pull request)

### U7. The volunteer's gender
- **Goal:** new volunteers give their gender at registration, and the office sets it for existing volunteers.
- **Requirements:** R19
- **Files:**
  - API: `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<ts>_volunteer_gender/{migration.sql,down.sql}`, `apps/api/src/services/{registration,volunteer-details,volunteer-profile}.ts`, `apps/api/src/routes/volunteer-details-schema.ts`, the volunteer export columns in `apps/api/src/exports/`;
  - web: `apps/web/src/features/registration/`, `apps/web/src/features/account/`, `apps/web/src/admin/volunteers/`;
  - i18n, `docs/api/openapi.yaml`, `docs/database/DATABASE_SCHEMA.md`;
  - tests.
- **Approach:**
  - A nullable `gender_code` on the `gender` reference list, required for new registrations.
  - Follow how the personal columns of `volunteer-details.ts` are read, shown and written by the office.
- **Tests:**
  - integration:
    - a registration without it: 422;
    - with it, stored;
    - the office sets it, with an audit;
    - another region: 404;
    - the volunteer reads their own;
    - the migration round trip.
  - unit (component): the registration asks "লিঙ্গ" as required; the profile shows it.
  - existing: covered by `apps/api/test/integration/registration-submit.test.ts` and the volunteer details tests, and by `e2e/registration.spec.ts` (update them).
- **Done when:** registration requires it, and the office can set it.
- **Depends on:** U6 (the second pull request starts after the first is merged)
- **Size:** L
- **Risk area:** migrations, personal data
- **Status:** done

### U8. Assign a Local দায়ী to an approved application
- **Goal:** the RPM assigns a Local দায়ী, and a female beneficiary gets only a female দায়ী.
- **Requirements:** R7
- **Files:**
  - API: `apps/api/src/applications/daee.ts` (new), `apps/api/src/routes/applications.ts`;
  - shared: `packages/shared/src/workflow/daee.ts` (new);
  - `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md`;
  - tests: `apps/api/test/integration/daee-assignment.test.ts` (new).
- **Approach:**
  - Add `PUT /applications/{applicationId}/daee` with body `{ volunteerUserId }`, and `GET /projects/{projectId}/daee-candidates?applicationId=` (the project's Local দায়ী and both-type volunteers, with gender and count).
  - Permission `daee.assign` in the area scope; the application must be approved or in implementation.
  - The new assignment ends the earlier row. The first one sets the stage `training` through the engine's stage check (`engine.ts:253`).
  - Builds the guard `workers.assigned` for that stage.
  - Audit `application.daee_assigned`, and notify the দায়ী (`classes_started`).
  - A female beneficiary with a male দায়ী or one with no gender: `daee.gender_mismatch`, 422.
- **Tests:** integration:
  - a female দায়ী for a female beneficiary works, and a change ends the earlier row;
  - a male দায়ী or one with no gender: 422;
  - a male beneficiary takes either;
  - not a দায়ী of the project: 422;
  - not approved: 409;
  - another region: 404;
  - a volunteer caller: 403;
  - the দায়ী sees the application with no `zakat` part and no official section;
  - the notice reaches the দায়ী.
- **Done when:** the gender rule holds through the API.
- **Depends on:** U7
- **Size:** M
- **Risk area:** permissions, personal data
- **Status:** done

### U9. Record the initial and final exams
- **Goal:** the দায়ীs record results; the two exams show side by side, and the latest final decides.
- **Requirements:** R8, R9, R10
- **Files:**
  - API: `apps/api/src/applications/exams.ts` (new), `apps/api/src/routes/applications.ts`, `apps/api/src/services/beneficiaries.ts` (the profile's exam part);
  - shared: `packages/shared/src/workflow/exams.ts` (new: schema and `latestFinal`) with its unit test;
  - `docs/api/openapi.yaml`, `docs/security/AUTHORIZATION_MATRIX.md`;
  - tests: `apps/api/test/integration/exams.test.ts` (new).
- **Approach:**
  - Add `POST /applications/{applicationId}/exam-results` with body `{ type, heldOn, score?, passed, familyMemberId?, clientUuid }`, and `GET` of the same path.
  - Permission `exam.record`, and the caller holds the project's `official_daee` access or is the application's active Local দায়ী with the RPM's grant.
  - The application must be approved or in implementation.
  - `heldOn` may not be in the future nor before the approval.
  - The sitting is found or created under the new unique index (a migration with its `down.sql`).
  - A second result for the person in the sitting answers `exam.result_exists`, 409.
  - A family member must be the beneficiary's own.
  - The first initial result sets the stage `initial_exam`, and the first final `final_exam`.
  - The record and the profile show both exams per person.
  - Audit `application.exam_recorded`, and notify (`exam_results`) on a final result.
- **Tests:**
  - unit: `latestFinal` by date, then creation, ignoring family members and other projects' sittings.
  - integration:
    - an initial, a failed final, then a later passed final reads passed;
    - a family member's result does not decide;
    - another beneficiary's family member: 422;
    - a Local দায়ী without the RPM's grant: 403, and with it allowed;
    - a দায়ী not assigned to this application: 403;
    - an application not approved: 409;
    - a future date, or one before the approval: 422;
    - a second result in the same sitting: 409;
    - a pass in another project does not count here;
    - the sitting migration round trip;
    - a volunteer: 403;
    - another region: 404;
    - a replay gives the same result.
- **Done when:** a pass after a retake shows on the record and the profile.
- **Depends on:** U8
- **Size:** L
- **Risk area:** permissions, migrations
- **Status:** done

### U10. The দায়ী and exam screens
- **Goal:** the office assigns the দায়ী, and the দায়ীs record exams, on the review page; the profile shows the results.
- **Requirements:** R7 to R10
- **Files:** `apps/web/src/admin/applications/{DaeePanel,DaeeDialog,ExamResults,ExamDialog}.tsx` (new), `ApplicationReviewPage.tsx`, `apps/web/src/admin/beneficiaries/` (the profile's exam section), schemas, i18n, MSW fixtures, component tests.
- **Approach:**
  - For a female beneficiary, the list lets only female দায়ীs be chosen and shows why.
  - The exam dialog asks the type, date, optional score, pass or fail, and whom.
  - The table has "প্রাথমিক" and "সমাপনী" side by side per person, with the retakes listed.
  - Follow `DecisionDialog.tsx` and `ScoreBreakdown.tsx`; works at 360 px.
- **Tests:** unit (component):
  - male দায়ীs are disabled with "মহিলা সুবিধাভোগীর জন্য মহিলা দায়ী লাগবে";
  - the exam dialog sends its fields;
  - a failed final, then a passed retake, reads "পাস".
- **Done when:** the component tests pass.
- **Depends on:** U9
- **Size:** L
- **Risk area:** none
- **Status:** done

### U11. Part 2's end-to-end journey and documents
- **Goal:** the দায়ী and exam flow is proven in a browser.
- **Requirements:** R7 to R10, R19
- **Files:** `apps/web/e2e/self-reliance.spec.ts`, `apps/web/e2e/support/self-reliance.ts`, `docs/ui/SCREENS.md`, `docs/STATUS.md`, `CLAUDE.md`
- **Tests:** e2e:
  1. The RPM opens an approved female beneficiary's application and presses "দায়ী দিন" in the card "পরিবারের দায়ী".
  2. A male দায়ী cannot be chosen ("মহিলা উপকারভোগীর জন্য মহিলা দায়ী লাগবে"). Once the office sets that দায়ী female, the RPM chooses her, reads "পরিবারের দায়ী রাখা হয়েছে।", and the card offers "দায়ী বদলান".
  3. The Official দায়ী presses "পরীক্ষার ফল লিখুন" and records "প্রাথমিক" with "পাস", then "সমাপনী" with "ফেল"; the row "<name> (উপকারভোগী)" reads both, and "সমাপনী পরীক্ষার শেষ ফল" reads "ফেল".
  4. A second "সমাপনী" of the same day is refused with "এই দিনের এই পরীক্ষায় এই ব্যক্তির ফল আগেই লেখা আছে। …" (the retake on a later day, read as "পাস", is proven by the API and component tests; see the U11 note).
- **Done when:** the spec passes with `--repeat-each 3 --workers 1`, and `pnpm docs:check` passes.
- **Depends on:** U10
- **Size:** M
- **Risk area:** none
- **Status:** done

### Part 3: the money, the evidence, the lock and the follow-up (third pull request)

### U12. The exam-gated support payment at the project's cost
- **Goal:** the support payment goes only to a beneficiary whose latest final is passed, at the project's cost per beneficiary.
- **Requirements:** R11, R12
- **Files:** `apps/api/src/services/payments.ts`, `apps/api/src/services/support-due.ts` (new), the project payment route's file, `docs/api/openapi.yaml`, `apps/api/test/integration/payments.test.ts`
- **Approach:**
  - In `recordProject`, for `beneficiary_support` on an `implementation_evidence` project:
    - `payment.exam_not_passed` (409) unless `latestFinal` is passed;
    - `payment.amount_not_project_cost` (422) unless the amount equals `cost_per_beneficiary`.
  - Build the guards `exam.passed` (the same `latestFinal` rule) and `payment.recorded`, then set the stage `payment` through the stage check.
  - Notify `support_paid`.
  - Add `GET /projects/{projectId}/support-due`: approved, passed and unpaid, in the reader's scope, paged.
- **Tests:**
  - integration:
    - a passed beneficiary is paid at the cost, posts to the ledger, and leaves the list;
    - no final, a failed final, or a pass followed by a fail: 409;
    - another amount: 422;
    - a distribution project keeps its rules;
    - the list holds only the passed and unpaid in reach;
    - another region: 404.
  - existing: covered by `apps/api/test/integration/payments.test.ts` (update it).
- **Done when:** the gate and the list hold through the API.
- **Depends on:** U11
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U13. The payment list on the office's screen
- **Goal:** the office pays from the list of passed beneficiaries, with the amount filled.
- **Requirements:** R11, R12
- **Files:** `apps/web/src/admin/projects/accounts/SupportDue.tsx` (new), `AccountPage.tsx`, `apps/web/src/admin/expenses/PaymentDialog.tsx`, schemas, i18n, the accounts tests
- **Approach:**
  - A card "টাকার অপেক্ষায়" on the session's হিসাব tab lists each person with "টাকা পাঠান".
  - It opens `PaymentDialog` with the amount fixed and read only; the dialog asks the date, method and transaction id.
- **Tests:** unit (component): the passed rows; the fixed amount; the 409 message.
- **Done when:** the component tests pass.
- **Depends on:** U12
- **Size:** M
- **Risk area:** payments
- **Status:** done

### U14. The evidence, its verification and the lock
- **Goal:**
  - the volunteer submits the placard photo and the vouchers of a paid application;
  - a Project Executive, an RPM or above verifies them;
  - after that, nothing can change or remove them.
- **Requirements:** R13 to R16
- **Files:**
  - API: `apps/api/prisma/migrations/<ts>_evidence_lock/{migration.sql,down.sql}`, `apps/api/src/services/vouchers.ts`, `apps/api/src/applications/evidence.ts` (new), `apps/api/src/files/` (the kind `placard_photo` and the lock check), `apps/api/src/routes/applications.ts`;
  - shared: `packages/shared/src/workflow/evidence.ts` (new: schemas and `evidenceDifference`);
  - `docs/api/openapi.yaml`, `docs/database/DATABASE_SCHEMA.md`;
  - tests: `apps/api/test/integration/evidence.test.ts` (new), `files.test.ts`.
- **Approach:**
  - **Submit**, after the payment:
    - `POST /applications/{applicationId}/evidence/placard` writes the `purchase` activity with a `clientUuid`; its photo has kind `placard_photo`.
    - The vouchers go through the existing voucher submit with their photos.
    - Once the photo and a voucher are in, it builds the guard `evidence.photo_present`, sets the stage `purchase`, and notifies `vouchers_submitted`.
  - **Verify**: `POST /applications/{applicationId}/evidence/verify` under If-Match.
    - Permission `voucher.verify`; never the submitter.
    - It needs the photo and at least one voucher, with no photo pending.
    - It verifies the vouchers and sets `locked_at`.
    - It posts the actual expense at the payment, whatever the vouchers come to (R15: the difference never changes the budget). Nothing is returned when the total is less.
    - It builds the guard `vouchers.verified`, sets the stage `verified`, and completes the application through the auto transition (built here if the engine does not run it yet), with the audit and `application_completed`.
  - **The lock**, as Technical decisions says:
    - the existing voucher trigger stays;
    - the new migration refuses a new voucher or a new evidence file once the stage is `verified`, and a change to a locked file;
    - the services answer `evidence.locked` (409) first.
  - **The difference** comes from `evidenceDifference` and is shown, never booked.
- **Tests:**
  - unit: `evidenceDifference` for less, equal and more.
  - integration:
    - submit before the payment: 409;
    - a replay gives the same row;
    - verify by the submitter: 403;
    - verify by a Project Executive completes the application and locks the evidence;
    - with vouchers less than the payment, the actual expense equals the payment and nothing is returned;
    - after the lock, a voucher change, a photo replace and a photo removal answer 409;
    - after the lock, a new voucher and a second placard answer 409;
    - a direct SQL insert of a voucher on a verified application raises the new trigger's error (the update trigger keeps its test in `triggers.test.ts:328`);
    - no sweep job touches a locked file;
    - a volunteer reads only their own;
    - another region: 404;
    - the migration round trip.
  - existing: the voucher verify path's tests from T3.2 (`grep -l vouchers apps/api/test/integration`); update them.
- **Done when:** locked evidence cannot change through the API or the database.
- **Depends on:** U12
- **Size:** L
- **Risk area:** migrations, file storage, payments
- **Status:** done

### U15. The volunteer's evidence screen, offline
- **Goal:** the volunteer takes the placard photo and the vouchers without network, and they are sent when it returns.
- **Requirements:** R13
- **Files:** `apps/web/src/features/evidence/{EvidencePage,EvidenceForm}.tsx` (new, at `/my-projects/:projectId/evidence`), `apps/web/src/offline/{outbox,sync-engine}.ts`, `apps/web/src/routes/index.tsx`, the project page's link in `features/projects/`, i18n, component tests
- **Approach:**
  - The page lists the paid applications with "প্রমাণ জমা দিন".
  - The form takes the placard photo with the in-app camera, then the vouchers (amount and photo).
  - It saves through the outbox and photo queue as `features/distribution/TodayPage.tsx` does, and the sync centre lists the records.
  - A locked evidence reads "যাচাই হয়েছে" with no edit.
- **Tests:**
  - unit (component):
    - the paid application is listed;
    - an offline save lands in the outbox with its photo queued;
    - a locked evidence offers no edit.
  - e2e: U18.
- **Done when:** an offline save syncs once online.
- **Depends on:** U14
- **Size:** L
- **Risk area:** file storage
- **Status:** done

### U16. The office verifies the evidence
- **Goal:** the office sees the photo, the vouchers and the difference, and verifies, which locks them.
- **Requirements:** R14, R15, R16
- **Files:** `apps/web/src/admin/applications/EvidencePanel.tsx` (new), `ApplicationReviewPage.tsx`, schemas, i18n, component tests
- **Approach:**
  - The panel shows the photo, the vouchers with their total, the payment and the difference:
    - less: "৳X কম খরচ হয়েছে, এটি সুবিধাভোগীর ব্যক্তিগত খরচ";
    - more: "সুবিধাভোগী নিজে ৳X যোগ করেছেন".
  - "যাচাই করুন" confirms, then the panel shows "যাচাই হয়েছে, আর বদলানো যাবে না".
  - Follow `admin/expenses/ClaimReviewPage.tsx`.
- **Tests:** unit (component): both difference wordings; verify sends the version; the locked state has no actions.
- **Done when:** the component tests pass.
- **Depends on:** U14
- **Size:** M
- **Risk area:** none
- **Status:** done

### U17. Follow-up evaluations on the beneficiary's profile
- **Goal:** an official or the Official দায়ী adds a follow-up at any time, also after close, and the profile lists them.
- **Requirements:** R17
- **Files:**
  - API: `apps/api/src/services/follow-ups.ts` (new), `apps/api/src/routes/beneficiaries.ts`, `apps/api/src/files/` (kind `followup_photo`);
  - shared: `packages/shared/src/beneficiaries/follow-up.ts` (the five questions and the schema);
  - web: `apps/web/src/admin/beneficiaries/{FollowUps,FollowUpDialog}.tsx` (new), the 360° profile, i18n;
  - `docs/api/openapi.yaml`;
  - tests: `apps/api/test/integration/follow-ups.test.ts` (new), the profile component tests.
- **Approach:**
  - `POST /beneficiaries/{beneficiaryId}/follow-ups` with body `{ projectId?, method: 'visit' | 'phone', evaluatedAt, answers, remarks?, clientUuid }`, and `GET` paged, newest first.
  - Permission `followup.record` within the beneficiary's reach; a closed project is allowed.
  - Audit `beneficiary.follow_up_recorded`.
  - Follow `beneficiary-contact.ts`.
- **Tests:**
  - unit: the schema takes the five answers and refuses an unknown key.
  - integration:
    - saved and listed;
    - allowed after the project closes;
    - a replay gives the same row;
    - a volunteer's POST or GET: 403;
    - outside the reach: 404;
    - a `projectId` where the beneficiary has no application: 422;
    - the photo links and streams.
  - unit (component): the dialog sends the method and answers; the list is newest first.
- **Done when:** a follow-up after close shows on the profile.
- **Depends on:** U11
- **Size:** L
- **Risk area:** personal data, file storage
- **Status:** done

### U18. The whole journey end to end, and the documents
- **Goal:** the full self-reliance journey is proven in a browser, and every document is current.
- **Requirements:** R11 to R17
- **Files:**
  - e2e: `apps/web/e2e/self-reliance.spec.ts`, `apps/web/e2e/support/self-reliance.ts`;
  - docs: `docs/ui/SCREENS.md`, `docs/architecture/WORKFLOW_ENGINE.md`, `docs/BUSINESS_RULES.md` (test status), `docs/testing/uat/PHASE_4_UAT_BN.md` (new, the self-reliance scene), `docs/STATUS.md`, `CLAUDE.md`.
- **Tests:** e2e, mobile project, from Part 2's passed beneficiary:
  1. On the হিসাব tab, the Project Executive finds the person under "টাকার অপেক্ষায়", presses "টাকা পাঠান", sees the fixed amount, writes the transaction id and saves; the row leaves the list.
  2. Offline, the volunteer opens "প্রমাণ জমা দিন", takes the placard photo, adds a smaller voucher with its photo, and saves; the sync chip shows pending.
  3. Online again, the chip clears.
  4. The RPM sees "৳X কম খরচ হয়েছে, এটি সুবিধাভোগীর ব্যক্তিগত খরচ", presses "যাচাই করুন", and sees "যাচাই হয়েছে, আর বদলানো যাবে না".
  5. The volunteer sees "যাচাই হয়েছে" with no edit.
  6. The PM closes the project. The Official দায়ী opens the profile, presses "ফলো-আপ যোগ করুন", answers, saves, and the evaluation is listed.
- **Done when:**
  - the spec passes with `--repeat-each 3 --workers 1`;
  - `pnpm rules:status --phase 4 --report-only` shows the rules tested;
  - `pnpm docs:check` passes.
- **Depends on:** U13, U15, U16, U17
- **Size:** M
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 9, grouped 6 + 9 = 15, all at once 1; N is over 4, so one by one's score goes to grouped)
- **Signals:** N 18, L 4,250, R 10, Fd 5, C 13, P 0
- **C1** after U2: a migration and the permission route that U3, U4 and U6 build on.
- **C2** after U6: U5's file kind, and the end of the first pull request (full test, then ship).
- **C3** after U7: a migration and personal data that U8 to U11 build on.
- **C4** after U9: the gender rule and the exam permissions (risk units, the foundation of U10 to U12).
- **C5** after U11: the end of the second pull request (full test, then ship).
- **C6** after U12: the payment gate, the foundation of U13 and U14.
- **C7** after U14: the evidence lock triggers, a migration, file storage and the payment's ledger.
- **C8** after U16: the offline evidence (U15) and the verification screen, before the size limit.
- **C9** after U18: U17's personal data and file storage, and the end of the third pull request (full test, then ship).

## Verification
- `pnpm typecheck`
- `pnpm lint` (also checks i18n)
- `pnpm test`
- `cd apps/api && npx vitest run --config vitest.db.config.mts test/integration/<file>`
- `pnpm --filter @css/api contract:coverage`
- `pnpm --filter @css/api authz:matrix`
- `pnpm docs:check`
- `pnpm rules:status --phase 4 --report-only`
- `pnpm e2e`, and per unit `npx playwright test e2e/self-reliance.spec.ts --project mobile --repeat-each 3 --workers 1`
- The web contract test against `pnpm --filter @css/api e2e:server`

## Risks and rollback
- **Migrations**: four, each with a hand-written `down.sql`: `zakat_decided_at`, `volunteers.gender_code`, the exam sitting's unique index, and the evidence lock triggers. Each can be reversed with `infra/scripts/rollback-migration.sh`, and none deletes data.
  - The lock's `down.sql` drops only the new triggers; the `locked_at` values and the existing voucher trigger stay.
- **Money**: the payment gate refuses rather than guesses. A distribution project's support payment keeps its rules (U12 tests this).
- **Personal data**: the zakat part and the gender follow the field mask. The authorization matrix is reviewed at C1, C4 and C9.
- **After each merge**: `pnpm db:migrate` on `css_erp_dev`, with no reseed.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/self-reliance-evidence` (part 1 merged as PR #105, part 2 as PR #106; the beneficiary-only exams of D-228 as PR #108)
- **Updated:** 2026-12-15
- **Next:** checkpoint C9 (the full test run, the review of `b975002c..HEAD`, the whole-branch `ae-check`), then the pull request of part 3.
- **Uncommitted:** none
- **Reviewed through:** C8 at d46d48d8 (fixes in the next commit)
- **Notes:**
  - U18: the E2E found two defects, each fixed with a test: the volunteer's evidence page read the server's evidence before the sync had sent the records and never again, so it offered the placard's form a second time (a sent record now stays shown until an answer names it, and each finished sync reads the evidence again); and a closed project refused the photos of a follow-up (409 `project.read_only`), which BR-070 allows. The spec's voucher photo comes from the gallery, because the browser's fake camera gives the same still twice and a project takes a photo once. The contract cases of the support payment, the evidence and the follow-ups are in `apps/web/tests/contract/self-reliance.contract.test.ts`.
  - U12 (2026-12-14, owner said "শুরু করুন"): the gate sits in `PaymentsService.recordProject` for `beneficiary_support` on an `implementation_evidence` project; it also asks the stage `final_exam`, so a family still in its classes answers `payment.exam_not_passed`. The amount is compared in paisa with `cost_per_beneficiary`; a project without one refuses every amount. The list `GET /projects/{projectId}/support-due` (permission `payment.record`, scope project) finds the passed and unpaid in one SQL statement, then pages them by id inside the reader's application reach. `support_paid` goes to the volunteer who brought the application and, as NOTIFICATIONS.md asks, to the Finance Team, whose link opens the project's account tab. `test/api/payments-record-only.test.ts` now names the one read under `payment.record`.
  - C6 (review of U12, T2, three reviewers, no P0 or P1): fixed the P2 found by two of them: the payment now locks the application row before it reads the stage and the latest final, so a failed retake entered at the same moment cannot be paid over. Also fixed: an advance on a self-reliance project is refused (409 `payment.advance_not_allowed`), since it would pass around the exam and the cost; the Finance Team gets its own notice `support_paid_office` (opening the project's account), as the claims do, so the volunteer's instruction stays theirs. Left as P3: `publishSupportPaid` reads the project and the application again (every publisher of the events does); the list loads the ids of every passed and unpaid family of the project before the reach and the page (a self-reliance project holds hundreds, not thousands); the keyset-paging lines repeat the other lists' (the script's duplicate lead).
  - U14: the evidence lives in `apps/api/src/applications/evidence.ts`: `EvidenceStages` (the open-stage check every writer of a voucher or placard makes under the application's row lock, and the move payment → purchase once the placard's photo and a voucher are in, from the placard upload's finalize or the voucher submit) and `EvidenceService` (read, placard, verify). The plan's two lines on the actual expense disagreed ("at the vouchers' total, capped at the payment" against the test "with vouchers less than the payment, the actual expense equals the payment"); R15 ("the difference never changes the budget") decides: the support paid is booked as Actual Expense whatever the vouchers come to, and the Approach line is corrected. A voucher of a self-reliance application is verified only with the whole evidence (`evidence.verify_whole` on the single verify). The verification needs every photo on the server (`evidence.photos_pending`), not yet their virus scan. The template's stage effects run in the service (the engine runs only the automatic move to completed): Voucher Verified per voucher, Actual Expense on the purchase, the locks, the outcome `supported`. The guard `photos.not_pending_sync` now also reads a self-reliance purchase. The voucher submit takes a `clientUuid` (200 on a replay). The database triggers of `20261214120000_evidence_lock` raise 23514; the processing job still writes what it reads from a locked photo (scan, thumbnails, metadata), and no sweep job touches an evidence photo.
  - U15: the evidence travels offline as two new sync record kinds, `evidence_placard` and `evidence_voucher`, through the same placard and voucher services (their permission, guards and audit), each record's client id being the placard's or the voucher's own; the server id answered is the purchase's activity or the voucher, where the photo queue uploads `placard_photo` and `voucher`. The web groups the kinds that write a part of an application (`writesPart`: these two and the distribution row) so the outbox purge, the sync centre and the record links treat them alike. The page lists the paid families from the phone's cached summaries (stages payment, purchase, verified) and reads the server's evidence only online; the photo source is camera or gallery (a paper voucher may be photographed later). The `support_paid` notice still opens the application, not the evidence page. A contract test of `GET /applications/{id}/evidence` for the web schema waits for U18's demo data.
  - U16: the panel reads `GET /applications/{id}/evidence` on the review page for an application in the stages payment, purchase or verified, and shows nothing until the support is paid (another workflow's `verified` stage has no payment). The wordings say উপকারভোগী, as the app does everywhere, not the plan's সুবিধাভোগী. The verify asks to confirm through the kit's confirm dialog, naming the booking and the completion; a 412 says the application changed meanwhile.
  - U17: the body says `evaluatedOn` (a day, today at most in Dhaka) rather than the plan's `evaluatedAt`, since an official records the day of the check; it is kept at midnight UTC in `evaluated_at`. Something must be said: an answer or the remark. The five answers are a strict schema in the shared package (a key of no question is refused; the profit may be below zero for a loss), and `result` is left empty until M14. A follow-up of a project needs an application of the person in it and in the caller's reach (422 on `projectId` otherwise). The list reads the follow-ups of no project and of the projects the caller sees on the profile, under the care class, as the profile's counts already did. The profile's action flags gained `recordFollowUp` (an official whose `followup.record` reaches the live person); the Department Head and the global roles hold it too. The photo kind `followup_photo` links to the evaluation under its own slot, only on a follow-up of a project (the upload model places every file in a project and the area of the person's latest application there), uploaded only by the official who recorded it and read with `followup.record` or the official section. The visit's photo dialog became the shared `admin/PhotosDialog.tsx`, which the follow-up uses too. The web contract run asks a case for every call: the follow-up calls get theirs in U18, with the evidence calls of U15 and U16, against the E2E server.
  - C8 (review of U15 and U16, T2): fixed a 0.00 voucher accepted from the phone and the form (the shared payload and the form now ask an amount above zero; the online voucher route still takes 0.00 for the other workflows, left as it was); the phone now checks the photo queue's room before keeping a placard or a voucher, so a full queue never leaves a sent record without its photo (the distribution store has the same order of writes, left as it was); one stage list `isEvidenceStage` in the shared package for the phone and the review page; a test of a save refused for a full queue. Dismissed: an official who uploads a photo can no longer verify (the rule "nobody verifies what they sent" is meant so); the voucher tone map repeated in the volunteer's and the office's screens (six lines, two audiences); the other duplicate leads are the page frames every screen shares. The full web suite times out in many files while other test runs share the machine; each touched file passes alone.
  - C7 (review of U14, T2, three reviewers, no P0 or P1): fixed the P2 found by two of them: a voucher or photo added to evidence already sent now gives the application a new version (always later than the last, even within a millisecond), so a verifier who read it before gets 412; and a placard or voucher photo is checked again under the application's row lock inside the upload's transaction, so an upload that waited on a verification is refused and rolled back rather than left unlocked. Also fixed: an official who uploaded any photo of the evidence counts as its sender (`evidence.own_evidence`, and `mayVerify` false); the verification needs a running project (`workflow.guard.project_active`); the photo check of the verification reuses the rows it read; a misplaced guard comment. Dismissed: "a locked voucher can still be changed or removed in the database": the first migration's trigger `vouchers_locked` refuses both, and the lock test now proves it. Left as P3 for the owner: a voucher of 0.00 with its photo counts as evidence (the money schema accepts it) while the whole support is booked as spent; the duplicate-code leads of the script (the access load and reach check every service repeats). The `advance-voucher` (safe water) template also names a stage `verified`, so the new voucher trigger refuses a voucher there after its verification too, as its own rule asks.
  - U13: the card "টাকার অপেক্ষায়" sits on the account tab of a self-reliance session (`workflowKey` implementation_evidence) for the roles that record payments (`canWorkClaims`), never for the Finance Team. `PaymentDialog` now takes the fixed amount, its hint and the send function, so the claim page and the support share it; the support is sent to `POST /projects/{projectId}/payments` with type `beneficiary_support`.
  - U2: an ASSIGNED grant on applications (the Official দায়ী's `application.view`) now reaches the applications of the projects where the caller sits on `project_staff`, inside that row's area; before, it reached none. The decision also needs the caller's own `official_daee` staff row on the project, so Admin, the Head and the Monitoring Team (who pass `zakat.decide` by their global roles) are refused; the authorization matrix shows the permission layer only.
  - U2: the migration also adds `zakat_comment`. The volunteer never receives the calculated questions that compare with the nisab (`nisabQuestions`).
  - C1 review (T2, no P0 or P1): the action body refuses `zakatDecision` again (422 on that path) rather than dropping it; a decision on a rejected or other non-decidable state answers `application.not_editable`, `zakat.decision_closed` only from the approval on; the totals come from the answers the reader may see; the nisab in force is read only when an undecided application has totals; the hidden questions follow chains of calculated questions to the nisab; the ASSIGNED application reach uses only staff rows held as Official দায়ী. Exports already serve officials only, so the nisab questions need no export rule in this part.
  - U3: the two names appear only on a record with a zakat assessment (`apps/api/src/applications/officials.ts`). The implementing officer is the Project Executive of the nearest area (union, upazila, district or division, or a district named inside a wider area), then one holding the whole project; an executive holding another area is never named, so a record can show none.
  - U4: the zakat part of the record carries `mayDecide` (the reader is the project's own Official দায়ী, reaching the application with `zakat.decide`, while it is decided on), so the panel offers the decision only to the আলেম; the review page's own edit passes the nisab to the form, so its comparison shows.
  - U5 (API): the database already had activity type `visit` and the recommendations `approve`, `reject`, `revisit` (the plan's `review_again` is `revisit`), so the migration only adds the file kind `visit_photo`; `activity` was already a link target. A visit's activity takes only `visit_photo`, uploaded by the official who made the visit, and the kind is official-only; the photos are read with `application.view_official_section`. The record carries `visits` (office only) and `mayVisit`; the timeline step `application.visit_recorded` reaches officials only.
  - File kinds are a database CHECK (`files_kind_check`), and so is `file_links.entity_type`: U5, U14 and U17 each need a migration for their new kind, following `20261209120000_problem_reports`.
  - U6: the E2E found two defects of U4 and U5, fixed with component tests: the web role list `APPLICATION_ROLES` left out `official_daee`, so the Official দায়ী met "প্রবেশাধিকার নেই" on the review page they decide the zakat on (the server's defaults already gave the role `application.view`); and the visit photo dialog read the record again on every drawing (a new callback each time), each read cancelling the last, so the photo never showed. The spec waits for the photo's stored state ("যাচাই চলছে" or "তৈরি") before closing the dialog: closing it earlier drops the upload, as every photo dialog of the app does.
  - C2 review (T2, three reviewers, no P0): one P1 found by two of them, fixed: `GET /applications/{id}/activities` gave anyone with `application.view` the visit's findings and photo ids; visits are now left out for every audience but the office. Also fixed: a visit photo only under the slot `visit_photo`; a test that another official with the visit permission adds no photo to someone else's visit; the shared schema's own unit test; one helper for the project's Official দায়ী. Left (confidence 50): photos may still be added to one's own visit after the decision, with no count limit on the server (the screen allows 10).
  - U7: `gender_list` is an ordinary NOT NULL column with the default `gender` and a CHECK, not a generated column as the identity lists of beneficiaries are: Prisma sends a column's schema default on create, and PostgreSQL refuses a value for a generated column. The schema drift test still passes. Test databases have no reference rows, so the tests that write a gender add the two codes with `f.referenceCode`. The office sets the gender with `PUT /volunteers/{volunteerId}/gender` under `edit_request.approve` (audit `volunteer.gender_set`); the volunteer's own change goes through the usual edit request (`gender` is one of the request fields). A profile kept on the device before the field existed reads it as none.
  - C3 review (T2, three reviewers): one P1 found by two of them, fixed: saving the gender a volunteer already has answered 500, because a route that declares an audit action fails when nothing was recorded; the same value now writes an entry marked `unchanged` and no update (the `project-rules.ts` pattern). Also fixed: a closed account is refused with 409 `auth.account_deactivated`, as the profile already hid the action. Left: the `as string` in `detailsUpdate` (the value is checked against the request schema before; the other cases do the same) and the ADR path in the down.sql comment (every down.sql names it so).
  - U8: the দায়ী row is a `work_assignments` row of kind `local_daee` (the database's kind; the plan said `daee`), written in SQL because its `gender_scope_list` is a generated column. A দায়ী of the project is a working Local দায়ী or both-type volunteer whose assignment carries the dawah set (`application_distribution_dawah`) in the application's region, with an active account and not blocked: a both-type volunteer on the plain distribution set is not one. The first দায়ী sets the stage `training` through `checkStage`; the guard `workers.assigned` is built for self-reliance only and still refuses house construction, which needs a paid volunteer too. The route asks If-Match, and the same দায়ী again writes an `unchanged` audit entry. The audit entry keeps the state, so it is not a timeline step. The ASSIGNED reach of applications now also covers the applications whose family the caller teaches (`taughtApplications` in `access/scope.ts`), and `application.view` gains `volunteer_both` at ASSIGNED so a both-type দায়ী reads them too (permissions.yaml, RBAC.md); the দায়ী reads as a volunteer, without the identity number and mobile unless the role holds them. The record carries `daee` (every reader) and `mayAssignDaee`. The notice `classes_started` goes to the দায়ী and the volunteer who brought the application.
  - U9: a result keeps its client id in the new column `exam_results.client_uuid` (unique), with the sitting's unique index in the same migration `20261212120000_exam_sittings`; a resent result answers 200 with the kept one. Only the project's Official দায়ী (a live `official_daee` staff row, the helper `servesAsOfficialDaee` now shared with the zakat decision) or the family's own Local দায়ী holding the RPM's `exam.record` grant enters a result: the RPM, the Head, the Monitoring Team and Admin are refused 403 even though roles give them the permission. A দায়ী with the grant who does not teach the family answers 404 (outside the reach, the system's rule), not the plan's 403. Two order rules were added: no result before the classes start (a দায়ী given) and no final before an initial, both `exam.out_of_order` (409); a result after the final-exam stage answers `application.not_editable`. The record carries `exams` (results, `latestFinal`, `mayRecord`) on a template with a final-exam stage, read by everyone who reads the record; the profile carries `exams` under the application history class, for the projects the reader sees. The notice `exam_results` goes on a final result to the family's দায়ী, the volunteer and the region's RPMs, with a link to the volunteer's or the office's application page.
  - C4 (review of U8–U9, T2, three reviewers): fixed a resent result that waited on the lock answering 409 instead of the kept result; the profile's exams name a family member only for a reader of the household (`beneficiary.contact`), so the name is nullable; a দায়ী is refused for an application without a person (the gender rule needs one); a Local দায়ী's reach of the families taught now also needs their working assignment on the project (today the grant itself ends with the work, so this is a second guard). Left open as P3: the earlier দায়ী is not told when the family moves to another; the families taught join every ASSIGNED application permission, not only the dawah ones (the status guards keep visits apart today); the result is read again after its write; the duplicate-code leads in `daee.ts`, `exams.ts` and the routes. In one run of every database file at once, `alert-scan` and `file-dimensions` each failed once and passed on their own; watch them in the C5 full run.
  - U10: the exam dialog needs the family to choose from, so the record's `exams` gained `members` (the beneficiary's active family members, for a reader who may enter a result; empty otherwise; contract `ApplicationExams`). The refusal line reads "মহিলা উপকারভোগীর জন্য মহিলা দায়ী লাগবে": the app says উপকারভোগী everywhere, not the plan's সুবিধাভোগী. The table is `ExamTable` in `ExamResults.tsx`, which the profile reuses per project. The exam dialog starts at the initial until the beneficiary has one, and at today's date.
  - U11: the E2E cannot show a retake on a later day, because the approval of the run is today and a result may be neither before the approval nor after today; it records the initial and a failed final of today and shows a second final of the same sitting refused with the reason, while the passed retake on a later day is proven by `exams.test.ts` and the review page's component test. Demo Dhaka has one দায়ী volunteer (17), so the journey sets that volunteer male (refused for the woman's family) and then female (chosen) through the office's gender action. The button reads "দায়ী দিন" (an imperative, not the plan's "দায়ী নিয়োগ"), and the card names the দায়ী under "পরিবারের দায়ী" rather than "দায়ী: <name>"; "পরীক্ষার ফল লিখুন" is as planned. The project helpers take the workflow (`SetupOptions.workflow`, `IMPLEMENTATION_EVIDENCE`) and write the Local দায়ী's duties when dawah is on.
  - U11: the E2E found that the দায়ী dialog reused its first list on a second opening, so a corrected gender did not count until the page was reloaded; the list is now dropped when the dialog closes (`gcTime: 0`), with a component test.
  - C5 (review of U10–U11, T2, three reviewers, plus the whole-branch `ae-check`: P0 0, P1 0): fixed the family members' names on the review page, on `GET` and `POST /applications/{id}/exam-results` and in the record's `members`, which reached a reader without `beneficiary.contact` (the profile already hid them): a member is now named only for a reader of the household, and the dialog lists an unnamed member by place ("পরিবারের সদস্য 1"); a result for a family member who left the household is refused (`exam.not_family_member`); the dialog's two-decimal check of the marks no longer refuses 0.29 or 4.35 (floating point); the E2E finds a card as the innermost section holding its heading instead of walking up the markup. Open for the owner: the family's Local দায়ী, who records with the RPM's duty, lacks the household class and so chooses a family member by place, not by name. Left open as P3: the duplicate-code leads in the new dialogs and panels, and `servesAsOfficialDaee` and `detailsUpdate` without a test beside them (both covered by the database tests).
  - C5 full run (2026-12-12): `pnpm test` 5692 passed, 9 skipped; 3 files failed only for the missing local services (`storage.test.ts` with SeaweedFS on 8334, two Mailpit deliveries with `smtp ESOCKET`), none touched by this part; typecheck, lint (0 errors), docs:check, contract coverage 304 of 304, the self-reliance E2E six times.
  - BR-377 (volunteer gender) is tagged M09, M12, not M03, so it counts as Phase 4 work in `rules:status`. The branch also carries the D-226 commit 8184e257 (the pilot moved to the end of the build), which ships with the first pull request.
