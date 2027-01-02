# Phase 4 release notes — The project-specific workflows

## সংক্ষেপে (বাংলা)

Phase 4-এ প্রকল্পভিত্তিক পাঁচ ধরনের কাজ তৈরি হয়েছে, সবই একই ওয়ার্কফ্লো ইঞ্জিন আর একই বাজেটের খাতায়:
- **ঘর নির্মাণ:** ঘরের পেইড স্বেচ্ছাসেবক আর লোকাল দায়ী, প্রতিদিনের ধাপ ছবিসহ (অফলাইনেও), ঘর সম্পূর্ণ আর তার খরচ, মালিক মারা গেলে বা চলে গেলে কে পাবেন, আর প্রকল্পের "সমস্যা" লগ প্রকিউরমেন্ট টিমসহ।
- **স্বাবলম্বী:** যাকাতের হিসাব আর আলেমের সিদ্ধান্ত (নিসাব সংরক্ষিত থাকে), মাঠ পরিদর্শন, পরিবারের দায়ী, প্রাথমিক আর চূড়ান্ত পরীক্ষা, পরীক্ষায় পাসের পর সহায়তার টাকা, কেনাকাটার প্রমাণ (প্ল্যাকার্ড আর ভাউচার) যাচাই, আর ফলো-আপ।
- **নিরাপদ পানি:** কলের অগ্রিম, কলের ধাপ, ভাউচার, ফেরত টাকা আর হিসাব মিলিয়ে বন্ধ।
- **বৃক্ষরোপণ:** পাবলিক লিংকে আবেদন, স্বেচ্ছাসেবকের পরিদর্শন আর সুপারিশ, কতটি চারা দেওয়া হলো তার হিসাব আর দেওয়া চারার খরচ।
- **কুরবানী:** ডোনারের শিট আমদানি আর হাতে লেখা, ভাগ বসানো, স্বেচ্ছাসেবকের প্রোফাইলে পশু বরাদ্দ, ডোনারদের আগাম বার্তা, পশুর তিনটি ছবি আর ছবির ইমেইল।
- **একসাথে:** এক ইঞ্জিন আর এক খাতা সব প্রকল্পের জন্য, উৎস অনুযায়ী টাকার হিসাব, নতুন ধরনের প্রকল্পে শুধু একটি টেমপ্লেট ফাইল লাগে, আর ওয়েব অ্যাপের নিরাপত্তা হেডার।

Claude নিজে Phase 4-এর UAT চালিয়েছে (D-239), তার সব ফল ঠিক হয়েছে। গেটের পর্যালোচনায় একটি গুরুতর আর কয়েকটি বড় ভুল পাওয়া গেছে, সবই এই গেটে পরীক্ষাসহ ঠিক হয়েছে (অংশ ৩); আপনার চারটি সিদ্ধান্তের তিনটি এই গেটেই বসেছে, চতুর্থটি (প্রকল্প বন্ধের সময় বাকি কাজ) আলাদা PR-এ হবে। ছোট বিষয়গুলো অংশ ৬-এ আছে।

আসল টিমের UAT, আপনার সই আর `gate-phase-4` ট্যাগ পুরো কাজ শেষে, সার্ভার তৈরির পর হবে, Phase 3-এর মতোই (D-244)।

## 1. Scope

Phase 4 of the roadmap (constitution §8, `docs/PLAN.md` T4.1 to T4.7), built from 2026-12-11 to 2027-01-02, beside the UI overhaul of D-232 and D-233:

| Task | Pull requests | Decisions |
|---|---|---|
| T4.2 self-reliance | #105, #106, #108, #110, #111, #113 | D-227 to D-229 |
| T4.1 house construction and the issue log | #115, #116, #117, #118 | D-230, D-231 |
| The UI overhaul (between the tasks) | #119, #121 to #126 | D-232, D-233 |
| T4.3 safe water and tree planting | #128 to #132 | D-234, D-235 |
| T4.4 Qurbani | #133, #134, #135 | D-236 |
| The Phase 4 UAT by Claude and its fixes | #136 to #140 | D-237 to D-239 |
| T4.5 one activity engine and one ledger, the money by fund source | #141 | D-240 |
| T4.6 the Phase 4 test consolidation | #142 | D-241 |
| The content security policy and the permissions policy | #143 | D-242 |
| T4.7 the gate | branch `chore/phase-4-gate` | D-244, D-245 |

The testers of the gate are one team per project type (house construction with a Procurement Team member and a paid volunteer; self-reliance with an Official দায়ী; safe water with the Project Executive; tree planting with a verifying volunteer; Qurbani with the donor-data officer), on the staging server. Until the servers exist, Claude ran the Bengali UAT script `docs/testing/uat/PHASE_4_UAT_BN.md` (one part per project type) on its own database, with a rehearsal of each type from empty (`docs/testing/uat/UAT_RUN_PHASE4_2026-12_BN.md`, `docs/testing/uat/UAT_RESULTS_PHASE4_2026-12_BN.md`). The real-team UAT, the sign-off and the tag move to the end of the build (D-244).

## 2. What is in this release

| Area | Delivered | Main records |
|---|---|---|
| House construction | The paid volunteer and the Local দায়ী of a house, given to up to fifty houses at once; the daily progress of the current stage with its photos, kept offline on the phone and taken back by its writer the same day; the office's step back with a reason; the completion with the fixed cost on the budget and the lock of the photos; the final approver's decision on a house whose owner died or moved away | BD-24, D-230 |
| Issue log | Issues told with photos by the people of a project (offline on the phone), given to a person, solved with an entry everyone on the project reads, opened again; the Procurement Team's place on a project | BD-25, D-230, D-231 |
| Self-reliance | The zakat assessment with the nisab kept at the decision; the field visit before approval; the family's দায়ী (a woman's family only a female one); the initial and final exams side by side; the support paid only after the pass; the purchase evidence, each item verified or sent back on its own; follow-ups, also after the close | BD-26 to BD-28, D-227 to D-229 |
| Safe water | The advances of a tube well, its stages from the first advance, the vouchers of the holder and of the volunteer who brought it, the settlement at the completion or at "not installed", returned money recorded against what is still out, the close guards with the PM's reason | D-234, D-235, D-238 |
| Tree planting | The open application through the public link, the entry's verification, the volunteer given the application, the site visit with its recommendation and its photos (the direct decision where the visit decides), the saplings given out by number, the cost of the saplings given | D-234 |
| Qurbani | The website's donor sheet and the cash form's export previewed row by row, hand entry, placement of the shares by one press, allocation on the volunteer's profile (the whole request or nothing), the advance notice by email and the SMS adapter, the three photos of an animal taken in the app offline, the photo email with the photos attached, and the close guards | BD-32 to BD-34, D-236, D-238 |
| One engine, one ledger | Every activity type of B৫ and every bucket of B৬ written by one service and read one way; a seventh kind of project needs only a workflow template file (proven by a test template); the money by fund source across projects on the finance page with its export | BD-09, BD-29, BD-30, D-240 |
| Tests and security | The Phase 4 journeys in Playwright, the rules register with every Phase 4 rule tested or deferred, the web app's content security policy and permissions policy in `vite preview` and Caddy | D-241, D-242 |

## 3. Fixed at the gate

Five module reviewers (house construction, self-reliance, safe water, tree planting, Qurbani) and a documentation check read the phase. These were fixed with tests:

1. **Tree planting, critical:** a session closed with saplings partly given booked the cost of every sapling approved. The cost is now the cost per sapling times the saplings given, never more than those approved.
2. **Qurbani:** a placement press could fill a cow while its donors' advance notice was being sent, so a donor placed there was never told. The notice now waits for a press under way.
3. **Self-reliance:** the exam results were read by anyone who could read the application, the volunteer who brought it included. They are care data now: the officials who see it and the দায়ী who may record a result for the family.
4. **Safe water:** any paid volunteer of a session read every tube well's vouchers. A volunteer now reads them only on the well they hold or brought.
5. **Tree planting:** saplings lost after a part was given could not be recorded on the phone or by the office, though the server accepts them. Both screens now offer the loss after a part.
6. **The owner's answers (D-245):** an edit that moves a zakat total clears the decision and its nisab; a verified entry is given its volunteer with the permission, the area check and the notice of the office's giving, and the dialog offers the choice only to those allowed; the advance notice waits for a volunteer still at work on the session and not blocked.
7. **Documents:** the permission catalogue, the guards of the templates, the notification rows, the file kinds, the ERD's new columns, the built screens, the module catalogue and the journey table were brought in step with the code.

## 4. Test results at the gate

Run on branch `chore/phase-4-gate` on the owner's machine, 2027-01-02:

| Check | Command | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` | clean |
| Lint (ESLint, Prettier, i18n) | `pnpm lint` | 0 errors in the repository (ESLint's 31 errors are in the plugin's untracked `.ae/` folder, as at T4.6); Prettier clean; i18n 0 errors |
| Unit, component and API tests | `pnpm test` | 6,580 passed, 1 skipped, 1 failed: the access panel test whose expiry date had passed, fixed by PR #144; after `develop` was merged in, it and the auth, migration and gate tests passed (112) |
| Gate fixes | the related integration, API and component tests | tree planting 7, Qurbani messages, placement, allocation and photos 37, exams and the দায়ী 25, safe water and evidence 41, zakat 10, verification 11 with applications 31, the API and OpenAPI tests 80, the distribution screens 41, the application screens 8: all passed |
| Contract coverage | `pnpm --filter @css/api contract:coverage` | 356 of 356 operations answered their success status in a test (API 718 passed, 1 skipped; database 2,455 passed) |
| Authorization matrix | `pnpm --filter @css/api authz:matrix` | the matrix test passed inside `pnpm test`, so the committed report is current |
| Rules register | `pnpm rules:status --phase 4` | tested 129, deferred 6, manual 0, untested 0 |
| Documents | `pnpm docs:check` | all document checks passed |
| E2E with axe | `pnpm e2e` | 332 passed, 83 skipped, 31 failed in the first run, while the machine's C drive had 2 GB free and timeouts hit the database and the pages; all 31 passed when run again after space was freed (24, then 39 by name, then the serial identity file 6 of 6). The ops-check test failed in the same state for the same reason (free disk below its limit) and passed after |

The six deferred rules are the dawah classes, attendance and call log of self-reliance, which are Phase 5 work (T5.1); each names its reason in `docs/BUSINESS_RULES.md`.

## 5. Decisions taken at the gate, and those still open

The owner answered four questions in chat on 2027-01-02 (D-245), and chose that the gate ends like the Phase 3 gate (D-244). Three answers are built in this gate (section 3, item 6). The fourth is built next, in its own pull request:

1. **Remaining work while a session closes:** in `closing` every step of a tube well or a house is refused, while the close guards wait for the vouchers and the advances to settle, so only a reopen unblocks the close. BR-055 says remaining work is verified during the close. Decided: the verification of vouchers, the completion, the "not installed" close and the other open steps stay allowed in `closing`.

Still open, for the owner when they are due:

2. **Donor data for the Media and Finance Teams:** the module catalogue lists both among the users of the Qurbani module (M11), but neither holds `donor.view`. Proposed: keep donors to the officials of the session, as now, and correct the catalogue.
3. **The photo source of three kinds:** the placard, the visit and the animal photos have no default photo source in the data-quality flags; the camera-only rule of the screens applies. Proposed: camera only, as the screens take them.

## 6. Known issues carried forward

Minor:
- House construction: a person's load counts completed houses too; a mistaken "deceased" decision cannot be undone; the day of an update has no earliest date; the number of photos per stage is held by the screens only; a দায়ী who loses the dawah permission set keeps their houses; `house-now.ts` on the phone repeats the stage logic of the server; the register line of BR-094 is stale.
- Self-reliance: a placard can still be written on a closed session.
- Safe water: the return alert may keep old figures after a reopen; an advance does not record its payee, which a transfer will need; a payment date in the future is accepted; a wrong advance cannot be cancelled yet (D-235 covers returned money only).
- Tree planting: a visit photo found infected or deleted still counts; the direct decision takes its locks in the reverse order of the others; publishing a new form version on an active session does not keep the kind and the saplings questions fixed; a death or relocation cannot be reported after a part was given.
- Qurbani: an animal without donors can be notified; the import counts cancelled donors as already in; a cancelled allocation leaves its messages queued; the close guards do not look at approved donors not yet placed, as BR-416 says (to confirm with the owner).
- Documents: `erd.mermaid` lacks construction_successions, donor_imports and evidence_reviews; DATABASE_SCHEMA lacks a few columns of earlier phases; the template guards `animals.allocated` and `donor.notified` have no engine guard of their own (the services check them); a stale comment in `apps/api/src/files/records.ts`.

## 7. Not in Phase 4

The staging and production servers, the real-team UAT of Phases 3 and 4 and the pilot (D-226, D-244); the real SMS gateway (O-33), needed before the Qurbani advance notice reaches phones; the dawah module with its classes, attendance, call log and dashboard, the monitoring control centre, work summaries, ratings and categories, the document register, media consent and stories (Phase 5); the program, central and dawah dashboards and the central reports (Phase 6).
