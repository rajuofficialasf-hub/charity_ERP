---
title: Qurbani - donors, animals, allocation, photos and messages
type: feat
status: in-progress
source: brainstorm
date: 2026-12-28
doc_review: 2026-12-28
---

# Qurbani - donors, animals, allocation, photos and messages

## Goal

On a Qurbani session the office keeps every donor in one list, whether they came from the SSL sheet or were entered as cash donors. The animals and their shares are made from that list. Each animal is given by hand to one volunteer and a Qurbani spot. The donors are told before Qurbani day and get the three photos after it, and each donor's sent status can be seen. The meat goes to the beneficiaries and the volunteers' expenses are paid exactly as on the other distribution sessions.

## Problem

Today the Qurbani accounts are kept in Google Sheets: which donor's share is in which cow, which volunteer has which animal, who was told and who got the photos. This is the hardest project of the year (blueprint A8.6) because the donor side and the beneficiary side run at once. The tables and permissions were made in Phase 0, but nothing uses them yet: BR-144, BR-147 and BR-148 are deferred to this task.

## Requirements

### Donors

- **R1** An official with `donor.import` uploads a donor sheet (Excel or CSV) of a Qurbani session, in one of two kinds:
  - **SSL sheet**, the donations through the website. Its columns are `Transaction ID`, `Name`, `Phone`, `Email`, `Amount (BDT)`, `গরুর ভাগ` and `ছাগল`.
  - **Cash form export**, the Google Form that cash and mobile-banking donors fill in. Its columns are `অর্থ প্রেরকের নাম`, `প্রেরকের মোবাইল নম্বর`, `প্রেরকের ইমেইল`, `টাকার পরিমাণ`, `যে জন্য টাকা পাঠিয়েছেন` (ছাগল, গরুর ভাগ or পূর্ণ গরু), `Approved Status` (Approved or Rejected), `Approved By`, `Comment`, `গরুর ভাগ ✏️` and `ছাগলের পরিমাণ ✏️`.
- **R1a** Columns are matched by their names, ignoring spaces and marks such as ✏️. If a needed column is not recognised, for example because next year's form renamed a question, the official picks which column holds it before the import goes on.
- **R1b** The import shows a report before anything is saved: rows taken, rows refused with the reason (a missing name, an unreadable amount, a transaction id already in the session), rows that look already imported, and the shares each row brings. Nothing is saved until the official confirms.
- **R2** A transaction id is never taken twice in one session, across all imports. Importing the same SSL sheet again adds nothing and says so. A cash row has no id, so a row with the same name, mobile, email and amount as a cash donor already in the session is shown as "probably already in" and skipped, unless the official marks it as a new donor.
- **R2a** A cash row keeps its `Approved Status`, `Approved By` (the name as written) and `Comment`. A rejected row is kept as a rejected donor and never gets shares. A name left as "Honorable Donor" is kept as it is.
- **R2b** Mobile numbers are stored in one form. A Bangladeshi number becomes `01XXXXXXXXX`, whether it came as `8801…`, `+8801…` or with the leading 0 missing. A foreign number keeps its country code with a leading `+`. A number that fits neither is kept as written and marked unreadable. An email is taken only when the cell holds exactly one valid address; anything else (two addresses, a comma, a semicolon, angle brackets) is kept as written, marked unreadable, and treated as no address. A donor with neither a mobile nor an email is still taken, because their shares count; their messages are marked "no address".
- **R3** An official with `donor.manage` can also enter a single donor on the system's own form: name, mobile, email, amount, purpose, comment, cow shares and goat count. The person who enters the donor is recorded as its approver, and the donor counts as approved at once.
- **R3a** Each Qurbani session sets the price of one cow share and of one goat (for example 14000 and 16000 taka). A share count written in the sheet is taken as it is. When it is empty or 0, the system proposes the count from the amount and the purpose: "পূর্ণ গরু" is 7 shares. A row whose amount does not match its count at those prices (for example 97999 for a whole cow) shows a warning. Until a donor's shares are placed in animals, an official can change the count, and the change is audited.
- **R3b** Shares are placed in animals when an official presses the placement for the session. It places the shares of every approved donor not yet placed, by R7 and R9. A donor without shares (none written and none proposed) is listed as needing a count and is not placed.
- **R4** One donor list shows both kinds together, each with its source (SSL or cash), its shares, its animals and the sent status of each message.
- **R5** A donor is never deleted. An official cancels a donor with a reason until the pre-notification of any of their animals has gone. Cancelling frees their shares in the animals and keeps the row, marked cancelled, with the reason. A wrong share count is fixed by cancelling the donor and entering them again. Once a pre-notification has gone, the donor can no longer be cancelled.

### Animals and shares

- **R6** A cow has 7 shares. A goat is one whole animal with one donor. A donor's goat count makes that many goats.
- **R7** A donor's cow shares stay together in one cow. If no cow has room for all of them, the shares go to the next cow that does, or to a new cow. A donor with more than 7 shares fills whole cows, and the rest go together into one more cow.
- **R8** Animals are numbered in the session (Cow-1, Cow-2 and so on, Goat-1, Goat-2 and so on). A number is never reused. A cow shows how many of its 7 shares are taken and is "full" at 7.
- **R9** Donors who come later (a new sheet or a new cash donor) go into the free room of cows whose pre-notification has not gone, by the rule of R7. Otherwise they go into a new cow. A share already placed never moves to another animal. An allocated cow that receives new shares stays with its volunteer. An animal left empty by a cancelled donor and not yet notified is filled first, and its number is kept.

### Allocation to volunteers

- **R10** An official with `animal.allocate` gives animals to a volunteer of the session on the volunteer's profile. A volunteer may hold several cows and, together with them, one to four goats. The official also sets the Qurbani spot (district, upazila, union), which starts from the volunteer's own area.
- **R11** An allocated animal can never be given to another volunteer until the allocation is cancelled. The database enforces this as well as the service. The list shows the animal as allocated.
- **R12** An official with `animal.deallocate` cancels an allocation with a reason, until the photo email of the animal has gone. Every allocation and cancellation is audited. An animal whose donors were already told goes back to waiting for its pre-notification: once it is given again, the office sends the pre-notification again with the new volunteer's name and spot. Photos taken before the change are dropped from the animal and never reach the donors.
- **R13** One screen shows each animal with its number, its shares by donor, its volunteer (name and mobile) and its spot. It can be filtered by state, volunteer, spot and whether the animal is full.
- **R13a** A cow that is not full can be allocated and its donors notified. The allocation and the message show a warning with the number of free shares. What happens to the empty shares on the day stays the office's call outside the system.

### Messages to donors

- **R14** When allocation is final, an official with `donor.message.send` sends the pre-notification to the donors of the animals they choose, in one press. The message carries the animal's number, the donor's shares, the Qurbani spot and the volunteer's name, never the volunteer's mobile. It also carries the department's contact number from the settings.
- **R15** The message goes by email. SMS goes through the SMS adapter. Until a provider is chosen, the status says plainly that no SMS was sent. A donor without an email (or without a mobile, for SMS) is marked "no address", never failed silently.
- **R16** The donor list and the animal screen show the sent status of each donor's messages (waiting, sent, failed, no address). A failed message can be sent again.

### Photos on Qurbani day

- **R17** The volunteer who holds an animal takes its three photos (animal, meat, packet) on the phone with the in-app camera. This also works without network: the photos wait on the phone and go when the network returns.
- **R18** Once all three photos of an animal are in, the office sees them. An official sends them to the animal's donors by email in one press, for one animal or for several. The volunteer takes photos with the camera only. The region's RPM or Project Executive may replace a photo from a file (a computer or the phone's gallery, for example a photo sent over WhatsApp). No photo can be replaced once the office has pressed send for that animal. A sent email keeps its status, and a failed one can be sent again.
- **R19** The session cannot close while an animal with donors lacks any of its three photos.

### The beneficiary side, money and the volunteer

- **R20** The beneficiaries get the meat through the distribution workflow as it stands (T3.1): the same application form, approval, dispatch and receipt, today's distribution with photos, and the stock account. The volunteers' expenses go through the expense claims (T3.2). There is no separate voucher step per animal.
- **R21** On the phone a volunteer sees their own animals with each animal's number, kind, number of shares, spot and which photos are still missing. A volunteer never sees donor data (names, mobiles, emails, amounts).
- **R22** Donor data is shown only to officials who hold `donor.view`. It never appears in an export or a screen for volunteers or for the Media, Finance or Procurement Teams.
- **R23** The donor list can be exported to Excel with each donor's animals, shares and sent statuses, under the export rules of T2.8.

### Demo and proof

- **R24** The demo data has a Qurbani session with SSL and cash donors, cows and goats at each step (not allocated, allocated, notified, photos in, photos sent), and a journey test that runs from import to the photos' email.

## Scope

- In: everything above on the existing tables (`donors`, `animals`, `animal_shares`, `animal_photos`, `donor_messages`), with the changes the plan needs; the office's screens for donors, animals and messages; the allocation on the volunteer's profile; the volunteer's animals and photos on the phone; the emails; the export; the demo session; the UAT scenes.
- Out (not now):
  - A real SMS provider (O-33). The adapter stays a stub, and the status says so.
  - Moving a share by hand between animals.
  - A donor master across years (O-37: donors belong to one session).
  - Online payment.
  - A separate voucher per animal.
  - Messages to beneficiaries.

## Key decisions

(The owner's answers in chat on 2026-12-28; they go to DECISION_LOG as D-236 before implementation.)

- **Qurbani is the next task**, before the activity engine consolidation (T4.5). The owner gives an anonymised sample of the SSL sheet. Governs R1.
- **A donor's cow shares stay in one cow.** Governs R7.
- **The office sets the spot at allocation, starting from the volunteer's area.** Governs R10.
- **The volunteer takes the three photos, and the office checks them and sends them.** Governs R17 and R18.
- **The pre-notification names the volunteer but never gives their mobile.** Governs R14.
- **Expenses go through the volunteer's expense claims only**, so the template's voucher step per animal is dropped. Governs R20.
- **The cash donors keep filling in the Google Form, and the office imports its export** (the owner, after seeing the sample, 2026-12-28). The approval stays in the form's own columns. Governs R1 and R2a.
- **A donor entered by hand on the system's form has its writer as approver.** This differs from the recommendation of a second person. Governs R3.
- **Share counts are proposed from the amount at the session's prices, and the office can change them before placement.** Governs R3a.
- **Later donors fill the free room of cows not yet notified, and placed shares never move.** Governs R9.
- **A donor is cancelled with a reason until the pre-notification has gone**, and a wrong count is fixed by cancelling and entering again. Governs R5.
- **A volunteer may hold cows and goats together, with at most four goats.** Governs R10.
- **A cow that is not full can be allocated and notified, with a warning.** Governs R13a.
- **The plan waits for the SSL sample**: the owner wants the sample seen before planning.
- **A volunteer can be changed after the pre-notification, until the photos have gone; the donors get a new pre-notification, and the earlier photos are dropped** (the owner, after the plan review, 2026-12-28). Governs R12.
- **The RPM or Project Executive of the region may replace a photo from a file; the volunteer uses the camera only** (the owner, after the plan review, 2026-12-28). Governs R18.

## Notes from the samples

The owner pasted both samples in chat on 2026-12-28. They hold real donors' names, phones and emails, so they are not stored in the repository. The tests and the demo use made-up rows in the same columns and formats. The plan reads the formats from them: Bangladeshi numbers with the leading 0 missing or as `8801…`, foreign numbers (49…, 966…, 351…), "Honorable Donor" as a name, an SSL row with either a phone or an email, a cash row rejected with a comment and no shares, and share columns filled by hand or left empty.

Claude's reading, not asked one by one (the owner may change them): R1a (picking a column the import does not recognise), R2 (the "probably already in" check for cash rows), R2b (mobile numbers and one valid email stored in one form; a donor without any contact still taken), R3b (placement by a press) and R9's last sentence (an emptied animal filled first).

## Technical decisions

- **Stack profile unchanged** (CLAUDE.md "Stack profile", `ST-43`). The plan adds no dependency: `exceljs`, already in the API for exports, also reads the uploaded Excel sheet. A CSV file is read as text with a small RFC 4180 reader in `@css/shared/qurbani`.
- **The flow of the existing tables continues** (`donors`, `animals`, `animal_shares`, `animal_photos`, `donor_messages`, `outbound_messages`; init migration). The database triggers `forbid_animal_reassignment` and `sync_animal_shares` stay as they are and keep R11 and the share cap of 7.
- **One new migration** with a hand-written `down.sql` (ADR-003, `DB-MIG-*`). The tables hold no rows anywhere yet. It replaces three checks of the init migration, and `down.sql` restores them as they were:
  - `donors_source_check` becomes `ssl_sheet`, `cash_form`, `manual` (was `ssl`, `manual`).
  - `donor_messages_status_check` gains `no_address`.
  - `donors_contact_check` (a mobile or an email) is dropped, so a donor without contact keeps their shares.
  - Donor columns:
    - `cancelled_at`, `cancelled_by` and `cancel_reason`.
    - `approved_by_name`, the name as the cash sheet writes it.
    - `mobile_unreadable`.
    - `shares_proposed`, true when the counts came from the amount.
    - `placed_at`.
    - `email_unreadable`.
  - The table `donor_imports`: id, project, kind, file name, SHA-256 of the file, parsed rows as JSONB, the report, the column choice, state (`preview`, `confirmed`, `expired`), `expires_at` (7 days), and created and confirmed by and at.
  - `donor_messages` gains a unique key on donor, animal, kind and channel. A pre-notification sent again after a change of volunteer updates its row (a new outbound message, the status back to waiting), never a second row.
- **The import never keeps the file.** Each import is parsed in memory:
  - Limits: at most 2 MB uploaded, at most 20 MB uncompressed in all and at most 50 entries in the zip (read from the zip's directory before `exceljs` opens it), the first sheet only, at most 5,000 rows.
  - An `.xlsx` is refused unless its first bytes are a zip and its declared type matches. The reader's errors become a 400.
  - The rows go to `donor_imports` until the official confirms (`NS-*`). The confirm runs under an idempotency key, as the bulk moves do (`src/idempotency/`), and its body carries the row numbers the official marks as new donors.
  - On confirm the parsed rows and the personal fields of the report are cleared; the row keeps the counts, the file's hash and the donor ids. A nightly job `jobs/donor-import-sweep.ts` clears the rows of previews past `expires_at` and marks them `expired`. A confirm replay answers from the counts and ids.
- **The donor and animal flow is a service, not the application engine.** `src/services/qurbani/` holds `donor-imports.ts`, `donors.ts`, `placement.ts`, `allocation.ts`, `donor-messages.ts` and `animal-photos.ts`. It moves `animals.flow_state` through `imported → animal_allocated → notified → photos_sent` with the permission names the template lists. The workflow template `qurbani.yaml` goes to version 8:
  - the `voucher` state and its transition are removed (owner decision), and the starting components lose `vouchers` (`workflow-defaults.ts`);
  - `notified → photos_sent` takes `donor.message.send` instead of `animal.photo.upload`, so only the office sends the photos (by default the PM and the RPM, not the Project Executive);
  - a new `notified → imported` with `animal.deallocate` and a reason, for a change of volunteer after the pre-notification.
- **`animals.status` moves with the allocation** (the init check ties `allocated` to a volunteer): allocating sets `allocated`, cancelling restores `full` or `empty` from the share sum. "Full" and the free shares on every list are computed from the share sum, never from `status`.
- **Every body that names animals or donors is bound to the path's project**: if any id belongs to another project the whole request is refused (422 `qurbani.not_in_project`), before anything is written. The stored version 7 stays (template sync adds the new version and never overwrites).
- **Placement runs under a per-project lock** (`pg_advisory_xact_lock` on the project, as the waitlist pull does). It reads the cows' free room inside the transaction. A share row once written is never updated to another animal.
- **The goat limit is checked under a lock on the volunteer's assignment row**, so two officials cannot give a fifth goat at once. The animal itself stays guarded by the trigger.
- **Donor messages go through the existing outbox, but not through `publish`**, which resolves users only and queues email only (`notifications/service.ts`):
  - A new `queueDonorMessage(tx, …)` in `notifications/service.ts` writes one `outbound_messages` row with `recipient_donor_id`, the address and the channel (email or SMS), and returns its id for the `donor_messages` row, so the `notify` consumer's retries, throttle and failure alert apply (`src/notifications/`).
  - New templates `donor_pre_notification` and `donor_animal_photos` come in bn and en through `notifications:sync`.
  - A donor's message is in Bengali. The English template stays for later use.
- **The animal photos are attached to the email, not linked.** No signed URLs (D-074, `NS-*`), and donors have no login. Each of the three photos is sent as its 1,024 px thumbnail (`THUMBNAILS.medium` of `files/images-process.ts`), already stripped of metadata by the file pipeline, and only after its virus scan is clean. The three file ids are pinned in the outbound message's params at the press, so a retry or a resend attaches exactly the photos the office saw. `EmailMessage` gains `attachments` read through the storage adapter at delivery. NOTIFICATIONS.md §10 changes from "links valid 30 days" to attachments.
- **SMS goes through the existing adapter.** The stub's dry run is stored as the status `dry_run` and shown as "SMS যায়নি: প্রোভাইডার ঠিক হয়নি". A donor without an address gets the status `no_address` and no outbound row.
- **Field-level protection:**
  - Donor fields carry the class `donor.data` on every response schema (`access/field-mask.ts`). The volunteer's phone set and the animal views for volunteers have no donor fields at all.
  - The export list `donors` reads only for `donor.view` and masks by class (`src/exports/`).
- **Prices per session** live in the `donors_animals` component's settings (`componentSettingsSchemas` in `packages/shared/src/jsonb/component-settings.ts`), as paisa strings: `cow_share_price` and `goat_price`. They are set in the project setup like any component.
- **The phone** follows the tree planting visits:
  - A set `sync/animal-set.ts` in the snapshot for the volunteer's own animals.
  - `offline/animals-store.ts` on the web.
  - The photos go through `photo-queue.ts` on the record `animal` with the kind `animal_photo` and a slot (`animal`, `meat`, `packet`), camera only.
- **Who may call each route.** Every id-addressed route reads the record's project first and checks the caller's scope on that project; a volunteer reaches only animals allocated to them.

  | Routes | Permission | Notes |
  |---|---|---|
  | donor imports: create, columns, confirm | `donor.import` | project and scope from the stored import row |
  | donor list and one donor | `donor.view` | |
  | donor by hand, share count, cancel, placement | `donor.manage` | |
  | animal list, one animal, its photos | `donor.view` or `animal.allocate` | donor fields masked without `donor.view` |
  | a volunteer's animals: give | `animal.allocate` | |
  | a volunteer's animals: read | `animal.allocate`, or the volunteer themself | the volunteer never sees donor fields |
  | cancel an allocation | `animal.deallocate` | |
  | pre-notification, photo email, send again | `donor.message.send` | |
  | photo upload | `animal.photo.upload` | the volunteer (ASSIGNED) with the camera; the RPM or Project Executive (REGION) also from a file |
  | donor list export | `donor.view` | |

  No new permission is added.
- **The close guard `animal_photos.complete`** is built in `project-lifecycle.ts` and removed from the not-built list.

## Implementation units

### U1. Decisions, documents, template and the shared rules
- **Goal:** record the owner's decisions and write the pure rules every later unit uses.
- **Requirements:** R1a, R2b, R3a, R6, R7, R9, R13a, R20 (rules only)
- **Files:**
  - `docs/DECISION_LOG.md` (D-236).
  - `docs/BUSINESS_RULES.md`: BR-401 onwards for one cow per donor, later donors, cancel until notified, the share proposal, cows with up to four goats, the warning on a cow that is not full, the cash sheet import, a hand-entered donor's writer as approver, the volunteer's name without the mobile, the photos sent by the office, and the stored mobile form.
  - `docs/MASTER_SPEC.md` A8.6.
  - `docs/architecture/NOTIFICATIONS.md` §10.
  - `docs/architecture/workflow-templates/qurbani.yaml` (version 8).
  - `packages/shared/src/projects/workflow-defaults.ts`.
  - `packages/shared/src/jsonb/component-settings.ts`.
  - New `packages/shared/src/qurbani/`: `placement.ts`, `shares.ts`, `mobile.ts`, `sheet.ts`, `csv.ts`, `requests.ts`, `index.ts`, with their `*.test.ts`.
  - `packages/shared/package.json` (export `./qurbani`).
  - `apps/api/src/workflow/engine.spec.ts`, where the version map gains 8.
- **Approach:**
  - Pure modules as in `packages/shared/src/construction/progress.ts`.
  - The planner takes the session's cows (number, free room, notified) and the donors to place in order, and returns the placements and the new cows. It never touches a placed share.
  - The sheet module holds both column sets and the matcher, which ignores spaces, case and marks such as ✏️.
- **Tests:**
  - unit (planner):
    - 3 shares skip a cow with 2 free and go to the next with room.
    - 7 shares make a whole cow.
    - 10 shares make one whole cow and 3 in another.
    - A notified cow is never filled.
    - Goats make one animal each.
    - Numbers continue after the highest, never reused.
  - unit (shares):
    - Sheet counts win over the amount.
    - 14000 at the share price proposes 1 share; 16000 at the goat price proposes 1 goat; "পূর্ণ গরু" proposes 7.
    - 97999 for 7 shares warns.
    - An empty count with an amount that fits neither price needs a count.
  - unit (mobile): `8801712…`, `1712…` and `+8801712…` all become `01712…`; `4915…` becomes `+4915…`; `abc` is unreadable.
  - unit (sheet):
    - Both header sets are recognised, with ✏️ and spaces.
    - A missing column is reported by name.
    - CSV quoted fields and commas inside quotes are read.
  - existing: the template version map in `apps/api/src/workflow/engine.spec.ts` covers the loading; update it to 8.
- **Done when:** `pnpm --filter @css/shared test` passes with the new cases, `pnpm docs:check` passes, and the decision and rules are written.
- **Depends on:** none
- **Size:** M
- **Risk area:** none
- **Status:** done

### U2. The migration
- **Goal:** the columns and the import table the flow needs, reversible.
- **Requirements:** R1b, R2a, R2b, R3a, R3b, R5, R16
- **Files:**
  - `apps/api/prisma/migrations/<stamp>_qurbani_donors/{migration.sql,down.sql}`.
  - `apps/api/prisma/schema.prisma`.
  - `docs/database/DATABASE_SCHEMA.md` and `docs/database/ERD.md`.
  - `apps/api/test/integration/migrations.test.ts`.
- **Approach:** as `20261222…` safe water's `payment_returns` migration: new columns, the three replaced checks, a new table with foreign keys and indexes, and a `down.sql` that drops the additions and restores the old checks.
- **Tests:**
  - integration:
    - The migration applies and rolls back on a cloned database.
    - The `source` check takes `ssl_sheet`, `cash_form` and `manual` and refuses `ssl`.
    - A donor without mobile and email is accepted, and `no_address` is accepted as a message status.
    - `down.sql` restores the three old checks.
    - The unique key on `donor_messages` refuses a second row for the same donor, animal, kind and channel.
  - existing: `migrations.test.ts` covers up and down for every migration; it gains the new one.
- **Done when:** `pnpm --filter @css/api exec vitest run --config vitest.db.config.mts test/integration/migrations.test.ts` passes.
- **Depends on:** U1
- **Size:** M
- **Risk area:** migration
- **Status:** done

### U3. The donor import
- **Goal:** an official uploads either sheet, sees the report, fixes a column choice, and confirms.
- **Requirements:** R1, R1a, R1b, R2, R2a, R2b, R3a (proposal at import)
- **Files:**
  - `apps/api/src/services/qurbani/donor-imports.ts`.
  - `apps/api/src/routes/qurbani.ts` (new; registered in `src/app.ts` and `src/container.ts`).
  - `apps/api/src/files/sheet-body.ts`, the raw body parser for at most 2 MB beside `photo-body.ts`, with the zip directory check.
  - `apps/api/src/jobs/donor-import-sweep.ts` and its registration in `src/worker.ts`.
  - `docs/api/openapi.yaml`.
  - `apps/api/test/integration/donor-import.test.ts`.
  - Made-up fixtures `apps/api/test/fixtures/qurbani/{ssl.xlsx.ts,cash.csv}`, built in the test with exceljs. They never hold real rows.
- **Approach:**
  - `POST /projects/{projectId}/donor-imports?kind=ssl_sheet|cash_form` takes the file and answers the preview: an import id, the report rows (taken, refused with reason, probably already in, needs a count), the recognised columns and the missing ones.
  - `PUT /donor-imports/{importId}/columns` sets a column choice and answers a new preview.
  - `POST /donor-imports/{importId}/confirm` takes an Idempotency-Key and the row numbers to take as new donors. In one transaction it writes the donors and the audit `donor.import`, then clears the parsed rows. A replay answers the same counts and ids.
  - The routes follow `routes/distribution.ts` with `defineRoute`, permission `donor.import`, and the project's scope.
- **Tests:**
  - integration:
    - An SSL file of 5 made-up rows makes 5 donors with the stored mobile form, and a re-import adds none ("already in").
    - A cash file keeps Approved and Rejected, the approver's name and the comment. A rejected row has no shares.
    - A renamed column is reported missing, then accepted after `columns`.
    - A cash row equal to an existing one is skipped unless marked new.
    - A file over 2 MB answers 413. A non-zip `.xlsx` answers 400. More than 5,000 rows answers 400.
    - A confirm replay with the same key writes nothing more.
    - A Finance Team member gets 403. An RPM of another region gets 403 on that project.
    - An expired preview answers 410, and the sweep clears its rows.
    - After confirm, the import row holds no names, mobiles or emails.
    - A workbook whose zip expands past 20 MB answers 400 before it is read.
    - Email cells `a@x.org, b@y.org`, `a@x.org; b@y.org` and `Name <a@x.org>` are stored as written, marked unreadable, and give no address.
    - An RPM of another region is refused on `columns` and `confirm` of an import of that project.
- **Done when:** the integration tests pass and the OpenAPI drift test is green.
- **Depends on:** U1, U2
- **Size:** L
- **Risk area:** file upload, personal data
- **Status:** done

### U4. The donor list, a donor by hand, counts and cancel
- **Goal:** one masked donor list with both sources, a donor entered by hand, share counts changed before placement, and a donor cancelled with a reason.
- **Requirements:** R3, R3a, R4, R5, R22 (list), R2b
- **Files:**
  - `apps/api/src/services/qurbani/donors.ts`.
  - `apps/api/src/routes/qurbani.ts`.
  - `apps/api/src/routes/qurbani-schema.ts`, the response schemas with the `donor.data` class.
  - `docs/api/openapi.yaml`.
  - `docs/security/permissions.yaml`, only if a route needs a permission entry's description updated.
  - `apps/api/test/integration/donors.test.ts`.
- **Approach:**
  - `GET /projects/{projectId}/donors`: page, search by name, mobile or transaction id, and filters by source, approval, placed, cancelled and message status. It follows `services/volunteer-list.ts`.
  - `POST /projects/{projectId}/donors` (`donor.manage`): the writer becomes `approved_by`, with `approved_by_name` set to the writer's name.
  - `PATCH /donors/{donorId}/shares` with If-Match: before `placed_at` only, audited.
  - `POST /donors/{donorId}/cancel` with a reason: refused once any of the donor's animals is notified. It deletes the donor's share rows (the trigger recounts each animal), sets `cancelled_*`, and writes the audit.
- **Tests:**
  - integration:
    - Hand entry records the writer as approver.
    - A count change before placement is stored and audited; after placement it answers 409 `qurbani.donor_placed`.
    - Cancel before notification frees the shares and the cow shows the free room; after notification it answers 409 `qurbani.donor_notified`.
    - The list hides donor fields from a role without `donor.view` (masked) and refuses a volunteer with 403.
    - The search by transaction id finds the donor.
    - An official of another region is refused on the share change and the cancel.
    - Cancelling the only donor of a goat leaves the goat empty; the next placement fills it before making a new goat.
- **Done when:** the tests pass, and the authorization matrix is regenerated (`pnpm --filter @css/api authz:matrix`).
- **Depends on:** U1, U2
- **Size:** M
- **Risk area:** personal data
- **Status:** done

### U5. Placement and the animal list
- **Goal:** one press places every approved donor not yet placed, and one list shows each animal with its shares, volunteer and spot.
- **Requirements:** R3b, R6, R7, R8, R9, R13, R13a (free shares shown)
- **Files:**
  - `apps/api/src/services/qurbani/placement.ts`.
  - `apps/api/src/services/qurbani/animals.ts`.
  - `apps/api/src/routes/qurbani.ts` and `qurbani-schema.ts`.
  - `docs/api/openapi.yaml`.
  - `apps/api/test/integration/qurbani-placement.test.ts`.
- **Approach:**
  - `POST /projects/{projectId}/animal-placement` (`donor.manage`, Idempotency-Key): an advisory lock on the project, then the U1 planner over the cows' free room. It inserts animals and share rows, sets `placed_at`, and writes the audit `animal.placement`. It answers the counts and the donors that still need a count.
  - `GET /projects/{projectId}/animals`: filters by kind, state (`flow_state`), allocated, volunteer, spot and full. Each row carries its shares by donor (masked by class), the volunteer's name and mobile, the spot, the free shares and the message and photo status.
  - `GET /animals/{animalId}` gives one animal.
- **Tests:**
  - integration:
    - Ten made-up donors are placed by the rules of R7.
    - A second placement after a new donor fills a cow not notified and leaves a notified one alone.
    - Two placements at once never put more than 7 shares in a cow (the trigger and the lock) and never number two animals alike.
    - A rejected or cancelled donor is never placed.
    - The list's filters work, and a role without `donor.view` sees no donor names.
    - An empty animal not yet notified is filled first, keeping its number.
    - An official of another region is refused on the placement, the list and one animal; a volunteer is refused on an animal that is not theirs.
- **Done when:** the tests pass.
- **Depends on:** U1, U2, U4
- **Size:** M
- **Risk area:** none
- **Status:** done

### U6. Allocation to a volunteer
- **Goal:** officials give animals with a spot to a volunteer of the session on the volunteer's profile, and cancel with a reason.
- **Requirements:** R10, R11, R12, R13a (warning), R21 (the volunteer's own list read)
- **Files:**
  - `apps/api/src/services/qurbani/allocation.ts`.
  - `apps/api/src/routes/qurbani.ts`.
  - `apps/api/src/notifications/project-events.ts`: `animal_allocated`, in-app to the volunteer.
  - `docs/api/openapi.yaml`.
  - `apps/api/test/integration/animal-allocation.test.ts`.
- **Approach:**
  - `PUT /projects/{projectId}/volunteers/{userId}/animals` (`animal.allocate`) takes the animal ids and the spot (district, upazila, union), refused outside the official's reach.
  - The volunteer must be an assigned volunteer of the session. Goats stay at four or fewer per volunteer, checked under a lock on the assignment row.
  - The answer carries a warning per cow that is not full.
  - Each allocation is audited `animal.allocate`, and the animal moves to `animal_allocated`.
  - Allocating sets `status = allocated`; cancelling restores `full` or `empty` from the share sum.
  - `POST /animals/{animalId}/deallocate` (`animal.deallocate`) takes a reason and is refused once the photo email has been pressed. A notified animal goes back to `imported`, its photos are unlinked from the animal (the files stay), and its pre-notification waits to be sent again. It is audited `animal.deallocate`.
  - `GET /projects/{projectId}/volunteers/{userId}/animals` serves the profile.
  - The service follows `applications/owner-batch.ts` for the per-row results.
- **Tests:**
  - integration:
    - Two cows and three goats go to one volunteer. A fifth goat answers 409 `qurbani.goat_limit`.
    - An animal of another volunteer answers 409 `animal_already_allocated` (the trigger's error mapped).
    - A deallocated animal can be given to another volunteer.
    - A cow with 4 shares is allocated with the warning of 3 free.
    - A person not assigned to the session answers 422.
    - A Project Executive of another region gets 403.
    - The audit rows carry the before and after state.
    - An animal id of another session in the body refuses the whole request with 422, and nothing is allocated.
    - A notified animal is deallocated: it is `imported`, its photos are unlinked, and the status of its pre-notification is back to waiting.
    - Volunteer A is refused on volunteer B's list.
  - existing: `triggers.test.ts:338-400` covers the trigger; leave it.
- **Done when:** the tests pass.
- **Depends on:** U5
- **Size:** M
- **Risk area:** permissions
- **Status:** done

### U7. The pre-notification
- **Goal:** one press tells the donors of the chosen animals, by email and by SMS through the adapter, with a status per donor and a send again.
- **Requirements:** R14, R15, R16
- **Files:**
  - `apps/api/src/services/qurbani/donor-messages.ts`.
  - `apps/api/src/notifications/service.ts` (`queueDonorMessage`).
  - `apps/api/src/notifications/catalogue.ts` and `apps/api/src/notifications/qurbani-events.ts`.
  - The templates in the notification template seed (`template-sync.ts` sources).
  - `apps/api/src/notifications/delivery.ts`: the donor recipient and the status back to `donor_messages`.
  - `apps/api/src/routes/qurbani.ts`.
  - `docs/api/openapi.yaml`.
  - `apps/api/test/integration/donor-messages.test.ts`.
- **Approach:**
  - `POST /projects/{projectId}/donor-messages` (`donor.message.send`, Idempotency-Key) takes `kind: pre_notification` and the animal ids, which must be allocated.
  - For each donor and channel with an address it writes (or, after a change of volunteer, updates) the `donor_messages` row and queues the outbound message with `queueDonorMessage` in the same transaction. Without an address it writes `no_address`. The animals move to `notified`.
  - The params are the animal number, the donor's shares, the spot names, the volunteer's name and the department's contact from the settings. Never the volunteer's mobile.
  - The consumer marks `sent`, `failed` or `dry_run` back on `donor_messages`. After the retries a failure raises `donor_message_failed` to the session's RPM and PM.
  - `POST /donor-messages/{messageId}/resend` makes a new outbound message for a failed one and audits it.
- **Tests:**
  - integration:
    - Three donors of two animals: two with email get mail in Mailpit's place (the test adapter); one without email is `no_address`.
    - The SMS stub stores `dry_run`.
    - The email text has the volunteer's name and not their mobile.
    - An animal not allocated answers 409.
    - A replay sends nothing twice.
    - A failed message can be resent.
    - A volunteer gets 403.
    - An animal id of another session refuses the whole request with 422.
    - An official of another region is refused on the send and the resend.
    - After a change of volunteer the pre-notification is sent again on the same row with the new name.
  - existing: `notification-delivery.test.ts` covers the consumer; add the donor case there.
- **Done when:** the tests pass, and `pnpm db:migrate` on a fresh test database syncs the two templates.
- **Depends on:** U6
- **Size:** L
- **Risk area:** external email and SMS, personal data
- **Status:** done

### U8. The animal photos and the photo email
- **Goal:** the three photos of an animal are added by its volunteer, checked by the office and emailed to its donors, and the close waits for them.
- **Requirements:** R17 (server side), R18, R19
- **Files:**
  - `apps/api/src/services/qurbani/animal-photos.ts`.
  - `apps/api/src/services/uploads.ts`: the animal record and the slot, where the volunteer who holds it may upload.
  - `apps/api/src/files/records.ts`.
  - `apps/api/src/notifications/adapters.ts`: `attachments` on `EmailMessage` and in `SmtpEmailAdapter`.
  - `apps/api/src/notifications/delivery.ts`: attachments read through the storage adapter.
  - `apps/api/src/services/project-lifecycle.ts`: the guard `animal_photos.complete`.
  - `apps/api/src/routes/qurbani.ts`.
  - `docs/api/openapi.yaml`.
  - `docs/architecture/FILES_AND_DOCUMENTS.md`.
  - `apps/api/test/integration/animal-photos.test.ts` and `apps/api/src/notifications/adapters.spec.ts`.
- **Approach:**
  - A chunked upload on the record `animal` with the kind `animal_photo` and a slot. The volunteer of the animal uploads from the camera only; the RPM or Project Executive of its region may also upload a file. On finalize it writes or replaces the `animal_photos` row of that kind, and refuses once the photo email has been pressed for the animal.
  - `GET /animals/{animalId}/photos` returns the photos.
  - `POST /projects/{projectId}/donor-messages` with `kind: animal_photos` and the animal ids takes only animals with all three photos clean of viruses. It pins the three file ids in each outbound message and sends one email per donor per animal with the three 1,024 px thumbnails attached, and the animal moves to `photos_sent`.
  - Scope: the volunteer reaches only their own animals (ASSIGNED), and officials reach those in their reach.
  - The close guard lists the animals with donors that lack a photo.
- **Tests:**
  - unit: the adapter sends attachments with names and types (the nodemailer test transport).
  - integration:
    - The volunteer of the animal uploads the three photos; another volunteer gets 403.
    - A photo is replaced before the email.
    - The email waits for all three and for a clean scan.
    - Sent emails carry three attachments.
    - A replacement after the press answers 409, also while the email is still queued, and a retry attaches the pinned files.
    - The RPM of the region replaces a photo from a file; a volunteer's upload from the gallery is refused.
    - An official of another region is refused on the photos and the photo email.
    - The close is refused with `animal_photos.complete` while a photo is missing.
  - existing: `project-lifecycle.test.ts` covers the close guards; add the case.
- **Done when:** the tests pass.
- **Depends on:** U7
- **Size:** L
- **Risk area:** file storage, external email
- **Status:** done
- **Notes:** another volunteer, and an official of another region, find no animal (404, the reach rule), not 403. An animal is placed in its volunteer's region and at its spot (it had no places, so any area holder of the session reached it), and an ASSIGNED grant reaches a record given to its holder by name, which only an animal is. The files are pinned in a new column `outbound_messages.attachments` (migration `20261228200000_qurbani_photo_attachments`), read by the delivery through the storage adapter as the 1,024 px thumbnails. The photo email follows the pre-notification (409 `qurbani.not_notified`), takes the photos cleared by the scan (`skipped` outside production counts, as for streaming), goes by email alone, and names each animal and kind still missing in the refusal. The close guard names the animals by id in its details. The close test sets the guard on the session's snapshot rather than extending `project-lifecycle.test.ts`. C9 (U10): the import report lists every row probably already in first and leaves out the rows already in, counts and amounts accept Bengali digits, and a failure that never reached the server says to try again.

### U9. The volunteer's animals on the phone
- **Goal:** a volunteer sees their animals and takes the three photos with the in-app camera, also offline.
- **Requirements:** R17, R21
- **Files:**
  - `apps/api/src/sync/animal-set.ts` and `apps/api/src/sync/snapshot.ts`.
  - `apps/web/src/offline/animals-store.ts`.
  - `apps/web/src/features/qurbani/{MyAnimalsPage.tsx,AnimalPhotos.tsx,qurbani-api.ts,qurbani.test.tsx}`.
  - `apps/web/src/routes/index.tsx`.
  - The my-projects menu (`features/projects`).
  - bn and en `qurbani` keys in `packages/shared/src/i18n/messages/{bn,en}/`.
  - `apps/api/test/integration/animal-set.test.ts`.
- **Approach:**
  - As tree planting's visits: `sync/visit-set.ts`, `offline/visits-store.ts`, `features/visits/VisitsPage.tsx`.
  - Route `/my-projects/:projectId/animals` under the heading "আমার পশু".
  - Each animal shows its number (for example "গরু-3"), its share count, its spot and the three slots "পশুর ছবি", "মাংসের ছবি" and "প্যাকেটের ছবি", through `PhotoCamera` (camera only). A taken photo waits in the photo queue.
  - The set carries no donor field.
- **Tests:**
  - integration: the animal set of volunteer A lists only A's animals, with no donor name, mobile, email or amount in the JSON.
  - unit (web, MSW and fake-indexeddb):
    - The page lists two animals.
    - Taking a photo offline shows "ফোনে আছে, নেট এলে যাবে".
    - A photo the server already has shows as sent.
  - e2e (mobile project, in U14's journey): `/my-projects/:id/animals`, open "গরু-1", take the three photos without network, then turn the network on and see "3টি ছবি পাঠানো হয়েছে".
- **Done when:** the tests pass, and the page works at 360 px.
- **Depends on:** U8
- **Size:** M
- **Risk area:** none
- **Status:** done
- **Notes:** the photos go straight to the animal (no outbox record: the photo queue keys them by the animal's id, as it already allows for a server id). The phone texts are under `projects.animals` beside `projects.visits`, not a new `qurbani` namespace, which the office screens of U10 may still add. The 360 px check and the offline journey are in U14's e2e on the mobile project.

### U10. The office's donor tab
- **Goal:** on a Qurbani session the office imports, reads, enters, corrects and places donors on one tab.
- **Requirements:** R1, R1a, R1b, R2, R3, R3a, R3b, R4, R5
- **Files:**
  - `apps/web/src/admin/projects/qurbani/`: `DonorsPage.tsx`, `ImportDialog.tsx`, `ColumnPicker.tsx`, `DonorDialog.tsx`, `SharesDialog.tsx`, `CancelDonorDialog.tsx`, `qurbani-api.ts` and `qurbani.test.tsx`.
  - `apps/web/src/admin/projects/frame/tabs.ts`: the tab "ডোনার" for the qurbani workflow.
  - `apps/web/src/routes/index.tsx`.
  - `apps/web/src/api/schemas/qurbani.ts`.
  - `apps/web/src/admin/projects/setup/ComponentDrawer.tsx` and its test: the money fields of the donors and animals component, the price of a cow share and of a goat.
  - The i18n keys.
- **Approach:** as `projects/construction/ConstructionPage.tsx` and `HouseTable`, with the filters in the address. The import dialog shows the report as a table: taken, refused with reason, already in and needs a count. A missing column opens the column picker. A row shown as "সম্ভবত আগেই আছে" has a tick "নতুন ডোনার হিসেবে নিন". "নিশ্চিত করুন" confirms. With no price set, the counts are not proposed and those rows show "ভাগের সংখ্যা দিন". "ভাগ বসান" places, and its result says how many cows and goats were made.
- **Tests:**
  - unit (web, MSW):
    - The import's report rows.
    - The column picker for a missing column.
    - A count change before placement, and "ভাগ বসানো হয়ে গেছে" after it.
    - Cancel with a reason.
    - The source chips "SSL" and "নগদ".
    - A row "সম্ভবত আগেই আছে" ticked as new is sent in the confirm.
    - The setup drawer saves the two prices.
  - e2e (desktop, in U14's journey): `/admin/projects/:id/donors`, "ডোনার শীট আমদানি", choose "SSL শীট", upload the made-up file, see "5টি সারি নেওয়া যাবে", press "নিশ্চিত করুন", then "ভাগ বসান", and see "2টি গরু, 1টি ছাগল তৈরি হয়েছে".
- **Done when:** the tests pass, and the tab reads well at 1280 and 360 px.
- **Depends on:** U3, U4, U5
- **Size:** L
- **Risk area:** none
- **Status:** done (the shares dialog lives in `DonorDialog.tsx` beside the donor dialog, and the cancel reuses `ReasonDialog`, so there is no `SharesDialog.tsx` or `CancelDonorDialog.tsx`; the office texts are under `admin.projects.qurbani`; the 1280 and 360 px look is checked with the demo session of U13 in U14's journey)

### U11. The office's animals, messages, photos, and allocation on the profile
- **Goal:** the office sees every animal, sends the pre-notification and the photos, and gives animals on the volunteer's profile.
- **Requirements:** R10, R12, R13, R13a, R14, R16, R18
- **Files:**
  - `apps/web/src/admin/projects/qurbani/`: `AnimalsPage.tsx`, `AnimalDetail.tsx`, `SendMessagesDialog.tsx`, `PhotosReview.tsx`.
  - `apps/web/src/admin/volunteers/`: `AnimalAllocation.tsx`, `AllocateDialog.tsx`, used in `VolunteerProfilePage.tsx` on a section for Qurbani sessions.
  - `apps/web/src/admin/projects/frame/tabs.ts`: the tab "পশু".
  - The i18n keys and their tests.
- **Approach:**
  - The animal table is like `HouseTable`. Each row has the number, kind, shares taken of 7, volunteer, spot, message status and the photos.
  - Rows are ticked and "আগাম বার্তা পাঠান" or "ছবি পাঠান" is pressed. The dialog names how many donors and warns about cows that are not full and donors without an address.
  - On the profile, "পশু বরাদ্দ" uses `AreaFilter` for the spot.
- **Tests:**
  - unit (web, MSW):
    - Filters in the address.
    - The send dialog's counts and warnings.
    - The fifth goat's refusal shown.
    - Deallocation with a reason.
    - The photos' review with "ছবি বদলান".
  - e2e (desktop, in U14's journey): on the volunteer's profile "পশু বরাদ্দ": choose "গরু-1", "গরু-2" and "ছাগল-1" and a union, then "বরাদ্দ করুন". In `/admin/projects/:id/animals`, tick them, press "আগাম বার্তা পাঠান" and see "পাঠানো হয়েছে" in the rows. After the phone's photos, press "ছবি পাঠান" and see "ছবি পাঠানো হয়েছে".
- **Done when:** the tests pass, and the pages read well at 1280 and 360 px.
- **Depends on:** U6, U7, U8, U10
- **Size:** L
- **Risk area:** none
- **Status:** done (the cancel reuses `ReasonDialog`, so there is no `DeallocateDialog.tsx`; the spot is the address fields starting from the volunteer's own area, since a spot needs every level down to the union and `AreaFilter` leaves levels empty; the donors with no address are counted after the send, from the press's answer, since the office's screen does not read the donors' addresses; the volunteer profile's projects carry `workflowKey`, so the section shows on a Qurbani session only; the donor tab shows each donor's messages with "আবার পাঠান" for a failed one; the 1280 and 360 px look is checked with the demo session of U13 in U14's journey)

### U12. The donor list export
- **Goal:** the donor list goes to Excel with each donor's animals, shares and message statuses.
- **Requirements:** R22, R23
- **Files:**
  - `apps/api/src/exports/rows.ts`, `service.ts` and `list-order.ts`.
  - A new `apps/api/src/exports/donor-rows.ts`.
  - `packages/shared` export list names.
  - `apps/web/src/admin/projects/qurbani/DonorsPage.tsx` (the `ExportButton`).
  - `apps/api/test/integration/exports-donors.test.ts`.
  - `packages/shared/src/exports/exports.test.ts`, which today refuses the list `donors`.
- **Approach:** as `exports/finance-rows.ts`. The list `donors` has `donor.view` as its read permission, the project scope, and every column of class `donor.data`. The formula guard of `exports/file.ts` applies.
- **Tests:**
  - integration:
    - An RPM exports the session's donors with their animals and statuses.
    - A Finance Team member cannot request the list (403).
    - A donor name starting with "=" is written as text.
    - An RPM of another region cannot request the list of that session.
- **Done when:** the tests pass.
- **Depends on:** U10
- **Size:** M
- **Risk area:** personal data
- **Status:** done (there is no `list-order.ts` in `src/exports/`, the donors are read newest first by id as the money lists are; the stored jobs' kind check gains `donors` in its own migration `20261229100000_export_donor_list` with its `down.sql`; the donor list names its session like the application list, through `PROJECT_LISTS`; the list's filter is `donorListWhere` of `services/qurbani/donors.ts`, shared with the donor tab; a session outside the caller's reach answers 404 as the donor tab does; the PDF heading names the donor filters; the RPM's export is also tested on the web with the tab's filters)

### U13. The beneficiary side of a Qurbani session
- **Goal:** prove that applications, approval, dispatch and receipt, today's distribution, the stock account and the expense claims work on a Qurbani session as on iftar, and fix what does not.
- **Requirements:** R20
- **Files:**
  - `apps/web/src/admin/projects/frame/tabs.ts`, so the distribution tab shows for qurbani.
  - `apps/api/test/integration/qurbani-distribution.test.ts`.
  - Any service whose workflow check names `distribution` alone, found by a grep.
- **Approach:** a session of the qurbani workflow is run through the distribution test path of `test/integration/distribution-*.test.ts`.
- **Tests:**
  - integration: an application on a Qurbani session goes from submission to approval, dispatch, receipt, a distributed row with its photo, and completion with its cost booked, and the volunteer's claim is paid.
  - unit (web): a qurbani session shows the tabs "আবেদন", "বিতরণ", "হিসাব", "ডোনার" and "পশু".
  - existing: none found for a qurbani session; this unit writes that characterization first.
- **Done when:** the tests pass.
- **Depends on:** U1, U11
- **Size:** S
- **Risk area:** none
- **Status:** done (the server needed no change: the distribution tab already shows on every session that is not built stage by stage, the phone's data set takes a session by its dispatch and receipt part, and the dashboard by its distribution part; the one place that named the distribution workflow alone was the summary's "distributed" wording, now said of a Qurbani session too; the integration test also checks that the phone carries the session with its waiting applications)

### U14. The demo session, the journey and the documents
- **Goal:** the demo has a Qurbani session at every step, a journey proves the whole flow, and the documents follow.
- **Requirements:** R24, and all of them end to end
- **Files:**
  - `apps/api/seed/sets/demo/qurbani.ts` (made-up donors only) and `seed/sets/demo/index.ts`.
  - `apps/api/test/integration/seed.test.ts` and `dashboard-seed.test.ts`.
  - `apps/web/e2e/support/qurbani.ts`, `apps/web/e2e/qurbani.spec.ts` and `apps/web/e2e/a11y.spec.ts`.
  - `docs/testing/DEMO_ACCOUNTS.md`, `docs/testing/uat/PHASE_4_UAT_BN.md` (a Qurbani section) and `docs/ui/SCREENS.md`.
  - `docs/STATUS.md` and `CLAUDE.md` (the repository map, the seed and the spec).
  - `docs/security/AUTHORIZATION_MATRIX.md`.
- **Approach:**
  - As `seed/sets/demo/tree-planting.ts` and `e2e/tree-planting.spec.ts`.
  - The demo session QRB "কুরবানী 2026" has SSL and cash donors and cows and goats: one not placed, one allocated, one notified, one with photos in and one with photos sent. It belongs to volunteer 13.
- **Tests:**
  - e2e:
    - The steps of U9, U10 and U11 in one journey: import, placement, allocation, pre-notification, the phone's photos offline, the photo email.
    - The demo's donor and animal pages in the accessibility sweep, in both languages.
  - integration: the seed test counts the demo's donors and animals.
- **Done when:** `pnpm e2e` for `qurbani.spec.ts` passes 3 of 3 repeats with one worker, and `pnpm docs:check` passes.
- **Depends on:** U9, U11, U12, U13
- **Size:** L
- **Risk area:** none
- **Status:** done (the demo session stops at the advance notice: the photo steps need stored photos and a seed stores no files, so the journey proves them; the seed writes a donor's shares and messages only when it inserts the animal, so edits on css_erp_dev survive a reseed; the template's photo rule `per_project` is not a rule the distribution settings take, so the demo session reads `individual`; the migration round trip deletes the demo's donors, animals and messages before the budget ledger step, since the donors' reverse refuses placed donors; the journey waits for the three photos' scan through `GET /animals/{id}/photos` before the photo email, because the phone reads "sent" once a photo is uploaded and the scan follows; no route changed, so the authorization matrix stays as it was)

## Checkpoints
- **Mode:** grouped (one by one 10, grouped 7, all at once 0). N is over 4, so one by one's 10 goes to grouped: 17.
- **Signals:** N 14, L 3450, R 7, Fd 9, C 10, P 2.
- **C1** after U1: foundation for every later unit.
- **C2** after U2: the migration, a foundation for U3 to U5.
- **C3** after U3: file upload and personal data, and a new pattern (reading a spreadsheet).
- **C4** after U4: personal data, a foundation for U5 and U10.
- **C5** after U5: foundation for U6 and U10.
- **C6** after U6: permissions, a foundation for U7 and U11.
- **C7** after U7: external email and SMS, a foundation for U8 and U11.
- **C8** after U8: file storage and email attachments (a new pattern), a foundation for U9 and U11.
- **C9** after U10: foundation for U11 and U12 (with U9 before it).
- **C10** after U11: foundation for U13 and U14.
- **C11** after U12: personal data in the export.
- **C12** after U14: end (with U13 before it).

The work ships in three pull requests:

| Pull request | Units | What it holds |
|---|---|---|
| A | U1–U6 | the server: decisions, migration, import, donors, placement, allocation |
| B | U7–U9 | the messages, the photos and the phone |
| C | U10–U14 | the office's screens, the export, the beneficiary side, the demo and the journey |

## Verification

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `cd apps/api; pnpm exec vitest run --config vitest.db.config.mts <files>`
- `pnpm --filter @css/api contract:coverage`
- `pnpm --filter @css/api authz:matrix`
- `pnpm docs:check`
- `pnpm --filter "./packages/*" build && pnpm --filter @css/api build && pnpm --filter @css/web build:e2e`, then `cd apps/web; pnpm exec playwright test e2e/qurbani.spec.ts --project mobile --project desktop --repeat-each 3 --workers 1`
- `CONTRACT_API_URL=http://127.0.0.1:4100 pnpm --filter @css/web test:contract` with the E2E API running
- `pnpm --filter @css/web bundle:report` after the web build

## Risks and rollback

- **Migration:** it adds columns, a table and a unique key, and replaces three checks of the empty Qurbani tables. `down.sql` drops the additions and restores the three old checks, and `infra/scripts/rollback-migration.sh` runs it. The existing Qurbani tables hold no rows in any database today, so no data moves.
- **Emails to real donors:**
  - Development and the E2E use Mailpit and the test adapter.
  - The demo's donors have made-up addresses under a reserved domain (`example.org`).
  - Production sends only once SMTP is set, and only on an official's press.
- **The real donor rows the owner pasted** are never written to the repository, the seed, the tests or a log.
- **Attachments:** the size of an email grows to about 1 MB with three thumbnails. If the organization's SMTP refuses that, the fallback is smaller thumbnails, never links.
- **The workflow template's version 8:** the dev database keeps version 7 for any existing Qurbani project. A new session takes version 8.

## Definition of done
- All units done and their tests pass
- Verification commands pass
- `ae-review` has run, with no open P0 or P1
- Code from abandoned attempts is removed

## Progress
- **Branch:** `feat/qurbani`; PR C on `feat/qurbani-screens` (from `feat/qurbani-messages` until PR B is merged)
- **Updated:** 2026-12-29 05:00
- **Next:** C12 on 68a0afff..HEAD (U13, U14) with the whole-branch scripted checks, then the plan done and the pull request of part 3 on the owner's word.
- **Uncommitted:** none
- **Reviewed through:** C11 at 27ef9f5e (U12)
- **Notes:** U9 review: an older photo of an animal slot is never sent once a newer one is on the phone (the server keeps the last stored); an uploaded photo a later pull no longer names counts as missing (a cancel drops the photos). C8: the photo email names the photo files the office checked (a replaced photo answers 409 qurbani.photos_changed); the office screen of U10 sends them from GET /animals/{id}/photos. A newly given volunteer can still open the earlier photos of the same animal through the file routes (accepted: the same animal). the owner's two samples were pasted in chat with real donors' data; they are never written anywhere. Pull requests: A is U1–U6, B is U7–U9, C is U10–U14. U1 settled three details: the prices are amount strings in taka ("14000.00"), not paisa, and a copy of a session never takes them (as budget amounts); a cash row whose approval is still empty in the sheet is refused (`approval_missing`) and comes in with a later import, since the plan has no approve step; a new Qurbani session starts with the `distribution` component instead of `vouchers` (written into D-236). C1 review: `matchColumns` now also returns `unmatched` (optional columns not found), which the import preview must show so written counts are never dropped silently; `parseCsv` returns `unclosedQuote`, which the import must refuse; the CSV reader of `apps/api/src/locations/csv.ts` stays apart (the shared package cannot import the API, and its contract differs). C2 review: `down.sql` refuses while any import, placed, cancelled or flagged donor is kept (a re-apply would place a donor twice); a `pg` multi-statement query runs as one transaction, so a refusal there leaves nothing half done. U3: a session outside the reach answers 404 (`permission.not_found`), the repository's rule for a record outside the reach, where the plan's tests said 403; the Finance Team, without the permission, gets 403. The made-up sheets are built in `test/integration/support/donor-sheets.ts`, not `test/fixtures/`. The import also needs the session's `donors_animals` component (409 `donor.not_donor_project`) and a draft or active session (409 `project.read_only`). The sheet words matched in `@css/shared/qurbani/sheet.ts` carry `i18n-allow-bengali`. C3 (security review) taught: a zip check must prove the directory is the only one (no shifted directory, disk number 0, the entries end at the end record), since the workbook library reads every header it finds; exceljs expands a `dataValidations` or `mergeCells` range cell by cell, so the import loads with `ignoreNodes` and `maxRows`; a confirm keeps the prices its preview was read with and refuses other prices (409 `donor.import_prices_changed`); a 5000-row confirm needs a longer transaction timeout than Prisma's default. U4: the donor list needs `donor.view`, as the access table says, so a role without it is refused (403) and the masked case belongs to the animal list of U5; the test that a goat emptied by a cancel is filled first moves to U5, since it needs placement. A cancel also clears `placed_at`, a cancelled donor's counts cannot change (409 `qurbani.donor_cancelled`), and a transaction id the session has answers 409 `qurbani.transaction_taken`. The error codes of the plan live in a new `qurbani` namespace of `errors.json`. C4 review: the transaction id's unique index now covers only donors not cancelled (changed in this branch's own migration, which has not left the branch), so a cancelled donor is entered again under the same id; BR-402 says so. The hand entry takes an Idempotency-Key (a replay answers 200). Names are stored NFC (`normalizeText`) in the sheet reader and the hand entry, and the list search also finds a mobile typed in another form. U5: the animal list and one animal take `animal.allocate` (the office that allocates), and the donors' ids and names in them are of the donor class, so a reader without it gets the counts only; every placement press writes its audit entry, also one that placed nobody; fullness is counted from the shares because an allocated animal keeps the status `allocated`; a field marked as donor data needs a zod schema of its own, since the mark is held on the schema object (a shared `uuid` once hid every id of the response). C5 review: the press locks the rows of the donors it places after the session lock, so a cancel or a count change in the same moment is waited for (a test holds a donor row on its own connection and proves it); an import writes its donors a millisecond apart so placement keeps the sheet's order. The `full` filter still reads the ids of the full animals and passes them back; fine at a session's size, a subquery if a session grows past a few thousand animals. U6 as built, where it differs from the plan's words: the allocation is the whole request or nothing, not a result per row (an animal of another session, a taken animal or a fifth goat refuses it all, so no half-given request is left to explain), and an animal the volunteer already holds is left as it is, so the request needs no Idempotency-Key; an official outside the session gets 404 like every other read outside the reach, not 403; the volunteer's own list is its own route `/me/projects/{projectId}/animals` (`animal.photo.upload`, scope self) beside the office's read of a volunteer's animals (`animal.allocate`), since a route takes one permission; a volunteer who works on no session at all is refused 403 by the access check before the service; a deallocated animal keeps its pre-notification rows, set back to `queued` with no send time, so U7 updates the same row when it sends again; such an animal stays closed to later donors (placement treats any pre-notification row as told, also while it waits again); an animal the volunteer already holds asked at another spot is refused 409 `qurbani.spot_differs`, the spot changes only through a cancel; the cancel also needs the holding volunteer inside the official's area; an RPM gives only volunteers inside their own area (`volunteerWhere`). U7 as built: PR B is built on its own branch `feat/qurbani-messages`, started from `feat/qurbani` while PR A (#133) waits for CI; the press takes only `pre_notification` for now and refuses `animal_photos` with 422 `validation.option_unknown` until U9; an animal already told is refused 409 `qurbani.already_notified` (sending again goes through a change of volunteer or the resend of a failed row); a donor with neither address gets one `no_address` row on the email channel; the donor's delivery case is tested in `donor-messages.test.ts` with its own NotificationDelivery and not in `notification-delivery.test.ts`; the donor templates are not in the notification catalogue (it holds no SMS), the delivery sends them by the key stored on the row. C7 fixes: the donor view gives each message's id, which the resend takes; a cancel marks the pre-notifications still on their way `suppressed` and detaches them from the donor's rows (a `no_address` row stays as it is), so nothing naming the earlier volunteer leaves and nothing of it can be sent again; the resend locks the animal before the message row and takes only a failed message of an animal still held and told; a run of failures counts up on one notice per session. C10 review: the ticked animals of the animal tab are kept as objects for the send dialog, so they follow the list as it is read again and are all read again (one `GET /animals/{id}` each) after a photo change or a refused press; the photo email otherwise sends the photos of the moment of the tick. For U9: the cancel locks only the donor row and checks the animals' state, so the pre-notification press must lock the same donor rows (or check that none was cancelled) before it queues the messages.
