# WORKFLOW AND ACTIVITY ENGINE

Status: complete, task T0.11 (2026-10-10). Design only; no code. Sources: blueprint A7 (status cycle, per-status permissions, field unlock, score/quota/waitlist), A8.1–A8.6 (project flows, edge states, stock reconciliation), B5 (configurable workflow, activity engine, bulk screens), B7 (needs verification); decisions BD-11, BD-16, BD-17, BD-18, BD-21, BD-22, BD-23, BD-24, BD-27, BD-48, O-12, O-13, O-21, O-27; permission names from `docs/security/permissions.yaml` (T0.10); request lifecycle in `docs/architecture/SYSTEM_ARCHITECTURE.md` §6. Template files: `docs/architecture/workflow-templates/` (schema `schema.json`, shared `_common.yaml`, six project-type files). Design choices made here are proposed in T0.11 and approved with the document; ADR-008 records the decision to express templates as YAML with named guards.

## 1. Purpose

Application statuses, the steps after approval and the conditions that gate them are configuration, not code (BD-11, BR-090). New project types are added by writing a template file; the engine, the guard implementations, the side-effect handlers and the activity handlers are code that never changes for a new type unless a genuinely new condition is needed (section 13, 14).

## 2. Concepts

| Term | Meaning |
|---|---|
| Workflow template | A versioned definition for one project type: states, stages, transitions, activities, defaults. One YAML file; `_common.yaml` holds the part shared by every template. |
| State | The application's position in the common cycle (section 3). Stored on `applications.status`. |
| Stage | A sub-state of `implementation`, specific to the template (e.g. `distributed`). Stored on `applications.stage`. Names and order are per-project data overriding the template default (BR-068). |
| Transition | An allowed move from a state (or stage) to another, with the permission that may trigger it, guards that must hold, and effects that run. |
| Permission | A name from `permissions.yaml`; templates never name roles (BR-193). The person's scope is resolved by the request lifecycle before the engine runs. |
| Guard | A named condition implemented once in code; a transition lists the guards it needs. Guards read data and return pass/fail with an i18n reason key. |
| Effect | A named side effect implemented once in code (ledger entry, notification, audit, lock, activity creation). Transactional effects run in the same database transaction as the state change; deferred effects are enqueued as jobs in that transaction. |
| Activity | A unit of field work recorded in `activities` (type, stage, who, when, photos, status, outcome). Activities drive stage transitions through the bulk-update screens. |
| Outcome | A final result recorded on the application when it leaves `implementation` (distributed, not_distributed, deceased_relocated, …), so that edge cases are not confused with "completed" (BD-23). |
| Snapshot | A project copies the template at activation (BD-10); later template versions never change a running project. |

## 3. Common application cycle

States are the same in every template (BD-11) with two additions decided in the constitution: `needs_verification` (BD-48, public link) and `waitlisted` (BD-17). `deleted` is the soft-delete state for drafts and pending applications (no hard delete, §13). Permissions per state follow A7; the names are from `permissions.yaml`.

| State | Meaning (A7) | Who may act | Allowed actions |
|---|---|---|---|
| draft | Created, not sent; may live offline | main volunteer / RPM / Executive (`application.edit_draft`, `application.submit`, `application.delete_pending`); team member `application.edit_draft` on own records | edit, delete, submit |
| needs_verification | Entered from the public form or from an offline record whose identity number already exists (BD-48, O-13). A public entry (T2.3) has no beneficiary, owner volunteer or creating user; its region, district and union come from its address answer, and its `flags` tell the verifying official what the applicant was never told: `public_entry`, `existing_identity` (a live profile holds the number), `identity_blocked` (that profile is blocked), `identity_repeated` (the same NID or mobile came through the link within a day, O-08), `blocked_name_match` (an entry whose new person, with an identity number nobody holds or without one, has the name, father's or husband's name and village of a blocked profile of the union, kept as the entry's candidate; D-172, BR-304; read by the office only, never answered to a volunteer) | RPM / Executive (`application.verify_needs_verification`) | link to the existing profile and move to `submitted`, or reject with reason |
| submitted | Sent to the office, review not started; the application number is given at this move (D-131) | main volunteer (`application.edit_pending`, `application.delete_pending`); official (`application.review`) | volunteer edits or deletes; official sends it for approval in one press, or edits it or answers its review checklist, which starts the review (D-184) |
| under_review | An official is verifying. Entered by the system, never by a press of its own (D-184): the official's first answer edit that changes an answer, the first review checklist answer, or the send for approval of a submitted application, which records this move and the next one, each with its audit entry | official (`application.review`) | edit the whole form, answer the review checklist, request a site verification, send to approval (refused while the project requires its checklist and an item has no answer, the internal guard `review_checklist.complete`) |
| reviewed | Review done, awaiting the approver | approver (`application.approve`, `application.reject`, `application.waitlist`) | approve, reject (reason), waitlist (comment) |
| waitlisted | Not approved for lack of quota or goods; kept in score order | approver (`application.waitlist` to pull, `application.reject`) | pull in one click to approved, or reject |
| approved | Final; data locked | officials (`application.unlock_field`); volunteer (`application.update_unlocked_field`) | field unlock loop only; enters `implementation` automatically |
| rejected | Not accepted; the office's reason stays with the officials and a message goes to the volunteer and the team member who created it (D-131) | approver (`application.approve`), never the person who created or submitted it | return to `reviewed` with a reason (D-131); view |
| implementation | The template's stages run (sub-state `stage`) | per stage (section 9) | activities, stage moves, field unlock |
| completed | Support delivered, photos and vouchers verified | officials / Official দায়ী (`followup.record`) | view; follow-up evaluations |
| closed | The project closed; everything read-only | `followup.record` only | view; follow-up evaluations |
| deleted | Soft-deleted draft or pending application | — | view in audit only |

Per-status editing rules of the team-member table (BR-041) and of BD-16/O-13 (limit counts drafts, deadline enforced at submission and at late sync) are guards, not states.

## 4. State diagram

```
                                 ┌──────────────────────────┐
  public form / offline collision│    needs_verification    │──reject (reason)──► rejected
                                 └────────────┬─────────────┘
                                    verify+link│
   ┌──────────┐  submit   ┌──────────┐  review ┌──────────────┐  send  ┌──────────┐
   │  draft   ├──────────►│submitted ├────────►│ under_review ├───────►│ reviewed │
   └────┬─────┘           └────┬─────┘         └──────────────┘        └─┬───┬──┬─┘
        │delete                │delete                            approve│   │  │waitlist
        ▼                      ▼                                         │   │  ▼
     deleted                deleted                     reject (reason)  │   │ waitlisted ──pull──► approved
                                                                         │   ▼      │
                                                                         │ rejected ◄┘ reject (reason)
                                                                         ▼
                                                                    ┌──────────┐  auto   ┌────────────────┐
                                                                    │ approved ├────────►│ implementation │ stages per template
                                                                    └──────────┘         └───────┬────────┘
                                                           field unlock loop:                     │ completion guards
                                                           open → updated → relocked            ▼
                                                           on approved / implementation / completed  ┌───────────┐  project close  ┌────────┐
                                                                                                      │ completed ├───────────────►│ closed │
                                                                                                      └───────────┘                └────────┘
                                                                                                      follow-up evaluations allowed in completed and closed
```

Project close moves every application that is not `rejected`, `deleted` or already `closed` to `closed` (O-49): draft, needs_verification, submitted, under_review, reviewed, waitlisted, approved, implementation and completed. The prior state is kept in `workflow_transitions`; applications still in `implementation` receive the outcome `not_distributed` (or the template's equivalent) with no cost (BD-23, BR-113, BR-140). The Closing step lists unfinished applications as a warning. Project reopen restores every application closed by that close to its prior state and clears the close-time outcome.

## 5. Definition format

Templates are YAML files validated by `workflow-templates/schema.json` (JSON Schema 2020-12) at seed time and in CI. Structure:

```yaml
template: distribution            # key, unique
version: 1                        # bumped on any change; projects snapshot a version
title_en: Distribution
title_bn: বিতরণ
extends: _common                  # shared states and transitions; qurbani extends distribution
projects: [winter_clothing, iftar, meat_distribution]
source: [A8.1, B5]
components: [application_form, volunteer_assignment, dispatch_receive, distribution, volunteer_expenses, rating_criteria]
money: { used: spent }            # the bucket a project has used of its budget; spent when absent
states: [...]                     # declared states (common ones come from _common)
stages:                           # sub-states of implementation; PM may rename/reorder when stages_editable
  editable: false
  list:
    - { key: package_sent, label_en: Package sent, label_bn: প্যাকেজ পাঠানো }
transitions:                      # state → state
  - from: implementation
    to: completed
    auto: true                    # or permission: <permissions.yaml name>
    trigger: photos.synced        # for auto transitions
    guards: [photos.required_per_rule, photos.not_pending_sync]
    effects: [outcome.set:distributed, audit:application.completed]
stage_transitions:                # stage → stage inside implementation
  - { from: null, to: package_sent, permission: stock.dispatch, activity: distribution, guards: [...], effects: [...] }
activities:                       # which activity types the template uses and how
  - type: distribution
    bulk_screen: todays_distribution
    attachments: photos_per_rule
    outcomes: [distributed, absent, later, not_distributed, shortage, damaged, partial, deceased_relocated]
project_close_guards: [stock.balanced]
defaults: { photo_rule: per_project, photo_source: camera_only, vouchers: not_used }
```

A stage transition with `project_stages: true` stands for every stage the PM writes in the project's `stages` component, one after another in that order; its `to` is a name only. `checkStage` takes such a stage through it (`projectStages` of `@css/shared/projects`). A stage the work has reached is renamed but not removed or moved, and the final photo stays the last (`stagesRefusal`).

`components` lists the components a new project of the template starts with (the PM switches any of them afterwards); `money.used` names the ledger bucket that holds what a project of the template has used of its budget, `spent` or `actual_expense`, and `spent` when the template says nothing. `accountOf` reads it through `usedBucketOf` and the view `project_budget_summary` reads the same field, both from the definition row the project was made from, so a new template chooses its money rule without a change of code. Both fields come from the child when it names them and otherwise from the template it extends.

Transition fields: `from`, `to`, `permission` or `auto` + `trigger`, `guards[]`, `effects[]` (name or `name:parameter`), `requires_reason`, `requires_comment_if` (`against_score_order`), `actor_recorded_as` (`submitted_by | reviewed_by | approved_by | completed_by`). Guard and effect names must exist in the catalogues of sections 6 and 7; the schema enforces the string shape, the seed step enforces existence against the code registry.

## 6. Guard catalogue (code)

Each guard is one function in `apps/api/src/workflow/guards.ts` (`GUARDS`, by name; the engine in `engine.ts`, the registry of the loaded definitions in `registry.ts`, the effects in `effects.ts`). Templates reference guards by name only; the seed refuses a template naming a guard nobody built. A guard answers yes, no, or "only with a comment": the two comment guards never refuse a decision, they ask for one. The engine collects every comment the guards ask for and, when the move carries no `comment`, refuses it with 422 `workflow.comment_required` whose details name each reason (`against_score`, `quota_full`, `same_person`, `family_match`; a guard may ask for more than one); the comment is stored as the decision comment and in the audit entry. A transition's `requires` (reason, message) is checked by the engine itself and refused with `workflow.reason_required` or `workflow.message_required`; a template's `overrides.approval` becomes the internal guard `approver.has_permission` on the moves of that permission. Built in T2.5: `project.active`, `project.not_closed`, `deadline.open`, `limit.not_exceeded`, `identity.present`, `mandatory_fields.present`, `beneficiary.not_blocked`, `volunteer.not_blocked`, `consent.accepted`, `actor.not_creator`, `approver.has_permission`; built in T2.6: `score.comment_if_against_order` and `quota.comment_if_full`; `zakat.eligible_if_zakat_fund` refuses an approval on a zakat-funded project until the zakat decision exists (T4). The others wait for their modules, and the seed refuses a transition that reaches one.

| Guard | Holds when | Reads | Rules |
|---|---|---|---|
| project.active | project status is `active` | projects | BR-054, BR-056 |
| project.not_closed | project status is not `closed` (allows `closing`) | projects | BR-056, O-12 |
| project.setup_complete | form published, enabled components valid, areas and RPMs set, budget and fund sources set, rules texts present (project lifecycle draft → active) | projects, project_components, project_areas, forms | BR-053, BR-062 |
| template.project_close_guards | meta-guard of the project lifecycle: runs every guard listed in the project's snapshot under `project_close_guards` (e.g. `stock.balanced`, `animal_photos.complete`) | project snapshot | BR-110, O-12 |
| deadline.open | now (or the record's client creation time for a late-synced draft, flagged) is within apply_from..apply_to or an extension | projects, applications.client_created_at | BR-058, O-13 |
| limit.not_exceeded | the owning volunteer's count of other applications not rejected/deleted (drafts included) is below the project limit; on the submission, the verification and the return of a rejected application to review | applications | BR-059, O-13 |
| identity.present | NID or birth registration present and format-valid; in a project that asks the document "if they have one" (the `identity_document` setting of its application form component, read from the project at the check, never from the request or the record) an empty answer passes, and a number that is given must still be format-valid | application answers, project_components.settings | BR-001, BR-002, BR-297, BR-298 |
| mandatory_fields.present | the BD-13 mandatory fields and the form version's required fields are filled | form_version, answers | BR-078 |
| beneficiary.not_blocked | the beneficiary is not on the blocklist; on the submission and the verification only, so an application already on its way before a block continues through review and approval (D-158) | blocklist | BR-010, BR-015 |
| volunteer.not_blocked | the acting volunteer is not blocked | blocklist | BR-047 |
| actor.not_creator | the acting user neither created nor submitted the application (on approve, reject and the return from rejection; D-131, BR-269) | applications, audit_log | BR-269 |
| consent.accepted | the volunteer accepted the project rules | project_volunteers.consent_at | BR-039 |
| score.comment_if_against_order | asks for a comment when the decision goes against the score order inside the quota area (the union with union quotas, else the district with district quotas, else the project): approving while a higher-scored application waits in reviewed or waitlisted; pulling from the waitlist any but the next (highest score, then earliest waitlisted; pulls of a project run one after another, and the pull is an approval, held to `application.approve` and every approval guard); waitlisting or rejecting while a lower-scored one is approved. An application without a score goes against nothing but the waitlist's own order | applications.total_score, waitlisted_at, project_quotas | BR-099, BR-270 |
| quota.comment_if_full | asks for a comment when an approval lands in a district or union quota whose approvals have reached the target; never refuses | project_quotas, applications.approved_at | BR-098 |
| family.comment_if_match | asks for a comment when an approval is given to a person who appears again in the project, where the project holds that repeat (the settings `repeat_person` and `repeat_family` of its application form component, read through `identityRules`; a project that never chose holds both): `same_person` for an open probable pair of the person's profile with another live profile that has an application in the project (a pair marked as two people asks nothing), `family_match` for a family match in the project (another applicant with the same mobile, or the same union, village and father's or husband's name; D-157) or a person probably listed in the family of another applicant of the project; one guard answers both reasons, so the templates and the snapshots of active projects keep their guard lists (D-172); never refuses | beneficiaries, applications, project_components | BR-011, BR-306 |
| zakat.eligible_if_zakat_fund | if the project's fund source includes zakat, the Official দায়ী's zakat decision is "eligible" | fund_sources, answers | BR-133, BR-212 |
| receipt.confirmed | the volunteer whose application it is has confirmed a dispatch on the project (built T3.1; a row that hands a package over or counts it damaged checks it through `WorkflowEngine.checkStage`) | stock_dispatches.received_at | BR-107, BR-127 |
| photos.required_per_rule | the photos the project's photo rule demands are on the server: the beneficiary's own photo on one of the application's handover rows (door to door), the group photo on the day's group activity of one of them (gathered), or both; a project without a stored rule asks the own photo (built T3.1, `apps/api/src/services/distribution-photos.ts`) | project_components.settings (`distribution`), distributions, file_links, files | BR-066, BR-108, BR-340 |
| photos.not_pending_sync | none of the own photos the application's handover rows announced (`distributions.photo_count`) still waits on the phone (built T3.1); on a house or a tube well, none of the photos its counting updates announced (`activities.photos_expected`, built T4.1 and T4.3) | distributions.photo_count, activities.photos_expected, files | BR-196 |
| stock.balanced | sent = distributed + remaining + damaged for the whole project, counting only the remaining figures the office verified; a difference passes only with the PM's `stockDifferenceReason` on the close, audited as `stock.difference_accepted` and raising `stock_unbalanced`, else the close answers 409 stock.unbalanced naming the difference (built T3.1, `balanceAtClose` in `apps/api/src/services/stock-account.ts`) | stock_movements, stock_remainders (view stock_balances) | BR-110 |
| stages.all_completed | every configured stage of the project is completed for this application; read from the updates of the house or the tube well that count (built T4.1 for the construction template and T4.3 for the advance-voucher template; another template is refused as not built) | activities, project_components.settings | BR-117 |
| issues.all_resolved | no issue of the application is open (built T4.1); an issue of another house, or of the project without a house, does not count | issues | BR-383 |
| evidence.photo_present | the final evidence photo (house, placard, tube well, garden) is attached. Self-reliance (T4.2): the evidence service moves payment → purchase once the placard's photo and a voucher are in. Construction (T4.1): every stage is done and each has a photo on the server with one of its updates that count | files | BR-117, BR-122, BR-123 |
| exam.passed | the beneficiary passed the final exam. Built for self-reliance (T4.2): the beneficiary's latest final result in the project (the one held last, of a day the one entered last) is a pass; checked at the stage `payment`, which the support payment opens | exam_results | BR-121, BR-374 |
| payment.recorded | a payment of the required type is recorded for this application. Built for self-reliance (T4.2): the beneficiary's support (`beneficiary_support`) is paid on the application. Safe water (T4.3): an advance is recorded on the application, which the first stage of the work waits for | payments | BR-121, BR-123, BR-386, BR-387 |
| vouchers.verified | all submitted vouchers are verified. Self-reliance (T4.2, D-229): the placard and each voucher are verified or sent back on their own; those sent back do not count; `POST /applications/{id}/evidence/complete` moves purchase → verified once the rest is verified, and completes the application | vouchers | BR-122, BR-123 |
| site_verification.recorded | a site verification with recommendation exists. Tree planting (version 6 of `open-application-visit.yaml`, D-234): a visit recorded after the last request for another visit, whose recommendation is not another visit and one of whose photos is on the server; the template's `overrides.pre_approval.approval_guards_add` adds it to the official's approval (the engine adds every guard of `approval_guards_add` to a move to Approved under `application.approve`), and the volunteer's direct decision names it (built) | site_verifications | BR-106, BR-124, BR-398 |
| advance.covers_expense | the advances recorded on the application are at least its verified vouchers (T4.3: the completion and the close as not installed are refused while they are not, with the amount still to send as `payment.advance_short`) | payments, vouchers | BR-390, BR-391 |
| vouchers.decided | no voucher of the application waits for a decision: each is verified or sent back; an application without a voucher has none waiting (T4.3) | vouchers | BR-391 |
| advances.settled | project close guard: no application still approved or in work holds an advance; such work is completed, or closed as not installed, first (built T4.3, `advancesSettled` in `apps/api/src/services/advance-returns.ts`) | payments, applications | BR-393 |
| returns.received | project close guard: no returned money is still out, counted per application (the Returned bucket less the records of what came back that nobody cancelled); a difference passes only with the PM's `returnOutstandingReason` on the close, audited as `payment.returns_outstanding_accepted` and raising `return_outstanding`, else the close answers 409 payment.returns_outstanding naming the amount; it asks nothing while `advances.settled` refuses the close (built T4.3, `returnsAtClose` in `apps/api/src/services/advance-returns.ts`) | payments, budget_ledger, alerts | BR-393 |
| field_unlock.open | an open unlock exists for the field being updated (T2.6 built the unlock as its own service instead of an engine guard: `apps/api/src/applications/unlocks.ts`, see the field unlock note at the end of this document) | field_changes | BR-095 |
| workers.assigned | a Local দায়ী and at least one paid volunteer are assigned to the application's area. Built for self-reliance (T4.2): the application has an active Local দায়ী (a `work_assignments` row of kind `local_daee` on the application, given by `PUT /applications/{applicationId}/daee`); On house construction (T4.1): the house has both its active Local দায়ী and its active paid volunteer; another template is refused as `workflow.guard_not_built` | work_assignments, assignments | BR-117, BR-376 |
| animals.allocated | every animal of the volunteer has a volunteer and the donor shares are complete | animals, animal_shares | BR-144, BR-145 |
| donor.notified | pre-notification sent for all donors of the animal | donor_messages | BR-147 |
| animal_photos.complete | the three photo kinds exist for the animal | animal_photos | BR-148 |
| donor_photos.accounted | every approved, placed donor not cancelled has the photo email of each of their animals sent, or an official's comment on why it could not reach them (D-238) | donors, donor_messages | BR-416 |

## 7. Effect catalogue (code)

Transactional effects run inside the transition's database transaction; deferred effects are enqueued (pg-boss, ADR-004) inside the same transaction and executed by the worker.

| Effect | Kind | What it does | Rules |
|---|---|---|---|
| audit:`action` | transactional | Writes the audit entry with old/new state, actor, reason | BR-179 |
| score.compute | transactional | Computes/recomputes the priority score from the points of the form version (built T2.6); a decided application keeps its frozen score | BR-097, O-21 |
| score.snapshot | transactional | Recomputes, then freezes the score and its items at the decision (built T2.6) | O-21 |
| quota.increment / quota.decrement | transactional | Records nothing: a quota's received and approved counts are read live from the applications (T2.6), so the effect stays a pending note in the audit entry | BR-098 |
| waitlist.enqueue / waitlist.dequeue | transactional | Stamps or clears `applications.waitlisted_at`; the waitlist order is the highest score, then the earliest stamp (built T2.6) | BR-100 |
| ledger.post:`bucket` | transactional | Posts the ledger row for the bucket (approved, spent, beneficiary_support, advance, actual_expense, voucher_submitted, voucher_verified, returned, expense_claimed, expense_paid). `ledger.post:approved` is met by the engine's reconciliation of Approved, which runs after every move (`transition`, `move`, `fire`), after a project's close and reopen and after a change of its cost, so a move that takes an approval away (a shortage back to the waitlist, a confirmed death, the close of an undelivered application) reverses it without an effect of its own; an undelivered approval holds the current cost, a delivered one what was spent on it (`syncApproved` in `apps/api/src/services/budget-ledger.ts`, D-212). The other buckets are written by the money services, not by a template's effect: Allocated follows the planned budget (cost per beneficiary × target, 0 for a cancelled project) with one row of the difference whenever the project's row changes (`syncAllocated`); Volunteer Expense Claimed follows each claim's state, its total while sent, its verified total once verified or paid, nothing once sent back or rejected (`syncClaimed`); a payment writes its own row (`apps/api/src/services/payments.ts`). Each of these reconciliations writes only a difference, so a repeat writes nothing; the ledger is append-only and a correction is a row of its own | BR-128…132, BR-347 |
| lock:`fields` / lock:`vouchers` / lock:`photos` | transactional | Makes the named set read-only; `lock:photos` on a move locks the photos of a house's updates (built T4.1) | BR-095, BR-122, BR-383 |
| unlock:field | transactional | Opens one field with a field_changes row | BR-095 |
| activity.create:`type` / activity.close:`type` | transactional | Creates or closes the linked activity; for a distribution the row's service writes the activity, its stock movement and the stage with the row, so the engine records nothing (T3.1); activity.close is not built yet | BR-125 |
| stock.recompute | transactional | Nothing to run: the stock account is the view `stock_balances` over the movements, which the distribution row writes (T3.1) | BR-110 |
| outcome.set:`value` | transactional | Writes the value to `applications.outcome` with the move (built T3.1) | BD-23 |
| applications.restore_prior_state | transactional | On project reopen, returns every application closed by the project close to the state recorded before the close and clears the close-time outcome | O-49 |
| profile.status:`value` | transactional | Changes the beneficiary profile status (deceased, relocated); the status report service writes it with the confirmation and its own audit `beneficiary.status_changed` (T3.1); on a house whose owner died or moved away the final approver's decision writes it the same way (T4.1, `applications/construction-succession.ts`) | BR-021, O-18 |
| needs_verification.link | transactional | Links the record to the existing beneficiary profile | BR-104 |
| notify:`template` | deferred | In-app/email/SMS message via the notifications outbox | BR-214…217 |
| alert.raise:`kind` | transactional | Writes a monitoring alert about the area of the session the application lies in, one open alert per kind and area, and the in-app notice of the same key to the Monitoring Team, the program's PM and the RPMs of the session's areas around it (`AlertsService`, built T3.1, per area since T3.3, D-216; the kind is one a move may raise, `MOVE_ALERT_KINDS`: `damaged_goods`, `stock_shortage`; any other kind fails the move, since its notice needs figures only the daily scan or a close can give) | BR-173, BR-343 |
| donor.email:`kind` | deferred | Emails donors (pre-notification, animal photos) with sent status | BR-147, BR-148 |

## 8. Activity model and bulk-update pattern

Activity types (B5): Distribution, Construction, Purchase, Training, Visit, Payment, Voucher, Expense, Issue, Inspection, Follow-up. One record per unit of work in `activities`: application, type, stage, done_by, done_at, photos/files, comments, status (planned / done / failed), outcome (per type), client_uuid for offline records.

| Type | Bulk screen | Row columns | Required attachments | Outcomes |
|---|---|---|---|---|
| Distribution | today's distribution | beneficiary, received ✓, photo, status | photos per rule | distributed, absent, later, not_distributed, shortage, damaged, partial, deceased_relocated |
| Training (dawah class) | today's class | beneficiary (and family members), present, topic, in progress / learned | — | present, absent (reason) |
| Construction | today's construction | beneficiary, current stage, progress %, issue, photo | photo per stage | stage_done, blocked (issue) |
| Visit (site verification) | today's visit | beneficiary, visited, result, photo | photo | recommend_approve, recommend_reject, revisit |
| Follow-up | today's follow-up | beneficiary, comment | optional photo | — (D-229 replaces the questions of O-23) |
| Purchase, Voucher, Payment, Expense, Issue, Inspection | single-record screens | — | voucher files, placard photo, payment copy, issue photos | per type |

Bulk-update pattern (B5, BR-126): one list (the user's assigned records for today) → tick or fill per row → one save → for every row the engine (1) validates the activity, (2) creates the activity record, (3) attempts the stage or state transition bound to that activity, running its guards and effects, (4) writes the audit entry, (5) returns a per-row result (done / failed with reason / pending photos). Offline the same rows sit in the outbox and are processed identically at sync (SYSTEM_ARCHITECTURE §7); a row whose transition fails stays in its previous stage with the reason shown, never silently accepted.

### 8.1 Where each activity and each bucket lives (as built, checked in T4.5)

Every activity is a row of the one `activities` table, whose type list is `ACTIVITY_TYPES` in `apps/api/src/applications/activities.ts`; every amount is a row of the one `budget_ledger`, read only through `accountOf` of `@css/shared/projects` (`account.ts`). No project type has a calculation of its own.

| Activity (B5) | Written by | Read by | Used by |
|---|---|---|---|
| Distribution | `services/distribution-rows.ts`, the completion in `services/distribution-photos.ts` | the dashboard (`project-dashboard.ts`), the day list (`distribution-days.ts`), the profile | distribution, Qurbani's beneficiaries, tree planting |
| Construction | `applications/construction-progress.ts` through `construction-state.ts` | the houses list (`construction-list.ts`), the record | house construction, safe water (a tube well's stages) |
| Purchase | `applications/evidence.ts` | the record's evidence | self-reliance |
| Visit | `applications/visits.ts` | the record's visits | self-reliance, tree planting |
| Payment | `services/payments.ts` | the account, the Finance lists | safe water (advance), self-reliance (support), every project (a claim's payment) |
| Voucher | `services/vouchers.ts`, `applications/evidence.ts` (a purchase's and a tube well's) | the account, the Finance lists | safe water, self-reliance, house construction |
| Expense | not an activity: the volunteer's claim, `services/expense-claims.ts` (`expense_claims`) | the account's operational lines, the Finance lists | every project with the volunteer expenses component |
| Issue | not an activity: the issue log, `services/issues.ts` (`issues`) | the issue tab, the phone | every project with the issue log component (house construction and safe water by default) |
| Follow-up | not an activity: `services/follow-ups.ts` (`followup_evaluations`), continuous and after the close (BD-19) | the profile | self-reliance; generalized in T5.3 |
| Training | Phase 5 (T5.1, the dawah module); in the type list only | — | — |
| Inspection | in the type list only; no template uses it yet (site verification is the Visit) | — | — |

| Bucket (B6) | Written by | Read by |
|---|---|---|
| allocated, approved | `budget-ledger.ts` (`syncAllocated`, `syncApproved`) | `accountOf` everywhere |
| spent | `services/distribution-ledger.ts` (a distribution's cost, a house's fixed cost) | `accountOf`: the used figure of every template whose `money.used` names nothing else |
| beneficiary_support, advance | `services/payments.ts` | `accountOf`; never used by themselves |
| actual_expense, returned | `applications/advance-settlement.ts`, `services/payments.ts`, `applications/evidence.ts` | `accountOf`: the used figure of a template with `money.used: actual_expense` (safe water, self-reliance); `services/advance-returns.ts` |
| voucher_submitted, voucher_verified | `applications/evidence.ts`, `services/vouchers.ts` | `accountOf` |
| expense_claimed, expense_paid | `budget-ledger.ts` (`syncClaimed`), `services/payments.ts` | `accountOf`; always apart from the beneficiaries' money |

The readers of the account all go through `accountOf`: the account tab and the dashboard's budget card (`services/project-account.ts`, one response), the Finance Team's budgets list and its export (`finance-lists.ts` `budgetFigures`, `exports/finance-rows.ts`), the budget alert (`alert-scan.ts`), the close's audit (`project-lifecycle.ts`), the approval room (`project-quotas.ts`), and the reporting role's view `project_budget_summary`, which a test compares with `accountOf` on every workflow.

The bulk-update screens share the outbox, the photo queue, the sync engine and the phone's data sets (`apps/web/src/offline/`); each screen's rows ask what its work needs, so the rows are their own: today's distribution (`features/distribution/TodayPage.tsx`), today's construction (`features/construction/TodayConstructionPage.tsx`), the visits (`features/visits/VisitsPage.tsx`) and the evidence (`features/evidence/EvidencePage.tsx`). Today's class is Phase 5 (T5.1) and the bulk follow-up T5.3.

## 9. The six templates

| File | Template | Projects | Stages after approval (default) | Completion guards | Project-close guards |
|---|---|---|---|---|---|
| `distribution.yaml` | Distribution | winter clothing, iftar, meat distribution | distributed (the dispatch and its receipt are facts of the volunteer's dispatch, version 7, D-206); a shortage goes back to the waitlist | receipt.confirmed, photos.required_per_rule, photos.not_pending_sync | stock.balanced (or the PM's reason) |
| `construction.yaml` | Construction | semi-pucca and tin houses | worker_assigned → PM-defined stages (default materials arrived, earth filling, foundation, wall, roof), the final photo last | stages.all_completed, evidence.photo_present, photos.not_pending_sync, issues.all_resolved | — |
| `advance-voucher.yaml` | Advance + construction + voucher | safe water | fund_sent (the first advance) → PM-defined stages (default work started), the finished work with the tube well's photo last → voucher_submitted → verified; a reasoned close as not installed (version 6, D-234) | payment.recorded, stages.all_completed, evidence.photo_present, vouchers.verified, photos.not_pending_sync, issues.all_resolved, advance.covers_expense | advances.settled, returns.received |
| `implementation-evidence.yaml` | Implementation + evidence + follow-up | self-reliance | training → initial_exam → final_exam → payment → purchase → verified | exam.passed, payment.recorded, vouchers.verified, evidence.photo_present, photos.not_pending_sync | — |
| `qurbani.yaml` | Beneficiary + donor + animal | Qurbani | beneficiary side extends distribution; donor flow imported → animal_allocated → notified → photos_sent (no voucher step since D-236) | as distribution | stock.balanced (animals), animal_photos.complete, donor_photos.accounted |
| `open-application-visit.yaml` | Open application + visit | tree planting | distributed (the saplings given, by number; the dispatch and its receipt are facts of the volunteer's dispatch as in distribution); a site visit by the application's volunteer before approval, and the volunteer's direct decision where the RPM gave it (version 6, D-234) | receipt.confirmed, photos.required_per_rule, photos.not_pending_sync, site_verification.recorded | stock.balanced (saplings) |

Every project, whatever its template, also waits for its volunteers' expense claims at the close (T3.2, D-214): `ProjectLifecycleService.close` refuses with `project.expenses_unsettled` (409, each open claim named with its volunteer, amount and state) while a claim is sent and undecided, sent back, or verified and unpaid (`unsettledClaims` in `apps/api/src/services/expense-claims.ts`); a draft never holds the close. While the project is closing, an official other than the claimant may still decide a sent claim and record a payment, and a claim sent back can only be rejected with its reason.

Automatic moves started by a trigger (T3.1): `WorkflowEngine.fire(tx, principal, applicationId, trigger)` takes the template's `auto` transition for the trigger from the application's state and runs its guards; a guard that does not pass leaves the application where it is, since the trigger fires again. `photos.synced` fires when a `distribution_proof` photo of an activity is finalized (the row's own, or the day's group photo for every row of that day) and when a distributed row arrives, its photos possibly already in (`DistributionCompletion` in `apps/api/src/services/distribution-photos.ts`). The move to `completed` stamps `completed_by`, audits `application.completed` and runs `ledger.post:spent`, which writes the application's one row in the budget's spent bucket at the project's cost per beneficiary (`apps/api/src/services/distribution-ledger.ts`; nothing without a cost). A finalized photo of a damaged row also marks its `damaged_goods` alert `photosIn: true`.

A distribution row has checks of its own before any move (`apps/api/src/services/distribution-rows.ts`): the application waits in implementation with no open death or relocation report (409 `distribution.not_waiting`, `distribution.report_pending`); a row that hands goods over or reports damaged goods needs a package still in the volunteer's hands, received less given out less damaged in hand less a remaining figure the office verified, under a lock per project and volunteer (409 `distribution.no_package_in_hand`, D-208); an application takes one damaged or lost row, and the screens no longer offer it once written (409 `distribution.damaged_once`, D-209, BR-346). A death or relocation report is decided by an official other than its writer (403 `distribution.report_own`), and a report set back after its confirmation gives the profile its earlier status while the application stays closed (D-208). At sync these refusals answer with their own codes, except `distribution.row_taken`, which answers `sync.not_permitted`.

Stage keys are snake_case of the A8/B5 names; labels carry the Bengali and English texts. Where the blueprint says the PM writes the stages (house construction, safe water), `stages.editable: true` and the list is the default the PM edits per project.

## 10. Exceptions and overrides

- **A house whose owner died or moved away (D-230, version 7 of `construction.yaml`):** the final approver decides through `POST /applications/{applicationId}/construction/succession`. When a family member receives the house the state does not move and the work goes on; when it is not built the move `implementation` to `closed` sets the outcome `not_built` and locks the photos, with no ledger entry. The move needs the project's final approval, like the approval itself, and a project activated on version 6 keeps its snapshot without it.
- **PM final approval in house construction (BD-24):** the `construction.yaml` approval transition uses `application.approve` like every template; the permission's default grants already give the PM `application.approve` at PROGRAM under the condition `house_construction_only` (permissions.yaml), and the template names no role (BR-193). The RPM keeps approval too (A4 matrix row 15 shows both); the template adds the guard `approval.by_pm_required: true` → implemented as guard `approver.has_permission` with the PM condition, so that an RPM approval on a construction project is refused unless the panel grants it. Recorded in the template as `overrides.approval.require_condition: house_construction_only`.
- **Official দায়ী approval (O-27):** no template change; the RPM grants `application.approve` per project.
- **Implementer (O-26, retired by D-162):** `advance-voucher.yaml` transitions use the ordinary permissions; a Project Executive holds them, and the separate Implementer role is gone.
- **Per-project overrides (data):** stage names and order (when editable), photo rule and source, limit, deadline, scoring criteria and weights, quotas, issue types, expense categories, follow-up template, document checklist. Stored in `project_components.settings` and the `projects` row (limits, deadline, quotas); the engine reads the project's snapshot, never the template file, after activation.

## 11. Project lifecycle workflow

Defined in `_common.yaml` under `project_lifecycle`: `draft → active` (`project.activate`; guards: form published, components valid, areas and RPM set, budget set, rules texts present) → `closing` (`project.close`; stops new applications) → `closed` (`project.close`; guards: template `project_close_guards`, e.g. `stock.balanced`; effects: close every unfinished application with outcome and recorded prior state (O-49), lock everything, audit) → `active` (`project.reopen`; requires reason; effect `applications.restore_prior_state`). The close runs the common cycle's automatic move with the trigger `project.closed` on every application in one of its from-states (`apps/api/src/workflow/project-close.ts`, called by the project's close in the same transaction): each keeps its state and outcome on its row (`closed_from_status`, `closed_from_outcome`), one still in implementation gets the template's `not_delivered_outcome` unless its package was given (distributed or partial, which keep their outcome; before the move a distribution project posts the cost of each such package and raises one `distribution_without_photo` alert for those whose photos never came, `settleDistributionsAtClose`), each move has its own audit entry `application.closed` (old and new state and outcome, `automatic: true`, the photo and voucher locks listed as pending until their modules exist), and the people of the moved applications are taken first and their kept count of help is written again. The reopen from closed gives every application the close closed its state and outcome back (audit `application.reopened`) and recounts its people; a reopen from closing finds none. A closed project's applications cannot move, so nothing changes them between the close and the reopen (D-179). Follow-up evaluations remain allowed in `closed` (BR-056, BR-070).

## 12. Versioning and snapshots

- Each template file carries `version`. Seeding stores templates in `workflow_definitions` (key, version, definition JSONB) and transitions in `workflow_transitions` for querying.
- At project activation the project stores `template_key`, `template_version` and a JSONB snapshot of the merged definition (template + `_common` + project overrides). All engine decisions for that project read the snapshot (BD-10).
- A template change is a new version; it applies to projects activated afterwards. Running projects are never migrated automatically; a deliberate migration is a decision with its own `down.sql`-style reversal plan. A change of a template's `defaults` counts too, and a template that extends the changed one takes a new version with it. The templates therefore need not share one number: `distribution` and `qurbani` are at version 6 (their `defaults` name what a new project's application asks, D-172), `_common` and the four others at version 5.
- Template edits by PM/Head/Monitoring (`project.template.manage`) are audited (BR-064).

## 13. What is code and what is data

| Code (changes only with a developer) | Data (changes by configuration) |
|---|---|
| The engine: load snapshot, evaluate transition, run guards, apply effects, write audit, return reasons | Templates: states, stages, transitions, which guards and effects each transition uses, activity bindings, outcomes, defaults, the starting components, the bucket a project has used of its budget (`money.used`) |
| Guard implementations (section 6) | Per-project overrides: stage names and order, photo rule and source, limit, deadline, scoring criteria, quotas, issue types, expense categories, follow-up template, document checklist |
| Effect handlers (section 7) | Bilingual labels of states, stages, outcomes |
| Activity handlers and the bulk-screen framework (row validation, per-row results, offline outbox) | Which activity types a template uses and their bulk screens |
| JSON Schema validator and the seed step | Workflow template versions in `workflow_definitions` and the project snapshot |
| Permission names and their checks (`permissions.yaml` is data, its enforcement is code) | Permission-panel grants and RPM project grants |

### 13.1 Behaviour chosen by component, and the workflow rules kept in code

The parts of a session its pages show follow the components switched on, never the name of its workflow: the distribution tab (`distribution` or `dispatch_receive`, and no stage by stage work), the donors and animals tabs, the animals on a volunteer's profile and the notice before the close (`donors_animals`), the distribution figures on the summary (`distribution`), and the issue log (`issue_log`). The official project view and the projects of a volunteer's profile carry the switched-on components for this (`components`). The server reads the same components where they decide (the Qurbani session check reads `donors_animals`); the close guards read the data the session holds, so a guard still waits for its donors when the component is switched off afterwards.

The rules below stay with their workflow in code, each under one named key, because they are the particular rules of that workflow's states and money and moving them to a component would change a business rule. A new template needs none of them unless it takes over that workflow's work:

| Workflow (key constant) | What stays code | Why |
|---|---|---|
| House construction (`HOUSE_CONSTRUCTION_WORKFLOW`, `construction`) | the house's two people, the Local দায়ী of a house, the photos and vouchers of a house, the notices of its stages, the "built" label of its cost | stage by stage work of a house (BD-24), with `stagedWork` of `@css/shared/construction` |
| Safe water (`ADVANCE_VOUCHER_WORKFLOW`, `advance_voucher`) | the advances paid ahead, their settlement, the money returned, the tube well's name on its tab | advance ≠ actual expense of work paid ahead (BD-29) |
| Tree planting (`VISITED_WORKFLOW`, `open_application_visit`) | the field visit of the volunteer the application was given to, the saplings it recommends, the visit set on the phone | the visit decides the approval of an open application (A8.5) |
| Self-reliance (`EXAM_GATED`, `EVIDENCE_WORKFLOW`, `implementation_evidence`) | the support payment gated on the exam, the purchase evidence, the support due | the payment waits for a passed exam (BD-27) |

## 14. Adding a new project type by configuration

Example: "Flood relief kit" (Emergency Response program), a distribution project with an extra inspection before distribution.

1. Copy `distribution.yaml` to `flood-relief.yaml`; set `template: flood_relief`, titles, `projects: [flood_relief]`.
2. Insert a stage `inspected` between `received` and `distributed` with a stage transition `permission: site_verification.record`, `activity: inspection`, `guards: [receipt.confirmed]`, `effects: [activity.create:inspection, audit:stage.inspected]`.
3. Add `inspection` to `activities` (single-record screen, photo required).
4. Validate against `schema.json`; the seed step confirms every guard, effect, permission and activity name exists.
5. Seed; the PM selects the new template in project setup and configures photo rule, limit, deadline, quotas.

No code changed. If the flood kit needed a condition that does not exist (for example "household size verified by a second volunteer"), that one guard would be added to the catalogue in code and listed here; the template would then reference it.

As built (T4.5, D-240, BR-420): a template carries everything a new project of it needs besides its stages: its names (`title`), the projects it serves (`projects`), the components a new project starts with (`components`), the ledger bucket of the money it has used (`money.used`, `spent` when absent) and whether its applications have a per-volunteer limit (`defaults.limit_counts`). `pnpm db:migrate` stores a new file through `reference:sync`; `GET /workflows` (permission `project.configure`, scope program) lists the newest version of every stored template, `_common` left out, with its names, `projects`, `components` and `limitRequired`, and the project wizard offers it; a request names a template by any key of the key pattern (`workflowKeySchema`), an unknown one refused as `validation.option_unknown`. The web shows a session's tabs and parts by its switched-on components (`hasComponent`), so a session of the new template gets the distribution tab its components bring and no donor tab. The integration test `apps/api/test/integration/new-workflow-template.test.ts` proves it with a "meat distribution" template that exists only in `apps/api/test/fixtures/workflow-templates/`: listed, set up, activated, an application approved, dispatched, received, distributed with its photo, its cost spent on the ledger, the account's used money and the dashboard's distributed count, with no code of its own. A new kind of staged work (a house, a tube well) is not data: its stages, people and money paths are code (§13.1).

## 15. Testing

- Schema validation of every template file in CI; seed step checks name existence (guards, effects, permissions, activities).
- Transition matrix tests generated from the merged definitions: for every (state, transition, permission holder, guard outcome) the expected result.
- Unit tests per guard and per effect with in-memory repositories.
- E2E per template (constitution §14 journeys): review → score → waitlist → approve → field unlock; today's distribution with photos and reconciliation; issue raise/resolve; exam → payment → voucher lock; Qurbani allocation exclusivity; tree-planting public form → verification → visit.
- Offline: late-synced draft hits `deadline.open` and `limit.not_exceeded` with the flag path (O-13); NID collision routes to `needs_verification`.

## 16. Open items

**Field unlock (T2.6).** The unlock of an approved answer is its own small service, not an engine sub-workflow: `POST /applications/:applicationId/unlocks` (`application.unlock_field`, with a reason) opens one answer of an application that is approved or later on a project that is not closed; `PUT /application-unlocks/:unlockId/value` takes the new value from the owner volunteer (`application.update_unlocked_field`), or from an official of the unlock scope when the application has no volunteer or the answer belongs to the official section, checked like any answer of its question; `POST /application-unlocks/:unlockId/decision` accepts it (the answers are written again as the engine reads them, so a calculation follows, and a mobile or address reaches the profile through the contact service) or refuses it with a reason, never by the person who entered it; `POST /application-unlocks/:unlockId/cancel` ends a waiting unlock with a reason. The identity number, the name and the father's or husband's name never open (a profile correction request changes them), nor photos, files, signatures, positions or calculations. One `field_changes` row of kind `unlock` carries every step, one unlock per answer waits at a time, an open unlock never expires, a transfer hands it to the new owner (the owner is read at each step) and a blocked volunteer cannot fill it. The `field_unlock` block of `_common.yaml` stays as the documented shape of these steps.

**Verification (T2.6).** The needs-verification entries (public link, offline collision) move to submitted through `verify_link` or `verify_create` (one transition, `application.verify_needs_verification`); the application service runs the verification in the engine's `beforeApply` hook, after the permission, scope and guards: a link must name the live profile behind the entry's identity number and lie inside the caller's `beneficiary.view_nid` scope (422 `application.verify_other_person`, `application.verify_no_profile`), a new profile is made only when no profile holds the number (409 `application.verify_identity_exists`), the person is bound like a submission binds it but never rewrites a known person's contact data, a blocked person is refused (409 `beneficiary.blocked`, so such an entry can only be refused), an optional owner must be an active, unblocked volunteer of the project (422 `application.verify_owner_unfit`), and the application takes its number. The `needs_verification.link` effect stays a no-op name for this hook.

**An application without an identity number (D-172, BR-298, BR-299, BR-304).** Every check reads the project's own rules (`identityRulesOf` of `apps/api/src/services/project-identity-rules.ts`) at the moment it runs: the save, the `mandatory_fields.present` validation and the `identity.present` guard let the document answer stay empty where the project asks it "if they have one" and the mobile answer where the project lets it be left out (a public entry always needs its mobile). At the submit the hook then makes a profile without a document (`identity_kind` `none`, the mobile NULL when none was given) and audits `beneficiary.create` with the project, the two rules in force and the maker; a verification's `verify_create` does the same for an entry without a number, and is refused by `identity.present` where the project requires the document. Right before a send makes any new profile, with a number or without one, the person's name, father's or husband's name and village are compared with the blocked profiles of the union (`BeneficiaryIdentityService.blockedNamesake`, through the stored name keys of D-174 computed for the new person with the current spelling variants, and never a father's name against a husband's). The comparison runs inside the move's own transaction, in `SubmissionWriter.bindPerson`: on a match no profile is made and `BlockedNamesakeMatch` leaves the transaction, which rolls back; the application service then holds the draft for verification the way a late send is held (`application.held_for_verification`, under the send's own permission and guards, no new transition), with the flag `blocked_name_match` and the matched profile as `candidate_beneficiary_id`. A number a live profile already holds binds that profile and is not compared, since nothing is made. An official's verification of an entry that carries the flag is not compared again (the move passes `compared` when the entry's flags hold `blocked_name_match`), so an entry the official decided never returns to the queue. A `verify_create` of an entry that waits for another reason is compared like a send: on a match no profile is made and the move is abandoned, the entry stays in `needs_verification` and gains the flag and the matched profile as its candidate (audit `application.blocked_match_found`, with a new version of the record), and the official is answered 409 `application.verify_blocked_match`; having compared the two, the official's next `verify_create` makes the profile. A `verify_link` binds an existing profile and makes none, so it is not compared; a blocked person is refused there by the block itself. The volunteer reads only the state: the flag, the candidate and a filter by the flag are the office's. The official then links the entry to its candidate with `verify_link` (refused with 409 `beneficiary.blocked` while the block stands; an entry without a number links to its candidate only, and an entry with a number nobody holds has no profile to link to) or says it is another person with `verify_create`. An entry that waits for another reason (a late send, a stale form, a public entry) carries the same flag and candidate when a verification would make a new profile for its person and that person matches. Every server reader of the identity number (the guard, the binding, the lookup gate, the public entry's flags) takes it through `identityNumber` of `apps/api/src/applications/answers.ts`: trimmed, and no number when nothing is left.

None blocking. T2.5 built the engine (`apps/api/src/workflow/`), the common cycle at version 2 of every template (the return from rejection and the `actor.not_creator` guard, D-131), the application service on it (`apps/api/src/applications/`: create with the person resolved on the server, edit by state, the actions with If-Match, the submission that numbers the application and binds or creates the profile, the per-audience timeline, the change log, the activities read and the bulk review of the office's list), and the screens of SCREENS SCR-031, SCR-032 and SCR-041. Notes: (1) `approver.has_permission` is applied by the engine from `overrides.approval`, not named in templates; (2) waitlist ordering ties are broken by submission time (T2.6); (3) a guard's refusal is the error code `workflow.<guard>` rendered by `src/http/errors.ts`; the waitlist, the score and the field unlock come with T2.6, the public entry's link with T4, offline with T2.7.
