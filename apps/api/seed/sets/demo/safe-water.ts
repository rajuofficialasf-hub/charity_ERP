import { componentSettingsSchema, demoName, fakeMobile, fakeNid } from '@css/shared';
import { houseProgress, type ProgressOutcome } from '@css/shared/construction';
import {
  FUND_SENT_STAGE,
  projectStages,
  startingComponents,
  STAGES_COMPONENT,
} from '@css/shared/projects';
import { standsAt } from '../../../src/applications/construction-state.js';
import { STABLE_ID_TIME } from '../../../src/core/stable-id.js';
import { post, syncBudget } from '../../../src/services/budget-ledger.js';
import { mergedWorkflowDefinitions } from '../../../src/workflow/templates.js';
import { json, SEED_AT, type SeedContext, seedId } from '../../context.js';
import { SYSTEM_ACTOR_ID } from '../base/index.js';
import { workflowVersionOf } from '../base/workflows.js';
import type { UnionRef } from './index.js';

/**
 * The safe water of the demo (docs/testing/DEMO_ACCOUNTS.md): one session at work in the Dhaka
 * division with four tube wells of one Dhaka volunteer, who brought them and holds them, each at a
 * step of its own. The money sent ahead is in the ledger as the payments service books it, so the
 * account tab, the review page and the volunteer's phone read the same figures. The photos the
 * volunteer's updates and vouchers announced never reached the server, as on the demo houses, so
 * no tube well of the demo can be completed; the journey of the E2E spec does that with its own.
 */
interface DemoUpdate {
  stage: string;
  outcome: ProgressOutcome;
  /** Days after the seed's date. */
  day: number;
  comment?: string;
}
interface DemoTubeWell {
  /** The person, number n of `beneficiary:n`, written here with their tube well alone. */
  n: number;
  name: string;
  father: string;
  female: boolean;
  /** The advances sent, in taka. */
  advances: readonly string[];
  updates: readonly DemoUpdate[];
  /** The vouchers the volunteer added, in taka. */
  vouchers: readonly string[];
}

const DONE = 'stage_done';

export const DEMO_TUBE_WELLS: readonly DemoTubeWell[] = [
  // approved, and waiting for its first advance
  {
    n: 61,
    name: 'জাহানারা বেগম',
    father: 'মো. হাসান আলী',
    female: true,
    advances: [],
    updates: [],
    vouchers: [],
  },
  // the advance is sent, nothing written yet: the tube well to walk from its first stage to the end
  {
    n: 62,
    name: 'আবুল কাশেম',
    father: 'মৃত জয়নাল আবেদীন',
    female: false,
    advances: ['15000.00'],
    updates: [],
    vouchers: [],
  },
  // the boring goes on, with a voucher of the pipes
  {
    n: 63,
    name: 'সুফিয়া বেগম',
    father: 'মো. আব্দুর রশিদ',
    female: true,
    advances: ['20000.00'],
    updates: [
      { stage: 'work_started', outcome: DONE, day: 3 },
      {
        stage: 'work_completed',
        outcome: 'in_progress',
        day: 6,
        comment: '60 ফুট পর্যন্ত বোরিং হয়েছে',
      },
    ],
    vouchers: ['8000.00'],
  },
  // the work is finished, two advances and two vouchers: the statement waits for their photos
  {
    n: 64,
    name: 'মো. ফজলুল করিম',
    father: 'মৃত সামসুল হক',
    female: false,
    advances: ['20000.00', '10000.00'],
    updates: [
      { stage: 'work_started', outcome: DONE, day: 2 },
      { stage: 'work_completed', outcome: DONE, day: 9 },
    ],
    vouchers: ['18000.00', '9500.00'],
  },
];

export const DEMO_SAFE_WATER = {
  code: 'SWT',
  /** The Dhaka volunteer (number n of `volunteer:n`) who brought the tube wells and holds them. */
  volunteer: 13,
  fund: { source: 'sadaqah', amount: '300000.00' },
  costPerWell: '30000.00',
  target: 10,
  /** The first of the transaction ids of the advances, numbered from here. */
  transactionPrefix: 'SWDEMO26',
} as const;

const VILLAGE = 'নমুনা গ্রাম 10';
const DAY = 24 * 60 * 60 * 1000;
/** Noon in Dhaka on a day after the seed's date. */
const noon = (day: number) => new Date(STABLE_ID_TIME + day * DAY + DAY / 4).toISOString();

/**
 * A stable id whose time part is the update's own: where a tube well stands is read from its
 * updates in the order of their ids, as the API writes them.
 */
function timedId(key: string, at: string): string {
  const time = new Date(at).getTime().toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}${seedId(key).slice(13)}`;
}

type NameKeys = (name: string, father: string, village: string) => Record<string, unknown>;

/**
 * Writes the session. A dev database keeps what was done with it since: the states, the money and
 * the vouchers are written once, and the ledger takes a row only with the row it books.
 */
export async function seedSafeWater(
  ctx: SeedContext,
  at: { place: UnionRef; nameKeys: NameKeys },
): Promise<void> {
  const demo = DEMO_SAFE_WATER;
  const { place } = at;
  const userId = (key: string) => seedId(`user:${key}`);
  const row = (kind: string, key: string) => seedId(`${kind}:${demo.code}:${key}`);
  const pm = userId('pm_hum');
  const rpm = userId('rpm_dhaka');
  const holder = userId(`volunteer_${demo.volunteer}`);
  const actor = ctx.actorId ?? SYSTEM_ACTOR_ID;

  const seriesId = seedId(`project-series:${demo.code}`);
  await ctx.upsert('project_series', {
    id: seriesId,
    program_id: seedId('program:HUM'),
    code: demo.code,
    name_bn: 'নিরাপদ পানি',
    name_en: 'Safe Water',
    ...ctx.audit(),
  });
  const projectId = seedId(`project:${demo.code}:2026`);
  const version = workflowVersionOf('advance_voucher');
  const definition = mergedWorkflowDefinitions().find((t) => t.template === 'advance_voucher')!;
  const rules = {
    volunteer_duties: {
      bn: 'অগ্রিম পেলে কাজ শুরু করবেন, প্রতিটি ধাপ ছবিসহ জানাবেন, সমস্যা হলে সেদিনই লিখবেন।',
      en: 'Start the work once the advance comes, report each stage with photos, and a problem on the same day.',
    },
    implementation_process: {
      bn: 'কাজের প্রতিটি কেনাকাটার ভাউচার ছবিসহ জমা দেবেন; শেষ ধাপে কলের ছবি দেবেন।',
      en: "Send every purchase of the work as a voucher with its photo; the last stage takes the tube well's photo.",
    },
    misconduct: {
      bn: 'অগ্রিমের টাকা অন্য কাজে খরচ করা যাবে না; বাকি টাকা ফেরত দিতে হবে।',
      en: 'The advance goes to no other work; what is left is given back.',
    },
  };
  await ctx.upsert(
    'projects',
    {
      id: projectId,
      program_id: seedId('program:HUM'),
      series_id: seriesId,
      code: demo.code,
      year: 2026,
      period_from: '2026-01-01',
      period_to: '2026-12-31',
      name_bn: 'নিরাপদ পানি 2026',
      name_en: 'Safe Water 2026',
      description: demoName('চালু প্রকল্প, ডেমো ডেটা'),
      status: 'active',
      activated_at: SEED_AT,
      workflow_definition_id: seedId(`workflow:advance_voucher:${version}`),
      workflow_version: version,
      workflow_snapshot: json(definition),
      per_volunteer_limit: 20,
      cost_per_beneficiary: demo.costPerWell,
      target_beneficiaries: demo.target,
      rules: json(rules),
      rules_version: 1,
      ...ctx.audit(),
    },
    { insertOnly: ['status', 'rules', 'rules_version'] },
  );
  await ctx.upsert(
    'project_rules_versions',
    {
      id: row('project-rules-version', '1'),
      project_id: projectId,
      version: 1,
      texts: json(rules),
      created_by: pm,
    },
    { insertOnly: ['texts'] },
  );
  await ctx.upsert(
    'id_sequences',
    { scope_key: `app:${projectId}`, last_value: DEMO_TUBE_WELLS.length },
    { key: ['scope_key'], insertOnly: ['last_value'] },
  );
  await ctx.upsert(
    'project_areas',
    {
      id: row('project-area', 'rpm_dhaka'),
      project_id: projectId,
      location_id: place.division,
      rpm_user_id: rpm,
      ...ctx.audit(),
    },
    { insertOnly: ['rpm_user_id'] },
  );
  const components = startingComponents('advance_voucher', definition, {
    beneficiaryClasses: [],
    applicationKinds: [],
  });
  for (const c of components) {
    // an empty list of beneficiary types would hide the question, so the default stays
    const { beneficiary_class_options: _, ...settings } = c.settings;
    if (c.enabled) componentSettingsSchema(c.componentKey).parse(settings);
    await ctx.upsert('project_components', {
      id: row('project-component', c.componentKey),
      project_id: projectId,
      component_key: c.componentKey,
      enabled: c.enabled,
      settings: json(settings),
      ...ctx.audit(),
    });
  }
  const stageKeys = projectStages(
    components.find((c) => c.componentKey === STAGES_COMPONENT)?.settings,
  ).map((s) => s.key);

  const volunteerId = seedId(`volunteer:${demo.volunteer}`);
  const assignmentId = row('project-volunteer', String(demo.volunteer));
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
      assigned_by: rpm,
      applications_counted: DEMO_TUBE_WELLS.length,
      ...ctx.audit(),
    },
    { insertOnly: ['consent_status', 'consent_at', 'applications_counted'] },
  );
  await ctx.upsert('project_consents', {
    id: row('project-consent', String(demo.volunteer)),
    project_id: projectId,
    volunteer_id: volunteerId,
    project_volunteer_id: assignmentId,
    rules_version: 1,
    decision: 'accepted',
    parts: ['volunteer_duties', 'implementation_process', 'misconduct'],
    created_by: holder,
  });

  const formId = row('form', 'demo');
  await ctx.upsert('forms', {
    id: formId,
    project_id: projectId,
    key: 'demo_tube_wells',
    title_bn: 'আবেদন ফর্ম',
    title_en: 'Application form',
    ...ctx.audit(),
  });
  const formVersionId = row('form-version', 'demo:1');
  await ctx.upsert('form_versions', {
    id: formVersionId,
    form_id: formId,
    version_no: 1,
    ...ctx.audit(),
  });

  const wellId = (n: number) => row('application', String(n));
  const updateId = (n: number, u: DemoUpdate) =>
    timedId(`activity:${demo.code}:${n}:${u.stage}:${u.outcome}`, noon(u.day));
  let transactions = 0;
  for (const [i, well] of DEMO_TUBE_WELLS.entries()) {
    const name = demoName(well.name);
    const father = demoName(well.father);
    await ctx.upsert('beneficiaries', {
      id: seedId(`beneficiary:${well.n}`),
      nid: fakeNid(999 + well.n),
      birth_reg: null,
      name,
      father_or_husband_name: father,
      ...at.nameKeys(name, father, VILLAGE),
      mobile: fakeMobile(999 + well.n),
      gender_code: well.female ? 'female' : 'male',
      age_years: 30 + (well.n % 30),
      marital_status_code: well.female ? 'widowed' : 'married',
      education_code: 'primary',
      division_id: place.division,
      district_id: place.district,
      upazila_id: place.upazila,
      union_id: place.union,
      village: VILLAGE,
      members_14_plus: 2,
      children_under_14: well.n % 3,
      daily_income: '300',
      ...ctx.audit(),
    });
    const paid = well.advances.length > 0;
    const progress = houseProgress(
      stageKeys,
      well.updates.map((u) => ({ ...u, id: updateId(well.n, u), at: new Date(noon(u.day)) })),
    );
    const written = await ctx.upsert(
      'applications',
      {
        id: wellId(well.n),
        app_no: `${demo.code}-2026-${String(i + 1).padStart(5, '0')}`,
        project_id: projectId,
        form_version_id: formVersionId,
        beneficiary_id: seedId(`beneficiary:${well.n}`),
        owner_volunteer_id: volunteerId,
        created_by_user_id: holder,
        // an approved application is at work at once; its first advance opens the stages
        status: 'implementation',
        stage: paid ? standsAt(progress, FUND_SENT_STAGE) : null,
        region_location_id: place.division,
        district_id: place.district,
        union_id: place.union,
        submitted_at: SEED_AT,
        reviewed_at: SEED_AT,
        reviewed_by: userId('executive'),
        approved_at: SEED_AT,
        approved_by: rpm,
        ...ctx.audit(),
      },
      {
        insertOnly: [
          'beneficiary_id',
          'owner_volunteer_id',
          'status',
          'stage',
          'reviewed_at',
          'reviewed_by',
          'approved_at',
          'approved_by',
          'updated_by',
        ],
      },
    );
    // the tube well is its volunteer's to go on with once it is there
    if (written !== 'inserted') continue;
    for (const [k, amount] of well.advances.entries()) {
      const paymentId = row('payment', `${well.n}:${k}`);
      transactions += 1;
      await ctx.upsert('payments', {
        id: paymentId,
        project_id: projectId,
        application_id: wellId(well.n),
        type: 'advance',
        paid_on: SEED_AT.slice(0, 10),
        amount,
        method_code: 'bkash',
        transaction_id: `${demo.transactionPrefix}${String(transactions).padStart(3, '0')}`,
        recorded_by: rpm,
        created_by: rpm,
        updated_by: rpm,
      });
      await post(
        ctx.db,
        [
          {
            projectId,
            applicationId: wellId(well.n),
            bucket: 'advance',
            amount,
            referenceType: 'payment',
            referenceId: paymentId,
          },
        ],
        rpm,
      );
    }
    for (const u of well.updates) {
      const id = updateId(well.n, u);
      await ctx.upsert('activities', {
        id,
        project_id: projectId,
        application_id: wellId(well.n),
        type: 'construction',
        stage: u.stage,
        outcome: u.outcome,
        done_by: holder,
        done_at: noon(u.day),
        comment: u.comment ?? null,
        // a finished stage announced its photo, which the demo's phone never sent
        photos_expected: u.outcome === DONE ? 1 : 0,
        client_uuid: id,
        created_at: noon(u.day),
        created_by: holder,
        updated_by: holder,
      });
    }
    for (const s of progress.stages.filter((x) => progress.started && x.status !== 'pending'))
      await ctx.upsert('construction_stages', {
        id: row('construction-stage', `${well.n}:${s.key}`),
        application_id: wellId(well.n),
        stage_key: s.key,
        status: s.status,
        started_at: s.startedAt?.toISOString() ?? null,
        completed_at: s.completedAt?.toISOString() ?? null,
        last_activity_id: s.lastUpdateId,
        created_by: holder,
        updated_by: holder,
      });
    for (const [k, amount] of well.vouchers.entries()) {
      const voucherId = row('voucher', `${well.n}:${k}`);
      await ctx.upsert('vouchers', {
        id: voucherId,
        project_id: projectId,
        application_id: wellId(well.n),
        kind: 'purchase',
        amount,
        status: 'submitted',
        submitted_by: holder,
        client_uuid: voucherId,
        created_at: noon(8),
        created_by: holder,
        updated_by: holder,
      });
      await post(
        ctx.db,
        [
          {
            projectId,
            applicationId: wellId(well.n),
            bucket: 'voucher_submitted',
            amount,
            referenceType: 'voucher',
            referenceId: voucherId,
          },
        ],
        holder,
      );
    }
  }

  await ctx.upsert(
    'fund_sources',
    { id: row('fund-source', 'main'), project_id: projectId, ...demo.fund, ...ctx.audit() },
    { insertOnly: ['source', 'amount'] },
  );
  await syncBudget(ctx.db, projectId, actor);
}
