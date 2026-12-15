---
title: The purchase evidence verified item by item, and a short follow-up
type: feat
status: in-progress
source: brainstorm
date: 2026-12-15
doc_review: 2026-12-15
---

# The purchase evidence verified item by item, and a short follow-up

## Goal
An official verifies or sends back the placard and each voucher on their own, opens and downloads their photos, and completes the evidence with a press of its own. A follow-up is a comment with an optional photo.

## Problem
The owner ran the UAT of self-reliance part 3 on 2026-12-15. One press verified the placard and the vouchers together, an unclear photo could not be sent back, photos could not be opened large, the evidence was hard to find from the application, and the follow-up form asked too much (D-229).

## Requirements
- **R1** The placard and each voucher have their own "যাচাই করুন"; only the verified one locks, with its photos.
- **R2** Each can be sent back with a written reason; its sender is told, sees the reason and sends only that one again.
- **R3** A returned item stays readable and locked, counts in no total, and its submitted amount leaves the ledger.
- **R4** "প্রমাণ সম্পূর্ণ" appears once the placard and every voucher not returned are verified (one voucher at least), books the support paid and completes the application; a returned item not yet sent again is named in the confirmation.
- **R5** Nobody decides an item they sent or photographed, and nobody who sent any of the evidence completes it.
- **R6** The photos of the evidence, field visits, follow-ups, expense claims and problem reports open large and download.
- **R7** The volunteer's application page leads to the evidence once the support is paid; the family list shows when something came back.
- **R8** A follow-up takes a comment (required) and an optional photo in one dialog; the system sets the writer, the day and the project.
- **R9** Earlier follow-ups stay readable with their answers.
- **R10** The UAT script matches, and says that one answer of the review checklist (any item) comes before "পরিদর্শন লিখুন".

## Scope
- In: the above, for the self-reliance workflow.
- Out: the advance-voucher workflow of safe water (its vouchers keep `POST /vouchers/{voucherId}/verify`); offline follow-ups; a change of the workflow template (its stages and guards stay).

## Key decisions
- All of D-229. Governs R1 to R9.

## Technical decisions
- **A table `evidence_reviews`**, append-only, one row per placard activity or voucher (verified or returned, reason, by, at): the decision is a record of its own and `activities` stays free of columns one kind uses. A returned voucher also takes the status `rejected` the table already knows.
- **A resent item is a new record**, never an edit: the offline outbox, the photo queue and the client ids stay as they are.
- **Routes**: `POST /applications/{id}/evidence/{itemId}/verify`, `.../{itemId}/return` and `POST /applications/{id}/evidence/complete` under `voucher.verify` with If-Match; `.../evidence/verify` goes (no released client). The item is loaded with the application of the path and is a 404 otherwise; each is audited (`evidence.item_verified`, `evidence.item_returned`, `evidence.completed`).
- **The completion** takes the application's row lock and checks inside the transaction that the placard and every voucher not returned are verified and the support is paid. Every decision raises the application's version; a voucher or placard sent after the official read the page is refused by that check, not by the version alone.
- **`POST /vouchers/{voucherId}/verify`** keeps refusing every voucher of a self-reliance application with 409.
- **The return reason** is 1 to 2000 characters in the shared schema, shown as plain text; the notice carries it shortened.
- **The follow-up's project** is chosen only among the person's applications inside the official's reach, the latest that holds its approval first, then the latest; none in reach means no project.
- **The lock** of an item holds in the database: a decided voucher through `locked_at`, a decided placard through its review row, the photos through `files.locked_at` (`DB-*`, BR-378).
- **The method of a follow-up** becomes nullable; new rows hold none.

## Implementation units
### U1. The reviews in the database
- **Goal:** `evidence_reviews`, the widened link trigger and the nullable method, with the evidence verified before carried over.
- **Requirements:** R1, R3, R9
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261215130000_evidence_reviews/{migration,down}.sql`, `apps/api/prisma/sql/roles.sql`, `apps/api/test/integration/{constraints,migrations}.test.ts`
- **Approach:** as `20261214120000_evidence_lock`.
- **Tests:** integration: one decision per item, a return needs its reason, never changed or removed, no photo to a decided placard; the migration down and up again.
- **Done when:** both directions run and the constraints hold.
- **Depends on:** none
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U2. Verify, send back, complete
- **Goal:** the service, routes, notices and contract of the item decisions and the completion.
- **Requirements:** R1 to R5, R7
- **Files:** `apps/api/src/applications/{evidence,service,view}.ts`, `apps/api/src/routes/applications.ts`, `apps/api/src/services/{uploads,vouchers}.ts`, `apps/api/src/notifications/{application-events,catalogue}.ts`, `packages/shared/src/{workflow/evidence,notifications/*}.ts`, errors i18n, `docs/api/openapi.yaml`, `apps/api/test/integration/evidence.test.ts`
- **Approach:** the one verification of today, split; the voucher's ledger row reversed with `reverse`.
- **Tests:** integration: each verified alone and locked alone; returned with the reason, told, resent, the ledger back to zero; an item decided by its sender or its photographer 403 and by another official 200; an item of another application 404; complete refused early, with a voucher sent meanwhile, by a sender, twice; the single-voucher route 409; another region 404, a volunteer 403, a stale version 412; the advance voucher of another workflow still verified by its own route; a photo to a returned item refused. Existing: covered by `evidence.test.ts`.
- **Done when:** the journey of two vouchers, one returned and resent, ends completed.
- **Depends on:** U1
- **Size:** L
- **Risk area:** payments
- **Status:** done

### U3. The short follow-up in the API
- **Goal:** the request takes a comment; the server sets the day and the project.
- **Requirements:** R8, R9
- **Files:** `packages/shared/src/beneficiaries/follow-up.ts`, `apps/api/src/services/follow-ups.ts`, `apps/api/src/routes/beneficiaries.ts`, `docs/api/openapi.yaml`, their tests
- **Approach:** the request is `clientUuid` and `remarks`; `method`, `evaluatedOn`, `projectId` and `answers` leave it, and the questions stay only for reading earlier rows.
- **Tests:** unit: the request; integration: the project chosen, never one outside the official's reach, an earlier row read with its answers, an empty comment 422. Existing: covered by `follow-ups.test.ts`.
- **Done when:** a comment alone is recorded on the right project.
- **Depends on:** U1
- **Size:** S
- **Risk area:** none
- **Status:** done

### U4. The office's panel and the photos
- **Goal:** the item buttons, the return dialog, the completion, and photos that open everywhere.
- **Requirements:** R1 to R6
- **Files:** `apps/web/src/admin/applications/{EvidencePanel,VisitsPanel,applications-api,ApplicationReviewPage}`, `apps/web/src/admin/expenses/ClaimReviewPage.tsx`, `apps/web/src/admin/problem-reports/ReportDetail.tsx`, `apps/web/src/features/photos/PhotoRow.tsx` (new), `apps/web/src/api/schemas/evidence.ts`, i18n
- **Approach:** `OpenablePhoto`; the dialogs as `DecisionDialog`.
- **Tests:** component. Existing: covered by `applications.test.tsx`.
- **Done when:** each item is decided on its own and its photo opens.
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done

### U5. The volunteer's screens
- **Goal:** the button on the application page, the returned items with their reasons, and the list's chip.
- **Requirements:** R2, R7
- **Files:** `apps/web/src/features/applications/ApplicationDetailPage.tsx`, `apps/web/src/features/evidence/{EvidenceForm,EvidencePage}.tsx`, i18n, tests
- **Tests:** component. Existing: covered by `evidence.test.tsx`.
- **Done when:** a returned placard opens the form again with the reason above it.
- **Depends on:** U2
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. The follow-up dialog
- **Goal:** the comment and the photo in one dialog, sent one after the other.
- **Requirements:** R6, R8, R9
- **Files:** `apps/web/src/admin/beneficiaries/{FollowUpDialog,FollowUps}.tsx`, `apps/web/src/lib/use-file-upload.ts`, `apps/web/src/api/schemas/follow-ups.ts`, `apps/web/src/admin/projects/setup/ComponentDrawer.tsx`, i18n, tests
- **Tests:** component: saved with and without a photo, a failed photo tried again, an earlier row. Existing: covered by `beneficiaries.test.tsx`.
- **Done when:** one press saves both.
- **Depends on:** U3
- **Size:** M
- **Risk area:** none
- **Status:** done

### U7. Journey, contract test and documents
- **Goal:** the E2E, the web contract test, the UAT script and the documents follow.
- **Requirements:** R10 and all
- **Files:** `apps/web/e2e/self-reliance.spec.ts`, `apps/web/tests/contract/self-reliance.contract.test.ts`, `docs/**`, `CLAUDE.md`
- **Tests:** e2e: `/my-applications/:id` "কেনাকাটার প্রমাণ জমা দিন" → the evidence offline → the RPM sends the voucher back with a reason → the volunteer sends it again → the RPM verifies each and presses "প্রমাণ সম্পূর্ণ" → the follow-up with a comment and a photo after the close.
- **Done when:** the spec passes three times.
- **Depends on:** U4, U5, U6
- **Size:** M
- **Risk area:** none
- **Status:** todo

## Checkpoints
- **Mode:** grouped (one by one 0, grouped 13, all at once 2)
- **Signals:** N 7, L 1200, R 2, Fd 2, C 4, P 0
- **C1** after U2: the migration and the money, which the screens build on
- **C2** after U7: end

## Verification
`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm docs:check`, `pnpm --filter @css/api authz:matrix`, `pnpm --filter @css/web bundle:report`, `pnpm e2e` (self-reliance three times), the web contract test.

## Risks and rollback
- **Migration:** `down.sql` drops the table; the decisions of evidence not completed are lost with it and a returned placard would stand beside its replacement. The vouchers keep their state. A follow-up recorded without a method is given `visit`, because the older schema asks for one.
- **Money:** `actual_expense` is booked at the completion alone, `voucher_verified` at each voucher, `voucher_submitted` reversed at a return.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1

## Progress
- **Branch:** `feat/evidence-review-follow-up`
- **Updated:** 2026-12-15 19:00
- **Next:** U7, the E2E three times, the contract run, then C2
- **Reviewed through:** C1 at ca114033
- **Uncommitted:** none
- **Notes:** the owner confirmed the product rules in chat and said to start.
