import { demoName, fakeMobile, fakeNid } from '@css/shared';
import { PACKAGE_ITEM } from '@css/shared/distribution';
import pino from 'pino';
import { loadAccessRegistry } from '../../../src/access/registry.js';
import { AccessService } from '../../../src/access/service.js';
import { AuditWriter } from '../../../src/audit/audit-writer.js';
import type { Env } from '../../../src/config/env.js';
import { systemClock } from '../../../src/core/clock.js';
import type { PrismaClient } from '../../../src/generated/prisma/client.js';
import { JobRunner } from '../../../src/jobs/job-runner.js';
import { ProjectEvents } from '../../../src/notifications/project-events.js';
import { RecipientResolver } from '../../../src/notifications/recipients.js';
import { NotificationService } from '../../../src/notifications/service.js';
import { AlertScanService, type ScanResult } from '../../../src/services/alert-scan.js';
import { AlertsService } from '../../../src/services/alerts.js';
import { SettingsService } from '../../../src/services/settings.js';
import { json, SEED_AT, type SeedContext, seedId } from '../../context.js';

/**
 * The work on the demo iftar session that the monitoring alerts are about
 * (docs/testing/DEMO_ACCOUNTS.md): a Dhaka volunteer (number n of `volunteer:n`) brought five
 * people of the division (numbers n of `beneficiary:n`, after the person helped once). Two of
 * them were reviewed and have waited for their approval since; three are approved, and the
 * volunteer received four packages for them, handed one over without its photo, wrote that two
 * are left, which leaves one package unexplained, and did nothing since. The same volunteer tried
 * three times to bring a person the session already knows. Every row carries the seed's date, so
 * each of these is long overdue on whatever day the demo is opened.
 */
export const DEMO_ALERT_WORK = {
  volunteer: 9,
  people: [
    { n: 56, name: 'জোহরা বেগম', father: 'মো. ইদ্রিস আলী', female: true, status: 'reviewed' },
    { n: 57, name: 'আব্দুল গফুর', father: 'মৃত তমিজ উদ্দিন', female: false, status: 'reviewed' },
    { n: 58, name: 'মরিয়ম খাতুন', father: 'মো. সিরাজুল ইসলাম', female: true, status: 'approved' },
    { n: 59, name: 'নুরুল হক', father: 'মৃত আফসার আলী', female: false, status: 'approved' },
    { n: 60, name: 'হালিমা আক্তার', father: 'মো. লোকমান হোসেন', female: true, status: 'approved' },
  ],
  /** The person whose package was handed over; its photo never reached the server. */
  handedOver: 58,
  packages: 4,
  /** What the volunteer wrote is left: with the one handed over, a package short of the four. */
  remaining: 2,
  /** The people of the session (numbers n of `beneficiary:n`) the volunteer tried to bring again. */
  attemptsOn: [11, 11, 12],
  courierAddress: { name: 'এসএ পরিবহন, ধামরাই শাখা', address: 'থানা রোড, ধামরাই, ঢাকা' },
} as const;

/** The kinds of alert this work opens on the session, with the twenty people still under review. */
export const DEMO_ALERT_KINDS = [
  'approval_waiting',
  'identity_attempts',
  'inactive_volunteers',
  'photos_missing',
  'review_waiting',
  'stock_difference',
] as const;

interface Place {
  division: string;
  district: string;
  upazila: string;
  union: string;
}

type NameKeys = (name: string, father: string, village: string) => Record<string, unknown>;

const VILLAGE = 'নমুনা গ্রাম 9';

/**
 * Writes the rows of the work above. A dev database keeps what was done with them since: the
 * states of the applications, the receipt, the figure left and its verification are written once.
 */
export async function seedIftarAlertWork(
  ctx: SeedContext,
  at: { projectId: string; formVersionId: string; place: Place; nameKeys: NameKeys },
): Promise<void> {
  const work = DEMO_ALERT_WORK;
  const { projectId, place } = at;
  const userId = (key: string) => seedId(`user:${key}`);
  const volunteerId = seedId(`volunteer:${work.volunteer}`);
  const volunteerUser = userId(`volunteer_${work.volunteer}`);
  const day = SEED_AT.slice(0, 10);

  const assignmentId = seedId(`project-volunteer:IFT:${work.volunteer}`);
  await ctx.upsert(
    'project_volunteers',
    {
      id: assignmentId,
      project_id: projectId,
      volunteer_id: volunteerId,
      region_location_id: place.division,
      permission_set: 'application_distribution',
      consent_status: 'accepted',
      consent_at: SEED_AT,
      assigned_by: userId('rpm_dhaka'),
      applications_counted: work.people.length,
      created_at: SEED_AT,
      ...ctx.audit(),
    },
    { insertOnly: ['consent_status', 'consent_at', 'applications_counted'] },
  );
  await ctx.upsert('project_consents', {
    id: seedId(`project-consent:IFT:${work.volunteer}`),
    project_id: projectId,
    volunteer_id: volunteerId,
    project_volunteer_id: assignmentId,
    rules_version: 1,
    decision: 'accepted',
    parts: ['volunteer_duties', 'implementation_process', 'misconduct'],
    created_by: volunteerUser,
  });

  for (const person of work.people) {
    const name = demoName(person.name);
    const father = demoName(person.father);
    await ctx.upsert('beneficiaries', {
      id: seedId(`beneficiary:${person.n}`),
      nid: fakeNid(999 + person.n),
      birth_reg: null,
      name,
      father_or_husband_name: father,
      ...at.nameKeys(name, father, VILLAGE),
      mobile: fakeMobile(999 + person.n),
      gender_code: person.female ? 'female' : 'male',
      age_years: 30 + (person.n % 30),
      marital_status_code: person.female ? 'widowed' : 'married',
      education_code: 'primary',
      division_id: place.division,
      district_id: place.district,
      upazila_id: place.upazila,
      union_id: place.union,
      village: VILLAGE,
      members_14_plus: 2,
      children_under_14: person.n % 3,
      daily_income: '250',
      ...ctx.audit(),
    });
    const approved = person.status === 'approved';
    const handedOver = person.n === work.handedOver;
    // a merge or its revert moves the row, and the office may have decided it since
    await ctx.upsert(
      'applications',
      {
        id: seedId(`application:IFT:${person.n}`),
        project_id: projectId,
        form_version_id: at.formVersionId,
        beneficiary_id: seedId(`beneficiary:${person.n}`),
        owner_volunteer_id: volunteerId,
        created_by_user_id: volunteerUser,
        // an approved application waits for its package in implementation
        status: approved ? 'implementation' : 'reviewed',
        stage: handedOver ? 'distributed' : null,
        outcome: handedOver ? 'distributed' : null,
        region_location_id: place.division,
        district_id: place.district,
        union_id: place.union,
        // brought on the seed's day, the volunteer's last work on the session
        created_at: SEED_AT,
        submitted_at: SEED_AT,
        reviewed_at: SEED_AT,
        reviewed_by: userId('executive'),
        approved_at: approved ? SEED_AT : null,
        approved_by: approved ? userId('rpm_dhaka') : null,
        ...ctx.audit(),
      },
      {
        insertOnly: [
          'beneficiary_id',
          'owner_volunteer_id',
          'status',
          'stage',
          'outcome',
          'reviewed_at',
          'reviewed_by',
          'approved_at',
          'approved_by',
        ],
      },
    );
  }

  // four packages sent and received in full
  await ctx.upsert(
    'stock_dispatches',
    {
      id: seedId(`stock-dispatch:IFT:${work.volunteer}:1`),
      project_id: projectId,
      volunteer_id: volunteerId,
      quantity: work.packages,
      dispatched_on: day,
      courier_address: json(work.courierAddress),
      dispatched_by: userId('rpm_dhaka'),
      received_quantity: work.packages,
      received_on: day,
      planned_on: day,
      received_by: volunteerUser,
      received_at: SEED_AT,
      ...ctx.audit(),
    },
    {
      insertOnly: ['received_quantity', 'received_on', 'planned_on', 'received_by', 'received_at'],
    },
  );
  // the one package handed over, on the day it was received
  const rowId = seedId(`activity:IFT:${work.volunteer}:${work.handedOver}`);
  await ctx.upsert(
    'activities',
    {
      id: rowId,
      project_id: projectId,
      application_id: seedId(`application:IFT:${work.handedOver}`),
      type: 'distribution',
      outcome: 'distributed',
      done_by: volunteerUser,
      done_at: SEED_AT,
      created_at: SEED_AT,
      created_by: volunteerUser,
      updated_by: volunteerUser,
    },
    { insertOnly: ['outcome', 'updated_by'] },
  );
  // the phone said one photo follows; it never arrived
  await ctx.upsert(
    'distributions',
    { activity_id: rowId, photo_count: 1, created_by: volunteerUser, updated_by: volunteerUser },
    { key: ['activity_id'], insertOnly: ['photo_count', 'updated_by'] },
  );
  for (const [kind, quantity, activityId] of [
    ['sent', work.packages, null],
    ['received', work.packages, null],
    ['distributed', 1, rowId],
  ] as const) {
    await ctx.upsert('stock_movements', {
      id: seedId(`stock-movement:IFT:${work.volunteer}:${kind}:1`),
      project_id: projectId,
      volunteer_id: volunteerId,
      item: PACKAGE_ITEM,
      kind,
      quantity,
      activity_id: activityId,
      created_at: SEED_AT,
      created_by: kind === 'sent' ? ctx.actorId : volunteerUser,
    });
  }
  // the figure the volunteer wrote, which the office has not verified
  await ctx.upsert(
    'stock_remainders',
    {
      id: seedId(`stock-remainder:IFT:${work.volunteer}`),
      project_id: projectId,
      volunteer_id: volunteerId,
      quantity: work.remaining,
      note: demoName('দুটি প্যাকেট ঘরে রাখা আছে'),
      reported_by: volunteerUser,
      reported_at: SEED_AT,
      created_by: volunteerUser,
      updated_by: volunteerUser,
    },
    { insertOnly: ['quantity', 'note', 'reported_by', 'reported_at', 'updated_by'] },
  );
  for (const [i, n] of work.attemptsOn.entries()) {
    await ctx.upsert('identity_attempts', {
      id: seedId(`identity-attempt:IFT:${work.volunteer}:${i + 1}`),
      project_id: projectId,
      volunteer_id: volunteerId,
      actor_user_id: volunteerUser,
      beneficiary_id: seedId(`beneficiary:${n}`),
      kind: 'refused',
      created_at: SEED_AT,
    });
  }
}

/**
 * One run of the daily scan of the monitoring alerts on the seeded database, as the worker runs
 * it, so the demo opens with its alerts and their notices. It runs on today's clock: the seeded
 * rows are long overdue on any day, and on a dev database the alerts of the work done there since
 * stand as the worker's own run would leave them. A second run on unchanged data writes nothing.
 */
export async function scanDemoAlerts(
  prisma: PrismaClient,
  env: NodeJS.ProcessEnv,
): Promise<ScanResult> {
  const logger = pino({ level: 'silent' });
  const registry = loadAccessRegistry();
  const access = new AccessService(registry, prisma, systemClock, logger);
  // an alert's notice is an inbox entry and no email, so the queue is never started here
  const jobs = new JobRunner({ DATABASE_URL: env.DATABASE_URL } as Env, logger);
  const notifications = new NotificationService(
    new RecipientResolver(access, registry, systemClock),
    jobs,
    systemClock,
  );
  const scan = new AlertScanService(
    prisma,
    systemClock,
    new SettingsService(prisma, new AuditWriter()),
    new AlertsService(new ProjectEvents(notifications)),
    logger,
  );
  try {
    return await scan.run();
  } finally {
    await jobs.stop();
  }
}
