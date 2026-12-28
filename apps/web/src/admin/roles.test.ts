import { describe, expect, it } from 'vitest';
import {
  canApproveStaff,
  canBuildForms,
  canManagePublicLink,
  canPlaceForms,
  canAssignVolunteers,
  canWorkStock,
  canSeeAccounts,
  canSeeDonors,
  canImportDonors,
  canAllocateAnimals,
  canDeallocateAnimals,
  canSendDonorMessages,
  canReplaceAnimalPhotos,
  canSeeAlerts,
  canSeeDashboard,
  canExportFinance,
  canSeeFinance,
  canWorkClaims,
  canGrantOnProject,
  canMarkPaid,
  canBlock,
  canCreateProjects,
  canDecideEdits,
  canHandOver,
  canApproveRegistrations,
  canManagePermissions,
  canManagePrograms,
  canOpenAdmin,
  canSeeBeneficiaries,
  canSeeCategories,
  canSeePrograms,
  canSeeProjects,
  canSeeVolunteers,
  canAdministerSystem,
  canDecideStaffEdits,
  canEndSessions,
  canEndStaffSessions,
  canKeepNisab,
  canKeepOfficeAddresses,
  canManageOfficials,
  canOversee,
  canSeeStaff,
  holdsGlobalRole,
  mayGiveRole,
  canChangeRoles,
  canGiveWholeCountry,
  canManageExtraAreas,
  seesPeopleByArea,
} from './roles';

// What the admin area shows per role (permissions.yaml role defaults; the server decides anyway).
const as = (...roles: string[]) => ({ roles });

describe('admin role lists', () => {
  it('opens the admin area for every role with a destination there', () => {
    for (const role of [
      'admin',
      'department_head',
      'monitoring_team',
      'program_manager',
      'regional_program_manager',
      'project_executive',
      'official_daee',
      'media_team',
      'media_director',
      'media_assistant_director',
      'procurement_team',
      'finance_team',
    ])
      expect(canOpenAdmin(as(role)), role).toBe(true);
    for (const role of ['volunteer_general', 'volunteer_team_member'])
      expect(canOpenAdmin(as(role)), role).toBe(false);
  });

  it('gives the volunteer tab to officials and the beneficiary tab also to Media and Procurement', () => {
    for (const role of ['official_daee', 'regional_program_manager'])
      expect(canSeeVolunteers(as(role)), role).toBe(true);
    for (const role of ['media_team', 'procurement_team', 'finance_team'])
      expect(canSeeVolunteers(as(role)), role).toBe(false);
    for (const role of ['media_team', 'procurement_team', 'official_daee'])
      expect(canSeeBeneficiaries(as(role)), role).toBe(true);
    expect(canSeeBeneficiaries(as('finance_team'))).toBe(false);
  });

  it('keeps registrations and categories for the management roles', () => {
    expect(canApproveRegistrations(as('project_executive'))).toBe(true);
    expect(canApproveRegistrations(as('official_daee'))).toBe(false);
    expect(canSeeCategories(as('regional_program_manager'))).toBe(true);
    expect(canSeeCategories(as('official_daee'))).toBe(false);
  });

  it('keeps the administration for an Admin and the Department Head, and from the Monitoring Team', () => {
    for (const check of [
      canManagePermissions,
      canApproveStaff,
      canDecideStaffEdits,
      canHandOver,
      canManageOfficials,
      canAdministerSystem,
      canEndStaffSessions,
    ]) {
      expect(check(as('admin'))).toBe(true);
      expect(check(as('department_head'))).toBe(true);
      expect(check(as('monitoring_team'))).toBe(false);
      expect(check(as('program_manager', 'regional_program_manager'))).toBe(false);
    }
    // the office addresses the rate limits exempt are the Admin's alone, not the Head's
    expect(canKeepOfficeAddresses(as('admin'))).toBe(true);
    for (const role of ['department_head', 'monitoring_team', 'program_manager'])
      expect(canKeepOfficeAddresses(as(role)), role).toBe(false);
    // an RPM ends the sessions of the region's volunteers; the Monitoring Team ends nobody's
    expect(canEndSessions(as('regional_program_manager'))).toBe(true);
    expect(canEndSessions(as('monitoring_team'))).toBe(false);
  });

  it('leaves the Monitoring Team the oversight: the audit log, the message deliveries, the nisab and the staff list', () => {
    for (const role of ['admin', 'department_head', 'monitoring_team']) {
      expect(canOversee(as(role)), role).toBe(true);
      expect(canKeepNisab(as(role)), role).toBe(true);
      expect(canSeeStaff(as(role)), role).toBe(true);
      expect(holdsGlobalRole(as(role)), role).toBe(true);
    }
    expect(canOversee(as('program_manager'))).toBe(false);
    expect(holdsGlobalRole(as('program_manager'))).toBe(false);
  });

  it('lets an Admin give every official role, and anyone else every one but the two at the top', () => {
    for (const role of ['admin', 'department_head', 'monitoring_team', 'program_manager'])
      expect(mayGiveRole(as('admin'), role), role).toBe(true);
    for (const actor of ['department_head', 'program_manager']) {
      expect(mayGiveRole(as(actor), 'admin')).toBe(false);
      expect(mayGiveRole(as(actor), 'department_head')).toBe(false);
      expect(mayGiveRole(as(actor), 'monitoring_team')).toBe(true);
      expect(mayGiveRole(as(actor), 'project_executive')).toBe(true);
    }
  });

  it('gives an Admin everything the Department Head has', () => {
    for (const check of [
      canManagePrograms,
      canCreateProjects,
      canAssignVolunteers,
      canMarkPaid,
      canGrantOnProject,
      canBuildForms,
      canPlaceForms,
      canManagePublicLink,
      canBlock,
      canDecideEdits,
      canSeeVolunteers,
      canSeeBeneficiaries,
      canApproveRegistrations,
    ])
      expect(check(as('admin'))).toBe(check(as('department_head')));
  });

  it('gives edit decisions to the RPM and the Executive, the blocklist to the PM and the RPM', () => {
    expect(canDecideEdits(as('regional_program_manager'))).toBe(true);
    expect(canDecideEdits(as('project_executive'))).toBe(true);
    expect(canDecideEdits(as('program_manager'))).toBe(false);
    expect(canBlock(as('program_manager'))).toBe(true);
    expect(canBlock(as('regional_program_manager'))).toBe(true);
    expect(canBlock(as('project_executive'))).toBe(false);
  });

  it('gives the programs to the PM read-only and their changes to the global roles', () => {
    expect(canSeePrograms(as('program_manager'))).toBe(true);
    expect(canManagePrograms(as('program_manager'))).toBe(false);
    expect(canSeePrograms(as('regional_program_manager'))).toBe(false);
    for (const role of ['department_head', 'monitoring_team'])
      expect(canManagePrograms(as(role)), role).toBe(true);
  });

  it('shows projects to the field management and lets the PM and the global roles create them', () => {
    for (const role of ['regional_program_manager', 'project_executive', 'program_manager'])
      expect(canSeeProjects(as(role)), role).toBe(true);
    expect(canSeeProjects(as('official_daee'))).toBe(false);
    expect(canCreateProjects(as('program_manager'))).toBe(true);
    expect(canCreateProjects(as('regional_program_manager'))).toBe(false);
  });

  it("gives the work on a project's stock to the RPM, the executive and the Admin only", () => {
    for (const role of ['regional_program_manager', 'project_executive', 'admin'])
      expect(canWorkStock(as(role)), role).toBe(true);
    for (const role of ['program_manager', 'department_head', 'finance_team', 'volunteer_general'])
      expect(canWorkStock(as(role)), role).toBe(false);
  });

  it("shows a project's account to whoever reads its budget and ledger, never to a volunteer", () => {
    for (const role of [
      'admin',
      'department_head',
      'monitoring_team',
      'program_manager',
      'regional_program_manager',
      'project_executive',
      'finance_team',
    ])
      expect(canSeeAccounts(as(role)), role).toBe(true);
    for (const role of ['procurement_team', 'media_team', 'official_daee', 'volunteer_general'])
      expect(canSeeAccounts(as(role)), role).toBe(false);
  });

  it('gives animals by the PM, the RPM and the Project Executive, cancels and tells donors by the PM and the RPM, and replaces photos by the RPM and the Executive', () => {
    const rights = (role: string) => [
      canAllocateAnimals(as(role)),
      canDeallocateAnimals(as(role)),
      canSendDonorMessages(as(role)),
      canReplaceAnimalPhotos(as(role)),
    ];
    for (const role of ['admin', 'department_head', 'monitoring_team'])
      expect(rights(role), role).toEqual([true, true, true, true]);
    expect(rights('program_manager')).toEqual([true, true, true, false]);
    expect(rights('regional_program_manager')).toEqual([true, true, true, true]);
    expect(rights('project_executive')).toEqual([true, false, false, true]);
    for (const role of ['finance_team', 'media_team', 'official_daee', 'volunteer_general'])
      expect(rights(role), role).toEqual([false, false, false, false]);
  });

  it('shows the donors to the officials who manage them, and the sheet import to the PM and the RPM', () => {
    for (const role of [
      'admin',
      'department_head',
      'monitoring_team',
      'program_manager',
      'regional_program_manager',
    ])
      expect([canSeeDonors(as(role)), canImportDonors(as(role))], role).toEqual([true, true]);
    expect([
      canSeeDonors(as('project_executive')),
      canImportDonors(as('project_executive')),
    ]).toEqual([true, false]);
    for (const role of [
      'finance_team',
      'media_team',
      'procurement_team',
      'official_daee',
      'volunteer_general',
    ])
      expect([canSeeDonors(as(role)), canImportDonors(as(role))], role).toEqual([false, false]);
  });

  it("shows a session's dashboard to whoever manages or oversees its work, never to the Finance Team", () => {
    for (const role of [
      'admin',
      'department_head',
      'monitoring_team',
      'program_manager',
      'regional_program_manager',
      'project_executive',
    ])
      expect(canSeeDashboard(as(role)), role).toBe(true);
    for (const role of [
      'finance_team',
      'procurement_team',
      'media_team',
      'official_daee',
      'volunteer_general',
    ])
      expect(canSeeDashboard(as(role)), role).toBe(false);
  });

  it('shows the alerts to the global roles, a PM and an RPM, never to a reader of the dashboard alone', () => {
    for (const role of [
      'admin',
      'department_head',
      'monitoring_team',
      'program_manager',
      'regional_program_manager',
    ])
      expect(canSeeAlerts(as(role)), role).toBe(true);
    for (const role of [
      'project_executive',
      'finance_team',
      'procurement_team',
      'media_team',
      'official_daee',
      'volunteer_general',
    ])
      expect(canSeeAlerts(as(role)), role).toBe(false);
  });

  it('opens the money page to every holder of the account, its export to the PM and the Finance Team', () => {
    for (const role of [
      'finance_team',
      'admin',
      'department_head',
      'monitoring_team',
      'program_manager',
      'regional_program_manager',
      'project_executive',
    ])
      expect(canSeeFinance(as(role)), role).toBe(true);
    for (const role of ['media_team', 'procurement_team', 'official_daee', 'volunteer_general'])
      expect(canSeeFinance(as(role)), role).toBe(false);
    for (const role of ['finance_team', 'program_manager', 'department_head'])
      expect(canExportFinance(as(role)), role).toBe(true);
    for (const role of ['regional_program_manager', 'project_executive', 'media_team'])
      expect(canExportFinance(as(role)), role).toBe(false);
  });

  it('lets the area officials and the global roles decide and pay claims, never the Finance Team', () => {
    for (const role of [
      'program_manager',
      'regional_program_manager',
      'project_executive',
      'department_head',
      'monitoring_team',
      'admin',
    ])
      expect(canWorkClaims(as(role)), role).toBe(true);
    for (const role of ['finance_team', 'media_team', 'official_daee', 'volunteer_general'])
      expect(canWorkClaims(as(role)), role).toBe(false);
  });

  it('gives assignment to the RPM, the executive and the global roles, never to the PM', () => {
    for (const role of ['regional_program_manager', 'project_executive', 'department_head'])
      expect(canAssignVolunteers(as(role)), role).toBe(true);
    expect(canAssignVolunteers(as('program_manager'))).toBe(false);
    expect(canAssignVolunteers(as('volunteer_general'))).toBe(false);
  });

  it('lets only the RPM and the global roles mark paid and grant an executive', () => {
    for (const role of ['regional_program_manager', 'monitoring_team']) {
      expect(canMarkPaid(as(role)), role).toBe(true);
      expect(canGrantOnProject(as(role)), role).toBe(true);
    }
    for (const role of ['project_executive', 'program_manager']) {
      expect(canMarkPaid(as(role)), role).toBe(false);
      expect(canGrantOnProject(as(role)), role).toBe(false);
    }
  });

  it('lets only the two global roles build forms, and no PM, RPM or field role', () => {
    for (const role of ['department_head', 'monitoring_team'])
      expect(canBuildForms(as(role)), role).toBe(true);
    for (const role of [
      'program_manager',
      'regional_program_manager',
      'project_executive',
      'volunteer_general',
    ])
      expect(canBuildForms(as(role)), role).toBe(false);
  });

  it('lets the PM and the two global roles place ready forms, and no RPM or field role', () => {
    for (const role of ['program_manager', 'department_head', 'monitoring_team'])
      expect(canPlaceForms(as(role)), role).toBe(true);
    for (const role of ['regional_program_manager', 'project_executive', 'volunteer_general'])
      expect(canPlaceForms(as(role)), role).toBe(false);
  });

  it('lets an Admin, the Head, a PM and an RPM manage extra areas, and only the first two give the whole country', () => {
    for (const role of ['admin', 'department_head', 'program_manager', 'regional_program_manager'])
      expect(canManageExtraAreas(as(role)), role).toBe(true);
    // the Monitoring Team oversees and gives no reach; a field role holds none to give
    for (const role of [
      'monitoring_team',
      'project_executive',
      'official_daee',
      'volunteer_general',
    ])
      expect(canManageExtraAreas(as(role)), role).toBe(false);
    for (const role of ['admin', 'department_head'])
      expect(canGiveWholeCountry(as(role)), role).toBe(true);
    for (const role of ['program_manager', 'regional_program_manager', 'monitoring_team'])
      expect(canGiveWholeCountry(as(role)), role).toBe(false);
  });

  it('lets an Admin and the Department Head change a role, and nobody below them', () => {
    for (const role of ['admin', 'department_head'])
      expect(canChangeRoles(as(role)), role).toBe(true);
    for (const role of ['monitoring_team', 'program_manager', 'regional_program_manager'])
      expect(canChangeRoles(as(role)), role).toBe(false);
  });

  it('says who sees the people of the own areas alone, so an empty tab can say why', () => {
    for (const role of [
      'program_manager',
      'regional_program_manager',
      'project_executive',
      'official_daee',
    ])
      expect(seesPeopleByArea(as(role)), role).toBe(true);
    // the whole country, the Media roles' limited view of everyone, and Procurement's own projects
    for (const role of [
      'admin',
      'department_head',
      'monitoring_team',
      'media_team',
      'media_director',
      'media_assistant_director',
      'procurement_team',
      'finance_team',
    ])
      expect(seesPeopleByArea(as(role)), role).toBe(false);
  });

  it('lets the PM and the two global roles manage the public link, and no RPM or field role', () => {
    for (const role of ['program_manager', 'department_head', 'monitoring_team'])
      expect(canManagePublicLink(as(role)), role).toBe(true);
    for (const role of ['regional_program_manager', 'project_executive', 'volunteer_general'])
      expect(canManagePublicLink(as(role)), role).toBe(false);
  });
});
