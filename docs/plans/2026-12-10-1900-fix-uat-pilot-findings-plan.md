---
title: Fix the eight pre-pilot findings of the Phase 3 UAT
type: fix
status: in-progress
source: plan
date: 2026-12-10
doc_review: 2026-12-10
---

# Fix the eight pre-pilot findings of the Phase 3 UAT

## Goal
Before the pilot, a volunteer never loses distribution photos at logout, sees why a photo or an application was refused and can act on it, the office records a cash payment without a stale transaction id, the dashboard counts a district area's work, a problem report names the real app version, and the go-live checklist covers the training venue's address.

## Problem
The Phase 3 pilot rehearsal on the local staging copy (docs/testing/uat/UAT_RESULTS_2026-12_BN.md, Part 2) found these as the findings to fix before the pilot. The owner said "হ্যাঁ, ৮টি ঠিক করা শুরু করো" on 2026-12-10.

## Requirements
- **R1** (UAT bug 19) Logging out with distribution photos not yet uploaded, including photos of a row whose text already went, raises the logout warning with the count of records and photos left (BR-238).
- **R2** (UAT bug 17) A photo the server refused for good (for example `file.duplicate`) shows its reason in the sync centre, and the volunteer can take that row's photo again or drop the refused one; a refused photo no longer reads as "ছবি বাকি" with nothing to do (BR-109).
- **R3** (UAT bug 18) The today's-distribution card stops taking photos at the row's limit of 10, shows how many were taken with small previews that can be removed one by one, and every row message is in the reader's language (no raw English validation text).
- **R4** (UAT bug 16) When the server refuses a sent application about one question (the volunteer's own mobile, the identity number), the form shows the reason where the person can see it: it opens the part holding that question with the message under it.
- **R5** (UAT bug 21) Choosing "হাতে নগদ" in the payment dialog sends no transaction id, so a cash payment is never refused for an id typed under another method (BD-31).
- **R6** (UAT bug 15) The project dashboard's area table counts the applications, approvals and distributions of a session area at the area's own level (a district area by `district_id`), so the areas add up to the session (BR-355).
- **R7** (UAT bug 23) The web image carries the release tag as its app version, sent as `X-Client-Version` and stored on problem reports; a build without a tag keeps the package version.
- **R8** (UAT proposal 18) The pilot go-live checklist asks to add the training venue's address under settings → নিরাপত্তা → অফিসের ঠিকানা (IP) before a registration day, and the champion volunteer's checklist says what to do on "অনেক বেশি অনুরোধ".

## Scope
- In: the eight items above, their tests and the documents they touch.
- Out (not now): the other UAT bugs and proposals (1–14, 20, 22, 24–28 and the proposals 1–17, 19–31); the owner's open decisions (proposals 17, 28, 31); any API change to how the payment service treats an id sent with cash.

## Technical decisions
- **Stack profile:** unchanged, as in `CLAUDE.md` (ST-43). Nothing is added.
- **Payment (R5):** the web dialog alone changes: it clears the id field when cash is chosen, hides it for cash, and drops it from the body. The API keeps accepting an id with cash (some cash receipts carry a number); changing that would be an API contract change outside this scope.
- **Area table (R6):** `perPlace` in `apps/api/src/services/project-dashboard.ts` counts a session area by `regionLocationId` only. Applications store the division there (`applications/service.ts:450`, `region_location_id` = division per DATABASE_SCHEMA). A session area is counted by its own level instead, with the same rule `applicationsAt` already uses (`project-dashboard.ts:39-50`: division → the districts under it, district → `districtId`, upazila → the unions under it, union → `unionId`).
- **App version (R7):** `apps/web/vite.config.ts` reads `version` from `package.json` (0.0.0). It will prefer an `APP_VERSION` environment value at build time, the same name and value (the image tag) the production compose file already gives the API at run time (`infra/docker-compose.prod.yml`, `apps/api/src/config/env.ts`), so both name one release; the Dockerfile's build stage takes `ARG APP_VERSION` and passes it to the web build; the documented build commands (README, DEPLOYMENT.md) and CI's image build pass the tag. No secret is involved.
- **Form refusal (R4):** the renderer drops the message of a `FieldRefusal` above the form because it expects the question on screen; on the review screen or another part it is not. `FieldRefusal` carries the refused question's key, and the renderer opens the part holding it (leaving the review), where `serverErrors` already shows the message.
- **Logout count (R1):** the logout warning counts the outbox only (`outbox.ts:146`). The count becomes records plus photos still waiting in the photo queue (`photo-queue.ts` `WAITING_STATES`, which include `failed`), so a refused photo also warns before it is wiped.
- **Refused photo (R2):** a non-transient refusal is stored as `state: 'failed'` with `failureCode` (`photo-queue.ts:333`). The sync centre lists such photos with `failureReason` per record and two actions: "আবার ছবি তুলুন" (opens today's distribution at that row with the camera, the new photo queued for the same record through `distribution-store`) and "ছবিটি বাদ দিন" (removes the refused photo from the queue). The server already takes a new proof photo for an existing row's activity (`uploads.ts` `recordInReach`).
- **Photo limit (R3):** the limit is the shared schema's `photoCount` max 10 (`packages/shared/src/distribution/requests.ts:97`); it becomes a named shared constant used by the schema and the card. The zod `too_big` issue on `photoCount` maps to a catalogue key instead of `issue.message` (`TodayPage.tsx:244`).
- **Words:** all new text is bn/en keys written with `ae-bangla-copy`; English digits (UX-05).

## Implementation units

### U1. Go-live checklist and champion checklist lines
- **Goal:** the checklists cover the training venue's address and the rate-limit message.
- **Requirements:** R8
- **Files:** `docs/ops/PILOT_GO_LIVE_CHECKLIST.md`, `docs/training/CHAMPION_VOLUNTEER_CHECKLIST_BN.md`
- **Approach:** a table row in the checklist's preparation section beside the existing rows: "নিবন্ধন বা প্রশিক্ষণের দিনের আগে প্রশিক্ষণের জায়গার ঠিকানা সেটিংস → নিরাপত্তা → অফিসের ঠিকানা (IP)-তে যোগ করা হয়েছে", pointing to the `docs/ops/RUNBOOK.md` paragraph starting "Exempting the office from the per-address rate limits"; the row also asks to check first that "এই কম্পিউটারের ঠিকানা" shows the venue's public address (else `TRUST_PROXY` is wrong and must be fixed first, as the RUNBOOK says) and to remove the address after the training day; the exemption lifts only the per-address windows, the per-account limits of login, codes and password reset stay (D-198). One line in the champion checklist: on "অনেক বেশি অনুরোধ" wait a few minutes and tell the Admin.
- **Tests:** none (documents); `pnpm docs:check`.
- **Done when:** both lines are in place and the docs check passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U2. Area table counts a district area
- **Goal:** a session area at any level counts its applications, approvals and distributions.
- **Requirements:** R6
- **Files:** `apps/api/src/services/project-dashboard.ts`, `apps/api/test/integration/project-dashboard.test.ts`
- **Approach:** in `perPlace`, count session areas by their own level, reusing the rule of `applicationsAt` (same file, lines 39–50); update the `perPlace` doc comment in the same change, since a session area no longer counts by the region stored at submission.
- **Tests:**
  - integration: a session whose area is a district, applications in that district (`region_location_id` its division): the area row shows the applications, the approved and the distributed counts; a division area still counts as before; an RPM limited to the area reads the same row; a reader outside the area is refused as today.
  - existing: integration covered by `apps/api/test/integration/project-dashboard.test.ts` (division-level areas only); update it with the district case.
- **Done when:** the district case passes and the existing dashboard tests stay green.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U3. The release tag as the app version
- **Goal:** a web image built for a release names that release in `X-Client-Version` and problem reports.
- **Requirements:** R7
- **Files:** `apps/web/vite.config.ts`, `docker/app/Dockerfile` (the build argument only in the build stage, never an `ENV` in a runtime stage), `.github/workflows/ci.yml`, `README.md`, `docs/ops/DEPLOYMENT.md`, `infra/scripts/image-check.sh` (if it can read the built version cheaply)
- **Approach:** `const version = process.env.APP_VERSION || pkg.version`, embedded through the existing `define` with `JSON.stringify`; `ARG APP_VERSION` in the build stage, exported only to the web build; `--build-arg APP_VERSION=<tag>` in the documented commands; in CI the tag or commit reaches the build through a step `env:` value quoted in the shell (`--build-arg "APP_VERSION=$APP_VERSION"`), never `${{ … }}` written into a `run:` line.
- **Tests:**
  - unit: none needed beyond the build; the CI image job builds with a tag.
  - manual: build the web target with `--build-arg APP_VERSION=test-1` and find `test-1` in the built bundle (`grep -r test-1` in the image's site folder).
- **Done when:** a local build with the argument carries the tag; without it, the package version.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U4. A refused question is shown on the form
- **Goal:** a send refused about one question opens that question with its reason.
- **Requirements:** R4
- **Files:** `apps/web/src/features/forms/field-refusal.ts`, `apps/web/src/features/forms/FormRenderer.tsx`, `apps/web/src/features/applications/ApplicationFormPage.tsx`, `apps/web/src/features/applications/applications.test.tsx`, `apps/web/src/features/forms/*.test.tsx` (the renderer's tests)
- **Approach:** `FieldRefusal` takes the field key; `refusal()` in the form page passes it; the renderer's `send` and part-save catch open the visible part holding that key (leave the review) and scroll to it.
- **Tests:**
  - unit/component: on a phone, sending from the review a form whose mobile the server refuses with `beneficiary.mobile_is_volunteer_mobile` opens the part with the mobile question and shows "স্বেচ্ছাসেবকের নিজের মোবাইল নম্বর উপকারভোগীর নম্বর হিসেবে দেওয়া যাবে না।" (or the catalogue's existing text) under it; an identity-number refusal does the same for the identity question; a refusal about no question (the limit) still shows above the form as today.
  - existing: component covered by `apps/web/src/features/applications/applications.test.tsx` for the identity refusal on its own part; extend it with the refusal sent from the review.
- **Done when:** the three cases pass.
- **Depends on:** none
- **Size:** S
- **Risk area:** none
- **Status:** done

### U5. At most 10 photos per row, counted and removable, in the reader's words
- **Goal:** the card stops at the row's photo limit and no raw validation text reaches a row.
- **Requirements:** R3
- **Files:** `packages/shared/src/distribution/requests.ts` (named constant), `apps/web/src/features/distribution/TodayPage.tsx`, `apps/web/src/features/distribution/RowDetails.tsx`, `packages/shared/src/i18n/messages/{bn,en}/distribution.json`, `apps/web/src/features/distribution/*.test.tsx`
- **Approach:** `addPhotos` keeps at most the limit and says so; `RowDetails` shows the count ("3টি ছবি তোলা হয়েছে") and thumbnails of the draft's photos with a remove button each (object URLs made from the draft's photo blobs, revoked on removal); the take-photo button is disabled at the limit with the line "এক সারিতে সর্বোচ্চ 10টি ছবি।"; in the row validation, a schema issue whose message is not a catalogue key maps by its zod code (`too_big` on `photoCount` → the limit message, anything else → the generic row message).
- **Tests:**
  - unit: the shared constant is the schema's max.
  - component: taking photos up to 10 disables the button and shows the limit line; removing one enables it and the count drops; a row draft with 11 photos (forced) shows the Bengali limit message, never "Too big".
  - e2e: covered by the component tests; `e2e/distribution.spec.ts` keeps passing (it takes fewer photos).
- **Done when:** the component cases pass.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. Cash payments send no transaction id
- **Goal:** choosing cash clears and hides the id, and the body never carries one for cash.
- **Requirements:** R5
- **Files:** `apps/web/src/admin/expenses/PaymentDialog.tsx`, `apps/web/src/admin/expenses/claim-review.test.tsx`
- **Approach:** `bodyOf` drops the id when `methodCode` is cash; a `useEffect`-free change through the method field's `onChange` clears `transactionId` when cash is picked; the id field shows only for a method other than cash.
- **Tests:**
  - component: type an id under বিকাশ, switch to হাতে নগদ, submit: the request body has no `transactionId` and the payment is recorded; switching back to বিকাশ asks for an id again.
  - existing: component covered by `apps/web/src/admin/expenses/claim-review.test.tsx` for the bKash and cash payments separately; extend it with the switch.
- **Done when:** the switch case passes.
- **Depends on:** none
- **Size:** S
- **Risk area:** payments
- **Status:** done

### U7. The logout warning counts the photos left
- **Goal:** a volunteer with photos not yet uploaded is warned before logout, with records and photos counted.
- **Requirements:** R1
- **Files:** `apps/web/src/offline/outbox.ts`, `apps/web/src/offline/applications-store.ts`, `apps/web/src/offline/photo-queue.ts`, `apps/web/src/components/shell/ProfileMenu.tsx`, `apps/web/src/features/sync/LogoutWarning.tsx`, `packages/shared/src/i18n/messages/{bn,en}/sync.json`, `apps/web/src/features/sync/sync.test.tsx`, `apps/web/e2e/offline.spec.ts`
- **Approach:** `waitingCount()` in `outbox.ts` (re-exported by `applications-store.ts`, used by both the menu and the warning) adds the photos waiting in the photo queue, through a new exported `waitingPhotoCount()` in `photo-queue.ts` over its own `WAITING_STATES` (pending, uploading, failed); the warning's text names both counts ("2টি রেকর্ড আর 4টি ছবি এখনো অফিসে যায়নি").
- **Tests:**
  - unit: `waitingCount` counts a synced row's queued photos and a failed photo.
  - component: the logout with only photos waiting opens the warning with the photo count; with nothing waiting it logs out at once.
  - e2e: `e2e/offline.spec.ts` (mobile project): save a distribution row offline with its photo, come back online so the text syncs while the photo upload is held (route blocked), press লগআউট: the warning "এখনো অফিসে যায়নি" names 1টি ছবি; "বাতিল" keeps the session.
  - existing: component covered by `apps/web/src/features/sync/sync.test.tsx` and e2e by `apps/web/e2e/offline.spec.ts` for records only; extend both.
- **Done when:** the unit, component and e2e cases pass.
- **Depends on:** none
- **Size:** S
- **Risk area:** file storage
- **Status:** done

### U8. A refused photo shows its reason and can be taken again or dropped
- **Goal:** a photo the server refused never waits silently: the volunteer reads why and acts.
- **Requirements:** R2
- **Files:** `apps/web/src/offline/photo-queue.ts` (`refused()` list, `drop(id)`), `apps/web/src/offline/distribution-store.ts` (a new photo for a saved row), `apps/web/src/offline/applications-store.ts` (overview: refused photos apart from waiting), `apps/web/src/features/sync/{SyncCentrePage,PhotoSection,RecordRow}.tsx`, `apps/web/src/features/distribution/TodayPage.tsx` (open a row's camera from `?retake=<clientUuid>`), `packages/shared/src/i18n/messages/{bn,en}/sync.json`, tests beside them, `apps/web/e2e/offline.spec.ts`
- **Approach:** the overview separates refused photos (`failed` with a non-transient code) from waiting ones; the sync centre lists each refused photo's record with `failureReason` and two buttons: "আবার ছবি তুলুন" (to today's distribution with the row's camera open; the refused photo is dropped only after the new photo is saved in the queue for the same record, with no confirm, since the person replaces it themself) and "ছবিটি বাদ দিন" (confirm, then drop). Follow the record retry pattern of `SyncCentrePage` (`onRetry`) and `ConfirmDialog`.
- **Tests:**
  - unit: `drop` removes the row and its bytes; the overview counts a refused photo under refused, not waiting.
  - component: the sync centre shows "একই ফাইল এই প্রকল্পে আগেই আছে।" for a refused photo with both buttons; "ছবিটি বাদ দিন" removes it after the confirm; "আবার ছবি তুলুন" links to the row.
  - integration: a proof photo uploaded for a row's activity by a volunteer who does not own the row is refused (extend `apps/api/test/integration/uploads.test.ts` unless an existing case already proves it for `distribution_proof`; cite it then).
  - e2e: `e2e/offline.spec.ts`: a row's photo answered 409 `file.duplicate` (route stub) appears in /sync with the reason; "আবার ছবি তুলুন" takes a new photo through the in-app camera and the row's photo goes ("ছবি বাকি" disappears).
- **Done when:** the cases pass and a refused photo no longer shows as waiting.
- **Depends on:** U7
- **Size:** L
- **Risk area:** file storage
- **Status:** done

## Checkpoints
- **Mode:** grouped (one by one 3, grouped 8, all at once 7)
- **Signals:** N 8, L 850, R 3, Fd 0, C 2, P 0
- **C1** after U6: a payments unit, and the end of the six small fixes (U1–U6)
- **C2** after U7: a file-storage unit that U8 builds on
- **C3** after U8: a file-storage unit, and the end

## Verification
- `pnpm typecheck` · `pnpm lint` · `pnpm docs:check`
- `pnpm test` (the related Vitest files first through `npx vitest related <files> --run`)
- `pnpm --filter @css/api test` for the dashboard integration test (needs `docker compose up -d`; the dev database container is the owner's and is started only by the owner)
- `pnpm e2e -- e2e/offline.spec.ts e2e/distribution.spec.ts --project mobile` with `--repeat-each 3 --workers 1`
- The web image built once with `--build-arg APP_VERSION=<tag>` (U3), and `pnpm infra:check`

## Risks and rollback
- U7 and U8 touch the phone's photo queue: a wrong drop loses a photo. `drop` runs only on a refused photo: after the person confirms, or on a retake once the new photo is saved in the queue; tests cover both. Rollback: revert the commits; no data format changes in IndexedDB (no new Dexie version).
- No migration, no API contract change.

## Definition of done
- Each unit's tests written first and seen failing for the right reason (TS-23)
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `fix/uat-pilot-findings`
- **Updated:** 2026-12-10 22:00
- **Next:** checkpoint C3: `ae-test` and `ae-review` on `b9f86d4a..HEAD`, plus the whole branch through `ae-check.mjs` once
- **Reviewed through:** C2 at e91b1fb7
- **Uncommitted:** none
- **Notes:** C3 (T2, logic and standards reviewers; the whole branch's scripted checks found only six repeated-markup leads, dismissed as alike JSX closings): the retake now reports whether it kept the new photo, and the page says the photo is no longer there when it was sent again before the shutter; the home's "ছবি এখনো যায়নি" counts the refused photos too (no new attention kind, which would change the API's list), since the list's badge of the same words stays true for them; the overview reads the refused list from the rows it already holds. The multi-pick of the gallery during a retake keeps the first photo (lead at 50, left). U8: a refused photo is any failed photo whose code is not the retries running out; it is neither counted as waiting nor holding its record, and lists apart in the sync centre. Only a distribution row's proof photo gets a retake link (`/my-projects/<project>/distribution?retake=<photo>`), since the camera of the other slots lives in forms that may no longer be open; any refused photo may be let go behind a confirm. The retake keeps the new photo under the same record and slot before the old one goes, then flushes. The server already accepted a second photo for the slot (the integration case passed at once). The e2e scene answers the first finalize of a damaged row's photo with 409 `file.duplicate` and repeats 3 times clean. The docs of U7's logout warning (OFFLINE_SYNC.md) were updated in this unit too. The UAT results that list these findings are on the unpushed branch `docs/uat-phase3-run` (8edc82e0), not in develop yet. The dev database container is the owner's and stopped; the API integration tests use css_erp_test on the same server, so ask before starting it. The owner allowed starting it on 2026-12-10 (`docker start css-erp-dev-postgres-1`). C2 (T2, no security or logic finding): the photo count got its own unit case in `photo-queue.test.ts`. U7: `waitingCount` stays the records alone, because the sync engine splits its batches by it; the menu and the warning read a new `leftOnPhone()` (records and photos apart), and the logout still reports only the records to the server. The tests went to `components/shell/shell.test.tsx`, where the logout flow is tested; the e2e scene uses the form photo of the offline project, which goes through the same queue as a row's photo. C1 (T2, three reviewers, no security finding): the row's problem words moved to `row-issues.ts` with their own unit test; a gallery pick past the limit now says so; the previews make and revoke their address in one effect (the app runs under StrictMode); the scripted repeated-code lead (two camera buttons) was dismissed. U6: the id field is hidden for cash and dropped from the body; switching back shows what was typed before (kept by the form), which the person may keep or change. U5: the forced eleventh photo of the plan cannot be reached through the screen once the cap is in, so the mapping of a schema `too_big` on `photoCount` to the limit message stays a guard without its own component case; the shared test proves the limit. U3 was checked by a local web build with `APP_VERSION=uat-check-7` (found in the client chunk); CI passes the literal `ci` to all four image steps so their shared build stage stays one cache. The district test compares only the application counts for the RPM: the fixture assigns the volunteer at the division, which is no area of that session.
