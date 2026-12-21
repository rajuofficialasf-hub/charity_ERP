# Design brief: Charity & Social Service ERP

Status: owner interview held on 2026-10-10 (three rounds of questions in chat) and a brand instruction the same day (colours and fonts from the website). This brief is the source of the owner's design decisions. Since task T0.19 (2026-10-10), docs/ui/DESIGN_SYSTEM.md and docs/ui/SCREENS.md are the binding specification built from it, with the design-system choices recorded as O-40. When the owner changes a decision, update this file, record the change in docs/DECISION_LOG.md and rerun the affected tasks.

Amended on 2026-11-03 by D-150 (ADR-016): the web app moved to the asf UI system of the organization's kit. The asf palette (the green scale around #00A76F), Public Sans with Noto Sans Bengali, the asf shapes and Solar icons replace the brand colours and fonts of UX-01 and UX-13, the finish of UX-14 and the look of UX-25 (D-145), and the app has a light and a dark mode. English digits (UX-05) and every other decision below stay. Each affected row says so.

Amended on 2026-12-20 by D-232 (UX-27): the owner chose the design direction of the UI overhaul, a merge of two samples in `docs/ui/mockups/2026-12-overhaul/index.html`. It keeps the light grouped sidebar the asf move brought and sets how a home (the welcome band, then the list of what needs the person, each with its direct action), a list beside its open record and a volunteer's green field screens are laid out. The asf colours and fonts (D-150) and every other decision below stay.

Amended on 2026-12-21 by D-233 (UX-28): after the pictures of the profiles the owner asked for profiles that read at a glance with less scrolling, and approved a sample canvas. A person's profile is now a short head, a few figures and tabs that open on a summary of what matters now; on a computer the head is a card beside the page. Nothing is removed from a profile, and every other decision below stays.

Precedence: the owner's latest instruction, then this brief, then constitution sections 11 and 12, then the defaults in section 2.

## 1. Owner decisions

Import these into docs/DECISION_LOG.md as the series UX-01 to UX-19 (UX-14 added 2026-10-11, UX-15 on 2026-10-12, UX-16 to UX-19 on 2026-10-13), status approved, source "owner interview 2026-10-10" (tasks T0.1 and T0.5).

| Id | Decision | Effect |
|---|---|---|
| UX-01 | The brand colours are taken from the Foundation's website, https://assunnahfoundation.org/, as the owner instructed on 2026-10-10. The logo is supplied as docs/ui/brand/logo.png. | The extracted palette, the ERP colour tokens and their contrast checks are in docs/ui/brand/colors.md. They replace the colour tokens of constitution section 12. Superseded by D-150 (2026-11-03): the colours come from the asf palette (DESIGN_SYSTEM §2.1); the logo and its rules stay; colors.md keeps the website extraction as a record. |
| UX-02 | The look is calm and institutional: white cards, light borders, green as the action colour with amber as a decorative accent, clean tables for officials, large touch targets on phones. | No heavy shadows, gradients or decorative illustration. Status colours are used only for status. Since D-150 the calm look is the asf one: primary actions are the dark button on admin screens and green marks state and selection (DESIGN_SYSTEM §1 item 6). |
| UX-03 | Officials (PM, RPM, Project Executive) work equally on desktop and on phone. | Review, approval, lookup, volunteer and beneficiary profiles and every dashboard must be fully usable at phone width, 360 px. Tables collapse to cards on phones. |
| UX-04 | Setup screens (form builder, project setup, permission panel, template and checklist editors) are desktop first. On a phone they are readable and allow small edits only. | No drag and drop is required. Phones show a "best on a larger screen" notice on these screens, and on no other screen (D-203). |
| UX-05 | All numbers use English digits 0-9 in both languages: amounts, dates, counts, ids and phone numbers. | Supersedes the Bengali-digit line of constitution section 11. Formatting stays in one central utility, so Bengali digits can be added later by a new decision. |
| UX-06 | Some volunteers use iPhones. Android Chrome stays the primary target. | Offline design and tests must cover iOS Safari and installed iOS PWAs: possible storage eviction, no background sync, push only for installed PWAs, and install guidance in Bangla. |
| UX-07 | The four biggest current problems are duplicate and wrong data, photos and proof, stuck approvals, and accounts and expenses. | These are the hero capabilities: NID lookup with duplicate warnings at entry, photo capture with metadata and a verification view, an approval queue that shows waiting time, and a clear expense and ledger view. |
| UX-08 | Screens are reviewed as clickable HTML mockups in a browser at phone and desktop widths. There is no Figma file. | Task T0.19b builds them with the owner's logo and colours. The owner approves them before each phase is built (blueprint D2). |
| UX-09 | System name: চ্যারিটি ও সোশ্যাল সার্ভিস. The English name is Charity & Social Service (final, O-49). | The header shows the As-Sunnah Foundation logo and this name. The short name under the phone home-screen icon is "ASF Charity" (owner decision O-31, 2026-10-10). |
| UX-10 | The management home (Department Head, Monitoring Team) opens with work progress: applications, approved, and distributed or completed against target. | Order below that first block: alerts, budget, area view (final, O-49). |
| UX-11 | Photo source is a per-project setting chosen by the PM next to the photo rule. Defaults: camera only for distribution and construction proof, gallery allowed for vouchers and paper documents. | New setting in the photo-rule component. Photos without capture time or GPS stay flagged (BD-21). |
| UX-12 | Volunteers read operational messages, such as correction requests and approvals, inside the app only. No SMS, WhatsApp or email for these for now. | The volunteer home puts "needs your attention" first. SMS is still required for OTP and for Qurbani donor messages (BD-34, BD-44). |
| UX-13 | Typography follows the website: font stack UbuntuSans, Bornomala, sans-serif, weights 400 and 700 only. | Replaces Hind Siliguri in constitution section 12. Self-hosted files in docs/ui/brand/fonts/: Ubuntu Sans draws Latin letters and digits, Bornomala draws Bengali. Bornomala declares the SIL Open Font License 1.0 in the file itself; its source is https://codepotro.com/font/bornomala/ (owner decision O-32, 2026-10-10). Superseded by D-150 (2026-11-03): Public Sans with Noto Sans Bengali (SIL OFL 1.1), self-hosted through the Fontsource packages (DESIGN_SYSTEM §2.4, §2.5); the website's files stay in docs/ui/brand/fonts/ as a record. |
| UX-14 | The interface must look premium, modern and eye-catching, in a polished way rather than a loud one: the brand green stays the action colour; high-quality finish through soft layered shadows, subtle gradients only in headers, hero areas and dashboard highlights, smooth short micro-animations (respecting reduced motion), refined typography and spacing, and carefully designed components (tables with sticky headers, hover and inline actions; custom-styled form fields, selects, toggles, checkboxes; polished cards, badges, dialogs, empty states with simple illustrations). Performance on 2 GB Android phones (NFR-12, NFR-15) and AA contrast stay binding. | Refines UX-02 (calm, institutional) into "premium and polished"; the bold-and-vibrant alternative (large gradients, glass effects, heavy animation) was not chosen. The mockups are refreshed with the premium look and approved by the owner before T1.4 builds packages/ui; DESIGN_SYSTEM.md tokens and components are updated with that refresh. The gradients, glows and premium finish are superseded by the asf look of D-150; the polish, the reduced-motion rule, the 2 GB phone and the AA contrast stay binding. |
| UX-15 | The admin area (`/admin`: management dashboards and admin settings) uses `packages/ui` and this design system like every other screen; the MUI Minimal template is not adopted because its paid licence cannot be confirmed (2026-10-12). | `/admin` has its own layout (sidebar navigation, header with the user, language switch and log out), loaded as a lazy route; no second UI library in the PWA. Since D-150 the admin area, like every screen, is built from the asf contract (`apps/web/src/ui`); the asf template is the organization's own clean-room code, and the Minimal template stays unused. |
| UX-16 | Registration is one page: the mobile number and the email are verified inside their own fields ("যাচাই করুন" in the field, the code input below it, "যাচাই হয়েছে" when correct); the rest of the form comes in small steps (five for volunteers, four for officials) under a green title band, as in the owner's reference image; no foreign (প্রবাসী) numbers now (owner, 2026-10-13). | One page `/register` with inline verification fields and a step indicator; the API verifies each channel on its own (D-090). |
| UX-17 | Premium, simple and clean, without an "AI feel": no explanatory paragraphs; a title, at most one short line where it helps, labels, and messages only when something happens; applies to every built screen and every screen to come (owner, 2026-10-13). | Every screen: title, optional one line, the work itself; help text only at a field when it prevents a mistake; no welcome or explanation paragraphs. |
| UX-18 | The photo section is the last step; a volunteer gives the own photo and both pages of the NID card (front and back); the own profile is arranged by section, and after approval every editable detail has an edit button beside it that sends the change request (owner, 2026-10-13). | Registration photo step last with three slots; profile cards by section with an edit action per detail. |
| UX-19 | The language is a compact toggle (বাংলা | English): in the top bar of every page without a sidebar, and at the very bottom of the sidebar in the admin area; not a block at the end of a page (owner, 2026-10-13). | A `TopBar` (brand left, toggle right) on the sign-in, registration and account pages; the toggle is the last item of the admin sidebar. Since the asf shell (D-150) the signed-in pages carry the switch in the header (on a phone in the profile menu), as a group of two pressed buttons. |
| UX-23 | The registration page in two panels as in the owner's reference design, with the Foundation's logo and colours: a brand panel with the photo of the Foundation's building (the owner's, instead of a colour gradient), the title and the steps, the form beside it; on a phone a short band of text above the form, the photo hidden and not downloaded (owner, 2026-10-20). | `RegisterPage` with `RegisterBrand`, `register.css`, the token `--text-hero` (DESIGN_SYSTEM 2.4). The photo was removed on 2026-11-04 (D-153): the panel is the logo, title and steps on the brand ink. |
| UX-24 | The sign-in screens (login, password reset, set password) show the same photo on the left from 1024 px; phones keep the card alone (owner, 2026-10-20). | Withdrawn on 2026-11-04 (D-153): the sign-in screens show the card alone on every width. |
| UX-25 | The owner's own design prototype (2026-11-01, `assunnah-erp-reference`: the admin prototype's 21 screens, the dashboard, the beneficiary and volunteer lists and the volunteer profile) is the reference look: a dark green sidebar in groups, the breadcrumb in the top bar, a page header with an area label and one line of purpose, stat cards with an icon on a soft square, white cards with a soft wide shadow, quiet tables and status pills. It is redrawn in the brand's colours and fonts with the type scale of DESIGN_SYSTEM §2.4, English digits stay, and the phone keeps its tabs and sheet; built step by step, the undesigned pages from a mockup first (D-145). | D-145, DESIGN_SYSTEM §2.1, §2.6, §4.1, §4.2, §4.5, §5.3, §5.3a, §5.7, §5.14; colors.md §2, §3; plan `docs/plans/2026-11-01-1549-feat-visual-redesign-plan.md`. Its colours, fonts and dark green sidebar are superseded by the asf look of D-150; the layout it set (navigation in groups, the breadcrumb in the top bar, a page header with an area label and one line, stat cards with an icon on a soft square, quiet tables, status pills, the phone's tabs and sheet) stays. Amended on 2026-12-20 by UX-27 (D-232): a home opens with the welcome band and the task list with direct actions; the light sidebar of the asf move, the breadcrumb, the page header and the status pills stay. |
| UX-26 | The volunteer's application form on a phone follows the owner's approved mockup (2026-11-09, D-166): parts as segments in a sticky top bar with a saved mark, each part in a card, actions at the thumb in a sticky bar, short choices as large buttons or chips, a review before the send and a finished screen with the number; on a phone no list takes typing, every select opens a sheet from the bottom. |
| UX-27 | The design direction of the UI overhaul (owner in chat, 2026-12-20, D-232): of three clickable samples the owner had the first two merged into one standard and approved it (sample ঘ of `docs/ui/mockups/2026-12-overhaul/index.html`). A light sidebar grouped by kind of work on a computer, bottom tabs on a phone. A home opens with a green welcome band and the list of what needs the person now, each row with a large count and its direct action, then the person's projects as cover cards. A list and its open record sit side by side from 900 px; below that the rows read as cards and the record takes the whole screen, with its decision in a footer that stays in view. A volunteer's field screen has a green header with the progress, one card per person and one large green main action. The main action of an office screen stays dark; every control is at least 44 px on a phone. | Every page: the shell, the homes and the shared pieces first, then the four journeys of the plan `docs/plans/2026-12-20-2229-feat-ui-overhaul-plan.md`, each shown to the owner before the next. |

## 2. Defaults assumed (not asked; the owner may change them)

1. Dates use English digits and the Gregorian calendar. (A Hijri date beside the date was assumed here at first; the owner withdrew it on 2026-10-10, DECISION_LOG O-43.)
2. No public pages except the tree-planting application link (blueprint A8.5). The ERP is an internal system.
3. Light theme only for now. Colours are CSS variables, so a dark theme can be added later. Superseded by D-150 (2026-11-03): light and dark, the app following the device until the person picks (DESIGN_SYSTEM §11).
4. The default interface language is Bangla for everyone. A per-user switch offers English.
5. Web Push for installed PWAs: decided by O-35 (optional, off by default, after the Phase 3 pilot, content-free payloads).

## 3. Design principles

1. Attention first. The home of every role opens with what needs that person now.
2. Evidence first. Photos carry capture time, location and a visible verified or flagged state.
3. One layout system. The same components on every screen, no per-page invention (constitution section 12).
4. Phone first for field work, responsive parity for officials, desktop first only for setup (UX-03, UX-04).
5. Low-end devices. Light first load, short lists, small images, no heavy animation.
6. Plain Bangla. Short labels and verbs, and the same term for the same thing everywhere (see the blueprint glossary, appendix ক).
7. Digits are always 0-9 (UX-05).

## 4. Brand

- The header shows the As-Sunnah Foundation logo and the system name (UX-09).
- Colours and fonts: since D-150 the asf palette and fonts (`apps/web/src/ui/tokens.ts`; DESIGN_SYSTEM §2; contrast in docs/ui/brand/colors.md). Do not invent new colours. The website extraction of 2026-10-10 stays in colors.md as a record.
- The logo is supplied: docs/ui/brand/logo.svg (vector, copied from the website's inline SVG) and docs/ui/brand/logo.png (PNG with transparency, 300 by 196 px, sharp up to 150 CSS pixels wide on 2x screens, never upscaled). Use the SVG wherever sharpness matters, such as the login screen and PDF exports. The colours of the logo belong to the logo only.
- Font files: Public Sans and Noto Sans Bengali come from the Fontsource packages (DESIGN_SYSTEM §2.5). docs/ui/brand/fonts/ keeps the website's UbuntuSans and Bornomala files with their licence texts as a record; the app no longer uses them.

## 5. Layout rules by device

| Width | Navigation | Lists and tables | Detail and actions |
|---|---|---|---|
| Phone, up to 639 px | Top app bar plus a bottom tab bar (four tabs and a "more" sheet) | Cards, one per row; filters in a bottom sheet | Full-screen detail; sticky action bar for approve, waitlist and reject |
| Tablet, 640 to 1023 px | Collapsible side rail | Compact tables or two-column cards | Drawer detail |
| Desktop, 1024 px and up | Fixed sidebar | Dense tables with filters, search and pagination | Split view: list on the left, detail panel with timeline and change log on the right |

Setup screens (UX-04) follow the desktop layout and show a notice on phones.

Since D-150 the widths are the asf breakpoints: bottom tabs below 600 px, the rail from 600 to 1199 px, the sidebar from 1200 px, and table rows as cards below 900 px (DESIGN_SYSTEM §2.8).

## 6. Mockup set for task T0.19b

Pilot set (Phases 1 to 3), shown in Bangla with realistic fake data.

Volunteer, phone first:
1. Login and registration with the two OTP steps.
2. Home: offline banner, needs-attention cards, my projects, quick actions.
3. New application: NID or birth-registration lookup, auto-fill, locked fields, blocklist message, duplicate warning.
4. My applications by status, and application detail with the step timeline.
5. Today's distribution: bulk list, in-app camera, photo state, pending-sync counter, stock summary.
6. Notifications inbox and sync status.

Officials, responsive (UX-03):
7. Review queue with score and quota bars, and the detail panel with timeline, change log, family-duplicate warning, approve, waitlist, reject and field unlock.
8. Volunteer tab and volunteer profile.
9. Beneficiary 360 profile.

Management, responsive:
10. Project dashboard, progress first.
11. Management home, progress first (UX-10).

Setup, desktop first (UX-04):
12. Project setup with component toggles.
13. Form builder with section library, field settings, live preview and versions.
14. Permission panel.

Screens of later phases (house construction, self-reliance, dawah, Qurbani, document register, issue log, monitoring centre) are mocked at the start of their own phase.

## 7. Where each decision lands

| Decision | Documents and tasks |
|---|---|
| UX-01, UX-02, UX-03, UX-04 | DESIGN_SYSTEM.md and SCREENS.md (T0.19), mockups (T0.19b), packages/ui (T1.4), app shell (T1.15); since D-150 the asf UI system in `apps/web/src/ui` |
| UX-05 | I18N.md (T0.20), formatting utilities (T1.5) |
| UX-27 | DESIGN_SYSTEM.md §4.5, the asf template (`apps/web/src/ui/templates/asf`), the app shell, the homes and the pages of the four journeys (plan `docs/plans/2026-12-20-2229-feat-ui-overhaul-plan.md`) |
| UX-06 | OFFLINE_SYNC.md (T0.12), PWA implementation and tests (T2.7), install guide (T2.10) |
| UX-07 | Mockup set (T0.19b), BUSINESS_RULES.md priorities, UAT scripts at every gate |
| UX-08 | T0.19b and the Phase 0 gate (T0.22) |
| UX-09 | Login, header and PWA manifest (T1.1, T1.15) |
| UX-10 | Dashboards (T3.3, T6.1) |
| UX-11 | FILES_AND_DOCUMENTS.md (T0.13), project setup (T1.11), distribution (T3.1) |
| UX-12 | NOTIFICATIONS.md (T0.14), volunteer home (T1.15) |
| UX-13 | DESIGN_SYSTEM.md (T0.19), mockups (T0.19b), packages/ui and fonts (T1.4), PWA font precache (T2.7), PDF export fonts (T2.8); superseded by D-150 (the asf fonts in the web app and the PDFs) |
| UX-14 | Premium mockup refresh and DESIGN_SYSTEM.md update done and approved 2026-10-11 (O-54); packages/ui (T1.4), app shell (T1.15); the finish superseded by D-150 |
| UX-19 | The language toggle (T1.9c, plan `docs/plans/2026-10-13-1130-feat-registration-simplify-plan.md`) |
| UX-16, UX-17, UX-18 | Registration page, the text clean-up and the profile (T1.9b, plan `docs/plans/2026-10-13-0922-feat-registration-redesign-plan.md`) |
| UX-15 | Admin layout under `/admin` (T1.7d, plan `docs/plans/2026-10-11-1742-chore-stack-adoption-admin-minimal-plan.md`); later admin screens T1.13, dashboards T3.3 and T6.1 |

## 8. Open items

1. Resolved 2026-10-10: Bornomala comes from https://codepotro.com/font/bornomala/ (O-32).
2. Resolved 2026-10-10: the home-screen short name is "ASF Charity" (O-31).
3. Whether to add Web Push (section 2, item 5): evaluated in task T0.14 (`docs/architecture/NOTIFICATIONS.md` §11); decided 2026-10-10 (O-35): yes, optional, off by default, after the Phase 3 pilot, content-free payloads.
4. Optional: reflect these decisions in the next version of the blueprint document so both stay aligned.
