---
title: Follow-ups of a reported death or relocation
type: fix
status: requirements
source: brainstorm
date: 2026-12-03
---

# Follow-ups of a reported death or relocation

## Goal

When a volunteer reports a beneficiary's death or relocation, the right officials hear of it, only the officials who work on it or oversee it read it, and setting back one of several confirmed reports never leaves the person's status wrong.

## Problem

T3.1 built the report, the office's decision and its notice (D-210). Testing it left three known issues (docs/STATUS.md):

1. A person can have confirmed reports on two applications. Setting back the second gives the profile the status from before that confirmation, which is already "deceased", so the profile stays wrong once both are set back in the other order, and nothing tells the office why the status did not change.
2. The notice `distribution_report` reaches only the RPMs of the volunteer's area. The Project Executive who reviews that area's applications hears nothing, and a volunteer with no area on the project sends no notice at all.
3. The report card shows to every official who can open the application, including the Media, Procurement and Finance Teams, although a person's reported death is not their work.

## Requirements

### Setting back one of several confirmed reports

- **R1** Setting back a confirmed report leaves the profile's status unchanged while another confirmed report of the same person stands on another application.
- **R2** In that case the office is told which application's confirmed report keeps the status: the answer of the set-back and the review page name that application (its number), so the official can open it.
- **R3** Setting back the last confirmed report of a person gives the profile the status it had before the first of those confirmations (normally "active").
- **R4** Every set-back is audited as today, also when the status stays; a status change is audited only when the status changes.

### Who hears of a report

- **R5** The notice `distribution_report` goes to the RPMs and the Project Executives of the volunteer's area on the project.
- **R6** When that area has neither an RPM nor a Project Executive, or the volunteer has no area on the project, the notice goes to the PMs of the project's program.
- **R7** A report is never sent to nobody: every report raises the notice for at least one official, and the writer of the report does not get their own notice.

### Who reads a report

- **R8** The application's record carries `distributionReport` (and its card shows) only for an official who holds `distribution.update` or `beneficiary.status.confirm` on that application, or who is in an oversight role: the Monitoring Team, the Department Head or an Admin.
- **R9** The Media, Procurement and Finance Teams and a volunteer never receive `distributionReport` (null) or `reportDecisions` (empty), on the screen, in the API, and in the application's PDF if it carries the report.
- **R10** Who may decide stays as D-210 says: confirm or turn down needs `beneficiary.status.confirm` on the application and not being the report's writer; set back needs the same permission. Oversight readers without that permission read the card without its buttons.

## Scope

- In: the set-back rule for a person with several confirmed reports and its message; the recipients of `distribution_report`; the readers of the record's report and its card; the tests, the OpenAPI text, NOTIFICATIONS.md, SCREENS.md and the UAT script lines these touch.
- Out (not now): a new permission for reading reports; notices to beneficiaries; changing who may decide (R10 keeps it); the two small clean-ups the T3.1 review left (the latest-report query written twice in `status-reports.ts`, and the literal decision word in the contract test's path).

## Key decisions

- **Another confirmed report keeps the status**: the owner chose that the profile stays "deceased" while another application's confirmed report stands, the screen names that application, and the last set-back restores the status from before the first confirmation. Governs R1 to R4.
- **RPM and Project Executive, else PM**: the owner chose that the area's RPMs and Project Executives hear of a report, and the program's PMs when the area has nobody, so no report goes unseen. Governs R5 to R7.
- **The people who do the work and oversight**: the owner chose that only those who hold `distribution.update` or `beneficiary.status.confirm` on the application, and the Monitoring Team, the Department Head and an Admin, read the report; the Media, Procurement and Finance Teams do not. Governs R8 to R10.
- **D-210 approved** by the owner in chat on 2026-12-03; these three answers are recorded as D-211.

## Open questions

None.
