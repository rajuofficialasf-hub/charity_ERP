---
title: The tube well's vouchers from its paid volunteer, and the Qurbani close waits for every donor's photos
type: fix
status: in-progress
source: plan
date: 2026-12-30
doc_review: 2026-12-30
---

# The tube well's vouchers from its paid volunteer, and the Qurbani close waits for every donor's photos

## Goal
On a safe water session, the paid volunteer of a tube well can give its vouchers from the phone, and so can the volunteer who brought the application. A Qurbani session closes only once every donor has received the photo email, or an official has written why it could not reach them.

## Problem
The Phase 4 UAT (`docs/testing/uat/UAT_RESULTS_PHASE4_2026-12_BN.md`) left two items for the owner:
- **B-08:** a paid volunteer who did not bring the tube well's application cannot give its vouchers. The phone's evidence list keeps only the person's own applications, and the server's `voucher.submit` reaches only them too (SELF).
- **F-23:** a Qurbani session closes once every animal has its three photos, even when some donors never received the photo email.

The owner decided both in chat on 2026-12-30:
- **B-08:** "এখানে যদি পেইড ভোলান্টিয়ার যুক্ত করা হয় তাহলে তিনিও দিতে পারেন আবার যিনি আবেদন এনেছেন তিনি ও দিতে পারেন।"
- **F-23:** "আটকাবে। তবে যেই ডোনার এর কাছে ছবি পাঠানো যাচ্ছে না সেটা কমেন্ট দিতে হবে। সব কমেন্ট দেওয়া হলে তারপর শেশন বন্ধ করা যাবে"

## Requirements
- **R1** The paid volunteer who holds a tube well gives its vouchers and their photos, like the volunteer who brought it. The server takes them and they count the same.
- **R2** The tube wells a paid volunteer holds from their first advance on appear in the phone's "কলের ভাউচার" list and open their voucher page, also without network. This holds when the person did not bring them.
- **R3** The volunteer who brought a tube well keeps giving its vouchers as today, with or without a paid volunteer.
- **R4** Nothing else of a paid volunteer changes. They get no vouchers on a house (vouchers there stay with the officials), and none on a tube well they no longer hold.
- **R5** The second close step of a Qurbani session is refused while an approved, placed, not cancelled donor of an animal has neither a photo email that went out (`sent`) for each of their animals nor an official's comment. The refusal names how many donors and which ones.
- **R6** An official who sends the donors' messages writes, changes or reads a donor's comment on why the photos could not reach them. The comment is audited, and other officials see it on the donor list.
- **R7** The donor list shows each donor's photo email state and the comment. The donors still blocking the close can be found with one filter.

## Scope
- In: the voucher permission and the phone list for a paid volunteer, a donor's photo comment with its migration, endpoint and screen, the close guard, and the docs.
- Out (not now):
  - The notices sent to the RPM of a district area (known issue in STATUS).
  - A comment on the advance notice. Only the photo email decides the close.
  - Any change to the photo email itself.

## Key decisions
- **The comment is one per donor**, not one per animal. The owner speaks of "the donor whose photos cannot be sent". Governs R5, R6.
- **"Received" means the photo email row is `sent`** (the delivery wrote the email out). Never sent, `queued`, `failed` and `no_address` all block until a comment is written. Governs R5.
- **A comment counts even if a later send succeeds or fails again**, also after an animal's allocation is cancelled and its photo email waits again: the official judged the donor once, and the reason (no address, a refused mailbox) seldom changes. Governs R5.
- **The guard binds the sessions activated from this release on.** A session keeps the workflow snapshotted at its activation. No real Qurbani session runs yet (the pilot is not in the field), so only demo and UAT sessions keep the old rule. Governs R5.
- **Who writes the comment:** the holders of `donor.message.send` inside their reach, the same people who press the photo email. Governs R6.

## Technical decisions
- **The paid volunteer's reach is an ASSIGNED grant on `voucher.submit`** (`docs/security/permissions.yaml` adds `{ role: volunteer_paid, scope: ASSIGNED }`). `ASSIGNED_WORK['voucher.submit'] = ['paid_volunteer']` in `apps/api/src/access/scope.ts` follows `progress.update`.
  - The ASSIGNED reach of `voucher.submit` covers only the applications of the tube well workflow (`ADVANCE_VOUCHER_WORKFLOW`): `assignedApplications` in `scope.ts` filters on it for this permission. The generic voucher route (`money.voucher.submit`, `services/vouchers.ts` `write`) takes a voucher on any workflow whose `EvidenceStages.assertOpen` answers null (a house). So without this filter a house's paid volunteer could book vouchers on their house, through the route and through the sync record `evidence_voucher`. The filter covers the route, the sync and `maySubmit` together, and leaves the volunteers' SELF reach unchanged (R4).
  - Defaults load from `permissions.yaml` at start, so no seed or sync change is needed.
  - `pnpm --filter @css/api authz:matrix` rewrites the matrix.
- **The voucher photo upload** goes through `files/records.ts`, which reaches the voucher's record by its application. `file.upload` ASSIGNED already lists `paid_volunteer`. U1 checks this and changes it only if the upload is refused.
- **The phone list** (`apps/web/src/offline/evidence-store.ts` `paidApplications`) adds the tube wells of the construction set (`houses` with `money.advances > 0`) that the person's cached applications lack. Each is built as a summary from the set's `applicationId`, `appNo`, `beneficiaryName` and `status`. The set already carries only the name and village (`apps/api/src/sync/construction-set.ts`), so no more personal data reaches the phone.
- **The comment lives on `donors`:**
  - columns `photo_note text`, `photo_note_by uuid`, `photo_note_at timestamptz`;
  - a check that the three are all null or all set, `photo_note_by` referencing `users`, and an index on `photo_note_by` (DB-MIG-07);
  - a hand-written `down.sql` (ADR-003, DB-MIG-05).
- **Writing the comment:** `PUT /donors/{donorId}/photo-note` with `If-Match` on the donor (the pattern of `PUT /donors/{donorId}/shares` in `routes/qurbani.ts` and `services/qurbani/donors.ts`), rate class `write`, audit `donor.photo_note_written` with the old and new text. It is refused on a closed session (`project.closed`).
- **The close guard `donor_photos.accounted`** sits beside `animal_photos.complete`:
  - in `apps/api/src/services/project-lifecycle.ts` and `apps/api/src/workflow/registry.ts`;
  - in the Qurbani template's `project_close_guards`, raised to a new version in `docs/architecture/workflow-templates/qurbani.yaml`;
  - the error `workflow.guard.donor_photos_accounted` carries `{ count }` and a path per donor id.
  - A session keeps the workflow snapshotted at its activation, so sessions activated before the change keep the old guards. The demo seed's Qurbani session is activated by the seed, which picks up the new version on a reseed.

## Implementation units
### U1. A paid volunteer gives a tube well's vouchers
- **Goal:** the server takes a voucher and its photo from the paid volunteer who holds the tube well.
- **Requirements:** R1, R3, R4
- **Files:**
  - `docs/security/permissions.yaml`
  - `apps/api/src/access/scope.ts`
  - `apps/api/src/files/records.ts` (only if needed)
  - `apps/api/test/integration/safe-water-evidence.test.ts` (or the existing tube well evidence test, found by grep)
  - `docs/security/AUTHORIZATION_MATRIX.md`
  - `docs/security/RBAC.md`
- **Approach:** follow `progress.update` for the paid volunteer, with ASSIGNED and the `paid_volunteer` work kind in `ASSIGNED_WORK`. Add the tube-well-only filter for `voucher.submit` in `assignedApplications` (`apps/api/src/access/scope.ts`), the way `ownWorkApplications` limits a volunteer's own work to the owner workflows.
- **Tests:**
  - integration:
    - a paid volunteer who did not bring the tube well sends a voucher, and its photo is stored;
    - the volunteer who brought it still sends one;
    - a paid volunteer of another tube well is refused (404 or 403 as the reach answers today);
    - a paid volunteer whose work on the well ended is refused;
    - a house's paid volunteer is refused on the generic voucher submit (`POST` of `money.voucher.submit`) and on the sync record `evidence_voucher` for that house, and no voucher row and no budget ledger row is written;
    - `GET /applications/{id}/evidence` shows `maySubmit` true for the holder.
  - existing: the tube well evidence and advance tests in `apps/api/test/integration/` are updated, not duplicated.
- **Done when:** the integration tests pass and the authorization matrix test passes with the rewritten report.
- **Depends on:** none
- **Size:** M
- **Risk area:** auth
- **Status:** done

### U2. The phone lists the tube wells the paid volunteer holds
- **Goal:** "কলের ভাউচার" on the paid volunteer's phone shows the wells they hold, and each opens its voucher page.
- **Requirements:** R2
- **Files:**
  - `apps/web/src/offline/evidence-store.ts`
  - `apps/web/src/features/evidence/evidence-api.ts`
  - `apps/web/src/features/evidence/EvidencePage.tsx` and `EvidenceForm.tsx` (only if they need a field the house lacks)
  - their tests
  - `apps/web/e2e/safe-water.spec.ts`
  - `apps/web/e2e/support/safe-water.ts`
- **Approach:** add the construction set's wells with advances to `paidApplications`, as the set already does for the bringer's own applications.
- **Tests:**
  - unit or component: `paidApplications` returns a held well that the cached applications lack, once; a well without an advance stays out.
  - e2e (mobile project): extend `safe-water.spec.ts`.
    - The RPM gives the paid volunteer a tube well brought by another volunteer and records its first advance.
    - The paid volunteer opens `/my-projects/:projectId/evidence` and sees the well under "কলের ভাউচার".
    - They open it and send a voucher with its photo.
    - The RPM sees the voucher on the well's page.
- **Done when:** the e2e passes on the mobile project.
- **Depends on:** U1
- **Size:** M
- **Risk area:** none
- **Status:** done

### U3. A donor's photo comment and the close guard
- **Goal:** the second close step of a Qurbani session waits until every donor has their photo email or a comment.
- **Requirements:** R5, R6
- **Files:**
  - `apps/api/prisma/schema.prisma` and a new migration with `down.sql`
  - `apps/api/src/services/qurbani/donors.ts`
  - `apps/api/src/routes/qurbani.ts`
  - `apps/api/src/routes/qurbani-schema.ts`
  - `packages/shared/src/qurbani/` (the request schema)
  - `apps/api/src/services/project-lifecycle.ts`
  - `apps/api/src/workflow/registry.ts`
  - `docs/architecture/workflow-templates/qurbani.yaml`
  - `docs/api/openapi.yaml`
  - `packages/shared/src/i18n/messages/{bn,en}/errors.json`
  - `docs/database/DATABASE_SCHEMA.md`
  - `apps/api/test/integration/qurbani-close.test.ts` (or the existing Qurbani close test)
- **Approach:**
  - The route follows `PUT /donors/:donorId/shares` with `If-Match`.
  - The guard follows `animalPhotosComplete` in `project-lifecycle.ts`. It reads the approved, placed, not cancelled donors, their animals and their `donor_animal_photos` email rows in one query each.
- **Tests:**
  - integration:
    - close refused while a donor's photo email failed, and `count` and the donor's path are named;
    - refused for a donor never sent;
    - passes once that donor has a comment;
    - passes when every photo email is `sent`;
    - a cancelled donor is not asked;
    - the comment written, changed with `If-Match`, refused with a stale `If-Match` (412), refused on a closed session;
    - an RPM of another region is refused (404);
    - a volunteer is refused (403);
    - the audit row holds the old and new text.
  - unit: the request schema refuses an empty or over-long comment.
- **Done when:**
  - the migration applies and its `down.sql` undoes it on a fresh database;
  - the tests pass;
  - `pnpm docs:check` passes with the new template version.
- **Depends on:** none
- **Size:** L
- **Risk area:** migration
- **Status:** done

### U4. The donor list shows the photo email and takes the comment
- **Goal:** on the donor tab an official sees whose photos have not gone, and writes why.
- **Requirements:** R6, R7
- **Files:**
  - `apps/api/src/services/qurbani/donors.ts` (the list row's photo state, the comment and a `photoPending` filter)
  - `apps/web/src/admin/projects/qurbani/DonorTable.tsx`
  - `apps/web/src/admin/projects/qurbani/DonorsPage.tsx`
  - a new `PhotoNoteDialog.tsx`
  - `apps/web/src/admin/projects/LifecycleActions.tsx` (the close refusal's text)
  - i18n `{bn,en}/admin.json`
  - `apps/web/test/msw/` fixtures
  - component tests
  - `apps/web/e2e/qurbani.spec.ts`
- **Approach:**
  - The dialog follows `SharesDialog` (react-hook-form, the zod schema of U3, `If-Match`).
  - The filter follows the donor tab's filters in the address.
- **Tests:**
  - integration: the list filter `photoPending` returns the donors the guard would name, and only inside the caller's reach.
  - component: a donor with a failed photo email shows "ছবি যায়নি" and "কারণ লিখুন"; the dialog saves and the row shows the comment.
  - e2e (desktop): extend `qurbani.spec.ts` after the photo email.
    - The PM's close is refused with "2 জন ডোনারের কাছে ছবি যায়নি, কারণ লেখা হয়নি।" (no job consumer delivers an email in the e2e run, so both donors' photo emails stay queued; corrected from "1 জন" while building).
    - The RPM filters "ছবি বাকি", presses "কারণ লিখুন" on each donor and saves "ইমেইল ঠিকানা নেই".
    - The PM closes the session.
- **Done when:** the e2e passes and the donor tab works at 360 px.
- **Depends on:** U3
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. The decisions and rules
- **Goal:** the owner's two decisions and their rules are recorded.
- **Requirements:** R1–R7
- **Files:**
  - `docs/DECISION_LOG.md` (D-238)
  - `docs/BUSINESS_RULES.md` (BR-415 the paid volunteer's vouchers, BR-416 the Qurbani close)
  - `docs/ui/SCREENS.md`
  - `docs/testing/uat/UAT_RESULTS_PHASE4_2026-12_BN.md` (B-08 and F-23 decided)
  - `docs/STATUS.md`
  - `CLAUDE.md` (repository map lines for the photo comment)
- **Approach:** as D-237 and BR-413 to BR-414.
- **Tests:** `pnpm docs:check` and `pnpm rules:status --phase 1 --report-only`.
- **Done when:** the checks pass.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 3, grouped 8, all at once 7; N is over 4, so one by one's score goes to grouped)
- **Signals:** N 5, L 900, R 2, Fd 0, C 2, P 0
- **C1** after U1: a permission change
- **C2** after U3: the migration and the close guard
- **C3** after U5: end

## Verification
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- From `apps/api`: `npx vitest run --config vitest.db.config.mts <touched integration tests>`
- `pnpm --filter @css/api authz:matrix`
- `pnpm docs:check`
- `pnpm i18n:check`
- `pnpm --filter @css/api contract:coverage`
- From `apps/web` after the builds: `npx playwright test e2e/safe-water.spec.ts --project mobile` and `npx playwright test e2e/qurbani.spec.ts --project desktop`

## Risks and rollback
- **Migration:** three nullable columns and a check, undone by `down.sql`. `pnpm db:migrate` on css_erp_dev after the merge.
- **Permission:** removing the `volunteer_paid` line from `voucher.submit` takes the reach back. Vouchers already given stay, as any voucher does.
- **Close guard:** a session activated before the change keeps its snapshot, so no running session is suddenly blocked.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed
- For each unit, its tests in every layer listed are written first and seen to fail for the right reason before the production code changes (TS-23)
- Plan ids (R, U, D and BR numbers) stay in this plan and the docs; code, comments and test names say the behavior in words (ORG-CMT-50)

## Progress
- **Branch:** `fix/phase4-owner-decisions`
- **Updated:** 2026-12-30 14:30
- **Next:** checkpoint C3 on `df27d7f2..HEAD` (ae-test, then ae-review, with the whole branch's scripted checks once), then finish the plan
- **Reviewed through:** C2 at affede81
- **Uncommitted:** none
- **Notes:** the owner decided B-08 and F-23 in chat on 2026-12-30 (quoted under Problem) and said "শুরু করো" after the plan review. U1: the paid volunteer's set `work_progress` needed `voucher.submit` too (the project grants come from the set), and the voucher's photo upload needed the voucher's sender in `assignedTo` of `files/records.ts`; a person whose work ended holds no project permission, so 403 there. The dev database container was down after a machine restart and was started again (`docker start`, nothing recreated). C1 (T2, three reviewers): no bug in the reach; a photo added by name (ASSIGNED) to a record of an application now also needs the person to hold that application still, so a voucher's photo stops at the handover; no decision ids in permissions.yaml. U2: the voucher page's advances were hidden from the paid volunteer, so `seesAdvances` in `applications/advances.ts` now also lets the person who holds the well's paid volunteer work read them; the e2e uses demo volunteer 15 as the paid volunteer (note it in DEMO_ACCOUNTS.md with U5). U3: the comment route takes the rate class `default` (no `write` class exists); a guard's detail rows need their own message without `{count}` (`donor_photo_missing`), and `count` is a public param passed as a string; U4's server part (the row's `photoState` and the list filter `photoPending`) came with U3, since both read the guard's own list (`donorsWithoutPhotos` in `services/qurbani/donors.ts`), and the export of the donor list takes the filter too. C2 (T2, three reviewers, no P0 or P1): the phone's construction set now carries `money.returned` (a voucher sent back, from `evidenceToResend`) so the paid volunteer's list marks it, and a finished held well is listed as `verified` so its form stays locked offline; the photo comment's unknown and cancelled refusals got tests. Left as P3: the `photoPending` filter reads the session's pending donors on each page (sessions hold hundreds of donors); whether an audit reader without `donor.data` sees the comment in `donor.photo_note_written` follows the audit viewer's existing masking, like `donor.cancelled`'s reason. U4: the filters of the donor tab sit behind the button "ফিল্টার" ("আরও ছাঁকনি" is the group inside it); two e2e runs timed out on that name before it was found.
