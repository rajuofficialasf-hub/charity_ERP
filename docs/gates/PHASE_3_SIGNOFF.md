# Phase 3 sign-off — Winter and iftar distribution (draft, waiting for the pilot)

| Item | Value |
|---|---|
| Phase | 3 — Winter/Iftar pilot (constitution §8) |
| Gate task | T3.6, 2026-12-09 (`docs/gates/PHASE_3_RELEASE_NOTES.md`; plan `docs/plans/2026-12-09-1000-feat-pilot-gate-plan.md`; D-222) |
| Scope | T3.1 to T3.6 |
| Baseline | `develop` at the merge of `feat/pilot-gate`; the tag `gate-phase-3` is set on the commit the owner signs off, after the pilot |
| Staging UAT | Waiting for T3.0: `docs/testing/uat/PHASE_3_UAT_BN.md` on the staging server, its feedback processed with `/css-uat` |
| Pilot | Waiting for T3.0 and the go-live checklist (`docs/ops/PILOT_GO_LIVE_CHECKLIST.md`): one region on production, then the stages of `docs/ops/ROLLOUT_PLAN.md` |
| Owner sign-off | **Not yet signed.** Signed when the pilot region's session is closed and stage 1's exit conditions of the rollout plan are met |
| Next task | T3.0 merged (PR #101) and the UAT fixes merged (PR #102, PR #104); the servers, the staging UAT, the pilot and this sign-off move to the end of the build (D-226), and Phase 4 starts with the self-reliance workflow |

## 1. Consistency check at the gate

| Check | Result |
|---|---|
| Documents against code | 25 mismatches found by the documentation check and fixed in the gate (`docs(gate)` commit); `pnpm docs:check` passes |
| Module reviews | Five reviewers, no critical finding; four defects fixed with tests (release notes section 3); the rest listed in the release notes section 6 |
| Tests | Release notes section 4 |
| Rules register | `pnpm rules:status --phase 3`: release notes section 4 |

## 2. Staging UAT and its fixes

To be filled after the staging UAT: the date, the testers, the steps run and their results, the feedback rows by class (bug, rule, request, training) and the pull requests that fixed them.

## 3. The pilot

To be filled during the pilot: the region, the dates, the OTP path and its D-number, the weekly reviews of the rollout plan with their counts, the critical items and their fixes, and the session's close.

## 4. Carried into Phase 4

To be filled at the sign-off.

## বাংলা সারাংশ (ম্যানেজমেন্টের জন্য)

Phase 3-এর কাজ তৈরি আর পরীক্ষা হয়েছে: বিতরণ, স্বেচ্ছাসেবকের খরচ ও পরিশোধ, প্রকল্পের ড্যাশবোর্ড আর সতর্কবার্তা, লোড টেস্ট আর পাইলটের প্রস্তুতি। গেটের পর্যালোচনায় কোনো গুরুতর ভুল পাওয়া যায়নি; চারটি বড় ভুল ঠিক করা হয়েছে।

সই এখনো বাকি। আগে সার্ভার তৈরি হবে (T3.0), তারপর staging-এ UAT, তারপর এক রিজিওনে পাইলট। পাইলটের প্রকল্প বন্ধ হলে আর রোলআউট পরিকল্পনার প্রথম ধাপের শর্ত পূরণ হলে মালিক সই করবেন, তখন `gate-phase-3` ট্যাগ দেওয়া হবে।

সই: ____________________ · তারিখ: ____________________
