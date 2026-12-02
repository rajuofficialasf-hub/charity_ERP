# Phase 2 sign-off — Beneficiary, Application, Form Platform and Offline

| Item | Value |
|---|---|
| Phase | 2 — Beneficiary + Application + Form Platform (constitution §8), with Phase 1 signed off together (D-165) |
| Gate task | T2.10, 2026-11-07 (`docs/gates/PHASE_2_RELEASE_NOTES.md`) |
| Scope | T2.1 to T2.10, the owner's UAT changes after the gate, and the fixes of the Phase 1 and 2 UAT |
| Baseline | `develop` at the merge of this sign-off; the tags `gate-phase-1` and `gate-phase-2` are set on that commit |
| UAT | Run by Claude on 2026-11-23 on every role's demo account (`docs/testing/uat/UAT_RUN_2026-11_BN.md`, results in `docs/testing/uat/UAT_RESULTS_2026-11_BN.md`), fixed in PRs #82 to #86, re-checked on 2026-12-02 (`docs/testing/uat/UAT_RECHECK_2026-12_BN.md`), the open findings fixed in PRs #88 to #90 |
| Owner sign-off | **Signed off 2026-12-02** by the owner in chat ("ঠিক আছে sign off করো।"; D-205) |
| Next task | T3.1, the distribution workflow (winter clothing, iftar, meat), on the owner's task prompt |

## 1. UAT and its fixes

| Step | Result |
|---|---|
| UAT run, 2026-11-23 | Phase 1: 120 steps passed. Phase 2: about 80 steps, 74 passed, 2 partial, 3 not runnable in the setup of the day (the profile PDF in the Docker dev setup, the family view of B-20, a photo download that needs the owner's permission). 18 bugs (B-02 to B-20; B-01 withdrawn, B-09 not a bug by the owner's decision) and 54 improvements (U-01 to U-54) |
| Fixes | PRs #82 to #86 (plan `docs/plans/2026-11-23-1730-fix-uat-findings-plan.md`), with the owner's decisions recorded in the results file |
| Re-check, 2026-12-02 | 65 fixed, 6 partial (B-03, B-04, U-04, U-17, U-26, U-51), 0 not fixed, 1 not checked (U-52) |
| Open findings | Fixed in PR #88 (U-04, U-17, U-26, U-51 and several words), PR #89 (U-52: the sync banner no longer repeats a refusal the open form shows) and PR #90 (B-04: the demo seed leaves a notification text the sync moved to a newer version as it is; the demo seed was run again on `css_erp_dev` with the owner's consent). B-03 needs no code: staging runs as production, where the guard of the set-password link's address applies |

## 2. Verification

Every pull request into `develop` is merged only after a green CI run: lint, typecheck, the unit, component and API tests, the build, the first-route bundle budget, the contract coverage, the dependency audit and the secret scan, and the Playwright E2E suite in four shards. The last two before this sign-off:

| PR | CI run | Result |
|---|---|---|
| #89 | 46873713719 | every job passed (one engine test that failed once passed on its rerun, and five local runs in a row) |
| #90 | 46876625506 | every job passed |

## 3. Carried into Phase 3

The known issues of the gate (`docs/gates/PHASE_2_RELEASE_NOTES.md` section 6) and those in `docs/STATUS.md`. The installation of the phone app and the offline scenarios are tested on the staging server once it exists (D-159; `docs/testing/uat/OFFLINE_DEVICE_CHECKLIST_BN.md`). Visual regression baselines follow the owner's review of the screens.

## বাংলা সারাংশ (ম্যানেজমেন্টের জন্য)

Phase 1 আর Phase 2-এ মালিক 2026-12-02-এ সই করেছেন। দুটো ফেজ একসঙ্গে পরীক্ষা হয়েছে (D-165)।

- **UAT:** প্রতিটি ভূমিকার ডেমো অ্যাকাউন্ট দিয়ে প্রায় 200টি ধাপ চালানো হয়েছে। পাওয়া গেছে 18টি ভুল আর 54টি উন্নতির প্রস্তাব।
- **সংশোধন:** সবগুলো ঠিক করে আবার যাচাই করা হয়েছে। শেষ যে কয়েকটা আংশিক ছিল, সেগুলোও ঠিক হয়ে `develop`-এ গেছে।
- **পরীক্ষা:** প্রতিটি পরিবর্তন CI-এর সব টেস্ট পাস করার পরেই যুক্ত হয়েছে।
- **পরের ধাপ:** Phase 3, বিতরণের কাজ (শীতবস্ত্র, ইফতার, মাংস)। ফোনে অ্যাপ ইনস্টল আর অফলাইনের পরীক্ষা হবে staging সার্ভার তৈরি হলে।

| ভূমিকা | নাম | স্বাক্ষর | তারিখ |
|---|---|---|---|
| প্রকল্পের মালিক (চ্যারিটি এন্ড সোশ্যাল সার্ভিস ডিপার্টমেন্ট) | চ্যাটে অনুমোদন | "ঠিক আছে sign off করো।" | 2026-12-02 |
