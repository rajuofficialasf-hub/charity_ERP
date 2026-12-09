# Phase 3 release notes — Winter and iftar distribution, money, dashboard and the pilot

## সংক্ষেপে (বাংলা)

Phase 3-এ শীতবস্ত্র, ইফতার আর মাংস বিতরণের পুরো কাজ তৈরি হয়েছে:
- **বিতরণ:** অফিস থেকে স্বেচ্ছাসেবকের কাছে মাল পাঠানো, স্বেচ্ছাসেবকের রিসিভ, "আজকের বিতরণ" (অফলাইনেও), ছবির নিয়ম, অবশিষ্টের হিসাব আর মৃত্যু বা ঠিকানা বদলের খবর।
- **টাকা:** স্বেচ্ছাসেবকের খরচের দাবি, যাচাই, বিকাশে পরিশোধ, বাজেটের খাতা, প্রকল্পের "হিসাব" ট্যাব আর ফাইন্যান্স টিমের "হিসাব ও পরিশোধ" পাতা।
- **ড্যাশবোর্ড ও সতর্কবার্তা:** প্রকল্পের সারসংক্ষেপে অগ্রগতি, এলাকা আর স্বেচ্ছাসেবকের হিসাব; রোজ রাতে সাত ধরনের সতর্কবার্তা।
- **লোড টেস্ট:** বিতরণের দিনের চাপ মাপা হয়েছে; সব API প্রসেস একই রেট-লিমিট ভাগ করে।
- **পাইলটের প্রস্তুতি:** অ্যাপ থেকে "সমস্যা জানান", পাইলটের ডামি OTP-র সুইচ (শেষ সময়সহ), বাংলায় প্রশিক্ষণের কাগজ, চালুর আগের চেকলিস্ট আর সব রিজিওনে ছড়ানোর পরিকল্পনা।

গেটের পর্যালোচনায় পাঁচজন পর্যালোচক কোনো গুরুতর ভুল পাননি। চারটি বড় ভুল এই গেটেই পরীক্ষাসহ ঠিক হয়েছে (অংশ ৩)। বাকিগুলো অংশ ৬-এ লেখা আছে, আর দুটি বিষয়ে আপনার সিদ্ধান্ত লাগবে (অংশ ৫)।

পাইলট শুরু হবে সার্ভার তৈরির পর (T3.0): আগে staging-এ UAT, তারপর এক রিজিওনে production-এ পাইলট। তার আগে চেকলিস্টের চারটি অনুপস্থিত কাজ শেষ হতে হবে, যার একটি ভাইরাস স্ক্যানারের সংযোগ। এই ফেজের `gate-phase-3` ট্যাগ পাইলট শেষে আপনার সইয়ের পর দেওয়া হবে।

## 1. Scope

Phase 3 of the roadmap (constitution §8, `docs/PLAN.md` T3.1 to T3.6), built from 2026-12-03 to 2026-12-09:

| Task | Pull request | Decisions |
|---|---|---|
| T3.1 the distribution workflow | #92 | D-206 to D-211 |
| T3.2 the money of a project | #93, #94 | D-212 to D-215 |
| T3.3 the project dashboard and the first monitoring alerts | #95 | D-216, D-217 |
| T3.4 the load test and the low-cost phone check | #96, #97 | D-218 to D-220 |
| T3.5 the Phase 3 test consolidation | #98, #99 | D-221 |
| T3.6 the pilot gate without the server | branch `feat/pilot-gate` | D-222 |

The testers of the gate are the pilot region's RPM, Project Executives and 20 to 30 volunteers, with the PM, the Monitoring Team, the Finance Team and the Department Head, first on the staging server and then on production in one region (`docs/ops/ROLLOUT_PLAN.md`). The staging server, the pilot and the tag wait for T3.0 (R6 of the gate's plan).

## 2. What is in this release

| Area | Delivered | Main records |
|---|---|---|
| Distribution | The office's dispatch of packages to a volunteer with the courier office; the volunteer's receipt (a shortfall counted lost on the way); today's distribution on the phone, offline, with the outcomes absent, later, shortage, damaged or lost, partial and a reported death or relocation; the photo rule per project (one per beneficiary or a group photo) and the in-app camera; the stock account per volunteer, the remaining figure and its verification; the close's balance with the PM's reason | BD-21 to BD-23, D-206 to D-211 |
| Money | Expense claims by category with vouchers, sent back or rejected with a reason, never decided by their claimant; payments by bKash or cash with a unique transaction id, once per claim; the append-only budget ledger with its buckets; the account tab হিসাব; the Finance Team's four lists and their exports | BD-29 to BD-31, D-212 to D-215 |
| Dashboard and alerts | The summary of a session: stage strip, progress, the state funnel, the distribution figures, the area and volunteer tables, the budget bars; seven alerts found each night (reviews waiting, approvals waiting, inactive volunteers, photos missing, a stock difference, repeated identity attempts, budget use) beside the alerts the day's work raises at once (damaged goods, a shortage, unbalanced stock at the close, a distribution without its photo), closed by the system when their cause ends or by hand with a comment; the alerts page | BD-42, BD-43, D-216, D-217 |
| Load and performance | k6 scenarios of a distribution day on 2,000 accounts; the low-cost phone measurement; the first-route budget lowered to 350 KB; the rate limits and the sign-in lock in one PostgreSQL store shared by every API process | NFR-02, D-218 to D-220 |
| Problem reports | "সমস্যা জানান" from the app with one photo; "আমার রিপোর্ট" with the status and the reply; "সমস্যার রিপোর্ট" for the Monitoring Team, the Admins, the Department Head and, for their volunteers, the area RPM; new, in progress and resolved under If-Match, audited | NFR-59, D-222, BR-368 to BR-370 |
| The pilot's OTP | The dummy code allowed in production only with `OTP_PILOT_UNTIL`; it serves only a registration's mobile check; email codes are real and a password reset goes to email; a boxed warning at every start and a notice on the home of the Admin, the Department Head and the Monitoring Team | O-49, D-222, BR-365 to BR-367 |
| Field readiness | The Bengali training pack (`docs/training/`), the go-live checklist (`docs/ops/PILOT_GO_LIVE_CHECKLIST.md`) and the rollout plan (`docs/ops/ROLLOUT_PLAN.md`) | D-222 |

## 3. Fixed at the gate

Five reviewers (distribution, money, dashboard and alerts, load and performance, problem reports) and a documentation check read the phase. None found a critical issue. These were fixed with tests:

1. **Distribution rows on the wrong project:** a row of absence, a later day or a reported death was accepted for an application in implementation on any project, a house construction among them. Now a row is accepted only on a project that sends packages to its volunteers.
2. **The office's record for a volunteer:** the dialog offered damaged goods, which need a photo the dialog cannot take, and its save did nothing. Damaged goods are now recorded from the volunteer's phone only.
3. **The sign-in limit per login id:** a login id padded past the key's length with dashes or spaces counted in a fresh window each time. The id is now normalized whole before its key is cut.
4. **Problem reports from a pending account:** a volunteer whose registration still waits saw "সমস্যা জানান" but was refused. Such a volunteer now sends and reads their own reports. The form asks for no one else's NID, mobile number or address.
5. **Documents:** the rules register, the module catalogue, the schema and ERD, the permission tables and catalogue, the screens, the notification channels during the pilot, the test strategy and the repository map were brought in step with the code.

## 4. Test results at the gate

Run on branch `feat/pilot-gate` on the owner's machine, 2026-12-09:

| Check | Command | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` | passed |
| Lint (ESLint, Prettier, i18n) | `pnpm lint` | passed |
| Unit, component and API tests | `pnpm test` | 444 files, 5,511 tests: 5,504 passed, 1 skipped, 6 failed under load at the 5-second test timeout (four web files run beside other test runs); the four files run again alone: 112 of 112 passed |
| Gate fixes | the related integration, API and component tests | distribution 45, guards and rate limits 25, problem reports 21 with the API and OpenAPI tests 80, the office's distribution tab 7: all passed |
| Contract coverage | `pnpm --filter @css/api contract:coverage` | 296 of 296 operations answered their success status in a test |
| Authorization matrix | `pnpm --filter @css/api authz:matrix` | 4 of 4 passed; the committed report is current |
| Rules register | `pnpm rules:status --phase 3` | tested 124, deferred 20, manual 0, untested 0 |
| Documents | `pnpm docs:check` | all document checks passed |
| E2E with axe | `pnpm e2e` | 301 passed, 70 skipped by project, 4 failed and 6 did not run after them in the whole run of 14.2 minutes; the four (offline photo, field unlock, an official's profile, a program cover) passed when run again on one worker; the distribution, problem-report, Phase 3 journey and accessibility specs passed in the whole run |

The 20 deferred rules belong to features of later phases that the phase map lists under Phase 3's modules: house construction, its issue log and site verification, self-reliance and its zakat assessment, safe water and tree planting, the common activity engine and its bulk screens, and Qurbani (Phase 4); dawah exams, the document register, its audit report, the work summary and the photo-flag alert (Phase 5); document deadlines (Phase 6). Each names its reason in `docs/BUSINESS_RULES.md`.

## 5. Decisions taken at the gate, and those still open

The owner answered items 1, 2 and 4 in chat on 2026-12-09 (D-223): the ledger of an area-only reader is filtered to their areas in a later task; D-222's photo wording reads JPEG or PNG; the office's damaged goods stay as they are. Items 3 and 5 wait for T3.0 and the pilot.

1. **The ledger on a project reached by area only:** an RPM or a Project Executive reads every row of the session's ledger (`GET /projects/{projectId}/ledger`), while D-215 (1) gives them only their areas' claims and payments. The rows carry amounts, the bucket, ids and the official who wrote each, no volunteer or beneficiary name. Proposed: filter the rows of claims and applications to the reader's areas, as the money page does.
2. **The photo of a problem report:** D-222 says JPEG, PNG or WebP; the app takes JPEG or PNG and turns any other photo into a JPEG before sending it. Proposed: correct D-222's wording.
3. **Before production (T3.0):** a way to make the first Main Admin on the production database; the virus scanner's driver (ClamAV, D-109); the database role of the cleanup jobs. The go-live checklist lists them as missing pieces.
4. **Damaged goods recorded by the office:** the office's dialog no longer offers damaged or lost goods, because it takes no photo; the API still accepts such a row from an official, as BR-341 gives the same rules to both. Proposed: keep it so, or let the dialog upload the photo; refusing it in the API would narrow BR-341.
5. **The OTP path of the pilot:** a real SMS gateway, or the dummy code with the owner's written approval and its end time as a new decision.

## 6. Known issues carried forward

Major:
- The link of a waiting-applications alert opens the session's list by division or upazila, which the list does not filter by, and only submitted applications while the alert counts those under review too.
- The Finance Team's lists build one filter per project for an area official, unbounded by the number of projects.
- The close of a session posts the cost and checks the photos application by application inside its lock; not yet measured on a large session.
- The cleanup jobs' database role (go-live checklist 1.4).

Minor:
- Money: a claim's total can pass the column's limit and answer 500 instead of 422; a voucher has no idempotency key yet (no voucher screen exists); the ledger list has no index for its order; the finance claims list carries the bank details on every row; the pagination block is repeated in four services; D-213 (2) and BR-353 are worded differently.
- Distribution: the stock list is not paginated; the race behind the last package has no concurrent test; two constants and helpers are repeated; an unexpected queue error shows its raw text.
- Dashboard and alerts: a reader whole on a session sees a revoked location's row; the nightly scan refreshes each open alert with its own statement; the revoked clauses of `alertWhere` have no direct test.
- Rate limits: a window's give-back may erase a hit of the next window; the unknown-id lock's restart is untested against PostgreSQL; the counter tables have no fillfactor; LOAD_TEST.md words a few figures loosely.
- Problem reports: the tip states the hourly limit as a number of its own, apart from the limit's constant; two identical photo uploads at once answer 409 to the second; the reset screen does not say the code comes by email during the pilot; failed sends count in the hourly limit.

## 7. Not in Phase 3

The staging and production servers (T3.0), the staging UAT and the pilot itself; house construction, safe water, self-reliance, tree planting and Qurbani (Phase 4); beneficiary support and advance payments' screens and vouchers' screens (Phase 4); the program, central and dawah dashboards and the full monitoring control centre (Phases 5 and 6).
