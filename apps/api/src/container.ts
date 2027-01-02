import type { DestinationStream, Logger } from 'pino';
import pino from 'pino';
import { assertConditionsCovered } from './access/conditions.js';
import { type AccessRegistry, loadAccessRegistry } from './access/registry.js';
import { AccessService } from './access/service.js';
import { AuditWriter } from './audit/audit-writer.js';
import type { Store } from 'express-rate-limit';
import { PgUnknownIdLockout, type UnknownIdLockout } from './auth/lockout.js';
import { identifierHash, OtpDeliveryService, OtpService } from './auth/otp.service.js';
import { PasswordHasher } from './auth/password-hasher.js';
import { PermissionVersionService } from './auth/permission-version.service.js';
import { SESSION_RULES, SessionService } from './auth/session.service.js';
import { TokenService } from './auth/token.service.js';
import type { Env } from './config/env.js';
import { ExportQuestions } from './exports/questions.js';
import { ExportRows } from './exports/rows.js';
import { PdfRenderer } from './exports/pdf/renderer.js';
import { ExportRecords } from './exports/records.js';
import { ExportsService } from './exports/service.js';
import { ExportRunner } from './jobs/export-run.js';
import { ExportSweep } from './jobs/export-sweep.js';
import { ExportEvents } from './notifications/export-events.js';
import { type Clock, systemClock } from './core/clock.js';
import { REDACT_PATHS } from './core/logging.js';
import { PrismaService } from './core/prisma.service.js';
import { HealthService } from './health/service.js';
import { IdempotencyService } from './idempotency/idempotency.service.js';
import { JobRunner } from './jobs/job-runner.js';
import {
  type EmailAdapter,
  InAppAdapter,
  type SmsAdapter,
  SmtpEmailAdapter,
  StubSmsAdapter,
} from './notifications/adapters.js';
import { AuthService } from './services/auth.js';
import { RegistrationCleanup } from './jobs/registration-cleanup.js';
import { LocalKeyCleanup } from './jobs/local-key-cleanup.js';
import { SnapshotService } from './sync/snapshot.js';
import { SyncService } from './sync/sync.service.js';
import { RateLimitSweep } from './jobs/rate-limit-sweep.js';
import { UploadSweep } from './jobs/upload-sweep.js';
import { DonorImportSweep } from './jobs/donor-import-sweep.js';
import { FileDimensionsJob } from './jobs/file-dimensions.js';
import { StorageStats } from './jobs/storage-stats.js';
import { OpsCheck } from './jobs/ops-check.js';
import { FileProcessor } from './jobs/file-process.js';
import { createScanner } from './files/scanner.js';
import { AccountEvents } from './notifications/account-events.js';
import { DeliveriesService } from './services/deliveries.js';
import { AttentionService } from './services/attention.js';
import { OwnProfileService } from './services/own-profile.js';
import { ProjectsWorkService } from './services/projects-work.js';
import { InboxService } from './services/inbox.js';
import { NotificationTemplatesService } from './services/notification-templates.js';
import { ExpenseEvents } from './notifications/expense-events.js';
import { ProjectEvents } from './notifications/project-events.js';
import { LocationsService } from './services/locations.js';
import { FilesService } from './services/files.js';
import { UploadsService } from './services/uploads.js';
import { VolunteersService } from './services/volunteers.js';
import { VolunteerListService } from './services/volunteer-list.js';
import { VolunteerProfileService } from './services/volunteer-profile.js';
import { BeneficiariesService } from './services/beneficiaries.js';
import { BeneficiaryIdentityService } from './services/beneficiary-identity.js';
import { BeneficiaryMatchService } from './services/beneficiary-match.js';
import { BeneficiaryContactService } from './services/beneficiary-contact.js';
import { BeneficiaryCorrectionsService } from './services/beneficiary-corrections.js';
import { BeneficiaryFamilyService } from './services/beneficiary-family.js';
import { PersonSignals } from './applications/person-signals.js';
import { BeneficiaryFamilyMembersService } from './services/beneficiary-family-members.js';
import { BeneficiaryMergeCandidatesService } from './services/beneficiary-merge-candidates.js';
import { BeneficiaryMergesService } from './services/beneficiary-merges.js';
import { MatchKeysService } from './services/match-keys.js';
import { NameKeysJob } from './jobs/name-keys.js';
import { HelpCountersJob } from './jobs/help-counters.js';
import { NotificationDelivery } from './notifications/delivery.js';
import { NotificationService } from './notifications/service.js';
import { RecipientResolver } from './notifications/recipients.js';
import { AuditLogService } from './services/audit-log.js';
import { ChannelsService } from './services/channels.js';
import { OfficeAddressesService } from './services/office-addresses.js';
import { OfficeAddresses } from './rate-limit/office-addresses.js';
import { PgRateLimitStore } from './rate-limit/pg-store.js';
import { ApprovedMobile } from './applications/approved-mobile.js';
import { IdentityAttempts } from './applications/attempts.js';
import { NisabService } from './services/nisab.js';
import { ProjectQuotasService } from './services/project-quotas.js';
import { ScoringService } from './applications/scoring.js';
import { WorkflowSideEffects } from './applications/side-effects.js';
import { TransfersService } from './applications/transfers.js';
import { UnlocksService } from './applications/unlocks.js';
import { MediaReferralsService } from './services/media-referrals.js';
import { MediaWorksService } from './services/media-works.js';
import { MediaHomeService } from './services/media-home.js';
import { WaitlistService } from './applications/waitlist.js';
import { ApplicationVisitsService } from './applications/visits.js';
import { FollowUpsService } from './services/follow-ups.js';
import { ApplicationDaeeService } from './applications/daee.js';
import { ConstructionListService } from './services/construction-list.js';
import { IssuesService } from './services/issues.js';
import { ConstructionCompletionService } from './applications/construction-completion.js';
import { ConstructionSuccessionService } from './applications/construction-succession.js';
import { ConstructionProgressService } from './applications/construction-progress.js';
import { HouseWorkersService } from './applications/house-workers.js';
import { ApplicationVolunteersService } from './applications/owner-batch.js';
import { ApplicationExamsService } from './applications/exams.js';
import { ProgramCardsService } from './services/program-cards.js';
import { CoversService } from './services/covers.js';
import { ProgramsService } from './services/programs.js';
import { ProjectSeriesService } from './services/project-series.js';
import { ReferenceListsService } from './services/reference-lists.js';
import { NameVariantsService } from './services/name-variants.js';
import { SessionMonitorService } from './services/session-monitor.js';
import { SettingsService } from './services/settings.js';
import { SystemHealthService } from './services/system-health.js';
import { ProjectsService } from './services/projects.js';
import { ProjectLifecycleService } from './services/project-lifecycle.js';
import { ProjectRulesService } from './services/project-rules.js';
import { MyProjectsService } from './services/my-projects.js';
import { AlertListService } from './services/alert-list.js';
import { ProblemReportsService } from './services/problem-reports.js';
import { DonorImportsService } from './services/qurbani/donor-imports.js';
import { DonorsService } from './services/qurbani/donors.js';
import { PlacementService } from './services/qurbani/placement.js';
import { AnimalsService } from './services/qurbani/animals.js';
import { AllocationService } from './services/qurbani/allocation.js';
import { DonorMessagesService } from './services/qurbani/donor-messages.js';
import { AnimalPhotosService } from './services/qurbani/animal-photos.js';
import { IssueEvents } from './notifications/issue-events.js';
import { ProblemReportEvents } from './notifications/problem-report-events.js';
import { AlertScanService } from './services/alert-scan.js';
import { AlertsService } from './services/alerts.js';
import { DispatchesService } from './services/dispatches.js';
import { ExpenseClaimsService } from './services/expense-claims.js';
import { PaymentsService } from './services/payments.js';
import { ProjectAccountService } from './services/project-account.js';
import { SupportDueService } from './services/support-due.js';
import { NotInstalledService } from './applications/advance-settlement.js';
import { EvidenceService, EvidenceStages } from './applications/evidence.js';
import { ProjectDashboardService } from './services/project-dashboard.js';
import { FinanceListsService } from './services/finance-lists.js';
import { VouchersService } from './services/vouchers.js';
import { StockAccountService } from './services/stock-account.js';
import { DistributionDaysService } from './services/distribution-days.js';
import { DistributionCompletion } from './services/distribution-photos.js';
import { DistributionRowsService } from './services/distribution-rows.js';
import { StatusReportsService } from './services/status-reports.js';
import { ProjectVolunteersService } from './services/project-volunteers.js';
import { VolunteerTeamsService } from './services/volunteer-teams.js';
import { TemplatesService } from './services/templates.js';
import { FormLibraryService } from './services/form-library.js';
import { FormsService, readDefinition } from './services/forms.js';
import { ApplicationEvents } from './notifications/application-events.js';
import { MediaEvents } from './notifications/media-events.js';
import { BulkReviewService } from './applications/bulk.js';
import { ApplicationsService } from './applications/service.js';
import { SubmissionWriter } from './applications/submission.js';
import { WorkflowEngine } from './workflow/engine.js';
import { assertWorkflowNamesKnown } from './workflow/registry.js';
import { mergedWorkflowDefinitions } from './workflow/templates.js';
import { ReadyFormsService } from './services/ready-forms.js';
import { PublicFormsService } from './services/public-forms.js';
import { PublicLinkService } from './services/public-link.js';
import { PublicPhotosService } from './services/public-photos.js';
import { ProjectSetupService } from './services/project-setup.js';
import { RegistrationsService } from './services/registrations.js';
import { ChangeRequestsService } from './services/change-requests.js';
import { StaffChangeRequestsService } from './services/staff-change-requests.js';
import { BlocklistService } from './services/blocklist.js';
import { HandoverService } from './services/handover.js';
import { RegistrationService } from './services/registration.js';
import { RegistrationPhotosService } from './services/registration-photos.js';
import { SessionsService } from './services/sessions.js';
import { AccessPanelService } from './services/access.js';
import { ExtraAreasService } from './services/extra-areas.js';
import { RoleChangesService } from './services/role-changes.js';
import { OrganogramService } from './services/organogram.js';
import { StaffAccountsService } from './services/staff-accounts.js';
import { UsersService } from './services/users.js';
import { createDriver, createStorage, type StorageDriver } from './storage/index.js';
import { DirectDeliveries } from './notifications/direct-deliveries.js';

/**
 * The services of one process, built once from the validated configuration (no DI container): the
 * api, the worker and the tests construct the same objects; tests pass overrides.
 */
export interface Container {
  env: Env;
  logger: Logger;
  clock: Clock;
  prisma: PrismaService;
  audit: AuditWriter;
  idempotency: IdempotencyService;
  storage: StorageDriver;
  email: EmailAdapter;
  sms: SmsAdapter;
  inApp: InAppAdapter;
  jobs: JobRunner;
  health: HealthService;
  accessRegistry: AccessRegistry;
  hasher: PasswordHasher;
  tokens: TokenService;
  sessions: SessionService;
  access: AccessService;
  permissionVersions: PermissionVersionService;
  otpDelivery: OtpDeliveryService;
  otp: OtpService;
  auth: AuthService;
  deviceSessions: SessionsService;
  users: UsersService;
  roleChanges: RoleChangesService;
  extraAreas: ExtraAreasService;
  ownProfile: OwnProfileService;
  projectsWork: ProjectsWorkService;
  staffAccounts: StaffAccountsService;
  organogram: OrganogramService;
  accessPanel: AccessPanelService;
  locations: LocationsService;
  accountEvents: AccountEvents;
  projectEvents: ProjectEvents;
  registration: RegistrationService;
  registrationCleanup: RegistrationCleanup;
  uploadSweep: UploadSweep;
  donorImportSweep: DonorImportSweep;
  localKeyCleanup: LocalKeyCleanup;
  rateLimitSweep: RateLimitSweep;
  storageStats: StorageStats;
  /** The operations check; only when OPS_API_URL names the API. */
  opsCheck: OpsCheck | undefined;
  fileDimensions: FileDimensionsJob;
  fileProcessor: FileProcessor;
  uploads: UploadsService;
  registrationPhotos: RegistrationPhotosService;
  files: FilesService;
  volunteers: VolunteersService;
  volunteerList: VolunteerListService;
  volunteerProfile: VolunteerProfileService;
  beneficiaries: BeneficiariesService;
  beneficiaryIdentity: BeneficiaryIdentityService;
  beneficiaryMatch: BeneficiaryMatchService;
  beneficiaryContact: BeneficiaryContactService;
  beneficiaryCorrections: BeneficiaryCorrectionsService;
  beneficiaryFamily: BeneficiaryFamilyService;
  beneficiaryMergeCandidates: BeneficiaryMergeCandidatesService;
  beneficiaryMerges: BeneficiaryMergesService;
  matchKeys: MatchKeysService;
  nameKeys: NameKeysJob;
  helpCounters: HelpCountersJob;
  programs: ProgramsService;
  programCards: ProgramCardsService;
  covers: CoversService;
  projectSeries: ProjectSeriesService;
  settings: SettingsService;
  referenceLists: ReferenceListsService;
  nameVariants: NameVariantsService;
  formLibrary: FormLibraryService;
  forms: FormsService;
  workflow: WorkflowEngine;
  scoring: ScoringService;
  applications: ApplicationsService;
  exportRows: ExportRows;
  exportQuestions: ExportQuestions;
  pdf: PdfRenderer;
  exports: ExportsService;
  exportRecords: ExportRecords;
  exportRunner: ExportRunner;
  exportEvents: ExportEvents;
  exportSweep: ExportSweep;
  bulkReview: BulkReviewService;
  waitlist: WaitlistService;
  visits: ApplicationVisitsService;
  followUps: FollowUpsService;
  evidence: EvidenceService;
  notInstalled: NotInstalledService;
  daee: ApplicationDaeeService;
  houseWorkers: HouseWorkersService;
  applicationVolunteers: ApplicationVolunteersService;
  constructionProgress: ConstructionProgressService;
  constructionCompletion: ConstructionCompletionService;
  constructionSuccession: ConstructionSuccessionService;
  constructionList: ConstructionListService;
  issues: IssuesService;
  exams: ApplicationExamsService;
  unlocks: UnlocksService;
  mediaReferrals: MediaReferralsService;
  mediaWorks: MediaWorksService;
  mediaHome: MediaHomeService;
  mediaEvents: MediaEvents;
  transfers: TransfersService;
  applicationEvents: ApplicationEvents;
  readyForms: ReadyFormsService;
  publicLink: PublicLinkService;
  publicPhotos: PublicPhotosService;
  publicForms: PublicFormsService;
  nisab: NisabService;
  auditLog: AuditLogService;
  inbox: InboxService;
  attention: AttentionService;
  notificationTemplates: NotificationTemplatesService;
  deliveries: DeliveriesService;
  sessionMonitor: SessionMonitorService;
  channels: ChannelsService;
  /** The office addresses the rate limiter exempts, held in memory. */
  officeAddresses: OfficeAddresses;
  /** A new store for each rate limiter: the database's, shared by every API process. */
  rateLimitStore: () => Store;
  /** The lockout of login ids without an account, in the database for every API process. */
  unknownIdLockout: UnknownIdLockout;
  approvedMobile: ApprovedMobile;
  officeAddressSettings: OfficeAddressesService;
  notifications: NotificationService;
  delivery: NotificationDelivery;
  systemHealth: SystemHealthService;
  projects: ProjectsService;
  projectSetup: ProjectSetupService;
  projectQuotas: ProjectQuotasService;
  projectLifecycle: ProjectLifecycleService;
  projectRules: ProjectRulesService;
  myProjects: MyProjectsService;
  snapshot: SnapshotService;
  sync: SyncService;
  projectVolunteers: ProjectVolunteersService;
  dispatches: DispatchesService;
  expenseClaims: ExpenseClaimsService;
  payments: PaymentsService;
  vouchers: VouchersService;
  projectAccount: ProjectAccountService;
  supportDue: SupportDueService;
  projectDashboard: ProjectDashboardService;
  financeLists: FinanceListsService;
  stockAccount: StockAccountService;
  distributionDays: DistributionDaysService;
  alerts: AlertsService;
  alertList: AlertListService;
  alertScan: AlertScanService;
  problemReports: ProblemReportsService;
  donorImports: DonorImportsService;
  donors: DonorsService;
  placement: PlacementService;
  animals: AnimalsService;
  allocation: AllocationService;
  donorMessages: DonorMessagesService;
  animalPhotos: AnimalPhotosService;
  distributionRows: DistributionRowsService;
  statusReports: StatusReportsService;
  volunteerTeams: VolunteerTeamsService;
  templates: TemplatesService;
  registrations: RegistrationsService;
  changeRequests: ChangeRequestsService;
  staffChangeRequests: StaffChangeRequestsService;
  blocklist: BlocklistService;
  handover: HandoverService;
}

export interface ContainerOptions {
  /** Test hook: where log lines go (default stdout). */
  logStream?: DestinationStream;
  /** Test hook: replace services (a fake Prisma for the readiness test, a fixed clock). */
  overrides?: Partial<Container>;
}

export function createLogger(env: Env, stream?: DestinationStream): Logger {
  return pino(
    { level: env.LOG_LEVEL, redact: { paths: REDACT_PATHS, censor: '[redacted]' } },
    stream,
  );
}

export function createContainer(env: Env, options: ContainerOptions = {}): Container {
  const o = options.overrides ?? {};
  const logger = o.logger ?? createLogger(env, options.logStream);
  const clock = o.clock ?? systemClock;
  const prisma = o.prisma ?? new PrismaService(env);
  const idempotency = o.idempotency ?? new IdempotencyService(prisma);
  const storage = o.storage ?? createStorage(env);
  const jobs = o.jobs ?? new JobRunner(env, logger);
  const health =
    o.health ??
    new HealthService(
      {
        database: async () => {
          await prisma.$queryRaw`SELECT 1`;
          return true;
        },
        storage: () => storage.ping(),
        queue: () => jobs.ping(),
      },
      logger,
    );
  const audit = o.audit ?? new AuditWriter();
  const email =
    o.email ??
    new SmtpEmailAdapter({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      from: env.SMTP_FROM,
    });
  const sms = o.sms ?? new StubSmsAdapter(env.SMS_MODE, logger);
  // Authentication (docs/architecture/AUTH.md): built in dependency order, so each service gets its instances.
  const hasher = o.hasher ?? new PasswordHasher();
  const tokens = o.tokens ?? new TokenService(env, clock);
  // permissions.yaml must name only conditions the access module can check (docs/security/RBAC.md,
  // "permissions.yaml schema and loading").
  const accessRegistry = o.accessRegistry ?? loadAccessRegistry(env.PERMISSIONS_FILE);
  assertConditionsCovered(accessRegistry);
  // the workflow templates may name only guards, effects and permissions that exist
  assertWorkflowNamesKnown(mergedWorkflowDefinitions(), accessRegistry.isKnownPermission);
  const access = o.access ?? new AccessService(accessRegistry, prisma, clock, logger);
  const notifications =
    o.notifications ??
    new NotificationService(new RecipientResolver(access, accessRegistry, clock), jobs, clock);
  const accountEvents = o.accountEvents ?? new AccountEvents(notifications, logger);
  const projectEvents = o.projectEvents ?? new ProjectEvents(notifications);
  const applicationEvents = o.applicationEvents ?? new ApplicationEvents(notifications, clock);
  // the E2E run signs in with the same few demo accounts in parallel
  const deviceLimit = SESSION_RULES.deviceLimit * (env.SESSION_DEVICE_LIMIT_RELAXED ? 100 : 1);
  const sessions =
    o.sessions ??
    new SessionService(prisma, tokens, audit, clock, accountEvents, deviceLimit, [
      env.LOCAL_KEY_SECRET,
      ...(env.LOCAL_KEY_PREVIOUS_SECRET ? [env.LOCAL_KEY_PREVIOUS_SECRET] : []),
    ]);
  const permissionVersions = o.permissionVersions ?? new PermissionVersionService(audit, sessions);
  // the codes and the set-password links sent at once, listed on the deliveries page
  const directDeliveries = new DirectDeliveries(prisma, clock, logger);
  const otpDelivery =
    o.otpDelivery ?? new OtpDeliveryService(env, sms, email, logger, directDeliveries, clock);
  const otp = o.otp ?? new OtpService(env, prisma, clock, otpDelivery);
  const unknownIdLockout = o.unknownIdLockout ?? new PgUnknownIdLockout(prisma, logger);
  const rateLimitStore =
    o.rateLimitStore ??
    (() => new PgRateLimitStore(prisma, (key) => identifierHash(env, key), logger));
  const auth =
    o.auth ??
    new AuthService(
      env,
      prisma,
      clock,
      hasher,
      tokens,
      sessions,
      otp,
      audit,
      logger,
      accountEvents,
      unknownIdLockout,
    );
  const users =
    o.users ?? new UsersService(env, prisma, audit, sessions, permissionVersions, clock, access);
  const projects = o.projects ?? new ProjectsService(env, prisma, audit, access, clock);
  const referenceLists = o.referenceLists ?? new ReferenceListsService(prisma, audit);
  const formLibrary =
    o.formLibrary ?? new FormLibraryService(prisma, referenceLists, readDefinition);
  const forms = o.forms ?? new FormsService(prisma, audit, access, projects, formLibrary);
  const nisab = o.nisab ?? new NisabService(prisma, audit, clock);
  const scoring = o.scoring ?? new ScoringService(clock, nisab);
  const settings = o.settings ?? new SettingsService(prisma, audit);
  const officeAddresses =
    o.officeAddresses ??
    new OfficeAddresses(async () => (await settings.get('security.office_ips')).addresses, logger);
  const registration =
    o.registration ??
    new RegistrationService(env, prisma, clock, otp, audit, accountEvents, hasher);
  const beneficiaryMergeCandidates =
    o.beneficiaryMergeCandidates ??
    new BeneficiaryMergeCandidatesService(env, prisma, access, audit);
  const beneficiaryFamily = o.beneficiaryFamily ?? new BeneficiaryFamilyService();
  // the stored name keys of every write of a name or a village, and the job that repairs them
  const matchKeys = o.matchKeys ?? new MatchKeysService();
  const beneficiaryIdentity =
    o.beneficiaryIdentity ??
    new BeneficiaryIdentityService(
      prisma,
      access,
      audit,
      clock,
      beneficiaryMergeCandidates,
      matchKeys,
    );
  const beneficiaryMatch =
    o.beneficiaryMatch ??
    new BeneficiaryMatchService(env, prisma, access, audit, clock, settings, matchKeys);
  const beneficiaryContact =
    o.beneficiaryContact ??
    new BeneficiaryContactService(
      prisma,
      access,
      audit,
      beneficiaryIdentity,
      beneficiaryMergeCandidates,
      matchKeys,
    );
  // a known person's new mobile reaches the profile with the approval, on every path of it
  const approvedMobile = o.approvedMobile ?? new ApprovedMobile(beneficiaryContact);
  // the monitoring alerts a move or a distribution row raises
  const alerts = o.alerts ?? new AlertsService(projectEvents);
  // the alerts as their readers meet them, the close by hand and the count of the home
  const alertList = o.alertList ?? new AlertListService(prisma, access, audit, clock);
  const issues =
    o.issues ?? new IssuesService(prisma, access, audit, new IssueEvents(notifications), clock);
  const workflow =
    o.workflow ??
    new WorkflowEngine(
      access,
      audit,
      clock,
      applicationEvents,
      new WorkflowSideEffects(scoring, clock, alerts),
      approvedMobile,
    );
  // a self-reliance purchase is sent once its placard photo and a voucher are in, a tube well's
  // statement once its work is done and a voucher with its photo is in
  const evidenceStages = new EvidenceStages(workflow, applicationEvents, audit, clock);
  const constructionProgress =
    o.constructionProgress ??
    new ConstructionProgressService(prisma, clock, access, audit, workflow, issues, evidenceStages);
  // a distributed application completes once its photos are on the server
  const distributionCompletion = new DistributionCompletion(workflow);
  const visits =
    o.visits ?? new ApplicationVisitsService(prisma, clock, access, audit, projectEvents, workflow);
  // an animal's photo takes its slot when its upload is finalized
  const animalPhotos = o.animalPhotos ?? new AnimalPhotosService(prisma, access, audit);
  const evidence =
    o.evidence ??
    new EvidenceService(prisma, access, audit, clock, workflow, evidenceStages, applicationEvents);
  const vouchers = o.vouchers ?? new VouchersService(prisma, audit, access, clock, evidenceStages);
  // today's distribution row by row, written online and from the phone's batch alike
  const distributionRows =
    o.distributionRows ??
    new DistributionRowsService(
      prisma,
      access,
      audit,
      workflow,
      alerts,
      projectEvents,
      clock,
      distributionCompletion,
    );
  // the field unlock of approved applications; the record lists its waiting steps
  const unlocks =
    o.unlocks ??
    new UnlocksService(prisma, access, audit, clock, nisab, beneficiaryContact, applicationEvents);
  // the Media Team's referrals; the application's record shows its media state
  const mediaEvents = o.mediaEvents ?? new MediaEvents(notifications);
  const mediaReferrals =
    o.mediaReferrals ?? new MediaReferralsService(env, prisma, access, audit, clock, mediaEvents);
  const mediaWorks =
    o.mediaWorks ??
    new MediaWorksService(prisma, access, audit, clock, mediaEvents, mediaReferrals);
  const publicPhotos =
    o.publicPhotos ?? new PublicPhotosService(prisma, storage, audit, jobs, logger, clock);
  const locations = o.locations ?? new LocationsService(prisma);
  const myProjects = o.myProjects ?? new MyProjectsService(prisma, audit, clock, projectEvents);
  const applications =
    o.applications ??
    new ApplicationsService(
      prisma,
      env,
      clock,
      access,
      audit,
      beneficiaryIdentity,
      beneficiaryFamily,
      nisab,
      workflow,
      new SubmissionWriter(
        access,
        beneficiaryIdentity,
        beneficiaryContact,
        audit,
        new BeneficiaryFamilyMembersService(audit, matchKeys),
      ),
      scoring,
      unlocks,
      mediaReferrals,
      new PersonSignals(access, beneficiaryFamily, beneficiaryMergeCandidates),
      beneficiaryMatch,
      approvedMobile,
      new IdentityAttempts(prisma, clock, logger),
      projectEvents,
    );
  const built = {
    env,
    logger,
    clock,
    prisma,
    audit,
    idempotency,
    storage,
    email,
    sms,
    inApp: o.inApp ?? new InAppAdapter(),
    jobs,
    health,
    accessRegistry,
    hasher,
    tokens,
    sessions,
    access,
    permissionVersions,
    otpDelivery,
    otp,
    auth,
    deviceSessions:
      o.deviceSessions ?? new SessionsService(sessions, prisma, audit, access, accountEvents),
    users,
    roleChanges:
      o.roleChanges ??
      new RoleChangesService(
        prisma,
        clock,
        audit,
        access,
        permissionVersions,
        accountEvents,
        users,
        auth,
      ),
    extraAreas:
      o.extraAreas ??
      new ExtraAreasService(prisma, clock, audit, access, permissionVersions, accountEvents),
    ownProfile: o.ownProfile ?? new OwnProfileService(prisma),
    projectsWork: o.projectsWork ?? new ProjectsWorkService(prisma, access),
    staffAccounts:
      o.staffAccounts ??
      new StaffAccountsService(
        env,
        prisma,
        clock,
        audit,
        access,
        accessRegistry,
        hasher,
        email,
        logger,
        settings,
        directDeliveries,
      ),
    organogram: o.organogram ?? new OrganogramService(prisma, access),
    accessPanel:
      o.accessPanel ??
      new AccessPanelService(
        prisma,
        access,
        audit,
        permissionVersions,
        clock,
        accountEvents,
        projectEvents,
      ),
    locations,
    accountEvents,
    projectEvents,
    registration,
    registrationPhotos:
      o.registrationPhotos ??
      new RegistrationPhotosService(
        prisma,
        storage,
        audit,
        registration,
        logger,
        accountEvents,
        jobs,
      ),
    files: o.files ?? new FilesService(env, prisma, storage, access, audit),
    uploads:
      o.uploads ??
      new UploadsService(
        prisma,
        storage,
        audit,
        access,
        jobs,
        clock,
        logger,
        distributionCompletion,
        evidenceStages,
        visits,
        animalPhotos,
      ),
    volunteers: o.volunteers ?? new VolunteersService(prisma),
    volunteerList: o.volunteerList ?? new VolunteerListService(env, prisma, access),
    volunteerProfile: o.volunteerProfile ?? new VolunteerProfileService(prisma, access, audit),
    beneficiaries:
      o.beneficiaries ?? new BeneficiariesService(env, prisma, clock, access, beneficiaryIdentity),
    beneficiaryIdentity,
    beneficiaryMatch,
    beneficiaryContact,
    beneficiaryFamily,
    beneficiaryMergeCandidates,
    beneficiaryMerges:
      o.beneficiaryMerges ??
      new BeneficiaryMergesService(
        prisma,
        access,
        audit,
        clock,
        beneficiaryMergeCandidates,
        matchKeys,
        env,
      ),
    beneficiaryCorrections:
      o.beneficiaryCorrections ??
      new BeneficiaryCorrectionsService(
        prisma,
        access,
        audit,
        beneficiaryIdentity,
        beneficiaryMergeCandidates,
        matchKeys,
      ),
    matchKeys,
    nameKeys: o.nameKeys ?? new NameKeysJob(prisma, matchKeys, logger, { jobs }),
    helpCounters: o.helpCounters ?? new HelpCountersJob(prisma, logger),
    programs: o.programs ?? new ProgramsService(prisma, audit),
    programCards: o.programCards ?? new ProgramCardsService(prisma, access),
    covers: o.covers ?? new CoversService(env, prisma, audit, access),
    projectSeries:
      o.projectSeries ??
      new ProjectSeriesService(prisma, audit, access, projects, clock, idempotency),
    settings,
    referenceLists,
    nameVariants: o.nameVariants ?? new NameVariantsService(prisma, audit, jobs),
    formLibrary,
    forms,
    workflow,
    scoring,
    applicationEvents,
    applications,
    bulkReview:
      o.bulkReview ?? new BulkReviewService(prisma, access, audit, idempotency, workflow, logger),
    waitlist: o.waitlist ?? new WaitlistService(prisma, access, idempotency, workflow),
    visits,
    followUps: o.followUps ?? new FollowUpsService(prisma, clock, access, audit),
    evidence,
    notInstalled:
      o.notInstalled ?? new NotInstalledService(prisma, access, audit, workflow, evidence),
    daee:
      o.daee ??
      new ApplicationDaeeService(prisma, clock, access, audit, workflow, applicationEvents),
    constructionProgress,
    constructionCompletion:
      o.constructionCompletion ??
      new ConstructionCompletionService(prisma, workflow, constructionProgress),
    constructionSuccession:
      o.constructionSuccession ??
      new ConstructionSuccessionService(
        prisma,
        clock,
        access,
        audit,
        workflow,
        constructionProgress,
      ),
    constructionList: o.constructionList ?? new ConstructionListService(env, prisma, access),
    houseWorkers:
      o.houseWorkers ??
      new HouseWorkersService(prisma, clock, access, audit, idempotency, workflow, projectEvents),
    applicationVolunteers:
      o.applicationVolunteers ??
      new ApplicationVolunteersService(prisma, clock, access, audit, idempotency, projectEvents),
    exams:
      o.exams ??
      new ApplicationExamsService(prisma, clock, access, audit, workflow, applicationEvents),
    unlocks,
    mediaEvents,
    mediaReferrals,
    mediaWorks,
    mediaHome: o.mediaHome ?? new MediaHomeService(env, prisma, access),
    readyForms: o.readyForms ?? new ReadyFormsService(prisma, audit, projects, forms),
    publicLink: o.publicLink ?? new PublicLinkService(env, prisma, audit, projects, forms),
    publicPhotos,
    publicForms:
      o.publicForms ??
      new PublicFormsService(prisma, audit, clock, nisab, beneficiaryIdentity, publicPhotos),
    nisab,
    auditLog: o.auditLog ?? new AuditLogService(env, prisma, clock),
    inbox: o.inbox ?? new InboxService(env, prisma, clock, logger),
    notificationTemplates:
      o.notificationTemplates ?? new NotificationTemplatesService(prisma, audit),
    deliveries: o.deliveries ?? new DeliveriesService(env, prisma),
    sessionMonitor: o.sessionMonitor ?? new SessionMonitorService(env, prisma, clock),
    channels: o.channels ?? new ChannelsService(env, settings, () => otpDelivery.dummy),
    officeAddresses,
    rateLimitStore,
    unknownIdLockout,
    approvedMobile,
    officeAddressSettings:
      o.officeAddressSettings ?? new OfficeAddressesService(settings, officeAddresses),
    notifications,
    delivery:
      o.delivery ??
      new NotificationDelivery(
        prisma,
        email,
        sms,
        jobs,
        notifications,
        clock,
        logger,
        env.EMAIL_PER_MINUTE,
        undefined,
        storage,
      ),
    systemHealth:
      o.systemHealth ??
      new SystemHealthService(env, prisma, health, clock, () => otpDelivery.dummy),
    projects,
    projectSetup:
      o.projectSetup ??
      new ProjectSetupService(prisma, audit, access, projects, permissionVersions),
    projectQuotas: o.projectQuotas ?? new ProjectQuotasService(prisma, audit, access, projects),
    projectLifecycle:
      o.projectLifecycle ??
      new ProjectLifecycleService(prisma, audit, projects, clock, projectEvents, alerts),
    projectRules: o.projectRules ?? new ProjectRulesService(prisma, audit, access, projects),
    myProjects,
    snapshot:
      o.snapshot ??
      new SnapshotService(prisma, access, myProjects, applications, locations, issues),
    sync:
      o.sync ??
      new SyncService(
        prisma,
        access,
        applications,
        unlocks,
        distributionRows,
        evidence,
        vouchers,
        constructionProgress,
        issues,
        sessions,
        idempotency,
        audit,
        clock,
        logger,
        visits,
      ),
    projectVolunteers:
      o.projectVolunteers ??
      new ProjectVolunteersService(env, prisma, audit, access, projects, clock, projectEvents),
    volunteerTeams:
      o.volunteerTeams ?? new VolunteerTeamsService(prisma, audit, access, clock, projectEvents),
    templates: o.templates ?? new TemplatesService(prisma, audit, access),
    registrations:
      o.registrations ??
      new RegistrationsService(
        env,
        prisma,
        clock,
        audit,
        access,
        accessRegistry,
        permissionVersions,
        sessions,
        accountEvents,
      ),
    handover:
      o.handover ??
      new HandoverService(prisma, clock, audit, access, permissionVersions, accountEvents),
    blocklist:
      o.blocklist ?? new BlocklistService(prisma, clock, audit, access, sessions, accountEvents),
    changeRequests:
      o.changeRequests ??
      new ChangeRequestsService(
        env,
        prisma,
        clock,
        audit,
        otp,
        access,
        permissionVersions,
        sessions,
        accountEvents,
        idempotency,
      ),
    staffChangeRequests:
      o.staffChangeRequests ??
      new StaffChangeRequestsService(
        env,
        prisma,
        clock,
        audit,
        permissionVersions,
        sessions,
        accountEvents,
        idempotency,
      ),
    registrationCleanup: o.registrationCleanup ?? new RegistrationCleanup(prisma, storage, logger),
    uploadSweep: o.uploadSweep ?? new UploadSweep(prisma, storage, logger),
    localKeyCleanup: o.localKeyCleanup ?? new LocalKeyCleanup(prisma, clock, logger),
    rateLimitSweep: o.rateLimitSweep ?? new RateLimitSweep(prisma, clock, logger),
    storageStats: o.storageStats ?? new StorageStats(prisma, clock, logger),
    opsCheck:
      o.opsCheck ??
      (env.OPS_API_URL
        ? new OpsCheck(prisma, notifications, jobs, clock, logger, {
            apiUrl: env.OPS_API_URL.replace(/\/$/, ''),
            storageRoot: env.STORAGE_ROOT,
            backupStatusDir: env.BACKUP_STATUS_DIR,
            alertEmail: env.OPS_ALERT_EMAIL,
            minFreePercent: env.OPS_MIN_FREE_PERCENT,
            queueBacklog: env.OPS_QUEUE_BACKLOG,
          })
        : undefined),
    // a row names its driver: the current one, or the other while the files are being moved
    fileDimensions:
      o.fileDimensions ??
      new FileDimensionsJob(
        prisma,
        (name) => (name === storage.name ? storage : createDriver(name, env)),
        logger,
      ),
    fileProcessor:
      o.fileProcessor ?? new FileProcessor(prisma, storage, createScanner(env), logger),
  };
  // an export reads exactly the rows its list shows, through the lists' own filters
  const exportRows =
    o.exportRows ??
    new ExportRows(prisma, clock, access, built.volunteerList, built.beneficiaries, applications);
  const exportQuestions = o.exportQuestions ?? new ExportQuestions(prisma);
  // one browser per process, started on the first PDF
  const pdf = o.pdf ?? new PdfRenderer({ logger });
  // a record's PDF reads the record through the same services as its page
  const exportRecords =
    o.exportRecords ??
    new ExportRecords(prisma, access, exportRows, built.beneficiaries, applications);
  const exportEvents = o.exportEvents ?? new ExportEvents(notifications);
  // a volunteer's expense claims, decided by the officials of the volunteer's area
  const expenseEvents = new ExpenseEvents(notifications);
  const expenseClaims =
    o.expenseClaims ??
    new ExpenseClaimsService(
      env,
      prisma,
      audit,
      access,
      projects,
      built.projectVolunteers,
      clock,
      expenseEvents,
    );
  // the donor sheets of a Qurbani session, previewed and confirmed; the file is never kept
  const donorImports =
    o.donorImports ?? new DonorImportsService(prisma, access, audit, idempotency, clock);
  return {
    ...built,
    // the transfer assigns the new volunteer through the assignments above
    transfers:
      o.transfers ??
      new TransfersService(
        prisma,
        access,
        audit,
        clock,
        idempotency,
        applicationEvents,
        built.projectVolunteers,
      ),
    dispatches:
      o.dispatches ??
      new DispatchesService(
        env,
        prisma,
        audit,
        access,
        projects,
        built.projectVolunteers,
        idempotency,
        clock,
        projectEvents,
      ),
    expenseClaims,
    // the payments the officials record, once each, and the vouchers of the applications
    payments:
      o.payments ??
      new PaymentsService(
        env,
        prisma,
        audit,
        access,
        expenseClaims,
        idempotency,
        expenseEvents,
        clock,
        workflow,
        applicationEvents,
        alerts,
      ),
    vouchers,
    // a project's account and its ledger rows, read from the budget ledger
    projectAccount: o.projectAccount ?? new ProjectAccountService(env, prisma, access),
    // the self-reliance families waiting for their support, passed and not yet paid
    supportDue: o.supportDue ?? new SupportDueService(env, prisma, access),
    // the work figures of the project dashboard, inside what each reader reaches
    projectDashboard:
      o.projectDashboard ?? new ProjectDashboardService(prisma, access, built.projectVolunteers),
    // the Finance Team's lists across the projects a reader reaches, by area as on each project
    financeLists: o.financeLists ?? new FinanceListsService(env, prisma, access, expenseClaims),
    alerts,
    alertList,
    // the issue log of a project: its issues with their history, and its notices
    issues,
    // the problem reports of the pilot, their one photo and their notices
    problemReports:
      o.problemReports ??
      new ProblemReportsService(
        prisma,
        access,
        audit,
        storage,
        jobs,
        new ProblemReportEvents(notifications),
        clock,
        logger,
      ),
    donorImports,
    donors: o.donors ?? new DonorsService(prisma, access, audit, idempotency, clock),
    placement: o.placement ?? new PlacementService(access, audit, idempotency, clock),
    animals: o.animals ?? new AnimalsService(prisma, access),
    allocation: o.allocation ?? new AllocationService(prisma, access, audit, projectEvents, clock),
    donorMessages:
      o.donorMessages ??
      new DonorMessagesService(
        env.NODE_ENV,
        prisma,
        access,
        audit,
        idempotency,
        notifications,
        settings,
      ),
    animalPhotos,
    donorImportSweep: o.donorImportSweep ?? new DonorImportSweep(donorImports, logger),
    // the daily scan that opens, counts and closes the alerts of the sessions at work
    alertScan: o.alertScan ?? new AlertScanService(prisma, clock, settings, alerts, logger),
    // the stock account of a distribution project, the remaining figure and its verification
    stockAccount:
      o.stockAccount ??
      new StockAccountService(prisma, audit, access, projects, built.projectVolunteers, clock),
    // which applications were given what on which day, from whom and how many
    distributionDays: o.distributionDays ?? new DistributionDaysService(prisma, access, projects),
    // today's distribution row by row, and the official's decision on a reported death or move
    distributionRows,
    statusReports:
      o.statusReports ?? new StatusReportsService(prisma, access, audit, workflow, clock),
    // the My Work home's attention list reads the services above
    attention:
      o.attention ??
      new AttentionService(
        prisma,
        access,
        clock,
        built.inbox,
        built.myProjects,
        built.registrations,
        built.changeRequests,
        built.projects,
        built.unlocks,
        alertList,
        () => ({ on: otpDelivery.dummy, until: otpDelivery.pilotUntil }),
      ),
    exportRows,
    exportQuestions,
    pdf,
    exportRecords,
    exports:
      o.exports ??
      new ExportsService(prisma, audit, jobs, clock, exportRows, exportQuestions, exportRecords),
    exportEvents,
    exportRunner:
      o.exportRunner ??
      new ExportRunner(prisma, storage, clock, exportRows, exportQuestions, pdf, {
        logger,
        events: exportEvents,
      }),
    exportSweep: o.exportSweep ?? new ExportSweep(prisma, storage, clock, logger, exportEvents),
  };
}

/** Closes what the container opened (Prisma, pg-boss); used by server.ts and the tests. */
export async function closeContainer(c: Container): Promise<void> {
  try {
    c.officeAddresses.stop();
    await c.jobs.stop();
    // a browser that will not close never keeps the database connections open
    await c.pdf.close().catch((error: unknown) => c.logger.error({ err: error }, 'pdf browser'));
  } finally {
    await c.prisma.$disconnect();
  }
}
