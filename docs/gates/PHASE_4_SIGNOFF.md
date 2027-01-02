# Phase 4 sign-off — The project-specific workflows (draft, waiting for the real-team UAT)

| Item | Value |
|---|---|
| Phase | 4 — Project-specific workflows (constitution §8) |
| Gate task | T4.7, 2027-01-02 (`docs/gates/PHASE_4_RELEASE_NOTES.md`; D-244, D-245) |
| Scope | T4.1 to T4.6, the UAT fixes, the security headers |
| Baseline | `develop` at the merge of `chore/phase-4-gate`; the tag `gate-phase-4` is set on the commit the owner signs off, after the real-team UAT |
| UAT by Claude | Run in December 2026 on its own database, one part per project type and a rehearsal of each type from empty; every finding fixed (PR #136 to #140, D-237 to D-239) |
| Real-team UAT | Waiting for the staging server: `docs/testing/uat/PHASE_4_UAT_BN.md` with one team per project type, its feedback processed with `/css-uat` |
| Owner sign-off | **Not yet signed.** Signed after the real-team UAT and its fixes |
| Next task | The remaining work of a closing session (D-245 (2)) in its own pull request; then Phase 5, beginning with the task the owner names |

## 1. Consistency check at the gate

| Check | Result |
|---|---|
| Documents against code | The documentation check's mismatches fixed in the gate (`docs(gate)` commit); `pnpm docs:check` passes |
| Module reviews | Five reviewers; one critical and four major defects fixed with tests, three of the owner's answers built (release notes section 3); the rest in the release notes sections 5 and 6 |
| Tests | Release notes section 4 |
| Rules register | `pnpm rules:status --phase 4`: tested 129, deferred 6, manual 0, untested 0 |

## 2. Real-team UAT and its fixes

To be filled after the staging UAT: the date, the team of each project type, the parts run and their results, the feedback rows by class (bug, rule, request, training) and the pull requests that fixed them.

## 3. Carried into Phase 5

To be filled at the sign-off.

## বাংলা সারাংশ (ম্যানেজমেন্টের জন্য)

Phase 4-এর কাজ তৈরি আর পরীক্ষা হয়েছে: ঘর নির্মাণ আর সমস্যার লগ, স্বাবলম্বী (যাকাত, পরীক্ষা, সহায়তা, প্রমাণ), নিরাপদ পানি, বৃক্ষরোপণ আর কুরবানী, সবই এক ইঞ্জিন আর এক খাতায়। Claude নিজে প্রতিটি ধরনের UAT চালিয়েছে, তার সব ফল ঠিক হয়েছে। গেটের পর্যালোচনায় পাওয়া গুরুতর আর বড় ভুলগুলো ঠিক করা হয়েছে।

সই এখনো বাকি। সার্ভার তৈরির পর staging-এ প্রতিটি প্রকল্পের আসল টিম UAT করবে, তার ফল ঠিক হলে মালিক সই করবেন, তখন `gate-phase-4` ট্যাগ দেওয়া হবে।

সই: ____________________ · তারিখ: ____________________
