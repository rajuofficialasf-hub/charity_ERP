# Rollout plan: from the pilot region to every region

## সংক্ষেপে (বাংলা)

শীতবস্ত্র ও ইফতার বিতরণে অ্যাপটি তিন ধাপে সব রিজিওনে যাবে:

1. **ধাপ ১, পাইলট রিজিওন:** একটি রিজিওনের RPM, এক্সিকিউটিভ আর 20–30 জন স্বেচ্ছাসেবক, staging UAT পাস করার পর production-এ।
2. **ধাপ ২, পরের রিজিওনগুলো:** আসল SMS গেটওয়ে চালু হওয়ার পর, দুই বা তিনটি রিজিওন একসঙ্গে।
3. **ধাপ ৩, সব রিজিওন।**

প্রতিটি ধাপে যাওয়ার শর্ত লেখা আছে। কোনো গুরুতর সমস্যা খোলা থাকলে পরের ধাপে যাওয়া হবে না।

ফিডব্যাক আসবে দুই পথে: অ্যাপের "সমস্যা জানান" আর পরীক্ষকদের ফিডব্যাক টেবিল। প্রতি সপ্তাহে মনিটরিং টিম এগুলো একসঙ্গে করেন, আর `/css-uat` দিয়ে প্রতিটি বিষয় ভাগ হয়: ত্রুটি, বাদ পড়া নিয়ম, নতুন অনুরোধ, বা প্রশিক্ষণের বিষয়।

## Stages

### Stage 1: the pilot region

- **Who:** the pilot region's RPM, its Project Executives and 20 to 30 volunteers, with the PM, the Monitoring Team, the Finance Team and the Department Head as they are.
- **Entry conditions:**
  - every item of `docs/ops/PILOT_GO_LIVE_CHECKLIST.md` ticked and signed;
  - the staging UAT passed (`docs/testing/uat/PHASE_3_UAT_BN.md`), its feedback processed with `/css-uat`, no critical item open;
  - the OTP path chosen: a real SMS gateway, or the dummy code with the owner's written approval and its end time (O-49, D-222);
  - the training pack (`docs/training/`) handed out, one training session held, a champion volunteer named in each area.
- **Length:** one whole distribution cycle of one session: from the first application to the project's close. The owner may end it earlier or extend it.
- **Exit conditions** (all of them, to start stage 2):
  - the session closed in the app with its stock balanced or its difference explained, and its claims settled;
  - no report in "সমস্যার রিপোর্ট" marked critical and still open, and no bug of class (a) or (b) from `/css-uat` still open;
  - the weekly reviews held and recorded (below);
  - the owner's yes in chat, recorded in `docs/DECISION_LOG.md`.

### Stage 2: the next regions

- **Who:** two or three more regions at once, chosen by the owner. The pilot region keeps working.
- **Entry conditions:**
  - stage 1's exit conditions met;
  - **a real SMS gateway live** (O-33, O-49): the dummy code is off, `OTP_DUMMY_ENABLED` false and `OTP_PILOT_UNTIL` unset, and a registration's mobile code arrives by SMS;
  - the load test passed on staging at the volume of the regions together (NFR-02, `docs/testing/LOAD_TEST.md`);
  - the new regions' officials have accounts, their RPMs hold the region, and their volunteers are registered and trained;
  - each new region has a champion volunteer per area, trained by the pilot's champions where possible.
- **Exit conditions:** as for stage 1, for every region of the stage, and the owner's yes.

### Stage 3: every region

- **Who:** all remaining regions, in the order below.
- **Entry conditions:**
  - stage 2's exit conditions met;
  - the load test passed at the full volume (2,000 volunteers at once);
  - the helpline staffed for the whole distribution day across the regions.
- **Order of regions:** the owner decides the order at stage 2's exit, region by region or in groups. The plan proposes:
  - first, the regions whose RPMs and volunteers already use smartphones for the department's work;
  - then, the regions with the weakest network last, after the offline work has been seen in the earlier ones.

## The feedback loop

| Source | Who collects | When | Where it goes |
|---|---|---|---|
| "সমস্যা জানান" in the app | The Monitoring Team (all reports), the region's RPM (their volunteers' reports) | Read daily; each report taken up ("কাজ শুরু করুন") within one working day | Answered in the app ("সমাধান হয়েছে" with a comment the reporter reads) |
| The testers' feedback table of the UAT script | The champion volunteers and the RPM | Filled during the week | Handed to the Monitoring Team each week |
| Monitoring alerts | The Monitoring Team, the PM | Daily on "সতর্কবার্তা" | Closed with a comment, or their cause fixed |
| Calls to the helpline | The helpline | Logged per call | A report written in "সমস্যা জানান" by the helpline when the caller cannot |

**Weekly review.** Once a week during each stage:

1. The Monitoring Team gathers the week's reports, the feedback tables and the helpline log into one list, word for word in Bengali.
2. The owner gives the list to Claude with `/css-uat <stage>`. Each item is classed as:
   - (a) a bug;
   - (b) a rule of the blueprint that is missing or wrong;
   - (c) a new request that needs the owner's decision;
   - (d) a training or wording matter.
3. Classes (a) and (b) are fixed with regression tests and released. Class (c) goes to `docs/DECISION_LOG.md` as proposed and waits for the owner. Class (d) changes the training pack or the app's text.
4. Each report in the app is answered with what was done, so the reporter sees the outcome.
5. The review's date, the counts per class and what is still open are recorded with the stage.

**Critical** means: data lost or shown to someone who should not see it, money recorded wrongly, a volunteer unable to complete the day's distribution, or the app unusable for a role. A critical item stops the widening until it is fixed and released.

## Rollback

- A stage that goes badly pauses: no new region joins, and the regions already in keep working unless the problem is critical.
- A critical problem in the field: the volunteers keep working offline where they can (applications and the day's distribution stay on the phone until they sync), the office records what cannot wait on paper with the application number, and the fix is released as a hotfix (`docs/ops/RUNBOOK.md` section 6).
- The dummy code of the pilot ends by itself at `OTP_PILOT_UNTIL`; to stop it earlier, unset `OTP_DUMMY_ENABLED` and restart the API.

## Records

- Each stage's start and end, its regions, the owner's yes and its D-number: `docs/DECISION_LOG.md` and `docs/STATUS.md`.
- Each weekly review: `docs/testing/uat/` beside the UAT results, one file per stage.
- The go-live record of each stage: the filled copy of `docs/ops/PILOT_GO_LIVE_CHECKLIST.md` (stage 1) or its items that apply (stages 2 and 3).
