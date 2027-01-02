# SCREEN INVENTORY

Status: complete for Phase 0, written in task T0.19 (2026-10-10). The mockups of the pilot set built in task T0.19b were removed when the app moved to the asf UI system (D-151; they are in git history). Components, layouts and states refer to `docs/ui/DESIGN_SYSTEM.md` (DS). Owner decisions: `docs/ui/DESIGN_BRIEF.md` (UX-01 to UX-13). Permissions: `docs/security/permissions.yaml`. API: `docs/api/openapi.yaml` (tags named per screen).

## 1. Conventions

- **Id.** Every screen has an id `SCR-nnn`. Ids are never reused; a removed screen is marked "withdrawn".
- **Device priority.** One of three values:
  - `phone-first`: volunteers' field work.
  - `parity`: fully usable at 360 px and on desktop (UX-03, NFR-17).
  - `desktop-first`: setup screens with a "best on a larger screen" notice on phones (UX-04, DS §4.4).
- **Permissions.** Every action names a permission from permissions.yaml, or one of the markers `public`, `authenticated` (any active user, own data) and `workflow`.
  - For application actions, the permission is taken from the project's workflow snapshot; the default permission of the common cycle is named here (`workflow-templates/_common.yaml`).
  - Scope (GLOBAL … SELF) and conditions come from permissions.yaml. An action the user lacks is not rendered; the server still denies by default.
- **Sensitive fields.** Masking follows the `sensitive_fields` classes of permissions.yaml (DS §6.7):
  - `beneficiary.nid`
  - `volunteer.identity`
  - `volunteer.bank`
  - `volunteer.rating`
  - `donor.data`
  - `application.official_section`
  - `blocklist.reason`
  - `audit.detail`
- **States.** Every screen supports the standard states of DS §8: empty, loading, error, offline, pending sync, denied (shown as not found), read-only and stale version. Each entry lists only what is specific to it.
- **Layouts.** Phone below 640 px, tablet 640 to 1023 px, desktop 1024 px and up (DS §2.8, §4).
- **Phase and task.** The roadmap phase (constitution §8) and the PLAN task that builds the screen.
- **Role labels.** Tables use short labels for the roles of `permissions.yaml`: Head = Department Head (`department_head`), Monitoring = Monitoring Team (`monitoring_team`), PM = Program Manager, RPM = Regional Program Manager, Executive = Project Executive, Finance, Procurement and Media = the Finance, Procurement and Media Teams; volunteer types use their full names (General Volunteer, Local দায়ী, দাঈ-স্বেচ্ছাসেবক (both), Team Member, Paid Volunteer).
- **Look of the designed pages (D-145, plan `docs/plans/2026-11-01-1549-feat-visual-redesign-plan.md`; since D-150 drawn by the asf UI system, `apps/web/src/ui`, in light and dark).** The owner's prototype gives every signed-in page one anatomy:
  - The shell (the asf shell): a sidebar on the page colour from 1200 px (the brand, the destinations in groups with their waiting counts and the person), the rail from 600 px, an app bar with the page's trail, the light and dark switch and the language, and the bottom tabs and the "আরও" sheet on a phone.
  - The page header (`Page`): a small area label with a green dot, the title, one line on what the page is for (true to what the page does), and the page's buttons on the right.
  - Count cards with an icon above a list, where the page already reads the numbers; a card that filters the list is outlined when chosen. A count that could not be read is left out, never shown as 0.
  - Lists in one card (`DataTable` with its `FilterBar`; cards on a phone) with the search and the filters (lined up at their labels) above the table, a letter or photo tile beside each name (`PersonCell`), the state as a soft dot badge, and the row buttons on one line under the header "অ্যাকশন".
  - A side column (`page-split`, from 1024 px) for a note that states a real rule of the page (the template copies, the publishing steps, the handover and deactivation rule, the least access, the safety tip), or for a setting beside a list; such notes are information, never status.
  - Profiles head with the dark green banner (`ProfileBanner`, the asf primary dark to darker): the person, the state, the key facts as chips and the actions.
  - Figures the prototype shows without data behind them (budget use, teams, monthly reviews, the role matrix, session totals) are left out until a feature supplies them.
  - Screenshots of the 24 designed pages at 1280, 768 and 360 px come from `apps/web/e2e/screens.spec.ts` into `apps/web/test-results/screens/`.
- **Detail level.**
  - Section 3 to 9 entries are full specifications.
  - Section 10 rows are short and are expanded into full entries at the start of their phase, together with their mockups (DESIGN_BRIEF §6).

## 2. Screen index

| Id | Screen | Priority | Main roles | Phase · task |
|---|---|---|---|---|
| SCR-001 | Login and password reset | parity | everyone | 1 · T1.7 |
| SCR-002 | Registration with two OTP steps | phone-first | new volunteers (officials since D-097: created by the admin, SCR-063) | 1 · T1.9 |
| SCR-003 | Registration status and correction | phone-first | applicants | 1 · T1.9 |
| SCR-004 | Notifications inbox | parity | everyone | 1 · T1.14 |
| SCR-005 | Sync status and outbox | phone-first | volunteers, field officials | 2 · T2.7 |
| SCR-006 | My profile, edit request, device sessions, language | parity | everyone | 1 · T1.7, T1.9 |
| SCR-010 | My Work: Volunteer (General and Both) | phone-first | volunteer_general, volunteer_both | 1 · T1.15 (widgets grow per phase) |
| SCR-011 | My Work: Team Member | phone-first | volunteer_team_member | 1 · T1.15 |
| SCR-012 | My Work: Local দায়ী | phone-first | volunteer_local_daee | 1 · T1.15; class widgets 5 · T5.1 |
| SCR-013 | My Work: Paid Volunteer | phone-first | volunteer_paid | 1 · T1.15; work widgets 4 · T4.1 |
| SCR-014 | My Work: Official দায়ী | parity | official_daee | 1 · T1.15; dawah widgets 5 · T5.1 |
| SCR-015 | My Work: Project Executive and RPM | parity | project_executive, regional_program_manager | 1 · T1.15 |
| SCR-016 | My Work: PM | parity | program_manager | 1 · T1.15 |
| SCR-017 | My Work: Department Head and Monitoring Team | parity | department_head, monitoring_team | 1 · T1.15; full in 3 · T3.3 and 6 · T6.1 |
| SCR-018 | My Work: Implementer (retired, D-162) | — | — | — |
| SCR-019 | My Work: Media Team (D-101) | parity | media_director, media_assistant_director, media_team | 2 · T2.8b (placeholder in T1.15) |
| SCR-020 | My Work: Finance Team (derived) | parity | finance_team | 3 · T3.2 (placeholder in T1.15; the money is on `/admin/finance`, SCR-087) |
| SCR-021 | My Work: Procurement Team (derived) | parity | procurement_team | 4 · T4.1 (placeholder in T1.15) |
| SCR-030 | My projects and project rules consent | phone-first | volunteers | 1 · T1.12 |
| SCR-031 | New application with NID lookup | phone-first | volunteers, team members, RPM, Executive | 2 · T2.2, T2.4, T2.5, T2.4d |
| SCR-032 | My applications and application detail | phone-first | volunteers, team members | 2 · T2.5 |
| SCR-033 | Today's distribution (bulk) | phone-first | volunteers, RPM, Executive | 3 · T3.1 |
| SCR-034 | Today's class (bulk) | phone-first | Local দায়ী | 5 · T5.1 |
| SCR-035 | My team | phone-first | volunteer_general, volunteer_both | 1 · T1.12 |
| SCR-040 | Registration approval queue | parity | Head, Monitoring, PM, RPM, Executive | 1 · T1.9 |
| SCR-041 | Application review list and detail | parity | Executive, RPM, PM | 2 · T2.5, T2.6 |
| SCR-042 | Volunteer tab | parity | officials | 1 · T1.10 |
| SCR-043 | Volunteer profile | parity | officials | 1 · T1.10, T1.12; later tabs per phase |
| SCR-043b | Volunteers of a project (assignment) | parity | RPM, Executive (with the RPM's grant), PM, Head, Monitoring | 1 · T1.12 |
| SCR-044 | Beneficiary tab | parity | officials, Media | 1 · T1.10 (list), 2 · T2.2 (BEN numbers, the lookup dialog) |
| SCR-045 | Beneficiary 360 profile and merge | parity | officials | 1 · T1.10 (the shell, O-67; one profile layout, UX-22), 2 · T2.2 (history, actions, corrections, block, the revert) |
| SCR-045b | Duplicate profiles and the comparison | parity | PM, RPM, Head, Monitoring | 2 · T2.2 |
| SCR-050 | Project dashboard | parity | PM, RPM, Executive, Head, Monitoring | 3 · T3.3 |
| SCR-051 | Admin area shell (`/admin`) with the dashboard placeholder | parity (notice on phones) | Head, Monitoring, PM | 1 · T1.7d (UX-15); pages in T1.13, T3.3, T6.1 |
| SCR-060 | Project setup with component toggles | desktop-first | PM | 1 · T1.11, T1.12 |
| SCR-061 | Form builder | desktop-first | Head, Monitoring (build); PM (place, read) | 2 · T2.4, T2.4b, T2.4c, T2.4d |
| SCR-113 | Ready forms (`/admin/ready-forms`) and the question library (`/admin/question-library`) | desktop-first | Head, Monitoring | 2 · T2.4c |
| SCR-114 | The export dialog of a list, and the PDF of a profile or an application | parity | the export roles (no volunteer) | 2 · T2.8 |
| SCR-115 | My exports (`/account/exports`) | parity | the export roles | 2 · T2.8 |
| SCR-117 | Monitoring alerts (`/admin/alerts`) | parity | Admin, Head, Monitoring, PM, RPM | 3 · T3.3 |
| SCR-118 | Report a problem (`/report-problem`) and my problem reports (`/account/problem-reports`) | phone-first | everyone signed in | 3 · T3.6 (D-222) |
| SCR-119 | Problem reports (`/admin/problem-reports`) | parity | Admin, Head, Monitoring, RPM | 3 · T3.6 (D-222) |
| SCR-062 | Permission panel | desktop-first | Head, Monitoring | 1 · T1.8 |
| SCR-063 | Officials: department staff, other departments, partners; new official, link, profile | parity | Head, Monitoring (writes); PM, RPM (read) | 1 · D-097 |
| SCR-064 | Organogram | parity | Head, Monitoring, PM, RPM | 1 · D-097 |
| SCR-065 | Set-password link of a new official (`/invite`) | phone-first | the new official | 1 · D-097 |
| SCR-066 | Settings: organisation, default language, thresholds, lists, notification channels | parity | Head, Monitoring | 1 · T1.13 (D-098) |
| SCR-067 | Nisab versions | parity | PM, Head, Monitoring | 1 · T1.13 (D-098) |
| SCR-068 | Audit viewer | parity | Head, Monitoring | 1 · T1.13 (D-098) |
| SCR-069 | Active sessions | parity | Head, Monitoring | 1 · T1.13 (D-098) |
| SCR-073 | System health | parity | Head, Monitoring | 1 · T1.13 (D-098) |
| SCR-074 | Notification texts: list, preview in bn and en, edit as a new version | parity | Head, Monitoring | 1 · T1.14 (D-099) |
| SCR-075 | Message deliveries | parity | Head, Monitoring | 1 · T1.14 (D-099) |
| SCR-076 | Official profile | parity | Head, Monitoring (writes); PM, RPM (read) | 1 · UX-22 |
| SCR-077 | Programs and projects (`/admin/projects`: the program cards and the list of the sessions), a program's page, a project's page and a session's page | parity | Head, Monitoring, PM, RPM, Executive (lifecycle: PM, Head, Monitoring) | 1 · T1.11, T1.12, T1.15; D-176 |
| SCR-097 | Templates (the template library, `/admin/templates`) | desktop-first | PM, Head, Monitoring | 1 · T1.12 |
| SCR-105 | Staff handover (`/admin/handover`) | desktop-first | Head, Monitoring | 1 · T1.9 |
| SCR-112 | Programs: merged into SCR-077 (D-176); `/admin/programs` redirects to `/admin/projects`, and the program dialog opens there | — | Head, Monitoring (writes) | 1 · T1.11; D-176 |
| SCR-070 | Issue log | parity | Paid Volunteer, Procurement, RPM, Executive, PM | 4 · T4.1 |
| SCR-071 | Donor list | parity | PM, RPM, Executive | 4 · T4.4 |
| SCR-072 | Document register | parity | officials | after 6 · T6.1: T5.4 (built last, O-34) |
| SCR-080 … SCR-112 | Remaining screens (section 10; SCR-097, SCR-105 and SCR-112 are built in Phase 1 and listed above) | per row | per row | per row |

## 3. Shared screens

### SCR-001 Login and password reset

- **Photo panel (UX-24, 2026-10-20; removed 2026-11-04, D-153).** The photo of the Foundation's building beside the card is gone on every width: the sign-in, password-reset and set-password pages show the logo, the system name and the card on the brand wash.
- **Built (T1.7).** `/login` and `/login/reset` in apps/web (centered card on the brand wash of mockup 01; the reset flow is login id → code and new password → done; the dummy-OTP note appears only in development and E2E builds). Not yet: install state on iOS, the 426 banner (T1.13), registration link (T1.9).

- **Purpose.** Sign in with mobile number and password; reset a forgotten password by OTP (AUTH.md).
- **Roles.** Everyone.
- **Priority.** parity.
- **Data shown.**
  - Logo (SVG) and the system name (UX-09).
  - Language toggle in the top bar (UX-19).
  - Mobile number or email, and password fields (AUTH.md §4).
  - Lockout message with the remaining time.
  - On the installed iOS PWA, the install state.
- **Actions.**

| Action | Permission |
|---|---|
| Sign in | `public` (rate class login) |
| Start password reset, verify OTP, set new password | `public` (rate classes password-reset, otp-request, otp-verify) |
| Go to registration | `public` |

- **States.**
  - Wrong credentials: a generic message with no hint which field was wrong.
  - Locked: the time until unlock.
  - Offline: sign-in is impossible. A user with a valid session goes straight to the cached home.
  - Rate-limited: 429 with the retry time.
  - Upgrade required: 426 banner.
- **Components.** Field (phone, password with show/hide), Button primary, Alert, logo.
- **Layouts.**
  - Phone: single column, logo 72 px high, primary button full width.
  - Tablet and desktop: centered card 400 px on canvas.
- **Phase · task.** 1 · T1.7. **API.** tag auth.

### SCR-065 Set-password link of a new official

- **Purpose.** An official created by the admin chooses the first password (AUTH.md 2.2, BR-262).
- **Route.** `/invite#<token>`: the token is read from the fragment, sent only in request bodies and cleared from the address bar at once.
- **Data shown.** Greeting with the name, the job ID to log in with, the password and its repetition with the rule checklist of the account (12 characters for a global role).
- **States.** Done: "লগইনে যান"; a used, replaced or expired link and an unknown one: the server message and "ask the Department Head or the Monitoring Team for a new link"; no token: the link is incomplete.
- **Built.** `apps/web/src/features/auth/InvitePage.tsx`; tests `InvitePage.test.tsx`, E2E `staff-accounts.spec.ts`.

### SCR-002 Registration with two OTP steps

- **Two panels (UX-23, 2026-10-20; the owner's reference design; the photo removed 2026-11-04, D-153).** On the desktop a brand panel on the left on the brand ink (the logo on a white tile, the badge "চ্যারিটি ও সোশ্যাল সার্ভিস বিভাগ", the title at `--text-hero`, its line, the eight steps in two columns with the done ones ticked and the current one lit, the note that officials do not register here) and the form on the right ("ধাপ N / M" with a progress bar, the step's name as the heading with one hint line, the fields, "আগের ধাপ" and "পরের ধাপ"); on a phone the brand panel is a band of the logo, title and line above the form, and the list is for screen readers only. Replaces the green title band and the horizontal step row, which had made the form wider than its card.
- **Since D-097 (2026-10-17).** Volunteers only: the page names no kind and says that officials do not register here; the admin creates their accounts (SCR-063) and they set the password through a link (SCR-065). Staff drafts are refused by the API (`registration.staff_by_invitation`).
- **Purpose.** Volunteer and staff registration (BD-44, blueprint A5):
  1. Verify the mobile number by OTP.
  2. Verify the email by a second OTP.
  3. Fill in the registration form.
  4. Submit for approval.

  The steps can be resumed for 24 hours (O-25).
- **Eight steps (T1.9f, O-66; plan `docs/plans/2026-10-14-1400-feat-volunteer-form-refine-plan.md`).** A volunteer has eight steps: contacts, identity (mother's name, NID, the Facebook account link, WhatsApp, date of birth, blood group, T-shirt size), address (the present address and where the person wants to serve; the permanent address is optional and a ticked box "my present address is my permanent address", on by default, copies the present one), education (its own step: the highest qualification, the institution, the subject, the passing year, the result and whether the person is still studying; all optional), profession (the choice and its own fields only), skills (areas of interest, vehicle, swimming, availability and whether the person can give full time in an emergency), account, photos. There is no emergency contact, and no earlier education text, earlier projects or Facebook id in the profession step. The Facebook link is checked for https and a Facebook host; the profile draws it as a link only when it passes the same check (older plain ids are shown as text).
- **One form with the profile (T1.9e, O-65, D-092; plan `docs/plans/2026-10-14-0900-feat-volunteer-form-merge-plan.md`).** A volunteer has seven steps: contacts (unchanged), identity (mother's name, NID, WhatsApp, date of birth, blood group, T-shirt size), address (the cascade, the village or house, where the person wants to serve), profession (the choice, the fields of that profession only, then the education, the earlier projects and the Facebook id), skills (areas of interest, vehicle, swimming, availability, the emergency contact), account, photos. Mandatory: the name, the parents' names, the mobile, the email, the NID, the address to the union and the profession; the rest is optional. A new profession drops the fields of the old one; the submit has the profession details as one nested object (`professionDetails`). The experience and the work description are no longer asked.
- **Rebuilt (T1.9c, O-64, UX-19; plan `docs/plans/2026-10-13-1130-feat-registration-simplify-plan.md`).** Nothing is asked that the person cannot know: a volunteer registers as a general volunteer with no type and no reference, an official gives the designation with the name and no program or workplace, nobody gives bank details (they are added later from the profile, now with a branch). The password step shows the three rules (8 characters, one upper-case letter, one digit) as a checklist that ticks while typing; nothing else is checked. The volunteer has five steps (contacts, identity and address, work, account, photos), the official three (contacts with the designation, account, photo). The language toggle sits in the top bar above the page.
- **Roles.** New volunteers and new officials.
- **Priority.** phone-first.
- **Data shown.**
  - A step indicator showing the four steps.
  - The form fields:
    - name, father's and mother's name, NID
    - WhatsApp, address (bd_address)
    - education (qualification, institution, subject, year, result, status), the profession and its details
    - Facebook account link, present and permanent address
    - photo and both pages of the NID card
  - No volunteer type, reference, bank details, program or workplace (O-64).
- **Actions.**

| Action | Permission |
|---|---|
| Request OTP (mobile, email) | `public` (otp-request) |
| Verify OTP | `public` (otp-verify) |
| Upload photo and NID photo | `public` within the registration session (quarantined until scanned, O-30) |
| Submit registration | `public` (rate class public-form) |

- **States.**
  - Wrong OTP: shows the remaining attempts.
  - Expired OTP: offers resend after the cooldown.
  - The dummy OTP note appears only in dev and test, never in production (BD-49).
  - Duplicate NID or mobile: a generic "already registered" message with the login link.
  - The partial form is kept locally until it is submitted.
- **Components.** Step / timeline (horizontal), Field (all types), File upload (camera or gallery), Alert, Button.
- **Layouts.**
  - Phone: one step per screen, sticky next button.
  - Tablet and desktop: centered column 720 px, the same steps.
- **Phase · task.** 1 · T1.9. **API.** tags auth, registration.
- **Rebuilt (T1.9b, UX-16, UX-18; plan `docs/plans/2026-10-13-0922-feat-registration-redesign-plan.md`, U4).** One page `/register`: the green title band with the kind switch, a step indicator and one card per step. Step 1 has the name, the father's name, the mobile and the email; each contact is verified inside its own field ("যাচাই করুন", the code below the field, "যাচাই হয়েছে"; D-090), and the next step opens once both are. Volunteer steps: contact, identity and address, work, account (bank and password), photos (own photo and both pages of the NID card); official steps: contact, workplace, account, photo. A server error returns to the step of its field. Tests `registration.test.tsx`, `apps/web/e2e/registration.spec.ts`.
- **Built (T1.9).** `/register` in apps/web (`apps/web/src/features/registration/`; plan `docs/plans/2026-10-12-1541-feat-registration-approval-handover-plan.md`, U11): kind and contacts, then the mobile code and the email code on two screens checked by one API call, then the form of the kind (volunteer or official; the address cascade from the public `/locations`; photo and NID photo compressed on the phone, at most 1600 px, and uploaded at once), then the "submitted" page. The draft is resumed by starting again with the same mobile and email and verifying both codes (AUTH.md 2); the partial form is not stored on the device. Photos are not scanned before T2.1 (D-087). Tests `registration.test.tsx`, `apps/web/e2e/registration.spec.ts`.
- **Built (UX-27, profiles and registration).** On a phone and a tablet (under 1024 px) the band keeps the logo beside the title, with the line and the note for officials under them at the full width, so the first field of step 1 stands in the first screen; from the second step the band keeps only the logo, the chip and the title, and the step starts at the top of the screen (`RegisterPage.tsx` marks the band from step 2, `register.css`). Nothing is asked or said differently; the desktop panel is unchanged.

### SCR-003 Registration status and correction

- **Purpose.** After submission the applicant sees the status (pending, correction requested, approved, rejected; display wording over the account state `pending` and the registration review outcome, AUTH.md §7). They answer correction requests by editing the requested fields.
- **Roles.** Applicants with an unapproved account.
- **Priority.** phone-first.
- **Data shown.**
  - Status badge and submission date.
  - The official's correction message, with the fields to fix highlighted.
  - The rejection reason, if rejected.
- **Actions.**

| Action | Permission |
|---|---|
| View own registration | `authenticated` (limited pre-approval session) |
| Resubmit corrected fields | `authenticated` |

- **States.**
  - Waiting: an empty state that explains approval takes time.
  - Auto-deactivated: the registration expired unapproved (AUTH.md).
- **Components.** Badge, Alert, Field, Button.
- **Layouts.** Single column on every size.
- **Phase · task.** 1 · T1.9. **API.** tag registration.
- **Built (T1.9).** Inside `/account/profile` (SCR-006): a pending registrant sees the waiting notice, the "no project yet" message and only the requested correction rows, each with the approver's note and an input for its field; "Submit again" appears once every row is answered (BR-030; plan `docs/plans/2026-10-12-1541-feat-registration-approval-handover-plan.md`, U12). The rejection reason is not shown on the device (the person may register again, D-086).

### SCR-004 Notifications inbox

- **Purpose.** In-app notifications for staff and volunteers (BD-47, UX-12). This is the only channel for volunteers' operational messages.
- **Roles.** Everyone with an account.
- **Priority.** parity.
- **Data shown.**
  - A list grouped by day: icon, title, one line, time, unread dot, and a link to the record.
  - Filter by unread and by kind.
- **Actions.**

| Action | Permission |
|---|---|
| Read list, open record | `notification.read_own` |
| Mark read, mark all read | `notification.read_own` |
| Notification preferences (email digest, Web Push per device, O-35) | `notification.read_own` |

- **States.**
  - Empty: "no notifications".
  - Offline: the cached list is shown, read state syncs later.
  - Opening a record the user can no longer see shows "not found".
- **Components.** Table (card list), Badge, Tabs (all, unread), Row / Toggle (preferences), EmptyState.
- **Layouts.**
  - Phone: full-screen list from the bell or the notifications tab.
  - Tablet: drawer from the bell.
  - Desktop: a dropdown panel with the last 10, and a full page.
- **Phase · task.** 1 · T1.14. **API.** tag notifications.
- **Built (T1.14).** `/notifications` (`apps/web/src/features/notifications/NotificationsPage.tsx`) inside the account frame: tabs সব and না-পড়া, the entries grouped by Dhaka day with the unread mark and the count of collapsed events, "খুলুন" marks the entry read and opens its record, "পড়া হয়েছে" and "সবগুলো পড়া হয়েছে"; an official also sets the email mode (দৈনিক সংক্ষিপ্তসার or সঙ্গে সঙ্গে). The bell with the unread count sits in the top bar of the signed-in pages and in the admin bar. Not built: the desktop dropdown of the last 10 (the bell opens the page), filtering by kind, the offline cache and Web Push.

### SCR-005 Sync status and outbox

- **Purpose.** Shows what is waiting on this device, what failed and why, and lets the user retry. Explains the iOS limits (OFFLINE_SYNC.md, O-29, UX-06).
- **Roles.** Volunteers and field officials using the PWA.
- **Priority.** phone-first.
- **Data shown.**
  - Counts of records by state: pending, syncing, synced, failed.
  - Photos queued, with their size.
  - The storage used against the photo budget (100 MB on iOS, 200 MB on Android).
  - The last successful sync time.
  - For each failed record: the error key, translated.
- **Actions.**

| Action | Permission |
|---|---|
| Sync now, retry a failed record | `sync.batch` |
| Open the record | permission of the record (for example `application.edit_draft`) |
| Discard a failed draft (with confirm) | `application.delete_pending` |
| Take a refused photo again, or let it go (with confirm) | the phone's own queue; the new photo goes with `sync.batch` and the upload of its record |

- **States.**
  - All synced: an empty state.
  - Token expired: the outbox is kept and the user is asked to sign in again (O-29).
  - Storage nearly full: a warning Alert.
- **Components.** Card/Stat, Progress bar, Table (card list), Badge (sync), Alert, Confirm dialog.
- **Built (T2.7).** `/sync` (`apps/web/src/features/sync/SyncCentrePage.tsx` with `RecordRow`, `PhotoSection`, `SyncReminder`): the last sync and "এখনই সিঙ্ক করুন" first, then the records grouped as "পাঠানো যায়নি" (with the reason in the request language and "আবার পাঠান" per record and for all), "পাঠানোর অপেক্ষায়", "অফিস যাচাই করছে" and "ছবি বাকি", each a card with the person, the kind, the project, the badge and "সম্পাদনা" or "খুলুন" (and "মুছুন" for a draft of the phone's own, behind a confirm); "অফিস যাচাই করছে" lists every record the server answered as waiting for the office, whatever the reason and also when the server names none (a person who looks like a blocked one), each with the one general line "অফিস এই রেকর্ডটি যাচাই করছে। সিদ্ধান্ত এলে আপনার আবেদনে দেখা যাবে।" and never a reason; the photo section with the waiting and sent photos, the budget bar and "জায়গা খালি করুন"; "ফেরত আসা ছবি", the photos the office refused (for example a copy of a photo it already holds), each with the person, the reason in words ("একই ফাইল এই প্রকল্পে আগেই আছে।"), "আবার ছবি তুলুন" for a row's proof photo of today's distribution (the page opens with that row's camera through `?retake=`, keeps the new photo for the same record and only then lets the refused one go) and "ছবিটি বাদ দিন" behind a confirm; a refused photo is not counted as waiting, so it never holds the photo section, the chip or a record's completion (`RefusedPhotos`); the iPhone notice; the empty state "সব পাঠানো হয়েছে". The chip of the app bar (`SyncChip`) opens it and counts what waits; "more" lists it for a volunteer. The volunteer's lists and detail carry the sync badges (`SyncBadge`); the home's attention lists the device's own items and the day-old reminder; the install hint and the update banner are described in OFFLINE_SYNC.md §9.
- **Layouts.**
  - Phone: a full page reached from the sync indicator.
  - Tablet and desktop: a drawer.
- **Phase · task.** 2 · T2.7. **API.** tag sync.

### SCR-006 My profile, edit request, device sessions, language

- **Built in part (T1.7).** `/account/sessions` (device list, current marker, log out another device with confirm) and `/account/password`; the placeholder home links them with language and logout until the app shell (T1.15). Profile and edit requests come in T1.9; the unsynced-records warning at logout with the outbox (T2.7).
- **Courier address (T3.1, D-206, BR-338).** The address section shows the courier office where the volunteer collects packages (its name and address). The volunteer asks for it, or for a new one, through the same edit request as the other details: the edit mode offers two text fields, the office and its address, starting with the current ones. The office's volunteer profile (SCR-043) shows it in its address section, where the dispatch dialog reads it.
- **Refined (T1.9f, O-66).** Education is a section of its own (the education group of the registration, plus the earlier plain text only when filled), the permanent address sits in the address section, the Facebook link in the personal section, and the emergency contact is gone (the full-time answer is part of the skills). A volunteer who ticked details and then chooses another section is asked first ("Leave without sending?"); an untouched edit mode is left without a question. A staff member approved with a global role is taken to the change-password screen at the next sign-in, with a short note, and works only after choosing a password of 12 characters.
- **Extended (T1.9e, O-65).** The sections are personal (with the date of birth, blood group, T-shirt size), contact (with the emergency contact), address (with the volunteering area), work (the type, the profession with its details, the education, the earlier projects; the earlier experience and work description only when filled), skills (new), bank, photos. A group (the profession, the skills, the emergency contact) is edited with the same inputs as the registration, starting from the current values, and sent as one request; the blood group, the date of birth, the T-shirt size and the volunteering area are single requests. The registration an approver opens shows the new data; the blood group, the date of birth and the emergency contact only with the identity class.
- **Rebuilt (T1.9d, plan `docs/plans/2026-10-13-1500-feat-profile-redesign-plan.md`).** `/account/profile` has a header card (own photo as a round avatar, the name, the type and the state badge), the six sections as a navigation (a column from 768 px, a swipeable row of chips on phones; a dot marks a section with a request waiting for the person) and only the open section's details in a card. An active volunteer has one "সম্পাদনা" button in the open section: it starts an edit mode where each changeable detail has a checkbox, a ticked detail shows its input, one optional reason applies, and "অনুরোধ পাঠান" sends the ticked details in one request, all of them or none (BR-328): a refused detail shows its message, every detail stays ticked, and "কিছুই পাঠানো হয়নি।" says that nothing went; a retry of the same details repeats the same request. "বাতিল" with a ticked detail asks first, as leaving the section does ("না পাঠিয়ে চলে যাবেন?", confirmed with "পরিবর্তন বাদ দিন"); with nothing ticked it closes at once. The official's own profile works the same way. The type has no checkbox; a detail with a request waiting shows its state, the code input (mobile, email) or the photo upload as before. The per-detail edit buttons and the dialog are gone.
- **Changed (T1.9c, O-64).** The bank section has a branch beside the bank name, account name, account number and routing number; a volunteer who gave no bank details at registration adds them from the edit button of that section (an edit request, D-085). The language toggle is in the top bar of the page.
- **Rebuilt (T1.9b, UX-18; plan `docs/plans/2026-10-13-0922-feat-registration-redesign-plan.md`, U5).** `/account/profile` shows the own details in six section cards (personal, contact, address, work, bank, photos with the three images); after approval each detail but the volunteer type has "সম্পাদনা" beside it, which opens the request dialog with the new value and an optional reason; a detail with an open request shows "আপনার অপেক্ষায়" (with the code or the photo upload below it) or "অনুমোদনের অপেক্ষায়" instead.
- **Built (T1.9).** `/account/profile` for volunteers (`apps/web/src/features/account/ProfileView.tsx`, `ChangeRequests.tsx`; plan `docs/plans/2026-10-12-1541-feat-registration-approval-handover-plan.md`, U12): the own details in full, and after approval an edit request with the new value of one field (text, address cascade, bank details, photo upload); a new mobile or email waits for a code to the new address before it reaches the approver (D-085). The home page links the profile for volunteers.

- **Officials (D-147, 2026-11-02; plan `docs/plans/2026-11-02-1800-feat-official-own-profile-plan.md`).** An official's `/account/profile` shows the banner (photo or initial, name, designation, state), "পরিচয় ও কর্মস্থল" (name, job ID, designation, roles, affiliation and unit, program, supervisor; no area, which comes from the projects, D-193), "যোগাযোগ ও অ্যাকাউন্ট" (mobile, email, state, last login, the password and devices pages) and "আমার প্রকল্প" (the projects they work on by year, each with the figures of their work, BR-291 to BR-293; a global role sees one line and a link to the project list). The name, designation, mobile, email, photo, workplace and program are changed by a request an Admin or the Department Head decides (BR-289, D-188); above the projects, "বাড়তি এলাকা" names the extra areas the person holds now for volunteers, each with who gave it, when and why, and is left out when there is none (D-193, BR-325); the job ID, the roles and the supervisor only the deciders change, on the staff page (D-148). **Built (2026-11-03).** `OfficialProfile.tsx` with `OfficialDetails.tsx` (the edit mode of a section, the program picked from every active program, a contact's code through the official's own routes, the photo uploaded with the request) and `ProjectsWork.tsx` (also on the admin's official profile).
- **Purpose.** Shows the user's own data and lets them ask for changes. Approved volunteers change their profile only through an edit request. It also lists device sessions and sets language and preferences.
- **Roles.** Everyone.
- **Priority.** parity.
- **Data shown.**
  - Profile fields, with the user's own sensitive fields shown to the user.
  - Pending edit requests.
  - Device sessions: device, last seen, current device marker.
  - Language (bn or en).
- **Actions.**

| Action | Permission |
|---|---|
| View own profile | `authenticated` |
| Submit edit request | `edit_request.submit` |
| Revoke one of own sessions | `session.revoke_own` |
| Change password | `authenticated` |
| Switch language | `authenticated` |
| Log out (wipes local data, OFFLINE_SYNC.md) | `authenticated` |

- **States.**
  - Edit request pending: the fields show "change requested".
  - Logout with unsynced records: a warning Confirm dialog that names the count.
- **Components.** Card, Field (read and edit), Tabs (profile, sessions, settings), Row / Toggle, Confirm dialog.
- **Layouts.**
  - Phone: tabs as a segmented list.
  - Desktop: a two-column card layout.
- **Phase · task.** 1 · T1.7, T1.9. **API.** tags auth, sessions, volunteers.
- **Built (UX-27, profiles and registration).** On a phone the banner keeps the photo beside the name and each key fact on one line, and the row of sections fades on the side where more sections wait (`ProfileNav.tsx`), so the open section starts within the first screen.

## 4. My Work home per role (blueprint A4)

Every role opens the app on its My Work home (BR-226). The home is a list of widgets in a fixed order, beginning with "needs your attention".

**Shared shell.** DS §4.1, with role-dependent bottom tabs on phones, a side rail from 640 px and, for officials, a sidebar from 1024 px (D-100). Phase 1 tabs: volunteers home, my projects, notifications, more; officials home, people, projects, notifications, more, a tab the official may not use hidden.

**Built (T1.15).** `/` is the My Work home of every account (`apps/web/src/features/home/`), inside the app shell (`apps/web/src/components/shell/`). The app bar holds the logo with the system name, the bell, the language switch (inside the profile menu on a phone) and the profile menu (আমার প্রোফাইল, আমার ডিভাইস, পাসওয়ার্ড পরিবর্তন, সমস্যা জানান, আমার এক্সপোর্ট for an official who may export, the language on a phone, অ্যাপ ইনস্টল করুন where the browser can install the app, লগআউট). Officials get the grouped sidebar (কাজ, মানুষ, হিসাব, সেটআপ ও প্রশাসন; "আমার কাজ" first) from 1024 px; a tablet, and a volunteer on any larger screen, get the rail; a phone gets the bottom tabs with "আরও", whose sheet lists the other destinations and the account pages. The offline banner follows the browser. The home (UX-27, DS §4.5 "A home") opens with the green welcome band (`TodayBanner`: "আসসালামু আলাইকুম", the date, how much waits, the two counts, and "প্রথম কাজটি দিয়ে শুরু করুন", which opens the first task; no button when nothing waits). A volunteer whose phone holds the day's work gets "আজকের বিতরণ" and "আজকের নির্মাণ" next. Then "এখন আপনার কাজ" from `GET /me/attention`: one row per kind with its count in large type, the task in a line and the action that opens the list holding it ("রিভিউ করুন", "যাচাই করুন", "দায়িত্ব দিন", "দেখুন" and so on; the first row's action is the dark button, the others outlined; the whole row is one link whose name is the full sentence with the count and the action; the unread notifications come last; "এখন অপেক্ষায় কিছু নেই" in one line when nothing waits). Beside it from 1024 px, under it on a phone, "আমার প্রকল্প" as cards (`ProjectTile`): a volunteer's projects with the applications used of the limit as a bar, the deadline and "সম্মতি দরকার" or "বন্ধ"; an official's running projects (an Executive, an RPM, a PM and the three global roles), each with its cover, how many are approved of the target as a bar, the days left to apply and what waits for the person ("22টি রিভিউ বাকি"), the figures from the cards of the projects tab (`GET /project-series`), and "সব প্রকল্প". Then a PM's projects by state, and the other widgets of the role table in `widgets.ts` (আমার টিম, আমার আবেদন, টেমপ্লেট, মিডিয়ার কাজ, a Procurement member's project issues, the latest notifications); a widget with nothing to show says so in one line, and there is no card for a widget of a later phase until it is built. The global roles' "শর্টকাট" card is gone: those destinations are in the sidebar and the "আরও" sheet. `/admin` opens the home; the old admin dashboard is gone. While the fixed one-time code is in use, the home of an Admin, the Department Head and the Monitoring Team opens with a red "ডামি OTP চালু আছে" notice from the meta of `GET /me/attention`: during the pilot it names the end time ("নিবন্ধনের মোবাইল যাচাইয়ে নির্দিষ্ট কোড চলবে … পর্যন্ত"), in development it says to turn the code off before production; nobody else gets the notice and the code itself is never shown (BR-367, T3.6).

**Shared rules.**
- **First list.** Every home starts, under the welcome band (and a volunteer's work of the day), with **Needs your attention**. It holds attention cards (DS §5.3) for corrections, returned items, pending approvals, unsynced and failed records and deadlines, each with its count apart and its action; each card links to the record or the list.
- **Multiple roles.** A user with several roles or projects sees the union of their widgets, grouped by project. A project switcher sits at the top when the user has more than one project.
- **Placeholders.** A widget whose module arrives in a later phase stays in the role table of `widgets.ts` but shows nothing until it is built (after the UAT of 2026-11; until then T1.15's calm "coming later" card, D-100, stood in its place).
- **Layouts.**
  - Phone: one column of cards.
  - Tablet: two columns.
  - Desktop (from 1024 px): the attention list wide on the left with the other widgets under it, and the person's projects as cards in a column on the right for the whole height; a home without project cards gives the other widgets the whole width.

### SCR-010 My Work: Volunteer (General and Both)

Blueprint A4: my projects, my applications (draft, pending, approved), today's distribution, my team, notifications. The Both type also gets the Local দায়ী widgets of SCR-012.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Correction requests, returned applications, pending consent, failed sync, deadline in 3 days | Open record; `application.edit_pending`, `volunteer.consent.accept`, `sync.batch` | 1 (grows) |
| My projects | Assigned projects with deadline and my limit used ("18 of 25") | Open project; `project.view` | 1 |
| My applications | **Built (D-182):** the four tabs of SCR-032 (খসড়া, প্রক্রিয়াধীন, অনুমোদিত, প্রত্যাখ্যাত; D-184) with their counts, each opening its tab, and "সব আবেদন"; the same queries as the own list, also offline | `application.view` (SELF) | 2 |
| New application | Primary button | `application.create` | 2 |
| Today's distribution | Today's assigned beneficiaries, done or remaining, stock summary | Open SCR-033; `distribution.update` | 3 |
| My team | Team members and their draft applications awaiting submission | Open SCR-035; `volunteer.team.manage` | 1 |
| Expenses | My claims and their status | `expense.claim.submit` | 3 |

- **Priority.** phone-first.
- **Bottom tabs.** home, applications, today, notifications, more.
- **Offline.** Widgets come from the local cache, and the offline banner shows the pending count.
- **Hidden from volunteers.** Ratings and categories are never shown (BD-40).

### SCR-011 My Work: Team Member

Blueprint A4: the main volunteer's projects, and the applications the team member created.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Applications returned by the main volunteer, failed sync | `application.edit_draft` (own_created) | 2 |
| Projects | The main volunteer's projects | `project.view` | 1 |
| My created applications | Drafts and their submission state | `application.view` (own_created) | 2 |
| New application | Primary button | `application.create` | 2 |

- **Priority.** phone-first.
- **Submission.** Team members cannot submit. The main volunteer submits their applications (BR-041).

### SCR-012 My Work: Local দায়ী

Blueprint A4: my beneficiaries, today's class, attendance, learning progress, pending updates.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Class updates not yet posted, failed sync, exam assignments if granted | `class.record` | 5 |
| Today's class | Today's class, place and time, attendance not yet taken | Open SCR-034; `class.record` | 5 |
| My beneficiaries | Assigned families with attendance rate and syllabus progress | `application.view` (ASSIGNED) | 5 |
| Learning progress | Syllabus topics covered, as a Progress bar | `class.record` | 5 |
| Exams (only if the RPM granted it) | Scheduled exams | `exam.record` (if_rpm_grants) | 5 |
| Expenses and honorarium claims | Claim status | `expense.claim.submit` | 3 |
| Issues | Issues I raised | `issue.raise` | 4 |

- **Priority.** phone-first.
- **Phase 1.** In Phase 1 only the attention list and the projects list exist.

### SCR-013 My Work: Paid Volunteer

Blueprint A4: assigned beneficiaries, current stage, progress updates, issues, photos.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Stages overdue, issues waiting for me, photos pending upload | `progress.update` | 4 |
| Today's work | Assigned houses or sites with the current stage | Open the construction bulk screen (SCR-080); `progress.update` | 4 |
| Assigned beneficiaries | List with stage badges | `application.view` (PROJECT, read only) | 4 |
| Issues | Open issues I raised, plus a "raise issue" button | Open SCR-070; `issue.raise` | 4 |
| Expenses | Claims | `expense.claim.submit` | 3 |

- **Priority.** phone-first.

### SCR-014 My Work: Official দায়ী

Blueprint A4: tracking of Local দায়ীs, exam schedule, call log, follow-up. O-27: the RPM may grant application approval.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Local দায়ীs with missing class updates, exams due, follow-up calls due, zakat decisions waiting | `dawah.tracking.view`, `zakat.decide` | 4–5 |
| Local দায়ী tracking | Regularity per Local দায়ী (posted, missed days) | Open SCR-091; `dawah.tracking.view` | 5 |
| Exam schedule | Initial and final exams by date | Open SCR-090; `exam.record` | 4 |
| Call log | Calls due and recent calls | Open SCR-092; `call_log.record` | 5 |
| Follow-up | Beneficiaries due for follow-up | `followup.record` | 5 |
| Zakat decisions | Applications waiting for the zakat eligibility decision | Open SCR-089; `zakat.decide` | 4 |
| Approvals (only if granted, O-27) | Reviewed applications awaiting decision | Open SCR-041; `application.approve` (if_rpm_grants) | 2 |

- **Priority.** parity.

### SCR-015 My Work: Project Executive and RPM

Blueprint A4: applications waiting for review and approval, volunteer assignment, regional progress, edit requests.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Waiting applications, with the oldest first and the waiting time (UX-07); pending registrations; edit requests; correction requests from volunteers; needs-verification records | Open SCR-041 or SCR-040; `application.review`, `application.approve`, `registration.approve`, `edit_request.approve`, `application.verify_needs_verification` | 1 (grows) |
| Review queue counts | **Built (D-182)** as the attention item "N টি আবেদন আপনার পর্যালোচনা বা অনুমোদনের অপেক্ষায়" (`applications_waiting`): the submitted and under-review applications for a holder of `application.review`, the reviewed ones for a holder of `application.approve`, each in its own scope, on running projects; the item opens the one that has waited longest. No separate card | `application.review`, `application.approve` | 2 |
| Volunteer assignment | Unassigned areas, volunteers without a project, recent assignments | Open SCR-043; `volunteer.assign_project` (Executive: if_rpm_grants) | 1 |
| Regional progress | Stat cards: applications, approved, distributed or completed against target for my region | `dashboard.project.view` (REGION) | 3 |
| Payments and expenses to verify | Expense claims waiting; payment records to enter (O-24) | `expense.claim.verify`, `payment.record` | 3 |
| My projects | Projects in my region | `project.view` | 1 |

- **Priority.** parity.
- **Bottom tabs.** home, review, people, projects, more.

### SCR-016 My Work: PM

Blueprint A4: project setup and templates, program dashboard, budget, deadlines and closing.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Draft projects not activated, deadlines within 7 days, house-construction final approvals, projects ready to close, overdue documents | `project.activate`, `project.deadline.extend`, `application.approve` (house_construction_only), `project.close` | 1 (grows) |
| Projects | My program's projects by lifecycle (draft, active, closing, closed) with progress | Open SCR-060 or SCR-050; `project.view`, `project.create` | 1 |
| Templates | Master templates and recent copies | Open SCR-097; `project.template.manage` | 1 |
| Program dashboard | Progress-first stat cards for the program | Open SCR-101; `dashboard.program.view` | 3 (full in 6) |
| Budget | Allocated, spent and remaining per project | `budget.view` | 3 |

- **Priority.** parity. Setup actions open desktop-first screens.

### SCR-017 My Work: Department Head and Monitoring Team

Blueprint A4: central dashboard, monitoring control centre, permission panel, work summaries. UX-10 decides the order:
1. Progress first.
2. Then alerts.
3. Then budget.
4. Then the area view.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Work progress | Applications, approved, distributed or completed against target, across all programs | `dashboard.central.view` | 3 (full in 6) |
| Alerts | Monitoring alerts by kind with counts (BD-42) | Open SCR-095; `monitoring.view` | 3 (full in 5) |
| Budget | Program budget buckets | `budget.view` | 3 |
| Area view | Progress by division and district | `dashboard.central.view` | 6 |
| Needs your attention | Pending staff registrations, handovers waiting, merge reversals requested, blocklist proposals | `staff.registration.approve`, `user.handover`, `beneficiary.merge.revert` | 1 |
| My projects | The running projects as cards with their figures; the permission panel, the audit log and the other tools are in the sidebar (the shortcuts card of Phase 1 is gone, UX-27) | Open the session; `project.overview.view` | 1 |

- **Priority.** parity.
- **Phase 1.** In Phase 1 the home shows the attention list and the running projects. The progress block comes with the dashboards.
- **Built (T3.3).** The attention list holds the item "{count}টি সতর্কবার্তা খোলা আছে" (`alerts_open`) for every holder of `monitoring.view` (the global roles, and a PM and an RPM on their own homes): the open monitoring alerts of the sessions the person reaches, opening the alerts list (SCR-117). The Alerts widget by kind stays with the control centre (SCR-095, Phase 5).
- **Built (T3.6, BR-367, D-222).** While the pilot's dummy OTP is on, the home of an Admin, the Department Head and the Monitoring Team shows the notice `DummyOtpBanner` (`apps/web/src/features/home/`) with the end time of the fixed code, from `meta.dummyOtp` of `GET /me/attention`; nobody else is told, and no screen shows the code.

### SCR-018 My Work: Implementer (retired)

Retired with the Implementer role on 2026-11-08 (D-162): the Project Executive implements a safe-water project and works from SCR-015. The table below is kept as the record of what the home was.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | Safe-water applications to review, vouchers to verify, documents due | `application.review`, `voucher.verify`, `document.submit` | 2–5 |
| Safe-water projects | Progress per site | `project.view`, `progress.update` | 4 |
| Documents | My checklist items and deadlines | Open SCR-072; `document.register.view` | documentation module (O-34) |

- **Priority.** parity.

### SCR-019 My Work: Media Team (D-101)

The home of the Media Director, the Media Assistant Director and the members (DECISION_LOG D-101). The work starts with referrals from PMs and RPMs; the team never picks beneficiaries itself.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Needs your attention | New referrals waiting for a decision; works in review; works ready to publish | Open SCR-108; `media.referral.decide`, `media.publication.review` | 2 |
| Counts | By program and overall: referrals, new, in review, in progress, waiting for shooting, in editing, done, published, rejected | `media.work.view` | 2 |
| Works | Beneficiary, program, team, stage, last update, priority, decision | Open SCR-108; `media.work.view` | 2 |
| My portfolio | The member's published works, by production role | `media.work.view` | 2 |

- **Priority.** parity.
- **Phase 1.** The home shows the attention list and the notifications.
- **Built (T2.8b, 2026-10-27).** The home is `/media` for the three media roles (a phone tab of its own), the PM, the RPM and the two global roles (the sidebar's "মিডিয়ার কাজ"): the media items of "needs your attention" (`media_referrals_new`, `media_review_waiting`, `media_sent_back`, `media_on_hold`), the counts overall or of one program, and the referrals with their works, filtered by program, stage, priority and decision in the address; the My Work home's media widget shows the counts and leads there. A member sees only the works they are on. The portfolio is the member page `/media/members/:userId` (SCR-108). No consent is asked (D-137).

### SCR-020 My Work: Finance Team (derived)

This home is derived from blueprint A4, which makes the Finance Team a viewer. The owner may adjust it.

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Budget overview | Budget buckets per program and project | `budget.view` | 3 |
| Ledger and payments | Payments, vouchers and expense claims, view only | `ledger.view` | 3 |
| Reports | Finance exports in CSV and PDF | `export.finance`, `export.list` | 3 |

**Built (T3.2).** The home keeps a placeholder widget; the money is on `/admin/finance` (SCR-087).

- **Priority.** parity.
- **No write actions.** There is no entry, edit or approval for the Finance Team (BD-31).
- **Bank details.** Volunteer bank details are visible under `volunteer.bank`.

### SCR-021 My Work: Procurement Team (derived)

This home is derived from blueprint A4 and Q-46. The team works only on house-construction projects. The owner may adjust it.

**Built (T4.1).** "নজর দিতে হবে" counts the issues given to the person and opens the one waiting longest, and the widget "প্রকল্পের সমস্যা" lists the projects they were added to, each leading to its issue tab (SCR-070), where they also raise one. A member is added to a project in the staff step of its setup by the PM or a global role (D-231, proposed).

| Widget | Data | Action and permission | From phase |
|---|---|---|---|
| Issues to resolve | Issues raised by the team or by paid volunteers | Open SCR-070; `issue.resolve` (own_or_paid_volunteer_issues) | 4 |
| Raise issue | Button | `issue.raise` (house_construction_project) | 4 |
| Applications | House-construction applications, view only | `application.view` | 4 |

- **Priority.** parity.

## 5. Volunteer field screens

### SCR-030 My projects and project rules consent

- **Built (T1.12).** `/my-projects` (from the home, "আমার প্রকল্প" for an active volunteer) lists the running projects with "নিয়মাবলিতে সম্মতির অপেক্ষায়" or "সক্রিয়"; `/my-projects/:projectId` walks the rules part by part (the Local দায়ী part only while dawah is on), each confirmed with "আমি পড়েছি এবং মেনে চলব", then "আমি রাজি এবং এই প্রকল্পে কাজ করতে আগ্রহী" and "সম্মতি দিন"; "প্রত্যাখ্যান করুন" keeps the project waiting; after consent it shows the work facts with the applications counted against the limit. A rules change asks again. The server refuses every project action without the accepted current version.
- **Built (D-225 (1), a closed project, BR-056).** `/my-projects` also lists a closed project the volunteer accepted and was not removed from, with the chip "বন্ধ"; its page says "প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।" and keeps "আমার আবেদন", "প্যাকেট রিসিভ" (when the volunteer has dispatches on it) and "খরচ", without "নতুন আবেদন", "টিম" or "আজকের বিতরণ"; the receive page lists the dispatches with no confirmation and no remaining figure, and the claims read as on any project that no longer runs. A notice's link to the project opens it. Nothing of a closed project enters the phone's offline data set, and the home offers no work on it.

- **Purpose.** Lists the volunteer's projects. Before the first work on a project, the volunteer reads and accepts the project rules (blueprint A6 "rules and consent", guard `consent.accepted`).
- **Roles.** All volunteer types.
- **Priority.** phone-first.
- **Data shown.**
  - For each project:
    - name, program and area
    - role in the project (permission set)
    - deadline
    - application limit used
    - consent state
  - The consent page shows the rules text (bilingual), the version, and an "I agree" checkbox.
- **Actions.**

| Action | Permission |
|---|---|
| View my projects | `project.view` |
| Accept the rules | `volunteer.consent.accept` |
| Decline (the assignment stays pending; the RPM is notified) | `volunteer.consent.accept` |

- **States.**
  - Consent pending: an attention card on the home, and project work blocked with an explanation.
  - Rules changed: consent is asked again.
  - Project closed: read-only.
- **Components.** Card, Badge, Alert, Field (checkbox), Button, Confirm dialog.
- **Layouts.**
  - Phone: a list of cards. Consent opens full screen with a sticky accept button.
  - Desktop: a list and a modal.
- **One project on a phone (2026-11-09, with the redesign of SCR-031).** The name wraps on whole words in a card with the project code and the green "active" mark and the volunteer's work; "new application", "my applications" and "my team" are full-width buttons with icons; the applications sent (with a bar of the limit used), the application window and the limit are tiles. Nothing is cut at 360 px. The bottom tabs give a long label two lines instead of cutting it.
- **The field screen look (UX-27, 2026-12-21).** A project the volunteer works on opens under the green head of a field screen (`FieldHeader`): the way back to the list, the project's name as the heading of the page, its code and state, the volunteer's work, and the applications given against the limit as a ring ("7/50"). Under it stands the one thing to do now as the green main action, 52 px tall and across the width: the day's building where the phone holds houses of the project, else the day's distribution while people wait for a package, else a new application. The other pages of the project (my applications, my team, receive packages, the purchase evidence, the problems, the expense claims, and whichever of the three is not the main action) are buttons two to a row, and the facts stay as tiles; the bar of the limit is gone, since the ring shows it. A project still waiting for the consent shows the head with "নিয়মাবলিতে সম্মতির অপেক্ষায়" and the rules under it. The new application and the application's own page keep their way back above the page's heading.
- **Phase · task.** 1 · T1.12. **API.** tags projects, volunteers.

### SCR-031 New application with NID lookup

- **Purpose.** Create a beneficiary application in the field, offline or online. Steps (DS §6.4, §6.3; BD-01 to BD-04, BD-06, BD-13, BD-48):
  1. Identify the beneficiary by NID or birth registration, or, where the project takes an application without an identity document (D-172), start from the name.
  2. Auto-fill the known data and lock the identity fields.
  3. Fill in the project form.
  4. Save as a draft or send to the office.
- **Roles.**
  - Volunteers, General and Both.
  - Team Members, who can save drafts only.
  - RPM and Project Executive.
- **Priority.** phone-first.
- **Data shown.**
  - Project and form version.
  - Identity step and lookup result.
  - Form sections, one per screen on phones.
  - Photos with metadata.
  - Limit used ("18 of 25") and deadline.
  - Duplicate and blocklist alerts.
- **Actions.**

| Action | Permission |
|---|---|
| Lookup by NID or birth registration (online only) | `beneficiary.lookup` |
| Start without an identity document (only where the project asks it "if they have one"; works offline) | `application.create` |
| Create draft (works offline, client_uuid) | `application.create` |
| Edit draft | `application.edit_draft` |
| Take or choose photos (source per project, UX-11) | `file.upload` |
| Send to office | `application.submit` (workflow) |
| Request correction of a locked field | `beneficiary.correction.request` |

- **States.**
  - Offline: lookup is disabled and a note says the number will be checked on sync.
  - Blocked beneficiary: stops the application (BD-06), with no reason shown to volunteers.
  - Possible duplicate: a warning, the volunteer may continue (BD-04).
  - Own mobile number: an inline error (BD-03).
  - Limit reached or deadline passed: submission is blocked with an explanation (BD-16).
  - Draft autosaved.
  - Photos pending upload.
  - Project closed: creation is hidden.
- **Components.** Field (all types), Form renderer, Alert, Step indicator, File upload, Photo tile, Button, sticky action bar, Offline banner.
- **Layouts.**
  - Phone: the identity step, then one section per screen with next and back, and a sticky "save" and "send" bar.
  - Tablet: the same in a 720 px column.
  - Desktop: all sections on one page with a section index on the left. Officials entering from the office use this layout.
- **Built in T2.5** at `/my-projects/:projectId/apply` (`features/applications/ApplicationFormPage`): the lookup with the auto-fill and the locked identity of a known person, the form of the project's published version for the volunteer audience, the draft saved when the first part is done (photos join after that), the send with the number, the limit and the closing date, the team member's draft without a send. Offline comes with T2.7.
- **Built in T2.6.** The server refuses a new application beyond the volunteer's limit, outside the window (until the PM extends it with a reason), from a blocked volunteer, for a blocked person and for a second application of the same person in the project, and the page shows its message; the project's "applications left" reads the live count the limit itself uses.
- **Built in T2.4d (D-133).** The form fills its defaults when it opens (a new form only, never a stored one), shows a read-only answer locked, works out conditional values and formulas as the answers change (a number with up to two decimals, an amount in taka, a text result by its label), gives a counted group as many rows as its number (a lower number asks before it removes filled rows), takes a number table one whole number per box (each box named by its row and column), and repeats an earlier answer in a question's text in the reader's language. The server writes the read-only answers itself and refuses rows that do not match their count at submission.
- **Phone redesign (D-166, UX-26, 2026-11-09; approved by the owner on a clickable mockup).** Each part is a card; a bar under the header shows the parts as segments with "অংশ x / y" and the draft's "saved" mark; the actions sit in a bar at the thumb above the bottom tabs, with the message of a problem in it. A short choice (up to 8 options, each up to 24 letters, no "other" text) is a set of large buttons (up to three single options side by side) or chips; a select opens a sheet from the bottom with nothing to type, so no keyboard opens, and each lower address level opens by itself once the one above is chosen. After the last part a "যাচাই" step lists every answer by part with a "বদলান" button back to that part, and the send is there. The lookup shows the kind as two buttons and its answer as a card (a known person in green with the BEN number, a new person dashed). The sent screen shows a large mark, the application number and "another application" first. Desktop keeps one page with every part.
- **Built (D-172, the answers follow the project).** The form reads the project's identity rules (`identityRules` of the project read, or of the project the phone holds when there is no network; a read without them asks both, as before). Where the project asks the document "if they have one", the identity number question has no required mark, says "থাকলে দিন।" under it and passes empty; where the mobile may be left out, the mobile question does the same with "নম্বর না থাকলে ফাঁকা রাখুন, যোগাযোগ হবে স্বেচ্ছাসেবকের মাধ্যমে।". The line is added after the question's own help text, and a locked answer shows none. An answer that is given is checked as before, and every other question is unchanged. The same holds for a draft opened again, online and offline.
- **Built (D-172, the start without a document).** Where the project asks the document "if they have one", the identity card keeps the lookup by number and shows under it, in a part of its own, the line "এই প্রকল্পে পরিচয়পত্র না থাকলেও আবেদন নেওয়া যায়। নম্বর থাকলে উপরে লিখে খুঁজুন।" and the secondary button "পরিচয়পত্র নেই, নাম দিয়ে শুরু করুন". The button opens the form for a person without a number: nobody is looked up, the identity question is empty, free and not asked for, the name and the other identity answers are typed, the draft is saved at the first part as for a new person, and the send ends on the usual result (or the waiting text, when the office holds the entry). In a project that requires the document, or whose read carries no rules, neither the line nor the button is there. The start works the same without network: the rule comes from the project the phone holds, the entry waits in the sealed outbox and goes like any offline application. A number typed into such a form is the server's to judge; a refusal that is about the number (a blocked person, a person who already applied in the project, the lookup limit outside the area, a missing number where the project requires one) is said in the form's message and under the identity question until that answer is changed.
- **Built (D-172, the people already here under the name).** "পরিচয়পত্র নেই, নাম দিয়ে শুরু করুন" now opens, in the same part of the card, the region "নাম দিয়ে খোঁজা" (`NameMatch.tsx`): the volunteer types "নাম", "পিতা বা স্বামীর নাম", picks the union with the address picker of the form (division, district, upazila, union) and types "গ্রাম", then presses "খুঁজুন" (`POST /beneficiaries/match`). The list "এই নামে আগে আছেন" shows each person in a row: the name, "পিতা/স্বামী: …" and "গ্রাম: …" as the profile writes them, "সাহায্য পেয়েছেন: 2024, 2025" where the person was helped, "প্রকল্প: …" for those of the person's projects the volunteer works on, and "ইনিই"; for a person who cannot be picked here (on the block list, or already applied in this project; the screen is not told which) "ইনিই" is disabled under one neutral line, "এঁকে এখানে বেছে নেওয়া যাবে না; অফিসে জানান।". Past five people the line "এই নামে আরও মানুষ আছেন" says there are more, never how many. The step is offered only where the project asks the document "if they have one". Under the list "এঁদের কেউ নন, নতুন মানুষ"; when nobody is found, "এই নামে আগে কেউ নেই" and "নতুন মানুষ হিসেবে শুরু করুন". "ইনিই" starts the form with the person bound: the name and the father's or husband's name as the profile writes them, locked as a known person's are, the address and the village filled and free, the document question free (a number typed there stays in the application). A new person starts the empty form as before. A union outside the project's areas is answered "এই ইউনিয়ন প্রকল্পের এলাকার বাইরে। প্রকল্পের এলাকার একটি ইউনিয়ন বেছে নিন।" (the picker offers every union; the server decides). The rows live in the screen's memory only; the draft keeps only the pick token, good for seven days; a draft that reaches the server later is taken and waits for the office's verification with the picked person as the one to compare, and "আমার আবেদন" shows it as waiting. On the volunteer's own record the "পরিচয়পত্র নেই" chip and the volunteer in the place of the mobile follow what the volunteer typed, not the profile's document or mobile. Without network the lookup is left out: the form starts at once under the line "সংযোগ নেই, তাই আগের নাম মেলানো যাচ্ছে না; অফিস পরে মিলিয়ে দেখবে।", and the draft tells the server so. English: "Search by name", "Already here under this name", "This is the person", "None of them: a new person", "Nobody is here under this name yet", "Start as a new person", "This person cannot be chosen here; tell the office.", "More people are here under this name", "No connection, so the names already here cannot be checked; the office will check them later."
- **Phase · task.** 2 · T2.2 (lookup), T2.4 (renderer), T2.5 (create, submit), T2.4d (form logic), T2.7 (offline). **API.** tags beneficiaries, applications, files, sync.

### SCR-032 My applications and application detail

- **Purpose.** The volunteer's own applications by status, and a read view of one application with its step timeline.
- **Roles.** Volunteers and Team Members (own_created). Paid Volunteers see project applications read-only, through SCR-013.
- **Priority.** phone-first.
- **Data shown.**
  - Tabs: draft, pending (submitted, under review, reviewed, waitlisted), approved, rejected.
  - Each card shows:
    - beneficiary name and app number
    - project and village
    - status badge
    - sync badge
  - The detail shows:
    - answers, without official-only sections
    - photos
    - Step / timeline of states, without official actor names (DS §5.18)
    - correction requests
    - the rejection reason where policy allows
- **Actions.**

| Action | Permission |
|---|---|
| View own applications | `application.view` (SELF) |
| Edit draft | `application.edit_draft` |
| Edit pending (before review) | `application.edit_pending` |
| Delete draft or pending (an application already sent asks with a line that the office will not see it either) | `application.delete_pending` (workflow) |
| Send to office | `application.submit` (workflow) |
| Update an unlocked field | `application.update_unlocked_field` |

- **States.**
  - Empty per tab.
  - Pending sync per card.
  - Blocked volunteer: a notice, and own applications are hidden (BD-06).
  - Transferred applications disappear from the old volunteer's list (BD-07).
- **Components.** Tabs, Table (card list), Badge, Step / timeline, Form renderer (read), Photo tile, Button, Confirm dialog.
- **Layouts.**
  - Phone: a list, then a full-screen detail.
  - Tablet: a list with a drawer.
  - Desktop: the list and the record as two pages (built in T2.5; a split view may follow).
- **Built in T2.5** at `/my-applications` and `/my-applications/:applicationId` (`features/applications/{MyApplicationsPage,ApplicationDetailPage}`): the tabs by state with counts, the record with the answers without the official sections, the steps without the officials' names, the office's message of a rejection, the send and the edit of a draft. The sync badge comes with T2.7, the correction requests with T2.6.
- **Built in T2.6.** An answer the office opened for correction shows "নতুন উত্তর দিন" on the record (`features/applications/UnlockedAnswer.tsx`: the question through `FieldInput`, starting from the previous answer) with "পাঠান"; the home counts it (`unlocks_to_fill`); a sent value waits for the office's check. After a transfer the application leaves the old volunteer's list, who gets a message with the count only, and the new volunteer finds it with its whole history.
- **Phase · task.** 2 · T2.5. **API.** tag applications.

### SCR-033 Today's distribution (bulk)

- **Purpose.** The distribution-day screen (blueprint B5, A8.1; BD-21 to BD-23). Pattern: DS §6.1.
- **Roles.** Volunteers (General and Both), RPM and Project Executive.
- **Priority.** phone-first.
- **Data shown.**
  - Header: project, date, area.
  - Stats: assigned, done, remaining, photos pending.
  - Stock summary: received, distributed, remaining, damaged.
  - List of approved beneficiaries in the volunteer's assignment.
  - For each row:
    - item state
    - photo state
    - sync state
- **Actions.**

| Action | Permission |
|---|---|
| Receive stock (dispatch receipt) | `stock.receive` |
| Mark distributed (per row or in bulk) | `distribution.update` |
| Edge state per row: absent, later, not distributed, shortage, damaged or lost, partial, death or relocation (BD-23) | `distribution.update` |
| Take photo or group photo (photo rule per project) | `file.upload` |
| Finish today, with stock reconciliation | `distribution.update`. Officials reconcile with `stock.reconcile` |

- **States.**
  - Offline: everything works and the pending counter is visible.
  - Required photo missing: the row cannot be marked done.
  - Unbalanced stock: finishing needs a reason, and a monitoring alert is raised (BD-22).
  - Approved data changed on the server: the server value wins, with a notice (BD-48).
- **Components.** Card/Stat, Progress bar, Bulk-update list row, sticky bulk action bar, File upload (camera), Photo tile, Alert, Confirm dialog, Offline banner.
- **Layouts.**
  - Phone: stats strip, chips, a list of rows, and a sticky bulk bar.
  - Tablet: two-column rows.
  - Desktop: a table with the same columns, used by officials in the office.
- **Phase · task.** 3 · T3.1. **API.** tags activities, files, sync.
- **Built (T3.1, the volunteer's part).** Two pages of a distribution project, linked from the project page (`/my-projects/:projectId`) once the phone holds its data set, and from the home's "আজকের বিতরণ" widget:
  - **The field screen look (UX-27, 2026-12-21).** Both pages open under the green head with the way back to the project. On "আজকের বিতরণ" it says how many people are left ("বাকি 2 জন") and shows the people done of the day's people as a ring, counted from the phone's own rows, so it is right without network. Each waiting person is a card with one large green main action: "পেয়েছেন", or "পেয়েছেন, ছবি তুলুন" where the photo rule asks a photo of each person, which then opens the camera in the same press (a camera closed without a photo leaves the row chosen with its photo still asked, and the same button opens the camera again). "আসেননি" and "পরে নেবেন" stand beside each other under it, and the other outcomes stay in the menu "আরও কাজ". The rows kept today show the time they were kept. On "প্যাকেট রিসিভ" the ring shows the dispatches received of those sent, and "রিসিভ নিশ্চিত করুন" is the green main action of its card. No rule, outcome or step changed.
  - `/my-projects/:projectId/receive`: each dispatch the office sent, confirmed once with the number that arrived, the day it arrived and the planned distribution day (a shortfall asks its reason), and below it the volunteer's stock account with the packages left at the end, changed until the office checks it. Without network the page shows the dispatches of the last sync and no confirmation.
  - `/my-projects/:projectId/distribution`: the approved applications still waiting for a package, from the phone's data set only, so it opens offline. Each row takes "পেয়েছেন" at once or another outcome from its menu, and opens what that outcome asks: a reason, the day the person will come, the items of a partial package, what became of the person, and the photos of the project's rule through the in-app camera. Several rows take "পেয়েছেন" together. On a gathered distribution the day's group photo is taken once on the page. One save keeps every changed row in the phone's outbox; a row that lacks what its outcome asks keeps the whole save back and opens. A row saved today whose outcome leaves the application waiting (later, absent, shortage, damaged or lost, partial) keeps the application in the waiting list with "আজ: <outcome>" and the row's sync state beside the name (an older row not yet sent shows its outcome alone); a row that hands the whole package over, or reports a death or relocation, moves the application to "এই ফোনে সংরক্ষিত" with its sync state (D-225 (4), BR-373). An application that already has a damaged or lost row, from an earlier day or today, is not offered that outcome again (D-209), and a row the server refuses because no package is left in the volunteer's hands shows the server's reason (D-208).
  - Officials work on the office's distribution tab, not on these pages.
- **Built (T3.1, the office's part).** The tab বিতরণ of a session (`/admin/projects/:projectId/distribution`, `admin/projects/distribution/`), for whoever lists projects; the server limits every figure and action to the caller's areas:
  - "প্রকল্পের মোট হিসাব": sent, received, distributed, remaining, damaged and the difference of the volunteers the caller reaches, with "হিসাব মিলেছে" or "হিসাব মেলেনি · n".
  - "স্বেচ্ছাসেবকদের মজুদের হিসাব": a row per volunteer (a card on the phone) with the same figures and the remaining figure the volunteer gave ("এখনো জমা হয়নি", or the number with "যাচাই বাকি" or "যাচাই হয়েছে").
  - "পাঠানো মাল": the dispatches, newest first, with "রিসিভের অপেক্ষায়" or the number received, and "আরও দেখুন" for the next page.
  - For an RPM or a Project Executive: "মাল পাঠান" while the project is active (a volunteer who accepted the project's rules, the number, the day, and the courier office filled from the volunteer's profile and changeable, or, when the profile has none, from the volunteer's last dispatch on the session with "আগের বার এই ঠিকানায় পাঠানো হয়েছিল"; without one the server takes the profile's or refuses); "যাচাই করুন" on a remaining figure not yet checked, while active or closing, which settles those packages; and, while active, "বিতরণ লিখুন" for a volunteer: one of the volunteer's applications still waiting for a package, its outcome and what the outcome asks. A row written there carries no photo of a distribution, so the application completes once the photos of its rule are uploaded. "নষ্ট বা হারানো" is offered under the volunteer's rules (D-225 (3), BR-341): a reason and at least one photo of the damage chosen on the computer ("নষ্ট বা হারানো মালের ছবি"), once per application; the photos go up after the row is written ("ছবি পাঠানো হচ্ছে…"), and one that does not go is sent again from the dialog or added later from the alert ("বিতরণ লেখা হয়েছে, কিন্তু ছবি যায়নি। …"); the row is written once and names the official on whose behalf it was. The outcome menu leaves out damaged or lost for an application that already has such a row (D-209).
  - The close of the project ("প্রকল্প বন্ধ করুন") refused for an unbalanced stock account shows the server's message with the difference and asks "হিসাব না মেলার কারণ" beside the close's own reason; the close is then sent again with both.

### SCR-034 Today's class (bulk)

- **Purpose.** The Local দায়ী posts the daily class: attendance per family member with absence reasons, and the topics taught from the syllabus (blueprint A9, BD-26; family attendance O-11).
- **Roles.** Local দায়ী, and Both volunteers on their dawah assignments.
- **Priority.** phone-first.
- **Data shown.**
  - Header: class, date, place.
  - Syllabus topic picker.
  - A list of assigned families. Each family expands to its members, each with present or absent and a reason.
  - Totals: present, absent, not yet marked.
- **Actions.**

| Action | Permission |
|---|---|
| Mark attendance (per member or "all present") | `class.record` |
| Record topics taught and learning notes | `class.record` |
| Class photo (if required by the project) | `file.upload` |
| Raise an issue | `issue.raise` |

- **States.**
  - No class scheduled today: an empty state.
  - Offline: works fully.
  - Late posting: an attention item for the Official দায়ী's tracking (SCR-091).
- **Components.** Bulk-update list row (expandable), Field (select, radio), Card/Stat, sticky bulk bar, Offline banner.
- **Layouts.**
  - Phone: the list with expandable families.
  - Desktop: a table with member columns.
- **Phase · task.** 5 · T5.1. **API.** tags activities, sync.

### SCR-035 My team

- **Built (T1.12).** `/my-projects/:projectId/team` for a General or দাঈ-স্বেচ্ছাসেবক volunteer working on the project: the members with their own consent state, remove; the volunteers registered with the caller as reference (name only) to add. A member works only after their own consent and while the main volunteer's assignment lasts.

- **Purpose.** The main volunteer adds Team Members registered with the main volunteer's NID as reference. They see and submit the team's drafts (blueprint A5 "teams"; BR-041).
- **Roles.** volunteer_general and volunteer_both (Local দায়ী only if type Both).
- **Priority.** phone-first.
- **Data shown.**
  - Team members with their status.
  - Drafts created by each member, waiting for submission.
- **Actions.**

| Action | Permission |
|---|---|
| Add or remove a team member | `volunteer.team.manage` |
| Review and submit a member's draft | `application.submit` (workflow) |
| Edit a member's draft before submission | `application.edit_draft` |

- **States.**
  - No members: an empty state with "add member".
  - Member pending approval.
- **Components.** Table (card list), Badge, Button, Confirm dialog.
- **Layouts.**
  - Phone: a list.
  - Desktop: a table.
- **Phase · task.** 1 · T1.12 (team), 2 · T2.5 (draft submission). **API.** tag volunteers.

## 6. Official screens

### SCR-040 Registration approval queue

- **Purpose.** Review volunteer and staff registrations: approve, reject, or request a correction (blueprint A5 "verification and approval").
- **T1.10.** Narrowed in T1.10 (O-67): the page keeps only the staff registrations; volunteer registrations live in the volunteer tab under the "pending" state, and old volunteer links redirect there. Edit requests keep their own page.
- **Officials' requests (D-147, built 2026-11-03).** A third tab "অফিসিয়ালের অনুরোধ" (`StaffEditRequests.tsx`, `?tab=staff-edits`) for the Department Head and the Monitoring Team: the official, the detail, the value now beside the new one and the reason; approve or refuse with a reason (`staff_edit_request.approve`); a decider's own request shows "আপনার নিজের অনুরোধ" without buttons, and its count stands above the tabs.
- **Roles.**
  - Volunteers: Department Head, Monitoring Team, PM, RPM and Project Executive.
  - Staff: Department Head and Monitoring Team only.
- **Priority.** parity.
- **Data shown.**
  - Queue: name, type, district, submitted date, and waiting time.
  - Detail: all registration fields, with NID and the NID photo under `volunteer.identity` and bank details under `volunteer.bank`.
  - Duplicate checks: the same NID or mobile among volunteers, and whether the person is also a beneficiary (O-20).
- **Actions.**

| Action | Permission |
|---|---|
| Approve volunteer registration | `registration.approve` |
| Approve staff registration and assign a role | `staff.registration.approve` |
| Request correction | `registration.request_correction` |
| Reject with reason | `registration.approve` |

- **States.**
  - Empty queue.
  - Already decided by someone else: the stale-version notice.
- **Components.** Table, split view, Badge, Field (read), Photo tile, Confirm dialog with reason, Alert.
- **Layouts.**
  - Phone: cards, then a full-screen detail with a sticky approve or reject bar.
  - Tablet: a drawer.
  - Desktop: a split view.
- **Phase · task.** 1 · T1.9. **API.** tag registration.
- **Built (T1.9).** `/admin/registrations` in the admin area (`apps/web/src/admin/registrations/`; plan `docs/plans/2026-10-12-1541-feat-registration-approval-handover-plan.md`, U13), open to the Department Head, Monitoring Team, PM, RPM and Project Executive: the pending registrations in scope (name, kind and type, status, district, submitted) and, for the edit approvers, a tab of edit requests with who asked, the field, the new value and the reason (approve, or refuse with a reason). The detail `/admin/registrations/{userId}` shows the details with the address names, the photos streamed by the API (a hidden NID or bank value reads "not visible to you"), the correction rows and the actions: approve (not while blocklisted or in correction), ask for corrections (checked fields and one note), reject with a reason, blocklist or lift with a reason (PM, RPM and the global roles), and for an official the staff decision with a role. Not yet: the split view and the stale-version notice (the decisions are guarded by row locks on the server), filters and paging beyond 100 rows (the volunteer tab of T1.10 takes the list over). Tests `registrations.test.tsx`, `apps/web/e2e/registration.spec.ts`.
- **Paged (2026-11-23).** The pending staff registrations, the volunteers' edit requests and the officials' own requests are read 50 rows at a time: the first page asks for the count of the whole list, which the counts above the tabs show, and "পরের পাতা" ("আরও দেখুন" on a phone) reads the next page by its cursor, with "{total}টির মধ্যে {shown}টি দেখানো হচ্ছে" beside it; a cursor belongs to the person it was given to.

- **After the Phase 1 and 2 UAT (2026-11-24).** A volunteer waiting for approval reads "অনুমোদনের অপেক্ষায়" everywhere (the list, its chip and count, the profile, the registrations), and a registration the office rejected is counted and filtered apart as "প্রত্যাখ্যাত" (`state=rejected`: a closed account never approved), so "বন্ধ" counts only accounts closed after approval. The registrations page's tab of the officials reads "কর্মীর নিবন্ধন" with a link to the volunteers waiting in the volunteer tab; the registration history names who asked each correction and when; a volunteer with one field to correct answers and submits again in one press ("উত্তর দিয়ে জমা দিন"), and their home says the correction is theirs to make while one is open. A new official's Job ID is checked against the officials the creator sees before the second step opens (the save checks it again). "অ্যাডমিন" is spelled one way.

### SCR-041 Application review list and detail

- **Built (UX-27, the open application beside the list, the head and the bar of the moves).** From a screen 1200 px wide, which leaves about 900 px of content beside the sidebar, a press on a row's name opens the application in a panel beside the list (`ApplicationPanel.tsx`), named by the address (`?open=<id>`), and the list keeps the person, the score and the state, the open row marked by a green edge; another filter or page closes the panel. The panel stays in view while the list scrolls: a bar with "পুরো আবেদন খুলুন" (the record's own page) and "বন্ধ করুন", the compact green head (the initial, the name, the state chips, the number), the area and the wait from the row, the facts of the record, the score as a bar, the signals, and at its foot the moves the official may make now. A press for a new tab, and every press on a narrower screen, opens the record's page as before. On a phone a row is a card: the person and the number, the state chips, the score as a bar, the area and the wait in one quiet line. The record's page opens with the green head (`ProfileBanner`: the initial, the name, the state chips, the number) in place of the title and the state line; the card "আবেদনের তথ্য" holds the remaining facts with the PDF, the media referral and "উত্তর সম্পাদনা"; the score card draws its total as a bar. The moves (`DecisionBar.tsx`: the same buttons, dialogs, confirmations and refusals as before) stand in a bar that stays at the bottom of the screen (`FormBar`), in the order of the cycle: the move forward first as the dark button (the verification, for an entry that waits for it), the others outlined, the endings in the error colour; on a phone the main move spans the width. No rule, permission or request changed. Not built: status tabs with their counts, because the list has no read of the counts per state.
- **Built (D-172, the earlier help at review, BR-307).** Below the signals of the record, a card "আগে কতবার সাহায্য পেয়েছেন" (English "Help received before") shows the person's help by their other applications and those a merge left on a profile retired into them, as the profile's help does (`HelpHistory.tsx`, the same component): the total, since which year, this year, the marks "এক বছরে একাধিকবার" and "একই প্রকল্পে একাধিকবার", and the years newest first with each project the viewer sees and "অন্য প্রকল্পে N বার" for the others; "এর আগে কোনো সাহায্য পাননি।" when there is none. The application itself never counts as its own earlier help. Only for a role with the application history class (`helpedBefore`; the volunteer who brings the application and every other role get no card).
- **Built (D-172, a person without a document or a mobile).** A row of the list and the record's state line show the chip "পরিচয়পত্র নেই" where the person's profile holds no identity document (`hasDocument` false), and the list the chip "স্বেচ্ছাসেবকের মাধ্যমে যোগাযোগ" where it holds no mobile (`hasMobile` false); on the record the same chip stands in the place of the mobile answer. Neither shows before a profile is bound or for a reader the server tells nothing (`null`). An entry that waits because its person looks like a blocked one (flag `blocked_name_match`) shows, as an error alert on the record and in the verification dialog, "নাম, পিতা বা স্বামীর নাম আর গ্রাম একজন ব্লক করা ব্যক্তির সাথে মিলে গেছে। মিলিয়ে দেখে সিদ্ধান্ত নিন।", with a link to that person's profile in the dialog; "তৈরি করুন" then makes a new person, and the record's own button rejects the entry. An entry that waits for another reason is compared by the server when "তৈরি করুন" is pressed: on a match (409 `application.verify_blocked_match`) no profile is made, the dialog stays open, reads the record again and shows the same line with the link to the matched profile, and a second press makes the new person. Both chips are `components/PersonMarks.tsx` (the kit's `Chip`), used by the beneficiary tab, the profile, the duplicate comparison and the Media Team's referral too.
- **Built (D-174, whose name stands beside the person).** Among the answers of the record, the question of the father's or husband's name is labelled "পিতার নাম" (English "Father's name") or "স্বামীর নাম" ("Husband's name") where the record knows the relation (`guardianRelationCode`: the bound profile's, else the application's own answer), and keeps the form's own label otherwise (`AnswerList`'s `guardianRelation`). The record carries the relation only to a reader with the personal-details class (`beneficiary.profile_detail`).
- **Purpose.** The officials' main work screen. Review, score, waitlist, approve or reject applications; unlock fields; see the timeline and change log. Blueprint A7; BD-04, BD-17, BD-18; UX-07 (stuck approvals). Pattern: DS §6.2.
- **Roles.**
  - Project Executive: review, with approve if_rpm_grants.
  - RPM: review and approve.
  - PM: house construction final approval.
  - Official দায়ী: if granted (O-27).
  - Department Head and Monitoring Team: everywhere.
  - Procurement Team and Media Team: view only, where their scope allows.
- **Priority.** parity.
- **Data shown.**
  - List columns:
    - app number, beneficiary name, village and union
    - volunteer
    - status badge
    - waiting time
    - priority score
    - duplicate flag
    - photo state
  - Filters: project, status, area, volunteer, score range, flags, waiting more than N days.
  - Quota bars per area above the list (BD-17).
  - Detail: header, signals, score breakdown, answers including official sections (`application.official_section`), photos, timeline and change log.
- **Actions.**

| Action | Permission |
|---|---|
| View | `application.view`, official sections `application.view_official_section` |
| Send for approval in one press (the start of the review recorded on the way, D-184); answer the review checklist | `application.review` (workflow) |
| Edit answers during review | `application.review` (workflow) |
| Approve | `application.approve` (workflow; comment required against the score order) |
| Waitlist, with reason; pull from waitlist | `application.waitlist` (workflow) |
| Reject, with reason | `application.reject` (workflow) |
| Link or reject a needs-verification record | `application.verify_needs_verification` (workflow) |
| Unlock a field on an approved application | `application.unlock_field` |
| Confirm or turn down a death or relocation reported on the distribution day, or set a confirmed one back, with a reason (D-206, D-210) | `beneficiary.status.confirm` |
| Transfer applications to another volunteer | `application.transfer` |
| Export the list | `export.forms` |

- **States.**
  - Empty queue: "nothing waiting".
  - Stale version (412).
  - Closed project: read-only (BD-20).
  - Quota exceeded: a warning tone on the quota bar.
  - Zakat fund project without an eligible zakat decision: the approval is refused with the guard's message (`zakat.eligible_if_zakat_fund`).
  - Offline: read from cache, actions disabled.
- **Components.** Table with filters, search and pagination; split view; Badge; Progress bar (quota, score); Alert (signals); Form renderer (read); Step / timeline; Photo tile; sticky action bar; Confirm dialog with reason; Modal (field unlock); Drawer (filters).
- **Layouts.**
  - Phone: cards with status, waiting time and score; filters in a bottom sheet; full-screen detail with a sticky approve, waitlist and reject bar.
  - Tablet: a compact table with the detail in a drawer.
  - Desktop: a split view with the list on the left and the detail on the right; keyboard selection (T2.5 built the list and the record as two pages).
- **Built in T2.5** at `/admin/projects/:projectId/applications` and `/admin/applications/:applicationId` (`admin/applications/{ApplicationsPage,ApplicationReviewPage}`): the list with the search, the status, area and flag filters in the address, the page numbers, the waiting time, and the bulk review start and approval of the ticked rows (one request, a result per row); the record with the signals (public entry, existing or repeated identity, the family duplicates), the answers including the official sections, the full-form edit under review, the steps with their actors and texts, the change log, and the moves of `availableActions`: review, send for approval, approve, reject (the office's reason and the volunteer's message), return from rejection, refuse a public entry, delete. The score, the quota bars, the waitlist, the field unlock, the transfer and the export come with T2.6. D-184 (2026-11-18): no "রিভিউ শুরু" button; "অনুমোদনের জন্য পাঠান" moves a submitted application in one press, and the official edits a submitted application too, the first change starting the review; the review checklist card (`ReviewChecklist.tsx`) under the signals answers each item "ঠিক আছে" or "সমস্যা আছে" with a comment, with who and when, read only for a caller who may not review; the list's bulk actions are "অনুমোদনের জন্য পাঠান" and "অনুমোদন করুন", and "এই তালিকার সব …টি বাছুন" chooses the whole filter (at most 1000), sent fifty at a time with the progress; the setup drawer of the application form holds the checklist items and the switch "সব বিষয় দেখা না হলে অনুমোদনের জন্য পাঠানো যাবে না".
- **Built in T2.6 (score, quotas, waitlist).** The list shows a "স্কোর" column and offers the order "স্কোর বেশি আগে" (kept in the address as `sort=-score`) once a score exists; a form without points shows neither. Above the list, "এলাকার কোটা" shows each district or union quota with "লক্ষ্য · এসেছে · অনুমোদিত", a bar of the approvals against the target and "কোটা পূর্ণ" in the warning tone when full; each area the project weighs by has "পরেরজনকে আনুন (area)", an area without its own target once the list is filtered to it, and a project without quotas one "পরেরজনকে আনুন" (one request under an idempotency key; the notice names the application number pulled). The record shows the score breakdown (each part with its points and the total against the most it could reach, the score never deciding by itself) and the moves "অপেক্ষমাণ তালিকায় রাখুন" (with the office's reason) and "অপেক্ষমাণ তালিকা থেকে অনুমোদন"; a decision the record's `decisionHints` mark asks the comment before it is sent ("কেন স্কোরের ক্রম ভেঙে সিদ্ধান্ত নিচ্ছেন?", "এই এলাকার কোটা পূর্ণ। তবু কেন অনুমোদন দিচ্ছেন?"), and a 422 `workflow.comment_required` the screen did not foresee opens the same box with the reasons the server named.
- **Built in T4.2 (self-reliance, part 1).** On a record with a zakat assessment the card "যাকাতের হিসাব" (`ZakatPanel.tsx`) shows the total assets, debts and net assets, the nisab in force with the date it took effect (once decided, the nisab kept on the application), the system's proposal, the decision with who and when and its comment, and the implementing officer and the approving আলেম named from the assignments; only the project's own Official দায়ী of the area sees "যাকাতের সিদ্ধান্ত দিন" (later "সিদ্ধান্ত বদলান", until the approval), which opens `ZakatDialog.tsx` (eligible or not, an optional comment); without a nisab the card says so and offers no decision. A zakat-funded project refuses the approval with the guard's message until the decision is "যোগ্য". Under it the card "সরেজমিন পরিদর্শন" (`VisitsPanel.tsx`) lists each field visit (who and when, the recommendation as a chip, what they found, the photos); an official the visit permission reaches presses "পরিদর্শন লিখুন" while the application is under review or reviewed, chooses the recommendation and writes what they found (`VisitDialog.tsx`), then adds photos in the next step, and adds photos later to a visit of their own with "ছবি যোগ করুন". The office's steps list a visit as "সরেজমিন পরিদর্শন" with its comment; it never becomes the current step. Neither card reaches a volunteer.
- **Built in T4.2 (self-reliance, part 2).** On an approved self-reliance application the card "পরিবারের দায়ী" (`DaeePanel.tsx`) names the family's Local দায়ী with the day they took it, or says none is given; an official whose `daee.assign` reaches the application presses "দায়ী দিন" ("দায়ী বদলান" once one teaches) and chooses in `DaeeDialog.tsx` among the project's দায়ী volunteers of the area, each line with the kind, the gender and the families taught now; for a female beneficiary a male দায়ী (or one with no gender) is shown but cannot be chosen, its line ending "মহিলা উপকারভোগীর জন্য মহিলা দায়ী লাগবে". The card "পরীক্ষার ফল" (`ExamResults.tsx`) shows the beneficiary's latest final result, which decides, and a table "উপকারভোগীর পরীক্ষার ফল" with the columns "প্রাথমিক" and "সমাপনী" side by side (only the beneficiary sits the exams; the family attends the classes, D-228), each listing the sittings oldest first with pass or fail, the marks and who held it on which day, so a failed final and its retake stand one above the other. The project's Official দায়ী, or the family's Local দায়ী with the exam duty, presses "ফল লিখুন": `ExamDialog.tsx` names the beneficiary ("উপকারভোগী: নাম") and asks which exam (the initial first, then the final), the day (not after today), pass or fail and the optional marks, and keeps one client id while open. The beneficiary's 360° profile shows the same table per project under "পরীক্ষার ফল" with the application history. Both cards work at 360 px.
- **After the Phase 1 and 2 UAT (2026-11-24).** The list keeps its page number in the address (`page=`, each page a step of the history, so the back button returns to it; a page past the counted range goes by a cursor held in memory), and a link that brings a search (`?q=`) starts the list with it, after which the term leaves the address; the bulk bar holds its place with "একসঙ্গে কাজ করতে সারিতে টিক দিন" before the first tick, so a tick never moves the rows; the dialog of "পরেরজনকে আনুন" names who comes next ("এবার আসবেন: নাম (নম্বর), স্কোর …", read from `GET /projects/{projectId}/waitlist/next`, nothing held) or says nobody waits, and a pull into a full quota asks its comment at once. The lookup field searches on Enter (the phone keyboard's go key), and names a woman "মহিলা" as the form's option does.
- **After the Phase 1 and 2 UAT, answers and entries (2026-11-24).** An answer opened for correction starts empty for the person who gives the new value, the old answer written above it; sending a new value back asks the office's reason and the message for the person who gave it ("স্বেচ্ছাসেবকের জন্য বার্তা"), which reaches them as `field_refused`; the volunteer's notices of one application name its number and open it. Once a public entry is verified, the review page says "পাবলিক লিংক থেকে এসেছে; অফিস যাচাই করেছে।" (or "পাবলিক লিংক থেকে এসেছে।" for one refused) in place of the words that asked for the verification, drops "এই নম্বরের একটি প্রোফাইল আগে থেকেই আছে।", and labels the time it was filled "পাবলিক লিংক থেকে এসেছে" instead of "ফোনে নেওয়া হয়েছে".
- **After the Phase 1 and 2 UAT, an entry without a document (2026-11-24).** The name search marks its four answers required; "নতুন মানুষ হিসেবে শুরু করুন" (or "এঁদের কেউ নন") starts the form with the name, the father's or husband's name, the address and the village as searched, free to change. A refusal about one question (the identity number, or a mobile that is the volunteer's own) stands once, under that question, and not again above the form; the refused record still waits in the sync centre as before.
- **After the Phase 1 and 2 UAT, media and exports (2026-11-24).** The office's application list marks a row sent to the Media Team with "মিডিয়া: …" (`mediaState`, only for an official who sees the referral on the record); accepting a referral says first that the work starts and its team is chosen next; the approved final review says "চূড়ান্ত পর্যালোচনা অনুমোদিত হলো". "আমার এক্সপোর্ট" is not a volunteer's page even by its address; the export dialog writes a coded column's words alone unless "কোডের কলামও দিন" is ticked (not offered for a PDF).
- **Built (D-225 (2), past the target or the budget, BR-371).** Before an approval, on the review page's decision, the list's bulk approval (a select-all approval counted on its real number) and the quota bars' pull of the next person, the dialog reads the approval room (`GET /projects/{projectId}/approval-room?count=`) and warns "অনুমোদিত আবেদন লক্ষ্যের {target} জন ছাড়িয়ে যাবে।", "বাছাই করা {count}টির মধ্যে {over}টি লক্ষ্যের বাইরে যাবে।" or "অনুমোদনের খরচ প্রকল্পের বাজেট ছাড়িয়ে যাবে।"; the field "মন্তব্য (ঐচ্ছিক)" may say why, and the approval goes ahead. The warning names no budget figure, and an official who may not see the project's budget gets none.
- **Built in U10 of the D-172 plan (the person beyond the project).** Among the record's signals, as warnings that never refuse: "সম্ভবত {head}-এর {relationship}" where an earlier beneficiary's active family list probably holds the applicant (the member's name, the head's name as the applicant's father's or husband's name, the same union and village), with "প্রোফাইল দেখুন (BEN-…)" to the head's profile; where the official may not open that profile, "সম্ভবত অন্য এক উপকারভোগীর পরিবারের সদস্য" with no name, no relationship and no link. Each earlier family comes once, its relationships joined by "বা" ("সম্ভবত {head}-এর ছেলে বা ভাতিজা"; English "or"). "সম্ভবত একই ব্যক্তি: {name} (BEN-…) — {rules}" for an open probable pair of the person, with "তুলনা করুন" to the comparison, only where the official may open and compare both profiles; otherwise "অন্য একটি প্রোফাইলের সঙ্গে সম্ভবত একই ব্যক্তি" with no rule. Every line of both signals starts with the level chip "সম্ভাব্য" of the duplicates list; the named ones come first, at most ten of each, and "আরও {n}টি" (English "{n} more") under the list counts the rest. A pair only for checking, or one marked as two people, is not shown.
- **Built in U16 of the D-172 plan (a document the profile lacks).** Where the record's `mayAddIdentity` is true (an official who sees identity numbers and may approve a correction of the person, on a profile without a document, and the application's answers carry a number), the line "এই আবেদনে পরিচয়পত্রের নম্বর আছে, প্রোফাইলে নেই।" (English "This application has an identity number; the profile does not.") stands under the signals with the button "পরিচয়পত্র যোগ করুন", which opens the profile's dialog (SCR-045) with the kind and the number taken from the answers and names this application in the write; afterwards "পরিচয়পত্রের নম্বর প্রোফাইলে যোগ হয়েছে।" and the line is gone. A volunteer's own read never offers it.
- **Built in U12 of the D-172 plan (tell or hold).** Where the project holds a repeat (BR-306), the approval asks the official's reason: the decision dialog names why, "এই ব্যক্তি সম্ভবত অন্য একটি প্রোফাইলে এই প্রকল্পে আবেদন করেছেন। তবু কেন অনুমোদন দিচ্ছেন?" for an open probable pair whose other profile has an application in this project, and the family match's sentence for a family match of the project or a person probably listed in the family of another applicant of the project; the signals end with "এই প্রকল্পে একই ব্যক্তি আবার এলে অনুমোদনের আগে কারণ লিখতে হবে।" or "এই প্রকল্পে একই পরিবার আবার এলে অনুমোদনের আগে কারণ লিখতে হবে।" (English "This project asks a reason before approving the same person again." and "... the same family again."). Where the project only tells, the signals stay and the approval goes in one click. The screen asks exactly what the server's `decisionHints` name, which the move's guard reads from the same function. A bulk approval's row that needs the reason fails with `workflow.comment_required`, as a family match's did.
- **Built in U6 of the UAT findings plan (bulk results with reasons).** After a bulk action the note under the list counts what was done and what was not ("1টি হয়েছে, 2টি হয়নি") and gives one line per reason ("2টি: মন্তব্য লাগবে (এলাকার কোটা পূর্ণ, স্কোরের ক্রমের বাইরে বা একই মানুষ)"; a version that changed, a row outside the caller's area, a state the action does not move, or another reason); the refused rows stay ticked, each with a short chip of its reason ("মন্তব্য লাগবে"). When rows asked for a comment, the note holds "সবগুলোর জন্য একটি মন্তব্য" and "মন্তব্য দিয়ে আবার চেষ্টা", which sends only those rows again with that one comment, stored on each row it approves.
- **Built in U11 of the UAT findings plan (the change log's who and why).** The change log ("পরিবর্তনের লগ") has a column "কে ও কেন": "বদলেছেন: …" for an office edit; for a field unlock "খুলেছেন: …", "কারণ: …", "নতুন উত্তর দিয়েছেন: …" and "গ্রহণ করেছেন: …", "ফেরত দিয়েছেন: …" with "ফেরতের কারণ: …", or "বাতিল করেছেন: …". A value sent back carries the chip "ফেরত দেওয়া হয়েছে", since the answer kept its old value.
- **Built in U10 of the UAT findings plan (arrival order).** "আগে আসা আগে" lists the earliest sent application first (drafts last), and "স্কোর বেশি আগে" puts an equal score in the order the applications came; an export of the list keeps the same order. The volunteer's own list stays the newest first.
- **Built in U8 of the UAT findings plan (verification compares names).** The verification of a public or offline entry whose number a profile holds (`VerifyDialog.tsx`) shows "এন্ট্রিতে লেখা" beside "প্রোফাইলে আছে": the name, the father's or husband's name, the mobile and the village, the profile side with its BEN number from the audited lookup the dialog already runs. When the two names differ by their name key (titles and the starting spellings of names set aside), "নাম মেলে না। একই মানুষ কিনা নিশ্চিত হয়ে তবেই এই প্রোফাইলের সঙ্গে যুক্ত করুন।" shows, and "যুক্ত করুন" turns into "তবু যুক্ত করুন" before the link is sent.
- **Built in U9 of the UAT findings plan (a new mobile at approval, D-200).** A known person's application that gives another mobile is weighed by that number in the family signal from its submission. The approval dialog says "প্রোফাইলের মোবাইল বদলাবে: {from} → {to}" (or "প্রোফাইলে মোবাইল বসবে: {to}" for a profile without one), and the approval writes the number to the profile with its change-log row "আবেদনের অনুমোদনে বদল", on every path of the approval (one decision, the bulk approval, a pull from the waitlist). The number stays on the application, told in the dialog, when another profile has it ("{to} নম্বরটি আরেকটি প্রোফাইলের, তাই প্রোফাইলে বসবে না; আবেদনেই থাকবে।"), when it is a volunteer's own number, when the approver may not edit the person's contact data, or when the profile's mobile was changed after the application was sent.
- **Built in T2.6 (field unlock).** On an approved record each answer that can open (text, number, choice, date, address; never the identity number, the name, the father's or husband's name, photos or files) has "সংশোধনের জন্য খুলুন", which asks the office's reason. "সংশোধনের জন্য খোলা উত্তর" lists the waiting unlocks with the reason, the previous and the new answer, "গ্রহণ করুন" and "ফেরত দিন" (with a reason) for an official who did not give the new answer (the one who did reads that another official verifies it), "আনলক বাতিল করুন" (with a reason), and the answer itself when the office gives it (no volunteer, or the official section). On the volunteer's application page (SCR-032) the open answers come first with "নতুন উত্তর দিন", the question drawn as in the form and "পাঠান", then "যাচাইয়ের অপেক্ষায়".
- **Built in T2.6 (application transfer).** `/admin/projects/:projectId/transfer?from=<volunteer>` (`admin/projects/volunteers/TransferPage.tsx`), opened by "আবেদন হস্তান্তর" beside each volunteer of the project (SCR-043b) and beside each project on the volunteer's profile (SCR-043): the current volunteer, the applications with "সব বাছুন" and a tick each, the new volunteer from the project's volunteers or one added to the project with the handover ("প্রকল্পে নতুন যুক্ত করে দিন"), "টিমও নতুন স্বেচ্ছাসেবকের অধীনে যাবে" for those who may move teams, the warning before confirming when the new volunteer goes over the project's limit, the required reason and "হস্তান্তর করুন"; the answer names how many moved and warns when the limit is passed.
- **Built in T2.6 (verification queue).** The list's "সব আবেদন / যাচাইয়ের অপেক্ষায়" switch keeps `status=needs_verification` in the address; the office's home counts the waiting entries and opens the oldest. On an entry the record offers "যাচাই করুন": the dialog looks the entry's number up now (so a profile made after the entry still links) and either links it to the profile it finds, shown with the lookup's BEN number, name and father's or husband's name and never the whole profile, or makes a new profile; it names a blocked person, who can only be refused, and shows a failed lookup as an error to retry; an optional "দায়িত্বপ্রাপ্ত স্বেচ্ছাসেবক" must have accepted the project's rules and be under its limit. "এন্ট্রি বাতিল করুন" stays.
- **Built in T3.1 (a reported death or relocation, D-210).** Where the record carries `distributionReport`, the review page shows the card "মৃত্যু বা এলাকা ছাড়ার খবর" (`admin/applications/DistributionReport.tsx`): the state ("সিদ্ধান্তের অপেক্ষায়", "নিশ্চিত হয়েছে", "ফিরিয়ে দেওয়া হয়েছে", "আগের অবস্থায় ফেরানো হয়েছে"), what was reported, the reason given with it, who wrote it and on which day, and the decision with its official and reason. The buttons follow the record's `reportDecisions`: "খবর নিশ্চিত করুন" and "খবর ফিরিয়ে দিন" on a pending report the reader did not write, "আগের অবস্থায় ফেরান" on a confirmed one; each opens the decision dialog with what follows and the office's reason. A pending report the reader cannot decide says another official of the area decides it. Where another confirmed report of the same person keeps the profile's status (D-211), an info line says so: with that application's number and "আবেদনটি খুলুন" for a reader who reaches it, and "…যা আপনার এলাকার বাইরে…" without the number for the others. Only the officials who work on the report read the card (those who hold `distribution.update` or `beneficiary.status.confirm` on the application) and oversight; the Procurement, Media and Finance Teams and a volunteer get no card. The area's RPMs and Project Executives, else the program's PMs, else oversight, are told by the notice "মৃত্যু বা এলাকা ছাড়ার খবর", which opens this page.
- **Phase · task.** 2 · T2.5 (workflow), T2.6 (score, quota, waitlist, unlock, transfer, verification). **API.** tags applications, activities.

### SCR-042 Volunteer tab

- **Purpose.** The central volunteer list (blueprint A5 "volunteer tab").
- **Reach (D-193, BR-324, BR-325).** An Admin, the Department Head and the Monitoring Team see every volunteer; a PM, an RPM, a Project Executive and an Official দায়ী see the volunteers living in the areas of their projects at work and in their extra areas (`docs/security/RBAC.md`, "Data scopes and their resolution"). For them an empty list adds under "এই ফিল্টারে কোনো স্বেচ্ছাসেবক পাওয়া যায়নি।" why it is empty and that the person above can add an extra area on their profile.
- **T1.10.** Built in T1.10 (O-67; plan `docs/plans/2026-10-15-1030-feat-volunteer-beneficiary-tabs-plan.md`; `apps/web/src/admin/volunteers/`, E2E `apps/web/e2e/volunteers.spec.ts`): every volunteer in every state for each holder of `volunteer.view_all`, at `/admin/volunteers`. Filters (division to union, type, state, project, category, blocklisted) are kept in the URL; the search (name, mobile; NID only inside the `volunteer.view_sensitive` scope) is not. The statistics above the list follow the filters: volunteers (total, active, pending, blocked, deactivated; inactive only for those who see categories) and applications (total, approved, under review). The category column and filter appear only with `volunteer.rating.view`. The rating filter comes in Phase 5.
- **T2.2.** The list shows the BEN number (`BEN-0000123`, D-112) of every row and finds a profile by it; a retired profile's number leads to the kept profile. "NID / জন্মনিবন্ধন দিয়ে খুঁজুন" opens the lookup dialog for the roles with a project list (PM, RPM, Project Executive, the global roles): a project picker, then the reusable `LookupField` of `apps/web/src/features/beneficiaries/` (the application form of T2.5 uses the same field): the number in Bengali or English digits, and the answer: the auto-fill with name, father or husband name and the number locked and the mobile editable, a link to the profile; or "এই নম্বরে কোনো প্রোফাইল নেই"; or "এই ব্যক্তি ব্লক করা আছেন" (nothing else); or "এই প্রকল্পে এই ব্যক্তির (BEN-…) আবেদন আগেই আছে"; a changed number, kind or project drops the answer. "সম্ভাব্য ডুপ্লিকেট" leads to SCR-045b for the roles that hold a merge permission. E2E `apps/web/e2e/beneficiaries.spec.ts`.
- **After the Phase 1 and 2 UAT (2026-11-24).** The profile names who did each step: "কার্যক্রমের ইতিহাস" lists the audited steps of the person and of the applications the viewer sees (`trail`: what, on which application, who by name or "সিস্টেম", when; the care class, never the values or the reason), the contact history names who changed it, a correction who asked and who decided, a block who set and who lifted it; a reverted merge says when it was reverted instead of what it left behind, and a blocked person shows "ব্লক করা" without "সক্রিয়".
- **Layout (UX-21, 2026-10-20).** The owner's reference layout: count cards with an icon, the label and the number that also filter the list (the chosen one outlined and the other numbers unchanged; the counts beyond five behind a last "আরও অবস্থা" card; the application counts are numbers only); one white panel with the search, a "ফিল্টার" button that opens the filters in place grouped as এলাকা and অন্যান্য (a bottom sheet on phones), the active filters as removable chips with "সব মুছুন", the table (a letter avatar or the photo, the name in bold with a muted line under it, the state as a coloured dot with its word, a dash for an empty value, a ⋮ action button per row) and numbered pages of ten with "1–10 দেখানো হচ্ছে · মোট N জন" (page numbers inside the counted range, D-105). Plan `docs/plans/2026-10-20-1500-feat-people-list-redesign-plan.md`.
- **Roles.** Officials with `volunteer.view_all`.
- **Priority.** parity.
- **Data shown.**
  - For each volunteer:
    - name and photo
    - type
    - district and upazila
    - projects
    - state: active, inactive or blocklisted
  - Category: officials only (`volunteer.rating`).
  - Filters: type, area, project, category, state.
- **Actions.**

| Action | Permission |
|---|---|
| View the list and open a profile (the row menu's "প্রোফাইল দেখুন") | `volunteer.view_all` |
| Review a pending registration (row menu, pending rows) | `registration.approve` |
| Block or lift a block, with the reason (row menu) | `volunteer.block` |
| See and end the device sessions (row menu; an RPM reaches only the volunteers working on the own projects, and for anyone else the dialog says so in words) | `session.revoke_user` |
| Export volunteers | `export.volunteers` |

- **States.**
  - Empty filter result.
  - Blocklisted badge.
- **Components.** Table with filters, Badge, Avatar, Drawer (filters).
- **Layouts.**
  - Phone: cards.
  - Tablet: a compact table.
  - Desktop: a dense table opening SCR-043 in the split view.
- **Phase · task.** 1 · T1.10. **API.** tag volunteers.

### SCR-043b Volunteers of a project (assignment)

- **Built (T1.12).** `/admin/projects/:projectId/volunteers` ("স্বেচ্ছাসেবক" on the project page): the assignments in the caller's areas with permission set, paid flag and consent state; "স্বেচ্ছাসেবক অ্যাসাইন করুন" for the RPM, the executive with the RPM's grant and the global roles (approved, not blocked volunteers of the caller's areas, filtered by area and searched by name or mobile, several at once, one set by type or a chosen one, the paid flag for the RPM); change the set (only the sets of the type) or the paid flag; end with a reason; the RPM's switch per executive "স্বেচ্ছাসেবক অ্যাসাইন করতে পারবেন" with a reason. Works at 360 px.
- **Built in T2.6.** Each volunteer of the project has "আবেদন হস্তান্তর" for the roles that may transfer (`canTransferApplications` in `admin/roles.ts`), opening the transfer page of SCR-041 at `/admin/projects/:projectId/transfer?from=<volunteer>`.

### SCR-043 Volunteer profile

- **At a glance (D-233, UX-28, 2026-12-21).** A volunteer's profile is the person's card, a row of figures ("প্রজেক্ট", "টিমের সদস্য" and, where the server sent it, "ক্যাটাগরি") and the tabs, now opening on "সারাংশ" (`VolunteerSummary.tsx`): the card "এখন যা জানা দরকার" with a mark for the blocklist (since when, with the reason), a rejected registration (with the reason), a blocked or closed account, a registration that awaits approval and the inactive mark, each leading to its tab; the card "যোগাযোগ" with the mobile, the email, WhatsApp and Facebook as links (and, below 1024 px, the NID with its copy); the projects of the newest year ("2026 সালের প্রজেক্ট") with "সব দেখুন"; and the team where there is one. "তথ্য" then holds the sections alone; the documents, the registration's history and the contact have their own tabs and the summary. From 1024 px the person's card stands in a column that stays in view with the NID and the mobile in its band. A registration under review is unchanged: it opens on its details beside the documents, the contact and its way so far, with no summary and no figures. The address names a tab other than the first (`?tab=info`, `?tab=work`).
- **Layout (UX-22, 2026-10-20).** The one profile layout, merged from the owner's picture and the earlier page: a breadcrumb; a header card on the brand's soft green with the photo or the initial, the name, the state as badges and the key facts as chips with copy buttons (only values the caller sees; a hidden value is never a chip); the documents beside the facts (photo, NID front and back for those who see them), each opened larger in a dialog; an action panel beside the card on a desktop and under it on a phone (every button with its words); tabs kept in the address: তথ্য (section cards that open and close: ব্যক্তিগত তথ্য, ঠিকানা, শিক্ষা ও দক্ষতা, পেশা ও কাজ, ব্যাংকের তথ্য closed at first; beside them যোগাযোগ with call, email, WhatsApp and Facebook links and নিবন্ধনের ইতিহাস as a timeline), ডকুমেন্ট, কাজ ও প্রজেক্ট (projects, team, work summary, ratings), ইতিহাস (the timeline and the blocklist) and ডিভাইস (with `session.revoke_user`). A pending registration the caller decides on opens in the same layout with অনুমোদন, সংশোধনের অনুরোধ and প্রত্যাখ্যান in the action panel and its corrections in the history; if the registration cannot be read, the profile still shows with the error and a retry above it. A registration turned down reads as "প্রত্যাখ্যাত" in the header (not "বন্ধ"), and its history ends with "নিবন্ধন প্রত্যাখ্যাত হয়েছে", when, by whom and why (the profile's `rejected`, read from the `auth.rejected` audit row; 2026-12). Plan `docs/plans/2026-10-20-1900-feat-profile-layout-plan.md`.
- **Purpose.** Everything about one volunteer (constitution §12 key screen): data, projects and permissions, team, work summary, ratings and categories, animal allocation, blocklist and transfer.
- **T1.10.** Built in T1.10 (O-67, D-094): `/admin/volunteers/:volunteerId` (a pending volunteer the caller decides on opens as the registration review, which stays open with approval held back while a correction is open) with the sections identity, address, education, profession and skills, projects and permission sets, team (name, type and state of each member), work summary placeholder, ratings and category, blocklist, device sessions. NID, NID photos, date of birth, blood group and bank appear only inside the caller's `volunteer.view_sensitive` scope. Each action button (approve, request correction, block, unblock, revoke a session) appears only when the server says the caller may do it to this volunteer.
- **Roles.** Officials. Sensitive parts follow the field classes.
- **Priority.** parity.
- **Data shown, by tab.**
  - Overview: data, with NID under `volunteer.identity` and bank under `volunteer.bank`.
  - Projects and permissions: assignments, permission set, paid flag.
  - Team.
  - Work summary: applications, approvals, distributions, photos, classes and timing, filterable by year and project (BD-41; Phase 5).
  - Ratings and categories (`volunteer.rating`): separate score sets for application and distribution work and for dawah, never averaged (Phase 5).
  - Animal allocation (Phase 4).
  - Activity history.
- **Actions.**

| Action | Permission |
|---|---|
| Assign to a project, end an assignment | `volunteer.assign_project` |
| Set project permissions for a volunteer | `project.volunteer_grant.manage` |
| Mark as paid volunteer on a project | `volunteer.mark_paid` |
| Move a team member to another team | `volunteer.team.transfer` |
| Transfer applications to another volunteer (BD-07) | `application.transfer` |
| Blocklist or unblock, with reason | `volunteer.block`, `volunteer.unblock` |
| Set category (with comment) | `volunteer.category.set` |
| View and finalize ratings | `volunteer.rating.view`, `volunteer.rating.set` |
| Allocate or cancel animals (BD-33) | `animal.allocate`, `animal.deallocate` |
| Approve an edit request | `edit_request.approve` |
| Deactivate a volunteer account | `user.deactivate_volunteer` |

- **States.**
  - Blocklisted: a danger Alert with the reason for officials (`blocklist.reason`).
  - Deactivation blocked by open applications: an explanation with a transfer link (O-25 `no_open_applications`).
  - Edit request pending: a diff view.
- **Components.** Tabs, Card, Field (read), Badge, Table, Row / Toggle (permissions), Confirm dialog with reason, Modal (transfer with selection), Avatar.
- **Layouts.**
  - Phone: a header card, then scrollable tabs, with actions in a "more" sheet.
  - Tablet: tabs in full width.
  - Desktop: a header with actions, tabs, and two-column content.
- **Built in T2.6.** Each project of the volunteer's work tab has the same transfer entry, for the same roles.
- **Phase · task.** 1 · T1.10, T1.12; work summary and ratings 5 · T5.3; animals 4 · T4.4. **API.** tags volunteers, access.
- **Built (UX-27, profiles and registration).** On a phone the banner keeps the photo beside the name, the actions share even columns and each key fact (the NID, the mobile) is one line with its label before it and its copy button, so the tabs stand in the first screen. The desktop banner is unchanged.

### SCR-044 Beneficiary tab

- **Built (D-172, the times helped, BR-307).** For a role with the application history class (the officials and the Procurement Team, never the Media Team) the table has the column "কতবার সাহায্য" (English "Times helped", the kept count of the profile, a number on the phone's card too), the filter "সাহায্য: এক বছরে একাধিকবার পেয়েছেন" among অন্যান্য, and the column's header orders the list by that count ("ক্রম: সাহায্য বেশি থেকে কম" or "কম থেকে বেশি", a removable chip; the newest first among equals). The filter and the order live in the page URL like the other filters; the order goes to the list only, never to the counts or to the export, which keeps the list's own order; the filter goes to the counts and the export too. The export of the list offers the columns "কতবার সাহায্য পেয়েছেন" (ticked with the table's own) and "এক বছরে সবচেয়ে বেশি কতবার". A role without the class gets no column, no filter and no order, and an older or shared link that carries them reads neither (the server refuses both with 403).
- **Built (D-172, a person without a document or a mobile).** The status cell of a row shows the chip "পরিচয়পত্র নেই" for a profile without an identity document and "স্বেচ্ছাসেবকের মাধ্যমে যোগাযোগ" for one without a mobile; the profile shows the first beside the state and in the place of the NID, the second in the place of the mobile in the details and in the contact panel (no call link). A role that receives neither fact (the Media and Procurement Teams) sees neither chip.
- **Purpose.** The central list of beneficiary profiles across years and projects (blueprint A7 "beneficiary tab").
- **Reach (D-193, BR-326).** An Admin, the Department Head and the Monitoring Team see every profile, the Media roles their limited view of everyone; a PM, an RPM, a Project Executive and an Official দায়ী see the people with an application in their part of their projects, also after a project's close. For them an empty list adds that sentence under "এই ফিল্টারে কোনো উপকারভোগী পাওয়া যায়নি।".
- **T1.10.** Built in T1.10 (O-67; `apps/web/src/admin/beneficiaries/`, E2E `apps/web/e2e/beneficiaries.spec.ts`; the 360° shell at `/admin/beneficiaries/:beneficiaryId`, merge in T2.2): `/admin/beneficiaries`, the same filter pattern (area, type, project, year, blocklisted), search by name, by mobile with the contact class, by NID inside the `beneficiary.view_nid` scope; statistics (total, assisted this year, blocked). The Media and Procurement Teams get the limited view of BR-253.
- **Layout (UX-21, 2026-10-20).** The owner's reference layout: count cards with an icon, the label and the number: total and blocked filter the list (the blocklist filter), assisted this year (approved help) is a number only because no list filter matches it, and a chosen card never narrows the counts; one white panel with the search, a "ফিল্টার" button that opens the filters in place grouped as এলাকা and অন্যান্য (a bottom sheet on phones), the active filters as removable chips with "সব মুছুন", the table (a letter avatar or the photo, the name in bold with a muted line under it, the status as a coloured dot with its word, a dash for an empty value, a ⋮ action button per row with the profile) and numbered pages of ten with "1–10 দেখানো হচ্ছে · মোট N জন" (page numbers inside the counted range, D-105). Plan `docs/plans/2026-10-20-1500-feat-people-list-redesign-plan.md`.
- **Gender cards (D-146, 2026-11-02).** In the owner's order the cards are মোট উপকারভোগী, পুরুষ, মহিলা, এই বছর সহায়তা পেয়েছে and ব্লক লিস্ট; the men and the women filter the list by gender, only for officials who see the profile details (the filter is refused and the two counts are masked for the others).
- **Roles.**
  - Officials with `beneficiary.view_all`.
  - Media Team (masked).
  - Procurement Team: house construction only.
- **Priority.** parity.
- **Data shown.**
  - For each beneficiary:
    - BEN-ID
    - name
    - father or husband name
    - union and village
    - number of applications and projects
    - status: active, deceased, relocated
    - blocklist flag
  - NID only under `beneficiary.nid`.
  - Search: by name and BEN-ID, or by NID in the request body (never in the URL).
- **Actions.**

| Action | Permission |
|---|---|
| View the list and open a profile | `beneficiary.view_all` |
| Search by NID or birth registration | `beneficiary.lookup` |
| Export beneficiaries | `export.beneficiaries` |

- **States.**
  - Empty search.
  - A merged (retired) BEN-ID shows the kept profile (BD-05).
- **Components.** Table with filters and search, Badge, Drawer.
- **Layouts.**
  - Phone: cards.
  - Desktop: a table opening SCR-045 in the split view.
- **Phase · task.** 1 · T1.10 (list frame), 2 · T2.2. **API.** tag beneficiaries.

### SCR-045 Beneficiary 360 profile and merge

- **At a glance (D-233, UX-28, 2026-12-21).** The profile is the person's card, a row of figures and five parts kept in the address (`?tab=`; `BeneficiaryProfilePage.tsx` on `components/ProfileGlance.tsx`). The figures, each only where the server sent what it counts: "মোট সাহায্য" ("3 বার"), "আবেদন" and "পরিবারের সদস্য" (the known members; left out while none is known). "সারাংশ" opens first (`ProfileSummary.tsx`): the card "এখন যা জানা দরকার" with a mark for a block (with its reason), correction requests that await a decision, help more than once in one year or in one project, no identity document and no mobile of the person's own, each leading to the part that holds it, and "এই মুহূর্তে বিশেষ কিছু নেই।" when there is none; below 1024 px the card "পরিচয় ও যোগাযোগ" with the BEN number, the identity number, the mobile (copy and call) and the address; and "সাম্প্রতিক আবেদন", the three newest applications with their states and "সব দেখুন". "তথ্য" holds the basic details, the address and the family; "সাহায্য" the help received, the application history, distribution and implementation, the projects by year, the exams, dawah and the follow-ups; "ছবি ও ফাইল" the files and the media works; "ইতিহাস" the correction requests, the contact changes, the blocks, the merges and the activity history. A part with no section for the reader is not offered, and an address that names such a part opens the summary. From 1024 px the person's card stands in a column that stays in view, with the key numbers and their copy buttons in its band, and "তথ্য" keeps the contact section with the call; below that the head keeps the BEN number in its line and the summary holds the rest. The sections themselves are as described below.
- **Built (D-172, the family on the profile, BR-305).** The section "পরিবার" (English "Family", formerly "পরিবারের সদস্য") holds three parts, each only where the server sent it. First the families that probably hold the person as a member, one line each with a link to the head's profile, "সম্ভবত {name} ({BEN})-এর পরিবারের {relationship}" (several relationships joined by "বা"), only for a head the viewer reaches. Then the members of the household now (the list of the latest submitted application, one household also where two lists were ever active at once) as the table "পরিবারের সদস্য" with the columns নাম, সম্পর্ক, বয়স, মাসিক আয় and প্রোফাইল, where a member that probably is a live profile the viewer reaches links to it as "সম্ভবত {name} ({BEN})" (the member's name with the person as father or husband, in the person's union and village); a member with no such profile, or with one the viewer does not reach, shows an empty cell, never a hint; on a phone each member is a card with the same link. Last "এই পরিবার যা পেয়েছে" (h3): the help of the person and of the linked profiles, counted by the rule of the help card and drawn by its component, its first line "{people} জনের প্রোফাইল মিলিয়ে মোট {count} বার সাহায্য", and "আরও {n} জন দেখানো হয়নি" for the helped members' profiles the viewer does not reach, with no year, project or amount; where no member links to a profile the viewer reaches, only that line (or nothing); it needs the application history class too. Each member is one profile, the lowest BEN number of its matches, whoever looks, so a narrower reach never links a different person. The whole section goes with the contact class: the Media and Procurement Teams get none of it. For a reader with the class it is always there; where no application of the person listed a member and no family holds the person, it says "এই ব্যক্তির কোনো আবেদনে পরিবারের সদস্যদের তথ্য দেওয়া হয়নি।" (English "No application of this person lists the family members."). The profile's PDF prints the same parts under the same masks.
- **Layout (UX-22, 2026-10-20).** The one profile layout, merged from the owner's picture and the earlier page: a breadcrumb; a header card on the brand's soft green with the photo or the initial, the name, the state as badges and the key facts as chips with copy buttons (only values the caller sees; a hidden value is never a chip); an action panel beside the facts where both fit and under them otherwise, so the facts keep a wide column and each chip stays on one line, a number never broken but moved whole under its label on a narrow chip (every button with its words); since the owner's design of 2026-11-15 the banner has two rows: the photo, the name with its state and a short line (the gender, the age, the type and "নিবন্ধন: {date}", the day the profile was made) beside the actions ("PDF নামান" as the light main button, the others outlined, "ব্লকলিস্টে দিন" set apart after a line in the error colour), then a darker band of the key facts, each under its label with a copy button: BEN নম্বর, NID বা জন্মনিবন্ধন in groups of four (2365 4789 6541 2365 4), the mobile as 01365-478965 (a copy takes the number itself) and the area (union, upazila, district); one column of the band on a phone; one page without tabs, since the 360° view shows everything at once: the section cards on the left (মূল তথ্য, ঠিকানা, পরিবারের সদস্য, আবেদনের ইতিহাস, বিতরণ ও বাস্তবায়ন, দাওয়াহ, ফলো-আপ) and যোগাযোগ, বছরভিত্তিক প্রজেক্ট and কার্যক্রমের ইতিহাস as a timeline on the right; no action panel yet. Plan `docs/plans/2026-10-20-1900-feat-profile-layout-plan.md`.
- **Purpose.** One beneficiary's full history (blueprint A7 "profile 360"). It covers identity, family, all applications across years, assistance received, photos, follow-ups, media consent, blocklist and status. It also hosts the merge flow for duplicates (BD-05).
- **T1.10.** A shell is built in T1.10 (O-67): `/admin/beneficiaries/:beneficiaryId` with the sections basic data and address, projects by year, application history, distribution and implementation, dawah, follow-ups and activity history, each with real data where it exists and an empty state otherwise.
- **T2.2.** The header shows the BEN number; a retired profile shows "এই প্রোফাইল BEN-… প্রোফাইলে মার্জ হয়েছে।" with the link to the kept one. The action panel offers only what the API's action flags allow (`actions` of the profile answer, each true by permission, scope and state): "যোগাযোগের তথ্য বদলান" (`ContactDialog`: mobile and the address as one chain, saved with If-Match; the shared-mobile warning names the profiles in scope), "সংশোধনের অনুরোধ করুন" (`CorrectionDialog`: one locked field, the new value and a reason), "ব্লকলিস্টে দিন" and "ব্লক তুলুন" (through `registrations/Blocklist.tsx` with a reason), and in the merge history "মার্জ ফেরত নিন" for the global roles. The history sections (`ProfileHistory.tsx`): the contact changes (mobile with the contact class, address with the address class), the correction requests with "অনুমোদন করুন" and "নাকচ করুন" for a deciding official who is not the requester, the block history with reasons (officials only), the merges (kept or retired, the other profile named only inside the caller's scope, the left-behind count), and the files (an NID photo only inside the NID scope). Applications left on a retired profile show on the kept one marked as coming through the merge. E2E `beneficiaries.spec.ts`, `beneficiary-merge.spec.ts`.
- **Built (D-172, whose number it is).** Under the mobile in "মূল তথ্য", one line "কার নম্বর" with the words of the list `mobile_owner` ("নিজের", "পরিবারের সদস্যের", "প্রতিবেশীর", "অন্য কারও") and, when a name is on file, the name in brackets: "প্রতিবেশীর (করিম মিয়া)". Nothing shows while the owner is empty, or to a reader whose answer carries no contact data (the Media and Procurement Teams). The contact history names a change of either ("কার নম্বর", "নম্বরের মালিকের নাম"). The contact dialog does not ask them: they come with an application's answers, and a number changed in the dialog starts without an owner. An application's record shows the two as ordinary answers, hidden with the mobile answer from a reader without the contact class.
- **Built (D-174, whose name stands beside the person).** In "মূল তথ্য" the father's or husband's name is labelled "পিতার নাম" (English "Father's name") or "স্বামীর নাম" ("Husband's name") where the profile holds the relation (`guardianRelationCode`, a code of the list `guardian_relation`), and "পিতা বা স্বামীর নাম" while it holds none. The relation goes with the name: a reader without the personal-details class (the Media and Procurement Teams) gets neither.
- **Built (D-172, the family members, BR-305).** The section "পরিবারের সদস্য" (English "Family members"; it was "পরিবার" with a plain list of names) shows every active member of the household (none cut off), the list of the latest submitted application that carried the form's family group, as a table (`FamilyMembers.tsx`, the asf `DataTable`): নাম, সম্পর্ক (the relationship in the words of the list `relationship`, "স্বামী/স্ত্রী", "ছেলে" …), বয়স ("34 বছর") and মাসিক আয় ("৳ 3,000"), with "দেওয়া হয়নি" for what is not known; on a phone each member is a card with the name, the relationship and the line "বয়স 34 বছর · মাসিক আয় ৳ 3,000". The section is not drawn while no member is known, and not for a reader without the contact class (the Media and Procurement Teams), whose answer carries no member. The links to a member's own profile and what the family received come later (U15 of the identity plan).
- **Built (D-172, how often the person was helped, BR-307).** After the family members, the section "সাহায্যের হিসাব" (English "Help received"; `HelpHistory.tsx`) for a caller who sees a person's application history (not the Media Team): one line with "মোট 5 বার সাহায্য পেয়েছেন", "2023 সাল থেকে" and, muted, "এই বছর 2 বার"; the marks "এক বছরে একাধিকবার" and "একই প্রকল্পে একাধিকবার" as warning badges where they hold; then the years newest first, each with its projects, a year or a project helped more than once showing "2 বার", and the help in projects the caller does not see in the profile (the Procurement Team's other projects) as "অন্য প্রকল্পে 1 বার, নাম আপনার জন্য দেখানো হয় না". A person never helped reads "এখনো কোনো সাহায্য পাননি।". The count is every counted application of the person, never a page of them, and the applications a merge left on a retired profile count on the kept one. "বছরভিত্তিক প্রজেক্ট" now lists every project of the person the caller sees, no longer only those of the latest 20 applications, each with the state of the person's latest application there. English: "Helped 5 times in all", "Since 2023", "2 times this year", "More than once in a year", "More than once in one project", "2 times", "1 time in other projects, not named for you", "Not helped yet."
- **Built (D-172, a document added to a profile without one, BR-308).** On a live profile without a document, the action panel offers "পরিচয়পত্র যোগ করুন" (English "Add identity document") where the profile's `actions.addIdentity` is true: the caller may approve a correction of the person and sees identity numbers. The dialog (`IdentityDialog.tsx`, also opened from the application review, SCR-041) says "দুটি মিলিয়ে নিশ্চিত হলে যোগ করুন। প্রোফাইলের আগের সব তথ্য থাকবে।", asks "পরিচয়পত্রের ধরন" (NID or জন্মনিবন্ধন নম্বর) and "নম্বর" (Bengali digits, spaces and hyphens taken; the format checked before any request), and "যোগ করুন" sends it with the profile's version from when the official compared the two (`POST /beneficiaries/{beneficiaryId}/identity`, If-Match): the version the profile page shows, or on the review page the one the dialog reads as it opens (the button waits for that read), so a profile changed meanwhile answers with the stale-version message. Once the number is on the profile, every application of the person taken without a document is bound by it. A number another profile holds is refused under the field with the duplicate message; where the server names that profile, the link "দুটি প্রোফাইল মিলিয়ে দেখুন" opens the comparison of the two (SCR-045b), the way to a merge. Success: "পরিচয়পত্রের নম্বর প্রোফাইলে যোগ হয়েছে"; the header then shows the number and no longer the mark "পরিচয়পত্র নেই". A profile that has a document never offers it: a change is a correction request.
- **Roles.** Officials. Merge by PM, Monitoring Team and Department Head. The RPM may propose a merge. Only the Monitoring Team reverts one.
- **Priority.** parity.
- **Data shown, by tab.**
  - Overview: identity under `beneficiary.nid`, contact, address, family members.
  - Applications: a timeline across projects and years.
  - Assistance: assistance and payments.
  - Photos.
  - Follow-ups (T4.2, BR-070, D-229): the section "ফলো-আপ" lists them newest first by the day of the check, ten at a time with "আরও দেখুন": who wrote it and when, the project or "কোনো প্রজেক্টের নয়", the comment and the photos, which open large; a follow-up of the earlier form also shows "সরাসরি গিয়ে" or "ফোনে" and its answers; a line counts the calls of the call log. An official whose `followup.record` reaches the person (the profile's flag `recordFollowUp`) gets "ফলো-আপ লিখুন": a dialog with a comment (required) and an optional photo, where one press saves both, the comment first; a photo that fails stays in the dialog to try again. The photo field is there only when the person has a project. "ছবি যোগ করুন" stays on the official's own follow-up of a project that has no photo. Allowed after the project closed.
  - Media consent and channels.
  - Change log: mobile and address changes, corrections.
  - Merge candidates: name with father, name with DOB and union, or the same mobile.
- **Actions.**

| Action | Permission |
|---|---|
| View the profile | `beneficiary.view_all`; NID `beneficiary.view_nid` |
| Request a correction of a locked field | `beneficiary.correction.request` |
| Approve a correction | `beneficiary.correction.approve` |
| Add the identity document to a profile without one | `beneficiary.correction.approve`, with `beneficiary.view_nid` reaching the person |
| Propose a merge | `beneficiary.merge.propose` |
| Merge (side-by-side comparison, choose values, confirm) | `beneficiary.merge` |
| Revert a merge | `beneficiary.merge.revert` |
| Blocklist or unblock, with reason | `beneficiary.block`, `beneficiary.unblock` |
| Change status (deceased, relocated) | `beneficiary.status.change` |
| Record media consent | `beneficiary.consent.record` |
| Add a follow-up evaluation | `followup.record` |
| Beneficiary journey report | `report.beneficiary_journey` |

- **States.**
  - Retired profile: a banner with a link to the kept profile.
  - Merge pending.
  - Blocked: a danger Alert.
  - Deceased: read-only, except follow-up.
- **Components.** Tabs, Card, Step / timeline, Table, Photo tile, Alert, Confirm dialog with reason, Modal (merge compare, two columns on desktop, stacked on phone).
- **Layouts.**
  - Phone: a header card and scrollable tabs. The merge comparison is stacked field by field.
  - Desktop: a header, tabs and two-column content. The merge comparison is shown side by side.
- **Phase · task.** 2 · T2.2. Follow-up 5 · T5.3. Consent 5 · T5.5. **API.** tag beneficiaries.
- **Built (UX-27, profiles and registration).** On a phone the banner is the short one of SCR-043, and a section with nothing in it starts closed with "কিছু নেই" before its chevron, read after the title; it opens by a press like any other, and opens by itself once it holds something. The basic details, the address, the contact and the follow-ups (where something can be written) always start open. On a computer every section starts open as before (`QuietSection` in `ProfileHistory.tsx`).

### SCR-045b Duplicate profiles and the comparison

- **Purpose.** The suggested duplicate pairs of the caller's scope (BD-05, D-117: name with father or husband and mobile; name with date of birth and union; one mobile on several profiles), the merge proposals waiting, the side-by-side comparison and the merge.
- **T2.2.** `/admin/beneficiaries/duplicates` (`apps/web/src/admin/beneficiaries/duplicates/`): the heading "সম্ভাব্য ডুপ্লিকেট", two tabs (the matching pairs, the proposals), each pair with both names and BEN numbers and its rules as badges ("একই নাম, পিতা/স্বামী ও মোবাইল", "একই নাম, জন্মতারিখ ও ইউনিয়ন", "একই মোবাইল নম্বর"), the actions "তুলনা করুন" and "একই ব্যক্তি নন" (a mark with a reason, for the RPM and those who propose or merge), a cursor list. `/admin/beneficiaries/duplicates/compare?a=&b=` (`ComparePage`): two cards side by side (stacked under 640 px) with father or husband, mobile, area, village, the NID where the caller sees it, applications and projects; a radio "এই প্রোফাইল রাখুন" on each (where only one of the two has an identity document, that one is chosen and the other radio is off, with "যে প্রোফাইলে পরিচয়পত্র আছে, সেটিই রাখতে হবে।" under it; the server answers the same sentence when it refuses the kept profile, D-172); then "মার্জ করুন" with a reason (the holders of merge; D-118: a PM only inside the PM's program, else the message of `beneficiary.merge_needs_global`), or "মার্জের প্রস্তাব দিন" (the proposers); a proposal is carried out from the proposals tab with a confirmation. A conflict (`beneficiary.merge_conflict`) lists the project of each pending application with the clash. Success: "প্রোফাইল মার্জ হয়েছে" on the kept profile; the revert lives on the profile (SCR-045) and ends with "মার্জ ফেরত নেওয়া হয়েছে". Not yet on the screen: listing and lifting the "not the same person" marks (`GET /beneficiary-merge-dismissals`, `/lift`).
- **Built in U10 of the D-172 plan (the pair by village and the level, D-174).** A fourth rule badge, "নাম, পিতা/স্বামীর নাম ও গ্রাম মিলেছে". Each pair carries its level as a chip in a column "মিলের মাত্রা" (and on the phone's card): "সম্ভাব্য" (the kit's warning tone) where a rule that compares a name holds, "যাচাই করুন" (neutral) where one shared mobile is all; the probable pairs come first. Above the table the chips "সব", "সম্ভাব্য", "যাচাই করুন" filter by level, kept in the address as `?level=probable|check`. The comparison shows the pair's level and rules above the two cards where the suggestions hold the pair (read with `beneficiaryId` of the list), and nothing for two profiles no rule paired (a proposal may join such two). The chip is `PairLevelChip.tsx` (the kit's `Chip`).
- **Roles.** PM, RPM, Department Head, Monitoring Team (the holders of `beneficiary.merge.dismiss`, `beneficiary.merge.propose` or `beneficiary.merge`); a volunteer and the Media Team never reach it.
- **Priority.** parity.
- **Components.** Tabs, Badge, Card, RadioGroup, ReasonDialog, ConfirmDialog, Alert.
- **Layouts.** Phone: cards and a stacked comparison. Desktop: a table and two columns.
- **Phase · task.** 2 · T2.2. **API.** tag beneficiaries (`/beneficiary-merge-candidates`, `/beneficiary-merge-dismissals`, `/beneficiary-merges`).

## 7. Management screens

### SCR-050 Project dashboard

- **Purpose.** One project's progress, budget and problems, with progress first (UX-10). It is a key screen in the constitution §12 list (pattern DS §6.6).
- **Roles.** PM (program), RPM and Executive (own region), Department Head, Monitoring Team. The Finance Team no longer holds the dashboard (D-217 (2)); it reads the money on `/admin/finance` (SCR-087).
- **Priority.** parity.
- **Data shown.** In this order:
  1. Progress stat cards: target, applications, approved, distributed or completed.
  2. Application funnel by state.
  3. Monitoring alerts for the project.
  4. Budget bars of the ledger buckets: allocated, approved, spent, remaining, advance, voucher verified, volunteer expense claimed and paid (BD-29).
  5. Area table.
  6. Volunteer summary: active volunteers and applications per volunteer.
  7. Stock reconciliation, for distribution projects.
- **Actions.**

| Action | Permission |
|---|---|
| View dashboard | `dashboard.project.view` |
| View budget and ledger detail | `budget.view`, `ledger.view` |
| Open alerts | `monitoring.view` |
| Export | `export.list`, `export.finance` |

- **States.**
  - A project without data yet shows targets only.
  - Partial data while loading per card.
  - Closed project: a read-only banner.
- **Components.** Card/Stat, Progress bar (stacked), Table, Alert, Tabs (overview, budget, areas, volunteers), chart (T3.3 library), Drawer (filters).
- **Layouts.**
  - Phone: stacked cards in the order above. Charts collapse to bars with numbers.
  - Tablet: two columns.
  - Desktop: a 12-column grid with progress across the top, alerts and budget side by side, then tables.
- **Phase · task.** 3 · T3.3. **API.** added to openapi.yaml in Phase 3.
- **Built (T3.3, the dashboard on the summary tab).** `apps/web/src/admin/projects/ProjectOverviewPage.tsx` with `summary/` (`SessionProgress.tsx`, `DashboardFilters.tsx`, `ProgressCards.tsx`, `StateFunnel.tsx`, `DistributionFigures.tsx`, `BudgetSection.tsx`, `AreaTable.tsx`, `VolunteerTable.tsx`, `dashboard-api.ts`, `dashboard.css`), on the summary tab of a session (`/admin/projects/:projectId`), below the stage strip, the session select and the whole session's progress cards that every holder of the overview reads:
  - For a holder of `dashboard.project.view` (`canSeeDashboard`: the global roles, the PM, the RPM and the Project Executive) on a session past its draft, read from `GET /projects/{projectId}/dashboard` and its two tables: "আবেদনের ধাপ" (the applications by state as a list of bars, each state's name opening the applications tab by that state and the chosen area for who may open it, and beside the steps "অপেক্ষমাণ তালিকায়" and "গৃহীত হয়নি"; an empty session says "এখনো কোনো আবেদন আসেনি।" above the zeros); "বিতরণ" for a session that distributes (অনুমোদিত, বিতরণ সম্পন্ন, ছবি বাকি, অনুপস্থিত বা পরে, বিতরণ হয়নি); the budget for a reader of the account ("বাজেট", "উপকারভোগীর খরচ" and "স্বেচ্ছাসেবকের পরিচালন খরচ" of the account tab, never added together), always the whole session's, with the line "বাজেট পুরো সেশনের। এলাকা বাছলে এটি বদলায় না।" where the figures around it are of an area; "এলাকা অনুযায়ী" (place, target, applications, approved, distributed, volunteers) and "স্বেচ্ছাসেবক" ("সক্রিয় স্বেচ্ছাসেবক <n> জন · দল <n>টি" and each volunteer's applications, approved, distributed and last day of work; no rating and no category), both 25 rows a page by page number; "মজুদের হিসাব" for a session that distributes (the stock account of the distribution tab).
  - A reader of a part of the session (`reach: area`, an RPM or a Project Executive) sees "নিচের হিসাব আপনার এলাকার।" above the figures; the progress cards above stay the whole session's and say "পুরো সেশন".
  - The Finance Team does not read this dashboard (D-217 (2)): it shows the work of a session, and the team reads the money of every project on `/admin/finance`; the server refuses the team the three reads.
  - The area filter keeps its choice in the address (`divisionId`, `districtId`, `upazilaId`, `unionId`), narrows the figures and both tables, and goes with a state's link to the applications tab; it never narrows the budget.
  - A reader the server refuses the dashboard (403) or who holds no area of the session (404) keeps the part above it; a reader refused the account sees no budget.
  - No chart library: the funnel is a list of bars on the page's own CSS and the progress uses the kit's `ProgressBar`.
  - Tested by `summary/summary.test.tsx`, `summary/dashboard.test.tsx` (MSW fixture `test/msw/dashboard.ts`), `apps/web/tests/contract/dashboard.contract.test.ts` and `apps/web/e2e/dashboard.spec.ts` (the PM and the Dhaka RPM on the demo iftar session, at 1280 and 360 px).
  - "সতর্কবার্তা" for a holder of `monitoring.view` (`canSeeAlerts`: the global roles, the PM and the RPM), between the distribution figures and the budget (`summary/AlertsSection.tsx`, read from `GET /projects/{projectId}/alerts`): the session's open alerts inside the reader's reach, each with its kind as a chip in the colour of its severity with an icon, what it found as a sentence, where (the area, the volunteer or "পুরো সেশন") and since when ("আজ থেকে" or "{n} দিন ধরে"); an alert about waiting applications opens the applications tab by that state and area, and the people of repeated attempts open their profiles for a reader the server names them to. "খোলা সতর্কবার্তা নেই" when none is open; "সব সতর্কবার্তা" opens the alerts list (SCR-117) at this session; a list longer than a page says how many more the list holds. "বন্ধ করুন" stands only on an alert the server lets this reader close (an alert about something that happened, for a holder of `monitoring.alert.close`) and asks a comment. The area filter does not narrow the alerts. A notice of an alert leads to `/admin/projects/{id}#alerts`, which brings the section into view; a lifecycle move reads the alerts again. A reader the server refuses sees no section. Tested by `summary/alerts-section.test.tsx` (MSW fixture `test/msw/alerts.ts`) and in `apps/web/e2e/distribution.spec.ts`.
- **Built (T3.2, the account of a session).** Before the dashboard, a session's money has a tab of its own and a card on its summary:
  - The tab হিসাব of a session (`/admin/projects/:projectId/accounts`, `admin/projects/accounts/`), after বিতরণ, for the officials who hold `budget.view` and `ledger.view` (the PM, the RPM, the Project Executive and the global roles; the Finance Team reads every project on its own page, T3.2 U14); the server answers each part by the caller's scope (`GET /projects/{projectId}/account`, `/expense-claims`, `/ledger`).
  - "বাজেট": পরিকল্পিত, ব্যবহৃত and অবশিষ্ট, and the fund the session is paid from; a session without a cost or a target says "বাজেট ঠিক করা হয়নি".
  - "উপকারভোগীর খরচ" (the cost per person, the target, the cost of the approved applications and what the distribution spent) and "স্বেচ্ছাসেবকের পরিচালন খরচ" (claimed, verified and paid) on two cards of their own, the second saying that these expenses are never added to the beneficiaries' cost; no figure sums the two (BR-131).
  - "খাতের হিসাব": every bucket of the ledger with its sum; "খরচের দাবি": the claims sent by the volunteers of the caller's areas with their state, claimed and verified amounts, the day sent and who decided; "লেজার": the rows newest first with the bucket, the amount, what wrote it (a row that cancels an earlier one says "আগের সারি বাতিল") and who, with "আরও দেখুন" for the next page. The tables turn into cards on a phone.
  - On a self-reliance session, first on the tab for an official who records payments (the PM, the RPM, the Project Executive and the global roles; not the Finance Team, which only reads), "টাকার অপেক্ষায়" (`SupportDue.tsx`, T4.2 part 3, from `GET /projects/{projectId}/support-due`): the families of the caller's areas whose beneficiary passed the final exam and whose support is not paid, oldest pass first, with the beneficiary, the application number, the day of the pass and the amount, the project's cost per beneficiary. "টাকা পাঠান" opens the claims' payment dialog ("পরিশোধ লিখুন") with that amount read-only ("প্রকল্পের জনপ্রতি খরচই সহায়তা হিসেবে যায়; এটি বদলানো যায় না।"), the day, the method and the transaction id, one key while open; once recorded the family leaves the list and the account and the ledger take the payment. A project without a cost per beneficiary shows no button and says to set it in the setup; an empty list reads "এখন কেউ টাকার অপেক্ষায় নেই।". Tests `support-due.test.tsx`.
  - The summary tab shows the same officials the budget card (পরিকল্পিত, ব্যবহৃত, অবশিষ্ট) and the two cost cards inside the dashboard (T3.3).
  - A budget whose approved or spent amount passed its allocation shows on the budget card, on the tab and on the summary, the warning "বাজেট ছাড়িয়েছে · <amount>" (`exceededBy` of the account); the close's dialog of such a session says "এই প্রকল্পের খরচ বাজেট ছাড়িয়েছে <amount>। বন্ধ করলেও এই হিসাব থেকে যাবে।" to a reader of the account, and the close's audit keeps the amount; nothing is blocked (D-225 (2), BR-372).

### SCR-051 Admin area shell

- **Purpose.** The frame of the management screens and admin settings (UX-15): later admin pages open inside it: settings, nisab, audit log, sessions and health since T1.13 (SCR-066 to SCR-069, SCR-073), dashboards in T3.3 and T6.1.
- **Roles.** Department Head, Monitoring Team, Program Manager, and since T1.9 the RPM and the Project Executive for the registrations page. Any other signed-in user sees a "no access" page; a signed-out visitor goes to the login screen. The server enforces every admin permission; the shell only hides.
- **Priority.** parity, with the "best on a larger screen" notice under 768 px (UX-04).
- **Data shown.** Top bar: system name, the signed-in user's name, log out. Sidebar: the admin destinations, with the language toggle as its last item (UX-19; at the end of the row on phones). Content: the dashboard placeholder with today's date (dd-mm-yyyy, English digits).
- **Actions.** Open a destination; switch language; log out (`authenticated`).
- **Entry.** The "অ্যাডমিন" / "Admin" button on the home page, shown to the three roles; the URL `/admin`.
- **Layout and components.** DS §4.5: `NavItem`, `Alert`, `Card`, the language switch and the log-out button of the account screens; lazy route chunk.
- **Built.** T1.7d (plan `docs/plans/2026-10-11-1742-chore-stack-adoption-admin-minimal-plan.md`, U11); tests `apps/web/src/admin/admin.test.tsx`, `apps/web/e2e/admin.spec.ts`.

### SCR-063 Officials

- **Purpose.** The officials of the ERP kept apart by affiliation (DECISION_LOG D-097): the department's own staff, other departments of the Foundation, outside partners; the Department Head and the Monitoring Team create an official and keep the profile.
- **Photos (D-147).** Each row shows the official's uploaded photo, otherwise the initial (BR-290).
- **Roles.** Read: Department Head, Monitoring Team, PM (program), RPM (region) through `permission.view`. Create and new link: `user.create`; profile: `user.profile.manage` (both global roles only, GLOBAL scope).
- **Priority.** parity; the title actions wrap on a phone and the tab list scrolls inside the page.
- **Data shown.** The view switch "তালিকা | অর্গানোগ্রাম" beside the title; three stat cards with the count of each affiliation; three tabs (ডিপার্টমেন্ট কর্মী, ফাউন্ডেশনের অন্য বিভাগ, বাইরের সহযোগী) with search (name, job ID, email, mobile) and the program and role filters; rows: initials and name with the job ID as a chip (or "Job ID এখনও নেই"), designation with the roles as badges, program (department) or unit (others, "—" when none), state with an icon ("পাসওয়ার্ডের অপেক্ষায়" for an account whose link is still open); a card per official on a phone.
- **Actions.** "নতুন অফিসিয়াল" in two steps with a step indicator (1 পরিচয় ও যোগাযোগ: job ID, name, designation, email, mobile, checked before the second step opens; 2 ভূমিকা ও অবস্থান: role without the Department Head role, affiliation and unit, program, supervisor; no area, which comes from the projects, D-193), two columns from 640 px, a bottom sheet on a phone; the profile edit uses the same steps without email, mobile and role; after saving, the link dialog shows once whether the email went out and the link with "লিঙ্ক কপি করুন"; per row the profile edit (with the version read when it opened) and, while no password is set, "নতুন লিঙ্ক" with an optional corrected email; "অর্গানোগ্রাম" opens SCR-064.
- **States.** Loading, empty per filter, error with retry; server messages per field (`user.job_id_taken`, `user.supervisor_invalid`, …).
- **Components.** Tabs, Table with TableToolbar, Badge, Modal, TextField, Select, RadioGroup, UserSearch, Alert.
- **Built.** `apps/web/src/admin/staff/StaffPage.tsx`, `OfficialDialog.tsx`, `LinkDialog.tsx`, `RenewLinkDialog.tsx`; tests `staff.test.tsx`, `apps/web/e2e/staff-accounts.spec.ts`. The names in the list open SCR-076.

### SCR-076 Official profile

- **At a glance (D-233, UX-28, 2026-12-21).** An official's profile is the person's card, a row of figures and four tabs kept in the address (`?tab=info`, `?tab=work`, `?tab=account`), opening on "সারাংশ": the card "এখন যা জানা দরকার" (a password not set yet, an account that waits, is suspended or inactive, the Main Admin), the card "ভূমিকা ও অবস্থান" (the role, the program, the supervisor as a link, the last sign-in) and the card "যোগাযোগ" (the mobile and the email as links with a copy and, below 1024 px, the Job ID with its copy). "তথ্য" holds the identity and the role and place; "কাজ" the extra areas, "প্রকল্প ও কাজ" and the roles held; "অ্যাকাউন্ট" the state, the last sign-in and the devices. The figures ("প্রকল্প", "রিভিউ", "অনুমোদন") are summed from the projects-and-work read of D-147, so only its readers see them, and none are shown for an official every project is open to. From 1024 px the person's card stands in a column that stays in view with the Job ID, the mobile and the email in its band. The actions stay in the person's card on every tab. No new API.
- **Purpose.** One official at a glance (UX-22): who they are, where they sit, their account and devices.
- **Route.** `/admin/staff/:userId`, from the names of SCR-063 and the supervisor link of another profile.
- **Roles.** Read: as SCR-063 (`permission.view`). Edit the profile: `user.profile.manage`; a new set-password link: `user.create` (both global roles only); devices: `session.revoke_user`.
- **Priority.** parity.
- - **Layout (UX-22, 2026-10-20).** The one profile layout, merged from the owner's picture and the earlier page: a breadcrumb; a header card on the brand's soft green with the photo or the initial, the name, the state as badges and the key facts as chips with copy buttons (only values the caller sees; a hidden value is never a chip); an action panel beside the card on a desktop and under it on a phone (every button with its words); the section cards পরিচয় (name, Job ID, designation, mobile, email), ভূমিকা ও অবস্থান (affiliation and unit, program, the supervisor as a link, roles; no area, D-193), বাড়তি এলাকা and অ্যাকাউন্ট (state, last sign-in) on the left, যোগাযোগ and ডিভাইস on the right. **বাড়তি এলাকা (D-193, BR-325; `ExtraAreas.tsx`).** For an Admin, the Department Head, a PM and an RPM, and only where the server lets them reach the official (a 403 or 404 leaves the section out; the Monitoring Team never asks): each live area (a division, a district or "পুরো দেশ") with who gave it, when and why and the button "শেষ করুন", which asks a reason in the confirm dialog; "এলাকা যোগ করুন" opens a dialog with the division, an optional district (none gives the whole division), the reason and, for an Admin and the Department Head alone, the choice "পুরো দেশ"; a refusal of the server (an area outside the giver's own reach) shows in the dialog; the ended areas stay listed under "আগের বাড়তি এলাকা" with who ended each and why. On the own profile the areas are read without the buttons: nobody gives an area to themselves. **রোল বদলান (D-188, BR-321; `RoleChangeDialog.tsx`).** For an Admin and the Department Head, beside "প্রোফাইল সম্পাদনা" in the action panel, never on the own profile, the Main Admin's or an account that is not active: the dialog names the present role ("এখনকার রোল: …"), offers the official roles the caller may give (the present one left out; the Admin and the Department Head to an Admin alone) under "নতুন রোল", says when a role with the whole reach asks for the 12-character password at the next sign-in, and asks a reason; it is sent with the version read on opening; work only the old role may hold keeps it open with the link "হ্যান্ডওভারের পাতা", and a change made meanwhile is said and read again; done, the page reads "রোল বদলানো হয়েছে।". **রোলের ইতিহাস (`RoleHistory.tsx`).** For the holders of `permission.view` who reach the person (left out on a 403 or 404): the roles the person holds and held, the newest first, the present one marked "এখন", each with who gave it and when and who ended it. Plan `docs/plans/2026-10-20-1900-feat-profile-layout-plan.md`.
- **Data.** The existing `GET /users/{userId}` (with the mobile, the email and the last sign-in), the program and role lists, `GET /users/{userId}/sessions`; no new API.
- **Photo and projects (D-147).** The header shows the official's uploaded photo or the initial (BR-290); the Head, the Monitoring Team and the official's PM also see "প্রকল্প ও কাজ", the projects the official works on by year with the figures of their work (`GET /users/{userId}/projects-work`, BR-291 to BR-293).
- **Actions.** প্রোফাইল সম্পাদনা (the edit dialog of SCR-063); নতুন পাসওয়ার্ড লিঙ্ক while the password is not set; ending a device session.
- **States.** Loading, not found, error with retry; a role that only reads sees no action panel.
- **Components.** Breadcrumb, ProfileHeader, ProfileSection, DescriptionList (two columns), ContactList, CopyButton, Badge, Modal.
- **Built.** `apps/web/src/admin/staff/StaffProfilePage.tsx`; tests `staff.test.tsx`, `apps/web/e2e/staff-accounts.spec.ts`.

### SCR-064 Organogram

- **Purpose.** The department's structure by program, computed from roles, home programs, the programs' PMs and the supervisor line (BR-263); never drawn by hand.
- **Roles.** Department Head, Monitoring Team, PM, RPM (`permission.view`, the officials of their scope).
- **Entry and exit.** The breadcrumb কর্মী / অর্গানোগ্রাম (a back link on a phone) and the view switch "তালিকা | অর্গানোগ্রাম" beside the title.
- **Data shown.** Three stat cards (department staff, programs, not placed yet), a program filter and "সব খুলুন" / "সব গুটিয়ে নিন"; the chart: the Department Head on top; one level below, side by side, a dark card "মনিটরিং টিম" with the Monitoring Team under it (they report to the Head) and a green card per program with its member count (owner, 2026-10-17); each official nested under the supervisor (name, job ID, designation, roles, a badge while waiting for the password or suspended), "এখনও স্থান নির্ধারিত হয়নি" for officials without a place. Other departments, outside partners and deactivated officials never appear.
- **Layout.** From 768 px a chart from the top down on a dotted canvas, fitted to the width of the screen when it opens (zoom 40 % to 150 % with "ছোট করুন", "বড় করুন", "পর্দায় মানান"; scrolling sideways when zoomed in): connector lines between the levels, a fold or open button under each card with reports, the last level of only leaves standing in a column; the card shows the initials, name, designation and job ID with a colour band by role (leadership, PM, RPM, field staff). On a phone the same lists read as an indented tree with a line per level. Officials not placed yet stand in a grid of cards below.
- **Built.** `apps/web/src/admin/staff/OrganogramPage.tsx`, `organogram.css`; tests `organogram.test.tsx`, E2E above.

### SCR-066 Settings

- **Purpose.** The settings of the system (DECISION_LOG D-098): the organisation's details, the default language, the monitoring thresholds, the expense category and issue type lists, and the notification channels.
- **Roles.** Department Head and Monitoring Team (`settings.manage`; the channels `provider.settings.manage`; both without role default). The server checks every write.
- **Route.** `/admin/settings?tab=` with the tabs প্রতিষ্ঠান, ভাষা, থ্রেশহোল্ড, তালিকা, নোটিফিকেশন চ্যানেল; sidebar "সেটিংস".
- **Data and actions.** প্রতিষ্ঠান: the Foundation's and the department's names and the address in both languages, a contact mobile and email (two columns from 640 px), "সংরক্ষণ করুন". ভাষা: the default language for a device without a choice and a new official without one (no Hijri date, O-43). থ্রেশহোল্ড: review pending, approval pending, no update and inactive volunteer days (1 to 365), the budget alert percent (1 to 100), the attempts on a known identity that open an alert (2 to 100 times) and the time a distribution photo may take to arrive (1 to 720 hours); the form saves the setting whole. Each form says when it last changed or that the default holds; a saved change shows "সেটিংস সংরক্ষিত হয়েছে।" and the server's message on the field it names. তালিকা: a card per list (খরচের খাত, ইস্যুর ধরন) with the items in order and their state; "নতুন আইটেম" (code, names, order) and an edit dialog (names, order, on or off; the code never changes); nothing is deleted. Below the lists the card "নামের বানানভেদ" (D-174, BR-301) with its explanation "একই নামের ভিন্ন বানান এখানে এক দলে রাখুন। দুই প্রোফাইল একই মানুষ কি না খোঁজার সময় এগুলো এক ধরা হবে; নাম যেমন লেখা হয়েছে, তেমনই থাকবে।": a line per group with its মূল বানান, the অন্য বানান and চালু or বন্ধ; "নতুন বানানভেদ যোগ করুন" and the edit button open one dialog (the main spelling, the other spellings one per line or comma-separated, and on the edit চালু); each spelling is one word of Bangla or English letters and never a title, refused on the field before the server is asked, and a spelling another group holds or one that would chain two groups comes back from the server under the field that holds it, with the word; a group is switched off, never deleted, and every change makes the stored name keys be computed again. নোটিফিকেশন চ্যানেল: the red "ডামি OTP চালু আছে" alert while the fixed code is on (green when off), SMTP read-only (host, port, TLS, sender, whether a login is set), the SMS mode and whether the provider's key is set, and the adapter form (provider code, sender ID, https endpoint without a key, SMS on).
- **States.** Loading per tab, error with retry, forbidden content for other roles.
- **Built.** `apps/web/src/admin/settings/` (`SettingsPage.tsx`, `SettingsForms.tsx`, `ListsPanel.tsx`, `NameVariantsCard.tsx`, `ChannelsPanel.tsx`); tests `settings.test.tsx`, `apps/web/e2e/admin-settings.spec.ts`.
- **Built in U7 of the UAT findings plan (office addresses, D-198).** A "নিরাপত্তা" tab for an Admin only (`OfficeAddressesPanel.tsx`): "অফিসের ঠিকানা (IP)" with one address or range a line, "এই কম্পিউটারের ঠিকানা: …" as the server sees it with "এই ঠিকানা যোগ করুন" while it is not listed, the setting's own rules checked before saving (a range wider than /24 or /56, a repeat, more than 20), and "সংরক্ষণ করুন". The Department Head does not see the tab.

### SCR-067 Nisab versions

- **Purpose.** The zakat nisab, versioned with effective dates (BR-211, D-098).
- **Roles.** Program Manager and above (`nisab.set`).
- **Route.** `/admin/nisab`; sidebar "নিসাব".
- **Data and actions.** The nisab in force today as a stat card; every version newest first with its effective date, amount, state (কার্যকর, আসন্ন, আগের, প্রত্যাহার করা), basis and who added or withdrew it. "নতুন নিসাব": amount in Taka (at most 1,00,00,000), an effective date from today to a year ahead and after the latest version, an optional basis; the server's message stands on the field it refuses. A version not yet in effect is withdrawn with a reason; a version is never edited. "পরিবর্তনের ইতিহাস" lists every addition (the amount, the date it takes effect from, who added it, the basis) and every withdrawal (who and why), newest first, read from the versions.
- **Built.** `apps/web/src/admin/nisab/`; tests `nisab.test.tsx`, E2E above.

### SCR-068 Audit viewer

- **Purpose.** The audit log for the global roles (D-098); PM and RPM histories come inside their pages later.
- **Roles.** Department Head and Monitoring Team (`audit.view` at GLOBAL scope).
- **Route.** `/admin/audit` with the filters in the address (`actorUserId`, `action`, `entityType`, `entityId`, `from`, `to`); sidebar "অডিট লগ".
- **Data and actions.** The range the server used ("সময়সীমা: … থেকে …", the last 30 days by default, a year at most); rows newest first (time, person, action, entity, reason), page by page; filters: person search, action and entity type codes (an invalid code is marked; Enter applies a code as leaving the field does), from and to dates. The entity is named where the log can name it (a person or a beneficiary by name, an application by its number, a project by its name and session, a program by its name). "বিস্তারিত" opens a drawer with time, person, role, action, entity, reason, "কী বদলাল" (the items added to or taken from a list and the fields changed, read from the old and new values; an object in a list reads as its plain fields, its ids left out, never as JSON), IP, device session and the old and new values side by side (one under the other on a phone); "এই বিষয়ের পুরো ইতিহাস" filters the list to that entity for the last year, shown as a notice with "সব এন্ট্রি দেখুন". Secret-looking keys never reach the screen.
- **Built.** `apps/web/src/admin/audit/`; tests `audit.test.tsx`, E2E above.

### SCR-069 Active sessions

- **Purpose.** Every device someone is signed in on, and ending a session (a lost phone).
- **Roles.** Department Head and Monitoring Team (`session.revoke_user` at GLOBAL scope); the RPM keeps the own-region volunteer sessions on the volunteer profile.
- **Route.** `/admin/sessions`; sidebar "সেশন".
- **Data and actions.** Search by name, mobile, email or job ID; chips সব / অফিসিয়াল / স্বেচ্ছাসেবক; rows newest started first: person (with a "মেইন অ্যাডমিন" badge), account kind, device and platform, app version, last seen, started; "সেশন বন্ধ করুন" with a reason; the server refuses the Main Admin's sessions and the message shows in the dialog.
- **Built.** `apps/web/src/admin/system/SessionsPage.tsx`; tests `system.test.tsx`, E2E above.

### SCR-073 System health

- **Purpose.** The state of the system and the storage growth for the IT team (BD-46, D-098).
- **Roles.** Department Head and Monitoring Team (`system.health.view`).
- **Route.** `/admin/health`; sidebar "সিস্টেমের অবস্থা".
- **Data.** The dummy OTP alert; ডাটাবেস, ফাইল স্টোরেজ, জব কিউ each চালু or বন্ধ; version, environment (by its name: চালু সিস্টেম, স্টেজিং, টেস্ট, ডেভেলপমেন্ট) and the month the audit partitions reach; the buckets and the file kinds are named in words, never by their codes; the stored files in total, by kind and by month for the last twelve months (English digits), with when they were measured; a notice instead of the figures when the database did not answer.
- **Storage by bucket (T2.1).** A table before the kinds: each bucket with its files, bytes and the growth since the nightly snapshot of at least 30 days ago ("এখনো জানা নেই" until one exists); on a phone a list of cards.
- **Built.** `apps/web/src/admin/system/HealthPage.tsx`; tests `system.test.tsx`, E2E above.

### SCR-074 Notification texts

- **Purpose.** The texts of the notifications in both languages (NOTIFICATIONS.md §6, D-099).
- **Roles.** Department Head and Monitoring Team (`notification.template.manage`).
- **Route.** `/admin/notification-templates`; sidebar "নোটিফিকেশনের লেখা".
- **Data and actions.** Every notification of the catalogue by its name (its in-app title or email subject as shipped, never its code) with its kind and the version of each channel; "বদলান" opens the editor: the channel (in the app or email), the title or subject and the text in Bangla and English, the values the notification can fill in, "প্রিভিউ" with sample values in both languages, and "নতুন ভার্সন হিসেবে সংরক্ষণ". A text with markup or a link, an unknown value or a person's name in an in-app text is refused with the message beside its field. Messages already written keep their version.
- **Built.** `apps/web/src/admin/notifications/NotificationTemplatesPage.tsx`; tests `notifications-admin.test.tsx`, E2E `notifications.spec.ts`.

### SCR-075 Message deliveries

- **Purpose.** Whether the queued emails and SMS went out (NOTIFICATIONS.md §7, D-099).
- **Roles.** Department Head and Monitoring Team (`notification.delivery.view`).
- **Route.** `/admin/deliveries`; sidebar "বার্তার অবস্থা".
- **Data.** Newest first: when queued, the notification by its name, the recipient, the address partly hidden, the channel, the status (অপেক্ষায়, পাঠানো হচ্ছে, পাঠানো হয়েছে, পাঠানো যায়নি, পরীক্ষামূলক, বন্ধ রাখা), the attempts and the cleaned last error; status chips, channel and dates in the address; cards on phones. The text of a message is never shown. The one-time codes and the set-password links of new officials, which go out at once outside the queue, are listed too: what was sent and to whom, never the code or the link (the dummy code shows as পরীক্ষামূলক).
- **Built.** `apps/web/src/admin/notifications/DeliveriesPage.tsx`; tests `notifications-admin.test.tsx`, E2E `notifications.spec.ts`.

### SCR-077 Project list and project page

- **Purpose.** The programs and projects tab (D-176) on three levels: program, permanent project (a project series) and session (one year's work, what a project was before D-176). The tab shows every program as a card and, as its second view, the sessions in the caller's scope as a list; a program's page shows its projects as cards; a project's page shows its sessions; a session's page shows one session at a glance: its state, facts and lifecycle (DECISION_LOG D-096; BD-09, BD-16, BD-20). The programs page of T1.11 (SCR-112) is merged into the tab. The setup wizard (SCR-060) and the volunteers of a session (SCR-043b) open from here.
- **Routes.** `/admin/projects` (the tab: the cards, or the list with `view=list` or any list filter in the address), `/admin/projects/programs/:programId` (a program's page), `/admin/projects/series/:seriesId` (a project's page, one project series), `/admin/projects/:projectId` (a session's page in its frame with the tabs `setup`, `volunteers`, `applications`, `distribution`, `reports` and `activity` under the same address; see "A session's page" below); `/admin/programs` redirects to `/admin/projects`; the new-project wizard `/admin/projects/new` is SCR-060.
- **The tab (D-176).** One sidebar destination "প্রোগ্রাম ও প্রকল্প" (the phone tab "প্রকল্প") for the five roles that hold `project.overview.view`, and for the Procurement Team, which sees only the list of the house-construction sessions it is attached to (no view switch, no program column or program and project filters, no card read), and on a session's page only "আবেদন" (D-179); anyone else sees the "no access" page and reads no card. The view switch "কার্ড | তালিকা" (`SegmentedControl`) sits in the page header beside "নতুন প্রোগ্রাম" (Head, Monitoring, on the cards only); a new project starts on its program's page. The tab is used on a phone as on a computer, so it shows no "best on a larger screen" notice (only setup screens carry `desktopFirst`, D-203). Changing a filter of the list keeps `view=list` in the address, so clearing the only filter of a link from the home keeps the list. A program edit, a new session and a move of a session's lifecycle refresh the cards (their query lives under the projects' key). Each program is a flip card (`FlipCard`, 380 px high, its figures at the foot of the front): front, its cover (`coverFileId` streamed as the 1,024 px thumbnail, else the drawn `CoverArt`), "প্রোগ্রাম", its name, its short description under the name in at most two lines (D-178; the whole text on the program's page), "মোট প্রকল্প", "চলমান প্রকল্প" and "মোট উপকারভোগী"; back, "প্রোগ্রামের খুঁটিনাটি", its PM or "PM দেওয়া হয়নি", its RPMs (three photos and their number, or "এখনো কোনো RPM দেওয়া হয়নি"), "চলমান সেশনে আবেদন" and "স্বেচ্ছাসেবক", "আপনার করণীয়" (reviews waiting and the waitlist) only when the read gives it, "সব প্রকল্প দেখুন" (the program's page; the card's title opens it too) and "প্রোগ্রাম এডিট করুন" (Head, Monitoring: the program dialog). An inactive program shows "নিষ্ক্রিয়" on its cover. Loading shows three card skeletons, an empty read "এখনো কোনো প্রোগ্রাম নেই।", a failed read the error with a retry.
- **A program's page.** `/admin/projects/programs/:programId` (`ProgramPage.tsx`): the trail প্রোগ্রাম ও প্রকল্প / <program>, the program's name and description, and its permanent projects as flip cards (`ProjectSeriesCard.tsx`, 440 px). Front: the cover (or `CoverArt`), "প্রকল্প", the current session's state on the cover ("সেশন 2026-27 · সক্রিয়", "সেশন 2027 · খসড়া", "চলমান সেশন নেই · শেষ 2025", "এখনো কোনো সেশন নেই"), the days left to apply while it runs ("আবেদন আর 45 দিন"; at seven days or fewer "শিগগির শেষ · আবেদন আর 5 দিন" in the warning tone), the name, the bar "লক্ষ্যের অগ্রগতি" with "412 / 600 অনুমোদিত", and "এই সেশনের আবেদন", "লক্ষ্য পূরণ", "আবেদনের শেষ দিন". Back: "প্রকল্পের খুঁটিনাটি · <code>", the current session's RPMs, "স্বেচ্ছাসেবক", "জেলায় কাজ চলছে", "মোট সেশন", "সব সেশনে উপকারভোগী", "আপনার করণীয়" (reviews waiting, the waitlist, and the budget for whoever may see it) only when the read gives it, else "সেশনের বিস্তারিত আপনার অনুমতির বাইরে", "প্রকল্প খুলুন", and "নতুন সেশন শুরু করুন" where the series' `canCreate` allows. "নতুন প্রকল্প" in the header where the program card's `canCreate` allows opens the project dialog (`SeriesDialog.tsx`: code, names, the short description in both languages, the cover; "নতুন প্রকল্প সেভ হলে প্রথম সেশনের সেটআপ খুলবে।"), whose save opens the first step of its first session (`/admin/projects/new?seriesId=`). Empty: "এই প্রোগ্রামে এখনো কোনো প্রকল্প নেই।".
- **A project's page.** `/admin/projects/series/:seriesId` (`ProjectSeriesPage.tsx`): the trail up to the program, the name and description, "প্রকল্প এডিট করুন" (the same dialog with the version, If-Match) and "নতুন সেশন শুরু করুন" where `canCreate` allows; the facts কোড, প্রোগ্রাম, সব সেশনে উপকারভোগী; the sessions newest first (সেশন, সময় as "06-2027 থেকে 07-2028" through the shared `formatMonth`, as on a session's page, অবস্থা, আবেদন, অনুমোদিত, and "খুলুন" to the session's page or "অনুমতি নেই" where the caller's scope does not reach it), as cards on a phone. "নতুন সেশন শুরু করুন" (`NewSessionDialog.tsx`) asks "শুরুর মাস" and "শেষের মাস" (a year after the newest session by default, or twelve months from this month for a project's first session), shows "সেশনের নাম" from them, "যেখান থেকে কপি হবে" (the sessions the caller reaches, the newest first), and the lists "কপি হবে" and "নতুন করে দিতে হবে"; a project with no session the caller reaches to copy from (an abandoned first step, or every session outside the caller's scope) opens the wizard's first step on the series instead (`/admin/projects/new?seriesId=`), which starts blank, from a workflow or from a template; "খসড়া তৈরি করুন" posts under an Idempotency-Key, stays busy while it runs, shows a refusal (a year already taken) in the dialog, and opens the new draft's setup. The program dialog takes the short description and the cover too; a cover is uploaded after the record's save (`CoverField.tsx`, `saveCover`: compressed, the `cover_upload` slot, then `PUT …/cover`), and one that cannot be set leaves the record saved and says so. Both pages show no "best on a larger screen" notice.
- **A session's page (D-185).** `/admin/projects/:projectId` opens the session in a frame (`frame/ProjectFrame.tsx`, a layout route) that stays on top of every page of the session: the trail প্রোগ্রাম ও প্রকল্প / <program> / <project> / সেশন <label> (and the tab's name under another tab); the header (`RecordHeader`) with the project series' cover (the drawn `CoverArt` for who does not hold the overview, since a cover streams only to its holders), the name as the page's heading, the state chip, the facts সেশন, কোড and প্রোগ্রাম, the series' short description (the session's own for who does not read the series); the actions "সম্পাদনা" (the setup, while a draft or active, for the project roles), the state's main lifecycle move as the one main button (draft "সক্রিয় করুন", active "বন্ধ শুরু করুন", closing "প্রকল্প বন্ধ করুন", closed "আবার খুলুন"; none on the setup tab, whose review step activates), "লিংক কপি করুন" (the session's address inside the app; no share outside it, D-181) and "আরও কাজ" with the other moves and "টেমপ্লেট হিসেবে সংরক্ষণ" for the PM and the global roles; then the tabs (`LinkTabs`) সারসংক্ষেপ, সেটআপ, স্বেচ্ছাসেবক, আবেদন, বিতরণ, রিপোর্ট, কার্যক্রম, each shown to whoever may open its page (the setup and the volunteers to the project roles; the Procurement Team sees সারসংক্ষেপ, আবেদন and the three below), the two not built yet (রিপোর্ট, কার্যক্রম) opening a "শীঘ্রই আসছে" page; বিতরণ opens the office's distribution tab (SCR-033, T3.1). The summary shows the whole header, the other tabs its compact form (a small cover, the name, the state, the actions). The summary tab (T3.3, SCR-050) in this order: "সেশনের ধাপ", the strip খসড়া → আবেদন গ্রহণ → আবেদন শেষ → বন্ধ হচ্ছে → বন্ধ by the state and the window (an active session before its window opens is already at "আবেদন গ্রহণ", "শুরু হবে <date>" under it; a reopened one takes its stage from its window), the window's dates and the close date under their stages and "আবেদনের আর <n> দিন বাকি" while the window is open; a cancelled session says it has no stages; the select "সেশন" with the sessions of the same project the reader may open, and for a reader of the dashboard the area filter "এলাকা"; for the holders of the overview "অগ্রগতি" (marked "পুরো সেশন") with the whole session's cards from `GET /projects/{projectId}/summary` (লক্ষ্য, আবেদন, which opens the applications tab, অনুমোদিত, and বিতরণ সম্পন্ন or কাজ সম্পন্ন) and the bars "লক্ষ্যের বিপরীতে অনুমোদিত" and "অনুমোদিতের বিপরীতে বিতরণ সম্পন্ন"; then the dashboard of SCR-050 for its readers; and last "প্রকল্পের মূল তথ্য" with every fact once (code, session, period, program, workflow, the application window, the limit, the budget for who may see it, activated and closed). A draft shows the strip and the facts only. A failed refetch keeps the frame and its page and shows a retry. Tested by `frame/frame.test.tsx`, `summary/summary.test.tsx`, `overview.test.tsx`, `stage.test.ts` and the E2E journey "a session opens in its frame" in `projects.spec.ts`; pictures `27-session` and `28-session-applications` of `screens.spec.ts`.
- **Roles.** The cards, the program's page and the project's page: the five project roles through `project.overview.view` (counts and the names of the PM and the RPMs only; BR-313). The list and a session's page: Department Head, Monitoring Team, PM (program), RPM (region) and Project Executive through `project.view`; the server filters the list by scope and answers 404 outside it, and a project's page marks each session the caller cannot open "অনুমতি নেই". A program: `program.create` and `program.update` (Head, Monitoring), its cover with `program.update`. A project, its edit, its cover and a new session: `project.create` in its program (its PM and the global roles), shown by the reads' `canCreate`. Lifecycle buttons: `project.activate`, `project.cancel`, `project.deadline.extend`, `project.close`, `project.reopen` (the PM of the program and the global roles).
- **Priority.** parity; the table turns into cards on a phone.
- **Data shown.** List: name (links to the project page) with its code and "সেশন <label>", the session label, program (read from the program cards, so an RPM sees it too) and state badge; state chips (all, draft, active, closing, closed, cancelled) and the program, project (series), year and "ending soon" filters in the page URL with `view=list` (the home page's attention items open the list with them); keyset paging with the total. Session page: the heading "<name> · সেশন <label>" with the trail প্রোগ্রাম ও প্রকল্প / <program> / <project> / সেশন <label>, the state badge, the facts card (code, session, period "06-2026 থেকে 07-2027", program, workflow, application window, per-volunteer limit, budget, activation date), a notice after the wizard saved or activated.
- **Actions.** "নতুন প্রোগ্রাম" and "প্রোগ্রাম এডিট করুন" on the tab; "নতুন প্রকল্প" on a program's page (the project dialog, then the wizard's first step on the new series, SCR-060); "প্রকল্প এডিট করুন" and "নতুন সেশন শুরু করুন" on a project's page and card; open a session; on a session's page: activate a complete draft (a refusal lists what is missing, each item opens its setup step), cancel a draft with a reason (it leaves the list and stays in the audit log), extend the deadline of an active project to a later date with a reason, start closing, close, reopen (each with a reason); open the setup, open the volunteers (SCR-043b), save as a template (SCR-097).
- **States.** Loading skeleton, empty per filter, error with retry and request id, not found, "no access" page for other roles.
- **Components.** Table with TableToolbar, Select, Badge, Card, Alert, ReasonDialog, Skeleton, EmptyState, ErrorState.
- **Built.** `apps/web/src/admin/projects/ProgramsProjectsPage.tsx` with `ProgramCard.tsx`, `CardCover.tsx`, `CardParts.tsx`, `ProjectList.tsx`, `cards-api.ts` and `cards.css`; `ProgramPage.tsx` with `ProjectSeriesCard.tsx`; `ProjectSeriesPage.tsx` with `SeriesDialog.tsx`, `NewSessionDialog.tsx` and `CoverField.tsx`; the program dialog `apps/web/src/admin/programs/ProgramDialog.tsx`; `ProjectOverviewPage.tsx`, `LifecycleActions.tsx`, `ProjectFacts.tsx`, `ReasonDialog.tsx`; tests `projects.test.tsx`, `programs.test.tsx`, `series.test.tsx`, `overview.test.tsx`, `apps/web/tests/contract/program-cards.contract.test.ts` and `series-writes.contract.test.ts`, `apps/web/e2e/projects.spec.ts` and `program-pages.spec.ts`, and the four views in `a11y.spec.ts` and `screens.spec.ts`. The progress figures and the budget bars come with the dashboards (SCR-050).
- **Built (UX-27, the project pages).** A session's header on a phone keeps a small cover beside the name, so the name, the state, the moves and the row of tabs stand in the first screen; there the copy of the link is the entry "লিংক কপি করুন" of the "আরও কাজ" menu for those who have that menu (the copy button stays for a reader without one), and a note says "লিংক কপি হয়েছে।". The row of tabs (`LinkTabs`) fades at the side where more tabs wait, and at 1280 px the nine tabs of a session that builds houses stand in one row. On the summary the session select and the four levels of the area stand in one row from 900 px (two to a row on a phone); the name of the area group is read by screen readers only, since each level carries its own label. On the account tab the two cost cards stand one above the other beside the table of the buckets, and the claims and the ledger take the whole width. On the construction tab each count of "কোন ধাপে কতটি ঘর" that the list can filter by (without people, ready to start, each stage) is a button that narrows the list below to its houses (the `stage` filter in the address) and shows all again on a second press; the finished and the not built ones are counts only; three to a row on a phone. On the distribution tab the two tables carry their names as headings ("স্বেচ্ছাসেবকদের মজুদের হিসাব", "পাঠানো মাল"). The counts above a list (`StatFilterBar`) share whole rows from 1280 px: one row up to six, two even rows up to twelve, so the six states of the project list stand in one row.

## 8. Setup screens (desktop first, UX-04)

### SCR-060 Project setup with component toggles

- **Built (T1.11, a wizard since UX-20).** `/admin/projects/new` starts the step-by-step setup: step 1 basic information (code, names, year, program, workflow) creates the draft with Next; `/admin/projects/:projectId/setup?step=` walks the other steps one at a time: components with their settings in a dialog, budget and the project's one fund saved together (the PM and the global roles only; the kind of fund is chosen, its amount is cost × target, and no second fund can be added, D-212), application window and limit, areas and RPMs, staff access (role, person, area and, inside a division, the districts ticked from the area's own list in a group "জেলা", none meaning the whole area; each row reads the area with its districts or "পুরো এলাকা", and the pencil "…-এর জেলা বদলান" replaces the districts of a place given earlier; while the district list has not come the screen says so with a retry and gives or saves nothing, since no district ticked would mean the whole area, and a row whose names are not read yet tells how many districts it holds, D-193, BR-324), the dawah syllabus while dawah is on, and the review with the project's facts, the missing items (each opens its step) and "সক্রিয় করুন". Back, Next and a step of the indicator save the step on screen first; "খসড়া সেভ করে বের হন" saves and opens the project; a return without `?step=` opens the first step with something missing. The step indicator marks the checked steps complete or missing. Read-only with a notice while closing, closed or cancelled; on a phone only the name, the dates and the switches change. The project list (`/admin/projects`, state chips and the program and year filters in the address) and the project overview (`/admin/projects/:projectId`, the facts and the lifecycle buttons with their reasons; a refused activation lists what is missing) are part of this task; the programs page is `/admin/programs`. Not yet: templates and copies, quotas, scoring, the rules texts, the form link and the document checklist (T1.12 and later), save as template.
- **Built (D-186, the application form).** In the components step the row of "আবেদন ফর্ম" holds a dropdown "আবেদন ফর্ম" with the published ready application forms ("<title> (সংস্করণ <n>)"): the first choice places the form as the project's application form (key `default`); while the project is a draft another choice asks "আবেদন ফর্ম বদলাবেন?" and replaces it (`replace`, the old copy retired by the server, never deleted); once the project runs the row reads "আবেদন ফর্ম: <title>". A form the project built itself stands as the current choice by its own title. "ফর্ম বিল্ডার খুলুন" stays under the dropdown as a small link to the project's forms page. `setup/ApplicationFormPicker.tsx`, tested by `setup/form-picker.test.tsx` and the E2E "a PM chooses the application form from the ready forms" in `projects.spec.ts`.
- **Built (D-176, the session).** The first step starts a session of a project series: `/admin/projects/new?seriesId=` shows the series' code, name and program read-only (never typed) and asks "শুরুর মাস" and "শেষের মাস" (twelve months from this month, Dhaka time, until changed; at most 24 months) with the starting point; Next posts `POST /projects` with the series, the period and the source. Without a series in the address the page says where a new project or a new session starts and links to the tab. The setup's heading is "সেটআপ: <name> · সেশন <label>"; its basic step shows the code, the program (from the program cards) and the session, and edits the period while a draft (on a computer; a phone keeps it fixed, as the year was).
- **Built (T1.12).** Step 1 offers three starting points: a workflow, a template of the library, or a copy of a previous project (only the projects the caller may view); a template or a copy brings the components with their settings, the syllabus and the rules, never the budget, dates, areas, staff or volunteers. A "নিয়মাবলি" step before the review edits the four rules texts in both languages (the Local দায়ী part only while dawah is on; a draft may keep them unfinished, a running project keeps every required text; each saved change is a new version that every volunteer accepts again), and the review lists the missing rules with a link to that step. The project page offers "টেমপ্লেট হিসেবে সংরক্ষণ" (a new template, or in place of an existing one). The template library is at `/admin/templates` (sidebar "টেমপ্লেট", the project-creating roles): every template of the organisation with workflow, version, last change and state; rename, describe, deactivate or activate (never delete); inactive ones on request. The workflow choices of the wizard and of the setup's basics name the kind of project beside the workflow ("ওপেন আবেদন + ভিজিট (বৃক্ষরোপণ)"), and a copy of a previous project, like a new session, lists what comes (the components, the form as a draft to publish, the rules, the syllabus, the scoring) and what is given again (the dates, the budget, the areas, the volunteers, the quotas, a placed ready form, the public link, the Qurbani prices).
- **Package list (T3.1, D-206, BR-339).** The settings dialog of the component "প্রেরণ ও গ্রহণ" lists what a package holds ("প্যাকেটে যা যা থাকে", up to 30 items, each in both languages; add, rename and remove), with a line saying that a volunteer ticks these items for a partial distribution and that the list cannot change once packages are sent. A change after the first dispatch is refused (409 `project.package_locked`) and the dialog shows the reason; saving the same list again is allowed.
- **Expense categories (T3.2, D-212).** The settings dialog of the component "স্বেচ্ছাসেবকের খরচ" lists the active categories of the admin's expense category list as checkboxes under "খরচের খাত" (two columns from the small breakpoint), every one ticked at first; the PM unticks those the project does not need, and the last ticked one cannot be unticked. The ticked codes are saved; the names are always the admin's, and a category the admin switches off is no longer listed. A volunteer's claim offers only the ticked categories.
- **Built (D-172).** The settings dialog of the component "আবেদন ফর্ম" has a part "আবেদনে যা চাওয়া হবে" with four choices of two options each: the identity document (required, or "থাকলে দিন"), the mobile number (required, or "না থাকলে স্বেচ্ছাসেবকের মাধ্যমে যোগাযোগ"), and what a second appearance of the same person and of the same family does at review ("শুধু জানাবে", or "অনুমোদনের আগে কারণ লিখতে হবে"). Each choice shows what the project reads as today (required and held where it never said anything; a new distribution or Qurbani project starts with both optional and both only told), a change touches this project only, and every change is audited with the values before and after (BR-297, BR-309). A draft that changes its workflow starts its components again from the new workflow, so the four choices go back to that workflow's starting values, with the same audit entry. The choices are stored now and read by the volunteer's project read and the phone's snapshot; the application form and the review follow them in the later units of the plan.

- **Purpose.** The PM creates and configures a project from a template or a previous project. They turn components on and off, set the form, budget, deadlines, areas, quotas, rules and the photo rule, and save a draft before activation (BD-09, BD-10, BD-16, BD-20; blueprint A6).
- **Roles.** PM. Department Head and Monitoring Team.
- **Priority.** desktop-first.
- **Data shown.**
  - Steps or sections:
    - basics: name, year, program, fund sources
    - template or copy source
    - components, as toggle rows with their settings
    - form, linking to SCR-061
    - budget: target × cost per beneficiary
    - deadlines and the per-volunteer limit
    - areas and RPM assignment
    - quotas
    - scoring criteria
    - photo rule and photo source (UX-11)
    - rules text for consent
    - document checklist (documentation module, built last, O-34)
  - Lifecycle badge: draft, active, closing, closed.
- **Actions.**

| Action | Permission |
|---|---|
| Create a project, or copy from a template or previous project | `project.create` |
| Configure (components, settings, budget, rules) | `project.configure` |
| Assign areas and RPMs | `project.area.assign` |
| Grant staff access | `project.staff_access.manage` |
| Quotas and scoring criteria | `project.quota.manage` |
| Fund sources | `fund_source.manage` |
| Activate | `project.activate` |
| Extend deadline, with reason | `project.deadline.extend` |
| Close, reopen with reason | `project.close`, `project.reopen` |
| Save as template | `project.template.manage` |

- **States.**
  - Draft autosaved.
  - Validation before activation lists the missing items.
  - Component locked after activation: a lockedReason.
  - Closed: read-only.
  - Phone: the "best on a larger screen" Alert, with only rename, dates and toggles editable.
- **Components.** Step / timeline (section index), Row / Toggle, Field, Table, Card, Alert, Confirm dialog, Drawer (component settings).
- **Layouts.**
  - Desktop: the section index on the left and the editor in the centre, with a summary of the selected components on the right.
  - Tablet: one column with the summary in a drawer.
  - Phone: read-mostly sections.
- **Built in T2.6.** The areas step holds "কোটা" under the areas (`admin/projects/setup/QuotasSection.tsx`): a district or union of the project's areas with its target (one or more), editable while draft or active, every change audited; the received and approved counts are read live (`GET` and `PATCH /projects/:projectId/quotas`).
- **After the re-check (2026-12).** A component of a session that is not a draft asks "“…” বন্ধ করবেন?" before it is switched off; a draft's switches at once.
- **After the UAT (2026-11).** The areas and the quotas pick every level of a place in the same field to type into, the first match standing highlighted so Enter picks it (the kit's `Combobox`, `searchable` on the address fields). In the drawer of "বিতরণ ও ছবি", "একই ছবি হলে সতর্ক করুন" reads as on until the PM turns it off, as the photo rule warns of a near duplicate. In the drawer of the application form, the list "উপকারভোগীর ধরন" says it is kept with the project and its templates, and that the choices an applicant sees are the options of the form's own "উপকারভোগীর ধরন" question, changed in the form builder.
- **Phase · task.** 1 · T1.11 (core), T1.12 (templates, consent, assignment). **API.** tags programs, projects, templates.

### SCR-061 Form builder

- **Purpose.** The PM builds the project's application form. It is assembled from the section library and the field library, with field settings, visibility, conditions, calculations, a live preview and versions (BD-12 to BD-14, blueprint B3).
- **Built (T2.4).** `/admin/projects/{id}/forms` (inside the session's frame, under its setup tab, with the heading "প্রকল্পের ফর্ম") lists the project's forms with "নতুন ফর্ম" (a library template, the mandatory core alone, or a copy of another project's published form); `/admin/projects/{id}/forms/{formId}` is the builder (`apps/web/src/admin/forms/`): the libraries with search and a tick, the outline with move-up, move-down, edit and remove (the core marked and locked), and the settings of the chosen part: labels and help in both languages, required, the seven named text checks, length, value and row limits, options with "other" and branching on an earlier answer, the project's own question (also as a row question of a repeat group), "show when" and "required when" as rows joined by all or any (a deeper seeded condition is read-only with a note; a new row starts with no question chosen and reaches the draft once one is, and a row left without the answer to compare with is dropped when the dialog closes, so no half-made condition is kept), and the calculation as terms joined by plus and minus, two terms multiplied or divided, a repeat-group sum, age from a date of birth, or net assets against the nisab. The draft saves itself with its version; a version changed elsewhere reloads with a notice; leaving with an unsaved change asks first. The preview (a tab, or a fourth pane from 1280 px) draws the draft at a phone's or a computer's width, in bn or en, as a volunteer or an official, and keeps no answer. The version list shows each version with its change summary; publishing asks first with the summary and the note that earlier applications keep their version; a published version offers "নতুন সংস্করণ তৈরি করুন". The public link panel switches the link on with the form and gives its URL with a worded "লিংক কপি করুন" button that says whether the copy worked. The setup review's missing "প্রকাশিত আবেদন ফর্ম" and the application form component open the builder. The version list names who published each version and who last changed the draft, with when (D-121 item 10); no other read names an official.
- **Redesigned (T2.4b, D-122).** One clean page for a person with little technical knowledge: the form itself in the middle, drawn section by section as it will be filled (`FormCanvas`: a click chooses a question, the chosen one shows its type with move-up, move-down, copy and remove, a handle drags a question inside or across sections with `@dnd-kit` and the keyboard moves it with the buttons, each section ends with "এই অংশে প্রশ্ন যোগ করুন", a group's card with "সারিতে প্রশ্ন যোগ করুন", each opening the question types there, a removal says until the next change that "ফিরিয়ে আনুন" brings the question back); every change to the draft is undone and redone from the form head beside the save state ("ফিরিয়ে আনুন", "আবার করুন", and Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z where the focus is not in a text field, no dialog is open and no question is being dragged; each change is a step of its own, except that typing in one place within a second is one step; an undo or a redo chooses the question of that step again without leaving the "ফর্মের সেটিং" tab; the last 100 steps are kept, and another version or a draft read again after a change made elsewhere starts afresh; D-171); on the left the two tabs "প্রশ্ন যোগ" (the 22 types in six groups with an icon, a plain name and an example; a press adds an empty question after the chosen question or at the end of the chosen section, a drag places it) and "লাইব্রেরি" (the ready questions by their section, in the seed's order, with a search, one question's "+" or "পুরো অংশটি যোগ করুন", what the form holds marked "ফর্মে আছে"); on the right the tabs "প্রশ্নের সেটিং" (short groups: মূল তথ্য, অপশন, উত্তরের নিয়ম, সারি, হিসাব, কখন দেখাবে, কখন আবশ্যক হবে; a condition and a calculation read as one sentence with a button that opens their editor in a dialog) and "ফর্মের সেটিং" (the name, the versions, the public link); "প্রিভিউ" opens the preview in a dialog and "প্রকাশ করুন" sits in the header; nothing chosen shows the three steps. A new question of the project's own takes its type from the left and is added at once, its texts written in the settings (see "Adding and moving without detours"). A calculated question may stay without its rule in a draft, tagged "হিসাবের নিয়ম দিন"; publishing refuses it (D-123). The library holds the group "পরিবারের সদস্যরা" beside "আয়কারী" (D-124). The words say "প্রশ্ন", never "ফিল্ড".
- **Ready forms (T2.4c, D-125 to D-129).** The same builder opens a ready form outside the projects (`/admin/ready-forms/{formId}`) and the question library (`/admin/question-library`). Only the Monitoring Team and the Department Head build; a PM, an RPM or a volunteer sees a form read-only or not at all. Nothing is pre-placed: a new form starts with one empty section, and "নতুন অংশ" adds another. A question is made an identity question under "এটি পরিচয়ের কোন প্রশ্ন" (one of the seven identity roles: NID or birth registration, name, father's or husband's name, mobile, gender, address, village) from the settings; the mark sets the question's type, keeps it required, unconditional and seen by everyone, and is shown on the canvas as "পরিচয়: …". A form of the kind "উপকারভোগীর আবেদন" publishes only with all seven marks, and the list beside the Publish button names the roles still missing in one line ("পরিচয়ের প্রশ্ন বাকি: …"); a form of the kind "অন্যান্য" takes no marks. The kind shows beside the version in the header. On a project, "তৈরি ফর্ম বসান" places a published ready form as a published copy that names its source and opens read-only with a note; when the ready form has a newer version the builder offers "নতুন সংস্করণ নিন", and earlier applications keep their version. "নতুন ফর্ম" (a form of the project's own) stays for the two global roles. The public link shows only for a project's beneficiary application form. Switching it on for a form while it is live on another form of the project asks first: the dialog "লিংক বদলাবেন?" names the form whose link stops, and "হ্যাঁ, লিংক বদলান" moves it (D-179); an unpublished draft opens only for those who may edit the project's forms.
- **Safe deleting (D-171).** A removed part comes back with "ফিরিয়ে আনুন" like a removed question: each removal is one step of its own, and the notice above the panes names what went until the next change. A row question of a list ("কয়েকজনের তালিকা") has "কপি" and "সরান" in its own bar beside up and down; its copy stands right after it inside the list, and removing it leaves the list and its other row questions. When another place of the form reads a question that is being removed (a "কখন দেখাবে" or "কখন আবশ্যক হবে" condition, a part's condition, a calculation, the number of a list's rows, the options that follow its answer, its answer put into a label or a help text), the dialog "এই প্রশ্নটি অন্য জায়গায় ব্যবহার হচ্ছে" lists "যেখানে ব্যবহার হচ্ছে" with each place's question and the kind of use; "বাতিল" changes nothing, and "প্রশ্ন ও এই ব্যবহারগুলো সরান" removes the question and those uses in one step that one "ফিরিয়ে আনুন" brings back: a condition that read only it goes, a group of conditions loses that comparison, a calculation loses its rule (the question stays and shows "হিসাবের নিয়ম দিন"), the list follows no question for its rows, the options always show, and the inserted answer leaves the text. A part whose questions are read from other parts asks the same way ("এই অংশের প্রশ্ন অন্য জায়গায় ব্যবহার হচ্ছে", each line naming the question that is read); what its own questions read among themselves goes with it without a question. A question or a part nothing reads is removed at once (`usesOf`, `usesOfSection`, `removeFieldWithUses`, `removeSectionWithUses` in `draft.ts`; `UsesDialog.tsx`). The only part of a form is not removed (a draft without a part cannot be saved): its menu shows "একমাত্র অংশ সরানো যায় না" in place of the removal.
- **Adding and moving without detours (D-171).** No dialog asks for a new question. A press on a type of the left pane (or its drop on the canvas) adds an empty question at once: right after the chosen question (in a list's rows when the chosen one is a row question, at the end of the rows when it is the list; a list or a number table, which rows do not take, goes after the whole list), else at the end of the chosen part, else at the end of the last part. The new question is chosen, brought into view, and the cursor stands in its Bengali text in the settings pane ("প্রশ্নের লেখা (বাংলা)"), so the person types the question straight away; a draft saves without the texts, and the list beside Publish names them until they are written. A choice starts without options, written in the options editor of the settings pane; a number table starts with one row and one column. On the canvas a question with no text yet reads "লেখা ছাড়া প্রশ্ন" in the muted ink, never an empty row, and its buttons go by that name. "এই অংশে প্রশ্ন যোগ করুন" at the end of each part and "সারিতে প্রশ্ন যোগ করুন" of a list open a menu of the question types in the order of the left pane's groups, each with its icon and name (the rows' menu without the list and the number table), reachable by the keyboard, and the chosen type is added at that place. A library question added from the "লাইব্রেরি" tab is chosen and brought into view; an empty library says "লাইব্রেরিতে এখনো কোনো প্রশ্ন নেই।" and "এমন কোনো প্রশ্ন নেই।" stays for a search without a find. The chosen question's bar has a menu "… অন্য অংশে নিন" that lists the other parts; the chosen part takes the question at its end, where it stays chosen and comes into view (a list goes with its row questions; a row question has no such menu; an identity question is not offered a part that is official-only or conditional; a form of one part shows no menu). Each addition and each move is one step for "ফিরিয়ে আনুন". The key of a new or a copied question is `q_` and six random lowercase letters and digits, unique in the form and never made from a text; a library question keeps the library's key, and existing keys stay (`addOwnQuestion`, `duplicateField`, `moveFieldTo` in `draft.ts`).
- **A save that tries again (D-171).** The save state sits in the form head and is announced: "সংরক্ষণ হচ্ছে…", "সংরক্ষিত", and in the error tone "সংরক্ষণ হয়নি" with its reason. A save that failed on the way (no network, no answer within 20 seconds, a failing or busy server) is sent again by itself after 2, 5 and 15 seconds, then every 30 seconds (a busy server's `Retry-After` is followed when it is longer, up to one hour), at once when the browser reports the connection back, and by the button "আবার চেষ্টা করুন"; the head says "সংযোগ নেই। সংযোগ ফিরলেই আবার চেষ্টা করা হবে।" without a connection and "একটু পরে নিজে থেকেই আবার চেষ্টা করা হবে।" otherwise. A draft the server refuses (a 422) is not sent again: the head shows the server's words, the named questions show theirs, and the next change is saved as usual. "প্রকাশ করুন" waits while the draft is not saved and says why ("খসড়া সংরক্ষণ হলে তবেই প্রকাশ করা যাবে", on the pointer and for a screen reader). Leaving the page with a change not yet saved saves it first and goes on; the dialog "সংরক্ষণ হয়নি, তবুও চলে যাবেন?" asks ("চলে যান" or "থাকুন") when that save fails, and when it has run for 3 seconds without an answer (the page then leaves by itself if the save goes through meanwhile); a further try to leave while one is held starts no second save; the browser's own question guards a closed tab or a reload. A version changed elsewhere still reloads with its notice (`use-draft-save.ts`).
- **What to fix before publishing (D-171).** While a draft is built on a computer by a person who may publish it, the button "প্রকাশের আগে ঠিক করুন (n)" stands beside "প্রকাশ করুন" with the number of lines, and is not there when nothing is left. It opens a dialog that lists what stands between the draft and its publishing: the identity questions still missing in one line; "যেসব লেখা বাকি", one line per question or part and place, worded by the place and the language ("প্রশ্নের ইংরেজি লেখা বাকি", "অপশনের ইংরেজি লেখা বাকি (2টি)", "সহায়ক লেখার ইংরেজি বাকি", "অংশের নাম (ইংরেজি) বাকি", a table's row or column name, a calculation result's name); "আরও যা ঠিক করতে হবে", every other problem of the publish check in the errors catalogue's words (a calculated question without its rule, an identity question that is optional, hidden or of another type, a rule that names a missing question, points above 100); and "শেষবার চেষ্টা করার সময় যা ধরা পড়েছে", what the server refused last that the check here does not know, in the server's words, with the note to press "প্রকাশ করুন" again once it is fixed. A line names its question or part and is a button: it closes the list, chooses that question or part, brings it into view on the canvas and gives it the focus (the points line opens the score dialog); a line about the whole form is plain text. The list is computed from the draft on every change by the engine's own publish check (`checkDefinition` of `@css/shared/forms`, the server's), so a line leaves as soon as its cause does and nothing is wiped by an edit. "প্রকাশ করুন" opens this list instead of the confirmation while that check finds anything, and asks with the change summary once it finds nothing. A refusal of the server (of the publish, or of a save) lands in the same list and opens it; what only the server knows stays through the edits made elsewhere until the server is asked again (the next publish, or the next save that goes through) and leaves once the question or the part it names is changed or removed, does not hold "প্রকাশ করুন" back, and shows on its question as before; a failed publish that names nothing shows above the panes. On the canvas a question or a part with a line carries a warning mark named "ঠিক করতে হবে" (an icon, not colour alone), and says what is to fix once it is chosen. A published version, the phone's text-only mode and a role that does not build show neither the list nor the marks (`publish-entries.ts`, `PublishChecklist.tsx`).
- **The identity questions in one press (D-171).** A beneficiary application form that still lacks identity questions offers "পরিচয়ের প্রশ্নগুলো যোগ করুন" in two places, on a computer and once the library is read: on a start card at the top of the canvas while the form has no question at all ("পরিচয়ের প্রশ্ন দিয়ে শুরু করুন", with the seven named), and under the identity line of the list beside Publish. One press adds a question for every role no question is marked with, in the order of the roles, at the end of the first part that everyone always sees (a new part at the end of the form when there is none): the library's own question of the role, with its texts in both languages and its settings, where the library has one of the role's type that the form does not hold yet; otherwise a new question of the role's type with its mark, worded in both languages from the catalogue (`forms.builder.identity.wording`: "উপকারভোগীর নাম" / "Beneficiary's name", and so on), so nothing is added to the missing texts and the wording can be changed afterwards. Every added question is required and has no condition. The first of them is chosen and brought into view, the list closes, and its identity line is gone; one "ফিরিয়ে আনুন" takes them all away. A role already marked is not added again; a form of the kind "অন্যান্য" and the question library are offered nothing (`addIdentityQuestions`, `missingIdentityRoles` in `draft.ts`). With the seven, the same press adds two questions that are no identity questions (D-172, BR-300), right after the form's mobile question: "নম্বরটি কার?" (a choice whose options are the reference list `mobile_owner`, shown read-only like the gender's; it fills `mobile_owner_code`) and after it "যাঁর নম্বর, তাঁর নাম" (a short text of at most 200 characters; it fills `mobile_owner_name`), the library's own questions of those columns where it has them, otherwise worded from the catalogue. Neither is required or carries an identity mark; the first shows only when the mobile is answered, the second only when the owner is answered and is not "নিজের". A form that already has a question for a column gets no second one. A form that already has all seven identity questions is not offered the press; there the two are asked for on the mobile question: on a computer, while the form has no question that fills `mobile_owner_code`, the settings of the question marked as the mobile show, under the identity mark, the secondary button "‘নম্বরটি কার?’ প্রশ্ন দুটি যোগ করুন" with the line "মোবাইল নম্বরটি নিজের, পরিবারের নাকি প্রতিবেশীর, তা জানতে দুটি প্রশ্ন মোবাইলের পরে বসবে।". One press puts the two right after the mobile, the first of them chosen and in view, as one step to undo; the button then goes, and it is not shown on a phone, on a form of another kind or to a role that does not build forms (`addMobileOwnerQuestions`, `lacksMobileOwnerQuestion` in `draft.ts`; `addIdentityQuestions` adds the two on such a form as well). The same press also adds, right after the form's father's or husband's name question, "এটি পিতার নাম নাকি স্বামীর নাম?" (D-174, BR-310: a choice whose options are the reference list `guardian_relation`, "পিতা" and "স্বামী", shown read-only like the gender's; it fills `guardian_relation_code`), the library's own question of that column where it has one, otherwise worded from the catalogue; it is not required, has no condition and carries no identity mark, and a form that already has a question for the column, or has no father's or husband's name question, gets none (`addGuardianRelationQuestion` in `draft.ts`). The start card says so: "এক চাপেই সাতটিই যোগ হবে, সঙ্গে মোবাইল নম্বরটি কার তা জানার দুটি প্রশ্ন আর নামটি পিতার নাকি স্বামীর, সেই প্রশ্ন". On an empty form the press therefore adds ten questions: the seven identity questions, the relation and the two on whose number it is.
- **The fixed questions (D-237).** On a beneficiary application form the library tab of the left pane opens with "নির্দিষ্ট প্রশ্ন" and its hint (the system reads these questions; their texts can be changed), above the library and also while the library is empty: "যাকাত মূল্যায়ন" and "বৃক্ষরোপণের আবেদন", each a group with its count of questions that lists them, marks those the form holds with "ফর্মে আছে", and ends with "পুরো অংশটি যোগ করুন"; the press adds the part at the end of the form with the keys the system reads, its first question chosen and in view, one step to undo, and the group then says "অংশটি ফর্মে আছে।". The question library and a form of another kind show no fixed questions. `AddPane.tsx` (`ReadyList`), `addReadySection` in `draft.ts`, the sets in `@css/shared/forms` (`ready-sets.ts`), tested by `ready-forms.test.tsx`, `draft.test.ts` and the E2E of the publish list in `form-builder.spec.ts`.
- **Quick options (D-171).** The options of a choice question are one row each in the settings pane: the Bengali and the English text side by side ("অপশন n (বাংলা)", "অপশন n (ইংরেজি)"; under each other only where two no longer fit), then icon buttons with the option's number as their name and tip ("অপশন 2 উপরে নিন", "অপশন 2 নিচে নিন", "অপশন 2 সরান"), two by two in the narrow pane so the row stays one line, and a fourth ("অপশন 2-এর আরও সেটিং দেখান" / "… লুকান") that opens the option's further settings under its row: "অপশন n বেছে নিলে লেখার ঘর খুলবে" and, while the question branches, the earlier answer the option follows. Those settings stand open by themselves where they are in use (an "other" option, an option that follows an answer, every option of a branching question). Enter in either text adds an option right after it with the cursor in its Bengali text (never while a letter is still being composed by a Bengali keyboard); Backspace in the Bengali text of an option whose two texts are empty removes it and puts the cursor in the option before (a held key that has just emptied the text removes nothing; when the last option goes the cursor stands on "অপশন যোগ করুন"); several lines pasted into a Bengali text become one option per non-empty line, the first going into the option itself where the cursor stands (in place of what is selected, so what the option already says stays) and the others right after it; several lines pasted into an English text fill the English of that option and the ones after it line by line, a line with no option left becoming a new option at the end; a question holds 100 options. While the list is empty "হ্যাঁ / না বসান" fills হ্যাঁ/Yes and না/No in one press. "অপশন যোগ করুন" puts the cursor in the new option. Typing in an option is one step for "ফিরিয়ে আনুন"; adding, removing, moving, a paste and the yes/no press are each a step of their own. A new option's code is `o_` and six random lowercase letters and digits, unique in the question, never made from its text; existing codes stay, so the conditions, points and branching options that name them go on working. An option written in one language saves in the draft and stands in the list beside Publish as a missing text. A question whose options come from a reference list stays read-only, and the phone changes the texts alone. The row buttons of the condition rows, the calculation parts and a table's rows and columns are the same icon buttons (`OptionsEditor.tsx`, `RowButtons.tsx`; `emptyOption`, `insertOptionAfter`, `pasteOptions`, `yesNoOptions` in `draft.ts`).
- **The translations (D-171).** "অনুবাদ" in the header (a draft only, on a computer and on a phone; with the number of texts still missing as a small badge and in its name, "অনুবাদ: 15টি লেখা বাকি") opens a large dialog, full screen on a phone, that lists every text of the form in both languages, so a form built in Bengali alone becomes publishable from one place. The texts stand part by part under the part's name, in the form's order: the part's name, then each question's text with, a step in under it, its help text and placeholder (only where the question has one), its options, its table's rows and columns and its calculation's text results. A row is two fields side by side (under each other below 600 px), named by what the text is ("অংশের নাম (বাংলা)", "প্রশ্ন 2 (ইংরেজি)", "প্রশ্ন 2: সহায়ক লেখা (বাংলা)", "প্রশ্ন 2: অপশন 1 (ইংরেজি)", "প্রশ্ন 2: ছকের সারি 1", "প্রশ্ন 2: ছকের কলাম 1", "প্রশ্ন 2: হিসাবের ফল 1"; the number is the question's place in its part). A question marked with an identity role says so above its row ("পরিচয়: নাম"), so an identity question added empty can be worded here; a text whose question's own row is not in view names its question ("প্রশ্ন: …"). A field that lacks its text carries the warning mark named "বাকি" (an icon, not colour alone). The line above the list says "N টি লেখা বাকি", the number the list beside Publish counts (each language of each text once), or "সব লেখা দুই ভাষাতেই আছে"; the switch "শুধু বাকি" leaves the rows that lack a language, a row staying in view while it is written until the switch is turned again, a part with nothing missing left out, and "কোনো লেখা বাকি নেই।" when none is. A help text or a placeholder emptied here in both languages leaves the form, and its row stays under its question with both fields empty until the dialog closes, so it can be written again. What is typed goes into the draft at once and is saved like every change; the typing in one field is one step for "ফিরিয়ে আনুন", another field another step. The options a reference list gives are shown to read with their note. "অনুবাদ খুলুন" under "যেসব লেখা বাকি" of the list beside Publish opens the same dialog with "শুধু বাকি" on. A published version shows no "অনুবাদ". A long form draws its first 60 rows at once and the rest right after, and a keystroke redraws its own row only (`TranslationsDialog.tsx`; `textsOf`, `setText`, `missingIn`, `missingTextCount` in `draft.ts`).
- **Room for the form (D-171).** The form in the middle is the widest of the panes at every width: the left pane is 208 px wide (224 px from 1280 px, so a type's name stays on one line, and 240 px from 1440 px) and the settings pane 288 px (320 px from 1440 px), the form takes the rest (about 380 px at 1280 px beside the shell's open sidebar, about 370 px at 1024 px); an option's two texts stand side by side in a wide editor and one under the other, each with its own label, where the editor is under 400 px (a container query on `.fb-opt-editor`), and from 768 px the builder runs to the edges of the admin area, over the 24 px that area keeps around its other pages. The side panes stay in view under the shell's header while the form scrolls, each scrolling inside itself. Each side pane has a round fold button riding the edge that faces the form, like the shell's own sidebar button: "প্রশ্ন যোগের তালিকা লুকান" and "সেটিং লুকান" fold the pane to a narrow strip that holds the button alone ("প্রশ্ন যোগের তালিকা দেখান", "সেটিং দেখান"), and the form takes the room. The folded left pane keeps its tab, its search and its open groups. The choice is kept on the device (`localStorage`, key `css_form_builder_folded`), a convenience only: where the storage is blocked or holds something else the panes open unfolded and a fold lasts for the visit. Under 1024 px the settings have no column: choosing a question or a part, and adding a question (whose Bengali text takes the cursor), opens them over the form in the kit's `Drawer` (from the right, a sheet from the bottom under 600 px) named "প্রশ্ন ও ফর্মের সেটিং" with the same two tabs; closing it leaves the question chosen with its bar, and choosing it again opens it again; the form's own settings (name, versions, public link) open there from "ফর্মের সেটিং" in the form head. A folded settings pane on a computer behaves the same way. The drawer belongs to the way the settings were shown when it opened: a screen that widens or narrows, or a fold or unfold of the pane, closes it for good (it does not come back by itself). A part added there ("নতুন অংশ") opens it with the cursor in "অংশের নাম (বাংলা)", as an added question opens it with the cursor in its text; beside the form the focus stays on the button. A line of the list beside Publish opens it on its question or part, since what is to mend is in the settings: the settings keep the focus, the question comes into view behind them, and when they close it has the focus. The undo and redo keys work in the drawer as in the pane (from a switch or a button, not from a text field); when an undo takes away the question the drawer showed and nothing was chosen before it, the drawer closes, otherwise it shows the question chosen before. From 768 to 1023 px the left pane stays beside the form with its fold button; a phone shows the form alone. The chosen question's bar keeps its buttons at their size, small and in the bar's own light ink, and its type's name gives way: where the question is too narrow the name is cut short with the whole name as its tip; at 1024 px the longest type's name shows whole and no button touches it (`use-pane-folds.ts`, `builder.css`; checked by `e2e/form-builder.spec.ts`, pictures at 1280, 1024 and 768 px in light and dark from `e2e/screens.spec.ts`).
- **A drag that shows its landing (D-171).** A question taken by its handle stays in its place, dimmed, while its name follows the pointer in a dark chip (a type dragged from the left pane goes by its type's name), and no other question moves. A green line marks where it will land: before the question whose upper half the pointer is in, after the one whose lower half, and under the last question of a part while the pointer is in the part's empty end (in a part with no question, above its note); between two questions and above the first one the next question down counts, so the line does not jump away in the gaps. Over its own place, over a place that would leave the form as it is, over a part an identity question may not go to, and outside every part there is no line and a drop changes nothing. The drop puts the question exactly where the line was. What happens is said aloud in the person's language through the drag's live region, with the question's text and the part's name: "মোবাইল নম্বর তুলেছেন।", "মোবাইল নম্বর পরিচয়-এ দ্বিতীয় স্থানে বসবে।" (the place as an ordinal word up to the tenth, "12 নম্বর স্থানে" beyond it), "এখানে ছাড়লে মোবাইল নম্বর আগের জায়গাতেই থাকবে।", "মোবাইল নম্বর পরিচয়-এ দ্বিতীয় স্থানে বসেছে।", and "সরানো হয়নি। মোবাইল নম্বর আগের জায়গাতেই আছে।" when the move is given up; a dragged type is "নতুন ছোট লেখা প্রশ্ন", with "এখানে ছাড়লে কোনো প্রশ্ন যোগ হবে না।" and "কোনো প্রশ্ন যোগ হয়নি।" where it lands nowhere. The handle's description, how the keyboard picks a question up, moves it and puts it down, is in the person's language too. Picked up with the keyboard (Space on the handle, the arrow keys, then Space or Escape), a question lands after a question further down its own part and before any other, with the same line and the same words; the buttons of the chosen question's bar remain the plain keyboard way (`pointed`, `dropTarget` and `halfByOrder` in `drop-target.ts`; `CanvasDnd` in `FormCanvas.tsx`; the texts under `forms.builder.dnd`). The place is also in the page for a test or a tool to read: `data-landing="before"` or `"after"` on the question the line is drawn at, `data-landing="end"` on the part, with `data-testid` `question-<key>`, `part-<key>` and `drag-name` (the dragged name); the line is styled from that attribute. A drag that scrolls the page lands where the pointer is: the places are read as they are at that moment.
- **Plain words (D-171).** The builder says one word for one thing, in words a person without technical training uses, in both languages. A question's text is "প্রশ্নের লেখা" ("প্রশ্নের লেখা (বাংলা)", "প্রশ্নের লেখা (ইংরেজি)"; never "লেবেল"), a part's name "অংশের নাম (বাংলা)" and "অংশের নাম (ইংরেজি)", and a question with no text yet "লেখা ছাড়া প্রশ্ন". A choice is an "অপশন" everywhere. The identity questions are "পরিচয়ের প্রশ্ন": the settings ask "এটি পরিচয়ের কোন প্রশ্ন" with "পরিচয়ের প্রশ্ন নয়" as the answer for any other question (no "পরিচয়-চিহ্ন"). An answer a question starts with is "আগে থেকে বসানো উত্তর" ("যে লেখা বসানো থাকবে", "যে সংখ্যা বসানো থাকবে"). The priority score is "স্কোর" in the header's button, its dialog, each answer's score ("{option}: স্কোর"), the ranges ("স্কোরের সীমা") and the change summary, as on the office's review screens; "নম্বর" stays for numbers such as a mobile number. A dialog closes with "ঠিক আছে". A rule is given and changed with "শর্ত দিন" / "শর্ত বদলান" and "হিসাবের নিয়ম দিন" / "হিসাবের নিয়ম বদলান", the words of the tag "হিসাবের নিয়ম দিন" on the canvas; what goes is "সরান", not "মুছুন". The fields of a condition read as a sentence: "শর্ত 1: কোন প্রশ্নের উত্তর", "শর্ত 1: উত্তরটি কেমন হলে" (সমান, বেশি, কম, ফাঁকা …), "শর্ত 1: কিসের সঙ্গে তুলনা" ("একটি নির্দিষ্ট উত্তর" or "অন্য প্রশ্নের উত্তর"), then "শর্ত 1: কোন উত্তরের সঙ্গে তুলনা" or "শর্ত 1: অন্য কোন প্রশ্নের উত্তরের সঙ্গে তুলনা"; with more than one condition "কয়টি শর্ত মিলতে হবে" takes "সবগুলো" or "যেকোনো একটি". A number question's limits are "সবচেয়ে ছোট সংখ্যা" and "সবচেয়ে বড় সংখ্যা". The left pane's first line is one short sentence: "যে ধরনের প্রশ্ন চান, চাপুন বা টেনে ফর্মে বসান।". The messages of the publish check that the list beside Publish shows (the `form.*` errors) use the same words.
- **Roles.** Department Head and Monitoring Team build and publish (`form.build`, `form.publish`) and manage the library (`form.library.manage`); the PM places a ready form and takes its newer versions (`form.place`) and keeps the public link (`form.public_link.manage`) (D-125, D-129).
- **Priority.** desktop-first.
- **Data shown.**
  - Left: the question types in six groups, and the library by section with a search (T2.4b).
  - Centre: the form as it will be filled, section by section; questions move by drag, with a line where the dragged one will land, or by the chosen question's buttons (T2.4b; D-122 allows drag here only).
  - Right: the question's settings in groups, or the form's settings:
    - label in bn and en
    - type
    - required
    - visibility (all or official only)
    - options and branching
    - conditions
    - calculation
  - A live preview that toggles between phone and desktop, in bn or en.
  - Version list with a change summary.
  - The identity questions are marked by their role, not pre-placed (D-126, superseding the pre-placed core of BD-13).
- **Actions.**

| Action | Permission |
|---|---|
| Edit the draft version | `form.build` |
| Publish (creates an immutable version) | `form.publish` |
| Place a ready form on a project; take its newer version | `form.place` |
| Configure the public link (a beneficiary application form only) | `form.public_link.manage` |
| Edit and publish the question library | `form.library.manage` |

- **States.**
  - Published versions are read-only, with a "create new version" action.
  - Logic errors, such as a circular condition, show inline.
  - A failed save shows in the head in the error tone with its reason and a retry; it is tried again by itself.
  - Leaving saves an unsaved change first and asks only when that save fails or takes long.
  - Phone: the notice; label and option text edits only.
- **Components.** Tabs, Disclosure, Field, Row / Toggle, Menu (section), Form renderer (the canvas sketch and the preview), Modal (preview, condition and calculation editors, the new question), Badge (version), Confirm dialog (publish), Alert (the removal's notice), Icon button (undo, redo, the fold of a side pane), Button (retry of a failed save), Drawer (the settings under 1024 px).
- **Layouts.**
  - Desktop: three panes (add, canvas, settings) from 1024 px, the canvas the widest, the side panes in view while the form scrolls and each folding to a strip; the preview in a dialog.
  - Tablet (768 to 1023 px): the add pane beside the canvas, the settings in a drawer over the form.
  - Phone: the canvas alone, read-mostly; the settings of the chosen part in a sheet from the bottom.
- **Built in T2.6.** The settings pane has a "স্কোর" group for a choice question (a score per option) and a number question (ranges with their score), outside a repeat group (`ScoreSettings.tsx`); the header's "স্কোর" button opens the dialog "স্কোর" (`ScoringDialog.tsx`: the score of "আগে সহায়তা পাননি" and the highest total, warning above 100). Scoring is optional; the score is never shown to a volunteer or a public-link visitor; the version summary names a points change.
- **Built in T2.4d (D-133).** The calculation dialog builds a value by clicking parts that read as a sentence (`CalculationEditor.tsx`): an answer, a number, "হিসাব (+ − × ÷)" with its parts and brackets, "যদি … তবে" with a condition per branch and "নইলে", a text result, a group's sum or counted rows, a table cell, the age and the nisab rules; "সূত্র লিখুন" takes the same as a typed formula with the questions' names (`formula.ts`), naming a mistake and its place, and "দশমিকের পর ঘর" rounds it; the text results are kept with the question. A question may start with an answer filled in beforehand ("আগে থেকে বসানো উত্তর": today's date, a text or a number) and be read-only (`DefaultSettings.tsx`); a "সংখ্যার ছক" question has rows and columns named in both languages (`TableSettings.tsx`); a repeat group's rows may follow an earlier number ("সারির সংখ্যা যে প্রশ্ন থেকে", which gives that number a range of 0 to 50); a condition compares with a value or with another answer ("একটি নির্দিষ্ট উত্তর / অন্য প্রশ্নের উত্তর"); "উত্তর বসান" puts an earlier answer into the question's text.
- **Phase · task.** 2 · T2.4, T2.4b, T2.4c, T2.4d. **API.** tag forms.

### SCR-113 Ready forms and the question library

- **Purpose.** The Monitoring Team and the Department Head keep the organisation's forms in one catalogue outside the projects, and the one question library the builder picks from (D-125, D-127, D-129).
- **Built (T2.4c).** `/admin/ready-forms` (`apps/web/src/admin/forms/ReadyFormsPage.tsx`) lists each ready form with its kind ("উপকারভোগীর আবেদন" or "অন্যান্য") and how far it is published ("সংস্করণ 1 প্রকাশিত", "খসড়া, এখনো প্রকাশিত হয়নি", "নতুন খসড়া খোলা আছে"); "নতুন তৈরি ফর্ম" asks for the name in both languages, the kind and the start (an empty form, or a copy of another published ready form) and opens the builder (SCR-061); "প্রশ্ন-লাইব্রেরি বদলান" opens the library in the same builder, where publishing makes its sections and questions the library every builder sees. The sidebar's "তৈরি ফর্ম" leads here.
- **Roles.** Department Head, Monitoring Team. A PM reads the published ready forms only in the placement dialog of a project's forms (SCR-061).
- **Priority.** desktop-first.
- **Actions.**

| Action | Permission |
|---|---|
| Create a ready form | `form.build` |
| Build and publish a ready form | `form.build`, `form.publish` |
| Edit and publish the question library | `form.library.manage` |

- **States.** Empty ("এখনো কোনো তৈরি ফর্ম নেই।"); loading; error with retry.
- **Components.** Button, Badge, Modal, TextField, RadioGroup, Select, EmptyState.
- **Phase · task.** 2 · T2.4c. **API.** `GET /ready-forms`, `POST /ready-forms`, `GET /ready-forms/{formId}/published`, `POST /projects/{projectId}/forms/place`, `POST /forms/{formId}/take-version`, `GET /form-library`; tag forms.

### SCR-114 The export dialog and the record PDFs

- **Purpose.** An official takes a list away as Excel, CSV or PDF with the columns they choose, or prints a beneficiary's 360° profile or one application (D-143).
- **Built (T2.8).** "এক্সপোর্ট" above the table of the volunteer, beneficiary and application lists (`apps/web/src/features/exports/ExportButton.tsx`, inside each list so it sends the list's filters and search) opens `ExportDialog.tsx` in its own chunk: the file type, then the columns in groups (the list's own, the further details, and on an application list the form questions by section with "পুরো অংশ বাছুন" and a search), the on-screen columns ticked the first time and the last choice per list on the device after that, "সব বাছুন" and "কোনোটিই না". Once started, `ExportProgress.tsx` shows waiting, the rows written of the total, then "ডাউনলোড করুন"; a failure says why and offers to try again; closing leaves the job running. "PDF নামান" on the beneficiary's profile (the journey report's roles) and on an application's review page (the export roles) starts the record's PDF and follows it in the same progress (`RecordPdfButton.tsx`).
- **Roles.** The roles whose defaults hold `export.list` (PM, RPM, Project Executive, Official দায়ী, Finance, Media, Procurement) and the two global roles; never a volunteer. The server checks the permission, its scope and every protected column again.
- **Priority.** parity; the dialog is a full-screen sheet on a phone and fits 360 px.
- **Actions.**

| Action | Permission |
|---|---|
| Export a list | `export.list` and the list's own read permission |
| Add identity or bank columns | `export.beneficiaries`, `export.volunteers` |
| Add the official section's answers or the score | `export.forms` |
| Print a beneficiary's profile | `report.beneficiary_journey` |
| Print one application | `export.list` |

- **States.** Columns loading; columns not loaded with a message; nothing ticked (the start stays disabled); a refusal over the row limit with the narrowing message; waiting; running with its progress; done with the download; failed with its reason; a job that cannot be read with a retry.
- **Components.** Button, Modal, RadioGroup, CheckboxGroup, Checkbox, TextField, ProgressBar, Alert, Skeleton.
- **Phase · task.** 2 · T2.8. **API.** `GET /exports/columns`, `POST /exports`, `GET /exports/{jobId}`, `POST /beneficiaries/{beneficiaryId}/pdf`, `POST /applications/{applicationId}/pdf`, `GET /files/{fileId}/content`

### SCR-115 My exports

- **Purpose.** A person finds their exports again and downloads them while the files are kept (30 days).
- **Built (T2.8).** `/account/exports` (`apps/web/src/features/exports/MyExportsPage.tsx`), linked from the profile menu as "আমার এক্সপোর্ট" for the export roles: each export of the last 30 days with its list, file type, time, row count and state (অপেক্ষায়, তৈরি হচ্ছে with its progress, তৈরি with "ডাউনলোড করুন", হয়নি with its reason, মেয়াদ শেষ once the file is deleted); asked again every 3 seconds while one waits or runs.
- **Roles.** Anyone signed in sees their own exports only; the download checks the person again (SCR-114).
- **Priority.** parity.
- **States.** Empty ("এখনও কোনো এক্সপোর্ট নেই।" with where to start); loading; error with retry.
- **Components.** Card, Badge, ProgressBar, Button, EmptyState, ErrorState.
- **Phase · task.** 2 · T2.8. **API.** `GET /exports`, `GET /files/{fileId}/content`

### SCR-116 Photo viewer and a photo's page

- **Purpose.** A photo of a record seen large, with its details, saved with its time and place, and found again by the app's own link (D-181).
- **Built.** The asf `PhotoViewer` (docs/ui/DESIGN_SYSTEM.md, "Photo viewer") through `PhotoViewerDialog` and `OpenablePhoto` in `apps/web/src/features/photos/`, opened from every photo shown large: a registration's photos, a volunteer's documents, one's own profile photo, an answer's photos and a requested photo. The photo's page `/photos/:fileId` (`PhotoPage.tsx`) opens the viewer on the photo for a signed-in person the API lets see it, offers "ছবিটি দেখুন" again and "রেকর্ডে যান" for an application, and says "ছবিটি পাওয়া যায়নি, অথবা এটি দেখার অনুমতি আপনার নেই।" to anyone else; a signed-out visitor signs in first and comes back to it.
- **Roles.** Whoever may see the photo (FILES_AND_DOCUMENTS.md, "Download of a photo").
- **Data shown.** The photo; when it was taken, where with the accuracy and "মানচিত্রে দেখুন" (to an official and the uploader only), file size, resolution, who uploaded it (to an official and the uploader only) and when.
- **Actions.** "ডাউনলোড" (`GET /files/{fileId}/download`, audited), "লিংক কপি করুন" (the app's own address), previous and next, zoom, full screen; no delete.
- **States.** A photo still being checked or blocked says so in place of the picture; a failed download says "ছবিটি ডাউনলোড করা যায়নি। আবার চেষ্টা করুন।"; at 360 px the details open as a sheet.

### SCR-117 Monitoring alerts

- **Purpose.** The monitoring alerts of every session a reader reaches, in one list: what is open now, what was closed and how (D-216). The first part of the monitoring control centre (SCR-095, Phase 5).
- **Built (T3.3).** `/admin/alerts` (`apps/web/src/admin/alerts/`: `AlertsPage.tsx`, `AlertRow.tsx`, `CloseAlertDialog.tsx`, `alert-look.ts`, `alerts-api.ts`, `alerts.css`), a lazy route of the admin area, reached from the sidebar's "সতর্কবার্তা" (in "কাজ", with the open count; on a phone in the "আরও" sheet; UX-27), from the home's attention item and from "সব সতর্কবার্তা" on a session's summary.
- **Built (D-225 (3), the photo of damaged goods).** An alert about damaged or lost goods carries the chip "ছবি এসেছে" or "ছবি আসেনি"; while the photo has not come, an open alert offers "ছবি যোগ করুন" to a reader whose upload reaches the row (the official who wrote it, an official of its area) on a session that still takes files, opening the dialog "নষ্ট মালের ছবি যোগ করুন"; once the photo arrives the chip turns and the button goes (`photos` of `GET /alerts`).
- **Roles.** The holders of `monitoring.view` (`canSeeAlerts`): an Admin, the Department Head and the Monitoring Team everywhere, a PM in the own program, an RPM in the own region. Anyone else sees "প্রবেশাধিকার নেই". The server decides the rows (`GET /alerts`).
- **Priority.** parity.
- **Data shown.** Two tabs, "খোলা" and "বন্ধ"; the filters "ধরন" (the eleven kinds) and "প্রকল্প" (a session); the table "সতর্কবার্তার তালিকা" with the columns ধরন, কী হয়েছে, কোথায় (the session as a link to its summary at the alerts, the area or the volunteer, or "পুরো সেশন") and কবে থেকে (on the closed tab কবে বন্ধ: who closed it and when, or that it closed by itself once its cause ended, with the closer's comment under the sentence); 25 rows a page, by page number. The tab, the filters and the page are kept in the address (`status`, `kind`, `projectId`, `page`). On a phone each row is a card.
- **Actions.**

| Action | Permission |
|---|---|
| Read the alerts | `monitoring.view` |
| Close an alert about something that happened, with a comment ("বন্ধ করুন", the dialog "সতর্কবার্তা বন্ধ করুন" with the required "মন্তব্য") | `monitoring.alert.close` |

- **States.** "খোলা সতর্কবার্তা নেই" and "বন্ধ হওয়া সতর্কবার্তা নেই" when a tab is empty; after a close "সতর্কবার্তা বন্ধ হয়েছে" above the table and the row leaves the open ones; an alert that changed before the close is not closed: "সতর্কবার্তাটি এর মধ্যে বদলে গেছে। তালিকা নতুন করে আনা হয়েছে।"; the alerts the system closes by itself carry no close button.
- **Components.** Page, Tabs, DataTable with FilterBar and its phone cards, SelectField, Chip with Icon, ConfirmDialog with a reason, Alert.
- **Phase · task.** 3 · T3.3. **API.** `GET /alerts`, `GET /projects/{projectId}/alerts`, `POST /alerts/{alertId}/close`.
- **Tested by** `admin/alerts/alerts.test.tsx`, `apps/web/tests/contract/alerts.contract.test.ts` and `apps/web/e2e/distribution.spec.ts` (the PM closes the alert of an unbalanced close and finds it under "বন্ধ").

### SCR-118 Report a problem and my problem reports

- **Purpose.** Anyone signed in tells the central team about a problem with the app from inside it, and reads where each of their reports stands and the reply (D-222, BR-368 to BR-370).
- **Built (T3.6).** `/report-problem` (`apps/web/src/features/problem-reports/ReportProblemPage.tsx`), reached from "সমস্যা জানান" in the profile menu and at the end of the phone's "আরও" sheet; both pass the page it was opened on, which the report keeps as a path of the app only. `/account/problem-reports` (`MyReportsPage.tsx`), reached from the page's "আমার রিপোর্টগুলো দেখুন" and from the notice of a reply. The shared parts are `ReportStatus.tsx`, `ReportParts.tsx`, `problem-reports-api.ts` and `problem-reports.css`.
- **Roles.** Everyone signed in (`problem_report.create`, SELF): the volunteers, the team members and every official; a volunteer whose registration still waits may send reports and read their own too (the routes allow a pending account).
- **Priority.** phone-first.
- **Data shown.** The form: "কী সমস্যা হয়েছে?" (up to 2,000 characters, required) and "ছবি বা স্ক্রিনশট (ঐচ্ছিক)" (one JPEG or PNG, made smaller on the phone); the tip "কীভাবে লিখবেন", which asks people not to write anyone else's NID, mobile number or address and not to send a screenshot that shows them. The own list "আমার রিপোর্টের তালিকা": what was written, the status (নতুন, কাজ চলছে, সমাধান হয়েছে) and when it was sent, with the reply under "উত্তর" once resolved; 25 a page; cards on a phone.
- **Actions.**

| Action | Permission |
|---|---|
| Send a report ("পাঠান"), then its photo | `problem_report.create` |
| Read the own reports | `problem_report.create` |

- **States.** An empty description says "এই ঘরটি পূরণ করুন।"; offline the text stays, "পাঠান" waits and "রিপোর্ট পাঠাতে নেটওয়ার্ক লাগবে" says why; after the send "রিপোর্ট পাঠানো হয়েছে" with "আমার রিপোর্টগুলো দেখুন" and "আরেকটি সমস্যা জানান"; a photo that did not go says "রিপোর্ট পাঠানো হয়েছে, কিন্তু ছবিটি যায়নি।" with "ছবি আবার পাঠান"; an empty own list says "এখনো কোনো রিপোর্ট পাঠাননি" with "সমস্যা জানান".
- **Components.** Form with FormTextField (several lines), FileUpload, Alert, LinkButton, DataTable with its phone cards, Chip with Icon, EmptyState.
- **Phase · task.** 3 · T3.6. **API.** `POST /problem-reports`, `PUT /problem-reports/{reportId}/photo`, `GET /me/problem-reports`.
- **Tested by** `features/problem-reports/problem-reports.test.tsx`, `apps/web/tests/contract/problem-reports.contract.test.ts` and `apps/web/e2e/problem-report.spec.ts` (the volunteer on the phone).

### SCR-119 Problem reports

- **Purpose.** The central team, and an RPM for the volunteers of the own region, read the problems reported from the app, take them up and answer each with a comment (D-222).
- **Built (T3.6).** `/admin/problem-reports` (`apps/web/src/admin/problem-reports/`: `ProblemReportsPage.tsx`, `ReportDetail.tsx`, `StatusDialog.tsx`), a lazy route of the admin area with the sidebar entry "সমস্যার রিপোর্ট" (under work) for its readers; the notice of a new report links here.
- **Roles.** The holders of `problem_report.view` (`canSeeProblemReports`): an Admin, the Department Head and the Monitoring Team for every report, an RPM for the volunteers of the own region, never an official's. Anyone else sees "প্রবেশাধিকার নেই". The server decides the rows and, report by report, whether the reader may move it (`mayManage`).
- **Priority.** parity.
- **Data shown.** Three tabs, "নতুন", "কাজ চলছে" and "সমাধান হয়েছে", kept in the address with the page; the table "রিপোর্টের তালিকা" with the columns যিনি পাঠিয়েছেন (the name and স্বেচ্ছাসেবক or কর্মকর্তা), সমস্যা (three lines), অবস্থা and পাঠানো হয়েছে; 25 rows a page. A row opens "রিপোর্টের বিস্তারিত": the status, the reporter, the time, the whole description, the page (as text, never a link), the app version, the phone or browser, the language, the photo and the reply with who gave it and when.
- **Actions.**

| Action | Permission |
|---|---|
| Read the reports | `problem_report.view` |
| Take a report up ("কাজ শুরু করুন") | `problem_report.manage` |
| Resolve it with a comment the reporter reads ("সমাধান হয়েছে", the dialog "সমাধান জানান" with the required "মন্তব্য") | `problem_report.manage` |

- **States.** "নতুন কোনো রিপোর্ট নেই" and the like when a tab is empty; after a move "রিপোর্টে কাজ শুরু হয়েছে।" or "রিপোর্টটির সমাধান জানানো হয়েছে।" above the table; a report another reader moved first is not moved: "রিপোর্টটি এর মধ্যে বদলে গেছে। তালিকা আবার পড়া হয়েছে।"; a resolved report offers no move.
- **Components.** Page, Tabs, DataTable with its phone cards, Drawer, DescriptionList, Chip with Icon, ConfirmDialog with a reason, Alert.
- **Phase · task.** 3 · T3.6. **API.** `GET /problem-reports`, `POST /problem-reports/{reportId}/status`, `GET /files/{fileId}/content`.
- **Tested by** `admin/problem-reports/problem-reports.test.tsx`, `apps/web/tests/contract/problem-reports.contract.test.ts` and `apps/web/e2e/problem-report.spec.ts` (the Monitoring Team at 1280 px).

### SCR-062 Permission panel

- **Purpose.** An Admin or the Department Head grants or revokes any permission for anyone at any scope (the Monitoring Team keeps the oversight, not the panel, D-188). Every change is audited (blueprint A4 "permission panel").
- **Built (T1.8).** `/admin/permissions` in the admin area (`apps/web/src/admin/permissions/`): user search, roles read only (O-61), effective permissions grouped by module with scope and source, a dialog to grant or remove a permission with scope, reason and optional expiry, and ending a panel grant with a reason. Recent changes are read in the audit viewer of T1.13 (O-61); project staff access and project grants have their API (`POST /projects/{id}/grants`) and get their screen with the project screens. **Built (D-188, BR-322, BR-323).** Every permission shows its Bengali or English name with its code beside it, in the effective list, in the dialog and in the lists below; the effective rows read their scope by name ("প্রজেক্ট (PROJECT): শীতবস্ত্র বিতরণ"). "পারমিশন দিন" gives or takes away several permissions at once ("পারমিশন যোগ করুন" finds one by its name or code, each joins the list "বাছাই করা পারমিশন" with its "… বাদ দিন", up to 20) under one reason, and the scope's instance is chosen by name: a program or a project session from its list, a division, district, upazila or union through the address fields; no id is typed. Below the effective list, "প্যানেল থেকে আলাদা করে" has two lists, "যা দেওয়া আছে" and "যা সরিয়ে নেওয়া আছে": each override by name and code, its scope by name, who wrote it and when, why and until when; a given one is withdrawn with "প্রত্যাহার" and one taken away is given back with "ফিরিয়ে দিন", each with a reason in the confirm dialog, whose refusal by the server is said inside it.
- **Roles.**
  - An Admin and the Department Head: the global panel.
  - PM and RPM: project staff access, through the project screens.
- **Priority.** desktop-first.
- **Data shown.**
  - User search.
  - The user's roles and effective permissions, grouped by module with their scope and source (role default, panel grant, project grant).
  - Recent changes.
- **Actions.**

| Action | Permission |
|---|---|
| View effective permissions | `permission.view` |
| Grant or revoke a permission with scope and reason | `permission.panel.manage` |
| Grant project staff access | `project.staff_access.manage` |
| Grant volunteer project permissions | `project.volunteer_grant.manage` |
| Transfer the system-owner role | `system.owner.transfer` |
| Revoke a user's sessions | `session.revoke_user` |
| Change account state (suspend, reactivate) | `user.state.change` |
| Start or complete a staff handover (BD-08) | `user.handover` |

- **States.**
  - The Main Admin account is protected and cannot lose its owner rights through the panel.
  - Grants that change take effect at the next request (permission_version).
  - Phone: the notice; view only.
- **Components.** Table, Row / Toggle, Field (search, scope select), Badge (source), Confirm dialog with reason, Tabs, Drawer.
- **Layouts.**
  - Desktop: the user list on the left and the permission matrix by module on the right.
  - Tablet: the list with the matrix in a drawer.
  - Phone: read-only cards.
- **Phase · task.** 1 · T1.8. **API.** tags access, users, sessions.

## 9. Later-phase key screens

- **After the Phase 1 and 2 UAT (2026-11-24).** The change dialog starts with no scope ("স্কোপ বেছে নিন"), so nothing goes to the whole country by a forgotten choice; its title says what it does ("পারমিশন দিন" or "পারমিশন সরিয়ে নিন"); an Admin's own permissions (`adminOnly` in `GET /permissions`) are marked "শুধু অ্যাডমিন দেন" for an Admin and not offered to anyone else to give, and a refused change names the permission its rule refused; the effective permissions are grouped by module name ("আবেদন", not "মডিউল M08"). The user picker of the panel, the handover and the project staff shows a person's role beside the name (it follows a role change, the designation may not), and the officials page tells whoever cannot add an official only what they can do.

### SCR-070 Issue log

- **Built (T4.1), the volunteer's page.** "প্রকল্পের সমস্যা" at `/my-projects/:projectId/issues` (`features/issues/ProjectIssuesPage.tsx`), opened from "সমস্যা" on the project page, from "সমস্যা জানান" of a house in "আজকের নির্মাণ" (the form then opens with that house) and from a notice (`?issue=`). "সমস্যা জানান" asks the type, the house where the person has any (empty for the whole project), what went wrong (with the hint not to write anyone's name or phone number) and photos taken in the app; it is kept on the phone and goes with the network, also when the page was opened offline. "এই ফোনে জমা" lists what has not left the phone with its state, its waiting photos and, when refused, the reason with "মুছে দিন" or "আবার ছবি তুলুন". Below, read online only, the tabs "বাকি" and "সমাধান হয়েছে" list the issues the server lets the person see; one opens with its solution, its photos and its history, and is opened again with a reason by whoever told it. The button and the link show only while the phone's data set says the person may tell a problem of the project.
- **Built (T4.1), the office.** The tab "সমস্যা" of a session whose issue log is on (`/admin/projects/:projectId/issues`, `admin/projects/issues/`). The tabs "বাকি", "নতুন", "কাজ চলছে" and "সমাধান হয়েছে" with their counts, the filters by type and by the reader's own part (told by me, given to me), and the list (a table, cards on a phone): the type with the start of the description, the house or the whole project, the status, who takes care of it and when it was told. A row opens the issue beside the list (full screen on a phone), named in the address by `?issue=`, where a notice and the home lead: the description, the house with a link when the reader may open it, the photos, the solution and everything that happened. The steps the server allows this reader: "দায়িত্ব দিন" (a person working on the project, found by name), "সমাধান হয়েছে" with the solution in words, "আবার খুলুন" with a reason, and "ছবি যোগ করুন" for the person who told it or solved it. "সমস্যা জানান" asks the type, the description and, where houses are built, which house. Somebody else's step in between is said and the issue read again. The office's home counts the new issues nobody was given and the ones given to the person.
- **Purpose.** Raise, assign and resolve issues with photos on a project. Mainly house construction; safe water as well. Each entry is visible to everyone on the project (BD-24, BD-25).
- **Roles.**
  - Raise: Paid Volunteer, volunteer, Local দায়ী, RPM, Executive, Procurement Team.
  - Resolve: PM, RPM, Executive and the Procurement Team (own_or_paid_volunteer_issues).
- **Priority.** parity. Paid volunteers raise issues on phones.
- **Data shown.**
  - For each issue:
    - title and type
    - house or site and stage
    - who raised it and when
    - photos
    - assignee
    - status: open, assigned, resolved
    - the resolution entry
- **Actions.**

| Action | Permission |
|---|---|
| Raise, with photos | `issue.raise` |
| Assign | `issue.assign` |
| Resolve, with an entry | `issue.resolve` |

- **States.**
  - No issues.
  - Offline raising, queued.
  - Resolved issues are read-only.
- **Components.** Table, split view, Badge, File upload, Photo tile, Step / timeline (issue history), Confirm dialog.
- **Layouts.**
  - Phone: cards and a "raise issue" button, with a full-screen detail.
  - Desktop: a split view.
- **Phase · task.** 4 · T4.1. **API.** added in Phase 4.

### SCR-071 Donor list

- **Purpose.** Qurbani donors, imported from the SSL sheet and added by the cash-donor form, merged into one list. It shows share allocation and the message status (BD-32 to BD-34).
- **Roles.** PM, RPM and Project Executive. Donor data is under `donor.data` and never shown to volunteers, Media, Finance or Procurement.
- **Priority.** parity.
- **Data shown.**
  - For each donor:
    - source: SSL or cash
    - transaction id
    - name, phone, email
    - amount
    - cow shares and goats
    - approval status, approver
    - animal numbers
    - pre-notification and photo-email status
  - Import history.
- **Actions.**

| Action | Permission |
|---|---|
| View donors | `donor.view` |
| Import the SSL sheet | `donor.import` |
| Add or edit a cash donor, approve | `donor.manage` |
| Send pre-notification or photo emails | `donor.message.send` |

- **States.**
  - Import preview with row errors and duplicates (by transaction id).
  - Messages failed: retry.
  - SMS provider not configured: a notice (O-33).
- **Components.** Table with filters, File upload (sheet), Modal (import preview), Badge (message status), Confirm dialog.
- **Layouts.**
  - Phone: cards.
  - Desktop: a dense table.
- **Phase · task.** 4 · T4.4. **API.** added in Phase 4.
- **Built (T4.4).** The tab "ডোনার" of a Qurbani session (`/admin/projects/:projectId/donors`, `apps/web/src/admin/projects/qurbani/DonorsPage.tsx`): the donors of the website's SSL sheet, the cash form's export and the hand entry in one table with their source, shares, animals, approval and each message's state, the filters in the address; "ডোনার শীট আমদানি" reads a sheet row by row (taken, refused, already in, probably already in, a column not found chosen by the official) before the confirm; a donor by hand with the writer as approver; the counts changed before placement; a donor cancelled with a reason; "ভাগ বসান" places every approved donor not yet placed, one donor's cow shares in one cow; a failed message sent again; the list to Excel through "এক্সপোর্ট". With D-238 the column "ছবি" shows each donor the close counts as "ছবি গেছে", "ছবি যায়নি" or "কারণ লেখা" with the comment, its writer and time; the filter "ছবি বাকি" lists the donors the close still waits for; "কারণ লিখুন" ("কারণ বদলান" once written) opens the dialog "… : ছবি কেন যায়নি" for whoever sends the donors' messages, and the close is refused with "… জন ডোনারের কাছে ছবি যায়নি, কারণ লেখা হয়নি।" until each has the photos or a reason. The hand entry's "টাকা থেকে প্রস্তাব" fills the cow shares or goats the amount buys at the session's prices, replacing only its own earlier proposal and never a count typed by hand, warns when the amount does not fit the counts, and waits for the prices to be read. The SMS provider is still a stub (O-33). Tests `qurbani.test.tsx`, E2E `apps/web/e2e/qurbani.spec.ts` and the accessibility sweep on the demo session QRB.

### SCR-072 Document register

- **Purpose.** The SOP document register per project. Each checklist item shows its requirement level, responsible official role, deadline, status, the soft-copy file and the hard-copy location code. Overdue items get a countdown and a non-compliance mark, and the quarterly audit is one click (BD-35 to BD-39). Built last (O-34).
- **Roles.** Officials. Monitoring Team for the audit.
- **Priority.** parity.
- **Data shown.**
  - Checklist per project, grouped by requirement level: required, if needed, optional.
  - Countdown of working days (BR-166).
  - The non-compliance flag.
  - The deficiency-report link.
- **Actions.**

| Action | Permission |
|---|---|
| View register | `document.register.view` |
| Submit a document (file plus hard-copy code) | `document.submit` |
| Extend a deadline, with reason | `document.deadline.extend` |
| File a deficiency report | `deficiency.report` |
| Run the quarterly audit report | `document.audit.run` |

- **States.**
  - All complete.
  - Overdue: a warning, then danger.
  - Legacy (pre-SOP) items are marked and exempt.
  - Files quarantined until scanned.
- **Components.** Table, Badge, Progress bar, File upload, Confirm dialog with reason, Alert.
- **Layouts.**
  - Phone: cards per item.
  - Desktop: a table grouped by requirement level.
- **Phase · task.** T5.4, built last after 6 · T6.1 and before the security audit T6.3 (O-34). **API.** added with the documentation module.

## 10. Remaining screens (expanded at the start of their phase)

| Id | Screen | Purpose | Main roles | Key permission | Priority | Phase · task |
|---|---|---|---|---|---|---|
| SCR-080 | Today's construction work (bulk) | Paid volunteers post daily stage progress with photos per house. Built (T4.1): "আজকের নির্মাণ" at `/my-projects/:projectId/construction` (`features/construction/`), opened from the home's card of the same name, which lists the projects whose houses the phone holds with their number, and from the project page. The list "আমার ঘর" comes from the phone alone, so it opens offline: the beneficiary, the application number and the village, the current stage with its state, the last update with its day and whether it was sent, and the photos still waiting. "অগ্রগতি লিখুন" opens the form in the row: "চলছে" (the first choice), "শেষ", which asks at least one photo taken in the app, or "আটকে আছে", which asks the kind of problem and what happened unless the earlier problem is still open, and is offered only where the project keeps a list of problem types; a comment is optional. A saved update is laid over the house at once, so the next stage opens without network. "সমস্যা জানান" opens the form of a problem for the house (SCR-070). "ফিরিয়ে নিন" takes back the newest own update: from the phone alone before it is sent, through the server on its own day after it. A refused update shows its reason with "মুছে দিন", here and in the sync centre, and a refused photo opens the camera again from there. Officials write progress on the application's page (SCR-081) The page opens under the green head of a field screen with the way back and the houses that have the day's update of the volunteer's houses as a ring, and "অগ্রগতি লিখুন" is the large green main action of each house (UX-27, 2026-12-21); the problems page of a project opens the same way, with "সমস্যা জানান" as its main action. | Paid Volunteer, RPM, Executive | `progress.update` | phone-first | 4 · T4.1 |
| SCR-081 | Construction stages per house | Stage strip, photos, issues, vouchers, for one house. Built so far (T4.1, the people of a house): on a session of the construction workflow the tab "নির্মাণ" (`/admin/projects/:projectId/construction`, `admin/projects/construction/`) stands where other sessions have "বিতরণ". The card "কোন ধাপে কতটি ঘর" counts, a line each, the houses the reader reaches: without people yet, ready to start, at each stage of the project and completed. Below it the approved houses (a row, a card on the phone) with the beneficiary, the area, the stage, the paid volunteer and the Local দায়ী, a missing one marked "ঠিক হয়নি"; the search, the stage, the paid volunteer, the person still missing and the area are kept in the address. Whoever may add volunteers to the project in that area (the RPM, a Project Executive the RPM gave it, the global roles) ticks houses, also across pages of one view, and "কর্মী ঠিক করুন" opens one dialog with both questions: each person with their number of houses and how many of the ticked ones they may take, a person who fits none greyed with the reason, and "এখন যেমন আছে তেমনই থাকুক" for the one left alone. The refused houses are named with the reason and stay ticked, except one somebody changed in between, which is ticked again from the list. A house's own page (`/admin/applications/:applicationId`) has the card "ঘরের কর্মী" with the same two people and the same dialog; the self-reliance card "পরিবারের দায়ী" does not show on a house. The progress (T4.1): the list marks a stuck house "আটকে আছে" and says how many days ago its last update was. From "বাস্তবায়ন চলছে" on, the house's own page has the card "নির্মাণের অগ্রগতি": each stage with its days, its last update (day, writer, outcome, comment, photos that open large) and the earlier ones folded, those taken back included; the open issues with the way to the issue tab; what the completion still waits for. "অগ্রগতি লিখুন" opens a dialog for the current stage: going on, done (with at least one photo) or stuck (with the type and the words of its issue, unless an earlier one is open), the day, a comment and photos. "এই ধাপে ফিরিয়ে নিন" on a finished stage asks a reason, "ফিরিয়ে নিন" takes back the writer's own update of the day, and "ঘর সম্পূর্ণ" names what follows before it completes the house. The vouchers (photos or PDF, optional) show only to those who review the application or view the budget; a PDF is saved. After the project closed the card stays readable. When the owner died or moved away during the work, the project's final approver (the PM) finds "মালিক মারা গেছেন বা চলে গেছেন" under the stages: a dialog asks what happened, whether someone in the family receives the house (a member of the profile's list, or a name with the relation) or it is not built, and the reason. The decision stands at the top of the card with who took it and why, the earlier ones folded under it; the record's own facts name "ঘরটি যিনি পাবেন", also on the volunteer's page. A house not built is counted on its own line of the tab's card, shown only when there is one. The final approver's decision on a house whose owner died or moved away is confirmed by a message naming who receives it or that it is not built | RPM, Executive, PM | `progress.update` | parity | 4 · T4.1 |
| SCR-082 | Site verification and visit (bulk) | Visit comments and recommendations (tree planting), decision. Built (T4.3), the office's part: the applications list of a tree planting session shows the kind and the saplings asked and approved, filters the applications without a volunteer, and gives the ticked ones to one volunteer of the project with "স্বেচ্ছাসেবককে দিন" (`GiveToVolunteerDialog.tsx`; a volunteer already set changes only by transfer); the review page's visits card lists each visit with the saplings it recommends and its photos, and asks another visit ("আবার যাচাই করুন", `RevisitDialog.tsx`); the approval asks "অনুমোদিত চারা", starting at the visit's recommendation, and warns past the target in saplings; the pull and the bulk approval are hidden. The distribution, account and volunteers tabs count saplings, and the distribution tab lists what was given on which day ("কোন দিন কী দেওয়া হলো", `DistributionDays.tsx`). The phone's part: "সরেজমিন যাচাই" at `/my-projects/:projectId/visits` the applications given to the volunteer that wait for a visit, and `.../visits/:applicationId` the visit with its recommendation, the saplings, the comment and the photos, kept on the phone without network (`features/visits/`); the button reads "অনুমোদন করুন" or "বাতিল করুন" where the RPM gave the direct decision, which applies once the photos are stored. "আজকের বিতরণ" asks the saplings given or lost, starting at what is left, keeps an application listed while saplings remain, and names the photo by the kind of place: the group photo at an institution, the garden's photo with its placard at a garden | RPM, Executive, volunteers | `site_verification.record`, `site_verification.decide` | phone-first | 4 · T4.3 |
| SCR-083 | Safe-water advance, vouchers and return | Advance, voucher submission and verification, returned amount. Built (T4.3), the office's part: on a safe water session the work tab reads "কলের কাজ" with the tube wells at each stage and their paid volunteer; a tube well's review page carries the card "অগ্রিম ও ফেরত" (the advances with "অগ্রিম পাঠান", whose dialog "অগ্রিম লিখুন" warns past the planned cost, and the returned money with "ফেরত লিখুন", never more than is still out, who recorded it, and "বাতিল করুন" with a reason) and the card "ভাউচার ও হিসাব" (each voucher verified or sent back, the advances against the verified vouchers, the actual expense and what comes back, "আরও ... অগ্রিম পাঠাতে হবে" while the vouchers pass the advances, "কাজ সম্পূর্ণ" and "বসানো হয়নি" with a reason); the account tab হিসাব shows "অগ্রিম ও ফেরত" across the session and per tube well; the close asks why returned money is still out. The volunteer's part, on the phone from the first advance: "আজকের কলের কাজ" at `/my-projects/:projectId/construction` (SCR-080's page, its texts by the kind of work) with each tube well's advances and vouchers, "অফিস কাজটি সম্পূর্ণ করেছে।" and what is still to give back once completed, and the stages written offline with their photos; "কলের ভাউচার" at `/my-projects/:projectId/evidence` (SCR-088's pages; with D-238 also the tube wells a paid volunteer holds that another volunteer brought, a finished one opened only to read and a voucher sent back marked "ফেরত এসেছে") with a card per tube well ("কাজ চলছে" while at work) and, per tube well, the advance received, the vouchers with their photos kept offline, and the vouchers the office sent back with the reason, with no placard. The list of tube wells shows a reader of the ledger each one's "অগ্রিম", "যাচাই করা ভাউচার" and "ফেরত বাকি" (in the table and on the phone's card); other readers see no money. The journey is `apps/web/e2e/safe-water.spec.ts` | Executive, RPM, PM, volunteer | `payment.record`, `voucher.verify`, `application.approve`, `ledger.view` | parity | 4 · T4.3 |
| SCR-084 | Stock dispatch and reconciliation | Dispatch to volunteers, reconcile sent = distributed + remaining + damaged. Built (T3.1): the tab বিতরণ of a session at `/admin/projects/:projectId/distribution`, described under SCR-033; the PM and the Finance Team read the stock account (`stock.view`) and write nothing; the office's record for a volunteer ("বিতরণ লিখুন") offers damaged or lost goods with their photo, once per application (D-225 (3)) | RPM, Executive (PM and Finance Team read) | `stock.dispatch`, `stock.reconcile`, `stock.view` | parity | 3 · T3.1 |
| SCR-085 | Expense claim (volunteer) | Claim operational expenses with vouchers by category. Built (T3.2): the link "খরচের দাবি" on the project page of a volunteer assigned to a project whose volunteer expenses part is on (`expenseCategories` of `GET /me/projects/{id}`); `/my-projects/:projectId/expenses` lists the own claims newest first with the state (খসড়া, পাঠানো হয়েছে, সংশোধনে ফেরত, যাচাই হয়েছে, প্রত্যাখ্যাত, পরিশোধিত), the total and the day, and "নতুন দাবি" starts a draft while the project runs (an empty draft opens again); `/my-projects/:projectId/expenses/:claimId` shows the claim, the reason of a send-back or a rejection, and while it is a draft or sent back the items to fill: a category of the project's list, an amount, a voucher photo uploaded onto the claim at once, or the reason there is none in the description; the total follows what is typed; "খসড়া রাখুন" keeps the items, "দাবি পাঠান" keeps and sends them; both need the network ("নেটওয়ার্ক ছাড়া দাবি পাঠানো যায় না।"); a sent claim shows each item with the amount the office allowed and its reason; `apps/web/src/features/expenses/`, tests `expenses.test.tsx`, `apps/web/e2e/expenses.spec.ts` | volunteers, Local দায়ী, Paid Volunteer | `expense.claim.submit` | phone-first | 3 · T3.2 |
| SCR-086 | Expense verification and payment record | Verify claims; record payment date, amount, method and transaction id (O-22, O-24). Built (T3.2): "দেখুন" on a row of the account tab's "খরচের দাবি" opens `/admin/expense-claims/:claimId`: the claimant with the mobile and, for a reader allowed them, the bank details, the state, the totals, who decided and when, each item with its voucher photo or "ভাউচার নেই" and the amount allowed with its reason, and the payment once recorded (amount, date, method, transaction id, who recorded it). An official who decides claims (the PM, the RPM, the Project Executive, the global roles) sees "যাচাই করুন" (each item's allowed amount, first the claimed one; a lowered one asks its reason, which the volunteer reads; the allowed total follows), "সংশোধনে ফেরত পাঠান" and "প্রত্যাখ্যান করুন" (each with its reason) on a sent claim of a running project, only "প্রত্যাখ্যান করুন" on a claim sent back while the project is closing, and "পরিশোধ লিখুন" on a verified claim: the amount is the verified total and read-only, the day (today at most), the method from the admin's list and the transaction id (not asked for "হাতে নগদ"); the dialog keeps one key while open, so a retry records the payment once; the server's refusals read as it says them ("এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।", "এই দাবির টাকা আগেই পরিশোধ হয়েছে।"); a decision taken meanwhile asks to check the new state. The Finance Team reads the page without the buttons. `apps/web/src/admin/expenses/`, tests `claim-review.test.tsx`, `apps/web/e2e/expenses.spec.ts` | Executive, RPM, PM | `expense.claim.verify`, `payment.record` | parity | 3 · T3.2 |
| SCR-087 | Budget and ledger | Budget buckets and ledger entries per project and fund source. Built (T3.2): for each session, the tab হিসাব of U11; across the projects, the page "হিসাব ও পরিশোধ" (`/admin/finance`, `admin/finance/`, in the sidebar's work group) for every holder of the account tab (the Finance Team, the global roles, the PM, the RPM and the Project Executive, D-215), which only reads: the tabs "বাজেট" (each project with its program, state, fund, planned budget, spent, remaining, and the volunteers' claimed and paid expenses as their own figures), "খরচের দাবি" (each opening the claim's page, without its buttons for the Finance Team), "পরিশোধ" (transaction id or "হাতে নগদ", project, day, kind, amount, method, who recorded it) and "ভাউচার", and (T4.5, D-240, BR-421) "উৎস অনুযায়ী": one row per fund (যাকাত, সাদাকাহ, সাধারণ দান, and each named donor as "নির্দিষ্ট দাতা · <name>") with the number of projects, the planned budget, the allocation, the money used, what remains, the advance and the volunteers' claimed and paid expenses as figures of their own, filtered by program and year, its export the list `fund_sources`; an RPM or an Executive, who reach projects by area, read it empty; the state or kind as one-tap choices, the day range (not on the budgets) and, on the payments, the method; the tab and its filters live in the address, and "এক্সপোর্ট" exports the list with them (`export.finance`; the button shows to the PM, the Finance Team and the global roles only, and the Finance Team's claims export may carry the claimants' bank details). The server answers each list with the projects the reader reaches whole, and for an RPM or an Executive with the projects of their areas, each budget whole and on it the claims, payments and vouchers of their areas. The session's claims table carries no claimant mobile or bank details; one claim's page has them. On the volunteer's claim form "খসড়া রাখুন" and "দাবি পাঠান" wait, with a line saying so, while a voucher photo is still uploading. Tests `admin/finance/finance.test.tsx`, `apps/web/e2e/expenses.spec.ts` | PM, RPM, Executive, Finance | `budget.view`, `ledger.view` | parity | 3 · T3.2; the fund tab 4 · T4.5 |
| SCR-088 | Beneficiary support payment and evidence | Exam-gated payment, materials, placard photo, vouchers, lock (BD-27). Built (T4.2, changed by D-229, the volunteer's part): the card "কেনাকাটার প্রমাণ" with "কেনাকাটার প্রমাণ জমা দিন" on the volunteer's own application page once the support is paid ("কেনাকাটার প্রমাণ দেখুন" when complete); the link "কেনাকাটার প্রমাণ" on the project page once the phone holds a family of the project whose support is paid; `/my-projects/:projectId/evidence` lists those families from the phone alone (so it opens offline) with "প্রমাণ বাকি", "যাচাইয়ের অপেক্ষায়", "ফেরত এসেছে" or "সম্পূর্ণ" and "প্রমাণ জমা দিন" or "দেখুন"; `/my-projects/:projectId/evidence/:applicationId` shows the support paid, the placard and the vouchers the server holds (online), and keeps on the phone the placard ("প্লেকার্ডের ছবি তুলুন", an optional comment, "প্লেকার্ড জমা দিন"; once) and each voucher (its amount, "ভাউচারের ছবি তুলুন", "ভাউচার যোগ করুন") with its photo from the in-app camera or the gallery; nothing is kept without its photo ("আগে ছবি তুলুন।"); what waits on the phone shows its sync state, and the sync centre lists it as "প্লেকার্ড" or "ভাউচার"; what the office sent back shows its reason under it and a line at the top names it, and only that is sent again as a new one with a new photo; each verified item says so; once the evidence is complete, the page reads "প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না।" with who completed it, and offers nothing to change, also offline. A family the phone does not hold yet is asked of the server when the page opens. `apps/web/src/features/evidence/`, `offline/evidence-store.ts`, tests `evidence.test.tsx`. Built (T4.2, the office's part): the card "কেনাকাটার প্রমাণ" on the review page of an application whose support is paid (stages payment, purchase, verified): the support paid with its day, the placard with who sent it, when, the comment and its photos, each voucher with its amount, state and photo, "মোট ভাউচার", and how the total stands to the payment, shown and never booked ("৳X কম খরচ হয়েছে, এটি উপকারভোগীর ব্যক্তিগত খরচ।", "ভাউচারের মোট আর দেওয়া সহায়তা সমান।", "উপকারভোগী নিজে ৳X যোগ করেছেন।"); a line while a photo has not reached the server yet; every photo opens large with its download (`features/photos/PhotoRow.tsx`, also on the field visits, the follow-ups, the expense claims and the problem reports); the placard and each voucher have their own "যাচাই করুন" (once its photo is in) and "ফেরত পাঠান" with a written reason, for an official who sent none of that item, while the project is active; only the decided item locks, one sent back stays to read with its reason and leaves the total, and a line names what has not come again; once the placard and every counted voucher are verified, "প্রমাণ সম্পূর্ণ" asks to confirm, naming that the whole support is booked as the project's expense, that the application completes and what never came again; each step sends the version of the application the page read; then "প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না।" with who and when, and no button. `admin/applications/EvidencePanel.tsx`, tests in `applications.test.tsx` | RPM, Executive, PM | `payment.record`, `voucher.verify` | parity | 4 · T4.2 |
| SCR-089 | Zakat assessment | Computed assets, debts and net against the nisab snapshot; eligibility decision (BD-28). Built (T4.2): the card "যাকাতের হিসাব" on the application's page | Official দায়ী | `zakat.decide` | parity | 4 · T4.2 |
| SCR-090 | Exams | Initial and final exam results side by side (BD-26). Built (T4.2): the card "পরীক্ষার ফল" on the application's page and on the beneficiary's profile | Official দায়ী, RPM, Local দায়ী if granted | `exam.record`, `exam.delegate` | parity | 4 · T4.2 |
| SCR-091 | Dawah tracking view | Regularity of Local দায়ীs' daily updates | Official দায়ী, RPM | `dawah.tracking.view` | parity | 5 · T5.1 |
| SCR-092 | Call log | Follow-up calls with outcome | Official দায়ী | `call_log.record` | parity | 5 · T5.1 |
| SCR-093 | দায়ী assignment | Assign Local দায়ীs to families, split by gender (BD-26). Built (T4.2, self-reliance): the card "পরিবারের দায়ী" on the application's page | RPM, Official দায়ী | `daee.assign` | parity | 4 · T4.2 |
| SCR-094 | Animal allocation and photos | Animal numbers and shares; manual allocation on the volunteer profile; three photos per animal (BD-33, BD-34). Built (T4.4): the tab "পশু" of a Qurbani session (`AnimalsPage`: each animal's shares, volunteer, spot, step and photos, the advance notice or the photo email of the ticked animals, one animal with its donors, the cancel of its allocation with a reason and its three photos, one replaced from a file by the region's RPM or Project Executive); "পশু বরাদ্দ" on the volunteer's profile (the animals not yet given, cows and up to four goats, the spot starting at the volunteer's own area); the volunteer's "আমার পশু" on the phone (`/my-projects/:projectId/animals`, one animal at `.../animals/:animalId`) with the three photos taken by the in-app camera, also offline. E2E `qurbani.spec.ts` | PM, RPM, Executive, volunteers | `animal.allocate`, `animal.photo.upload` | parity | 4 · T4.4 |
| SCR-095 | Monitoring control centre | Alerts, stuck work, regularity, budget use (BD-42) | Head, Monitoring | `monitoring.view`, `alert.settings.manage` | parity | 5 · T5.2 |
| SCR-096 | Audit log viewer | Filterable audit trail with before and after (`audit.detail`) | Head, Monitoring, PM, RPM | `audit.view`, `audit.export` | parity | 5 · T5.2 |
| SCR-097 | Templates | Master templates and copies (BD-10) | PM | `project.template.manage` | desktop-first | 1 · T1.12 |
| SCR-098 | Work summaries | Per staff member and volunteer, filterable, exportable (BD-41) | Head, Monitoring, PM, RPM | `work_summary.view` | parity | 5 · T5.3 |
| SCR-099 | Ratings at project close | Proposed scores per criterion, finalize, categories (BD-40) | PM, RPM, Executive | `volunteer.rating.set`, `volunteer.category.set` | parity | 5 · T5.3 |
| SCR-100 | Project closing and reopening | Close checklist, read-only after close, reopen with reason (BD-20) | PM | `project.close`, `project.reopen` | parity | 5 · T5.3 |
| SCR-101 | Program dashboard | Program progress first, budget, areas | PM, Head, Monitoring, Finance | `dashboard.program.view` | parity | 6 · T6.1 |
| SCR-102 | Central dashboard | Seven KPI groups (BD-43), progress first (UX-10) | Head, Monitoring | `dashboard.central.view` | parity | 6 · T6.1 |
| SCR-103 | Dawah dashboard | Classes, attendance, exams | Head, Monitoring, Official দায়ী, RPM | `dashboard.dawah.view` | parity | 6 · T6.1 |
| SCR-104 | Exports | Export jobs list and download (signed URLs) | officials | `export.list` | parity | 2 · T2.8 |
| SCR-105 | Staff handover | Reassign pending work before deactivation (BD-08). Built (T1.9, plan U14): `/admin/handover` finds an official, lists the pending work by category, hands one item or all to an official, completes the handover and deactivates with a reason; tests `apps/web/src/admin/handover/handover.test.tsx`, `apps/web/e2e/handover.spec.ts` | Head, Monitoring | `user.handover`, `user.state.change` | desktop-first | 1 · T1.9 |
| SCR-106 | Admin settings | Organization, nisab, holidays, providers, alert thresholds, notification templates, i18n | Head, Monitoring, PM (nisab) | `settings.manage`, `nisab.set`, `holiday.manage`, `provider.settings.manage`, `notification.template.manage`, `i18n.manage` | desktop-first | 1 · T1.13, 6 · T6.2 |
| SCR-107 | Locations and reference lists | Division to union master (four levels, O-09); reference lists (O-38) | Head, Monitoring | `location.manage`, `settings.manage` | desktop-first | 1 · T1.13 |
| SCR-108 | Media referral and work | The referral (PM, RPM) with priority and note; the decision; the work with stages, members and production roles, script, content type, publications per platform, comments and history; the member profile with portfolio; the media section of the beneficiary profile (D-101) | PM, RPM (refer); Media Team | `media.referral.create`, `media.referral.decide`, `media.work.manage`, `story.manage`, `media.publication.review` | parity | 2 · T2.8b (built 2026-10-27: the referral dialog and the media badge on the application's office page; the work page `/media/referrals/:referralId`; the member page `/media/members/:userId`; the profile's "মিডিয়া" section; no consent, D-137) |
| SCR-109 | Deficiency report | The deficiency report fields (SOP), escalation of repeats (BD-37) | officials | `deficiency.report` | parity | after 6 · T6.1: T5.4 (O-34) |
| SCR-110 | Checklist template editor | Document checklist templates (BD-35) | Head, Monitoring, PM | `template.checklist.manage` | desktop-first | after 6 · T6.1: T5.4 (moved from T1.13 by O-34) |
| SCR-111 | Public application form | Public link without login at `/apply/{token}` (built in T2.4: `apps/web/src/features/forms/PublicApplyPage.tsx`, the form renderer with the public audience and a language switch, answers kept in the open tab only, one plain page for a link that takes nothing, and only "received" after sending; the API of T2.3: `GET /public/forms/{token}` shows the project's name and closing date with the volunteer-visible form, `POST …/applications` and `POST …/photos`, the `public-form` rate class); photo fields upload one photo at a time before the submission, at most five; entries go to needs verification and the applicant learns nothing about existing profiles (O-08, O-13, D-119); the read also says whether the project requires the identity document (`project.identityDocument`, D-172): where it is "optional" the identity number question has no required mark, says "থাকলে দিন।" under it and passes empty on the page, while the mobile number is always asked on the open link, whatever the project says (BR-299); the submission's own check still asks the number until the server can make a profile without one | the public | `public` | phone-first | 2 · T2.4 (screen), 4 · T4.3 (tree planting) |
| SCR-112 | Programs (merged into SCR-077, D-176) | Create a program, edit it, assign its PM, from the programs and projects tab | Head, Monitoring | `program.create`, `program.update`, `program.assign_pm` | — | 1 · T1.11 |

## 11. Coverage matrix

### 11.1 Constitution §12 key screens

| Key screen | Screen |
|---|---|
| Project setup with component toggles | SCR-060 |
| Form builder (section library, preview, field settings, versions) | SCR-061 |
| Application review list with detail panel, step timeline and change log | SCR-041 |
| Project dashboard with budget bars, funnel, monitoring alerts, volunteer summary | SCR-050 |
| Mobile volunteer home with offline banner | SCR-010 |
| Mobile new application with NID lookup and auto-fill | SCR-031 |
| Mobile today's distribution bulk screen | SCR-033 |
| Volunteer profile with permissions, work summary, ratings, animal allocation, blocklist/transfer | SCR-043 |
| Registration with OTP | SCR-002 |
| Document register | SCR-072 |
| Issue log | SCR-070 |
| Donor list | SCR-071 |

### 11.2 My Work per role

| Role (permissions.yaml) | Home |
|---|---|
| department_head, monitoring_team | SCR-017 |
| program_manager | SCR-016 |
| regional_program_manager, project_executive | SCR-015 |
| official_daee | SCR-014 |
| procurement_team | SCR-021 (derived) |
| media_team | SCR-019 (derived) |
| finance_team | SCR-020 (derived) |
| volunteer_general, volunteer_both | SCR-010 (Both adds the SCR-012 widgets) |
| volunteer_local_daee | SCR-012 |
| volunteer_team_member | SCR-011 |
| volunteer_paid | SCR-013 |

### 11.3 Screens named by task T0.19

| Named screen | Screen |
|---|---|
| Registration | SCR-002, SCR-003 |
| Consent | SCR-030 (project rules); media consent in SCR-045 |
| Permission panel | SCR-062 |
| Document register | SCR-072 |
| Issue log | SCR-070 |
| Donor list | SCR-071 |
| Today's class | SCR-034 |

### 11.4 DESIGN_BRIEF §6 mockup set (T0.19b)

| Mockup | Screens |
|---|---|
| 1. Login and registration with the two OTP steps | SCR-001, SCR-002 |
| 2. Volunteer home | SCR-010 |
| 3. New application | SCR-031 |
| 4. My applications and detail | SCR-032 |
| 5. Today's distribution | SCR-033 |
| 6. Notifications inbox and sync status | SCR-004, SCR-005 |
| 7. Review queue and detail panel | SCR-041 |
| 8. Volunteer tab and profile | SCR-042, SCR-043 |
| 9. Beneficiary 360 profile | SCR-045 |
| 10. Project dashboard | SCR-050 |
| 11. Management home | SCR-017 |
| 12. Project setup | SCR-060 |
| 13. Form builder | SCR-061 |
| 14. Permission panel | SCR-062 |

## 12. Notes for the owner

- **Derived homes.** SCR-019 to SCR-021 (Media, Finance and Procurement homes; SCR-018, the Implementer's, is retired, D-162) are derived from the second A4 table and O-26, O-28. The blueprint's My Work table does not list them. The owner may adjust them when the mockups are reviewed.
- **Later-phase screens.** The section 10 screens get full entries and mockups at the start of their phase.
