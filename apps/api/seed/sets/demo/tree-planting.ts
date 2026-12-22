import { componentSettingsSchema, demoName, fakeMobile, fakeNid } from '@css/shared';
import { PACKAGE_ITEM } from '@css/shared/distribution';
import { publishDefinitionSchema } from '@css/shared/forms';
import { startingComponents } from '@css/shared/projects';
import { syncBudget } from '../../../src/services/budget-ledger.js';
import { writeDefinitionRows } from '../../../src/services/forms.js';
import { mergedWorkflowDefinitions } from '../../../src/workflow/templates.js';
import { json, SEED_AT, type SeedContext, seedId } from '../../context.js';
import { SYSTEM_ACTOR_ID } from '../base/index.js';
import { workflowVersionOf } from '../base/workflows.js';
import type { UnionRef } from './index.js';

/**
 * The tree planting of the demo (docs/testing/DEMO_ACCOUNTS.md): one session at work in the Dhaka
 * division whose applications one Dhaka volunteer visits and hands the saplings to, each at a step
 * of its own: two waiting for the visit, one approved and waiting for its saplings, one that got a
 * part of them. The volunteer received a dispatch of saplings. The applications came through the
 * public link, so no volunteer wrote them; the office gave each to the volunteer.
 */
interface DemoPlanting {
  /** The person, number n of `beneficiary:n`, written here with their application alone. */
  n: number;
  name: string;
  father: string;
  kind: 'educational_institution' | 'personal_garden';
  asked: number;
  /** The saplings fixed at the approval; none while the application waits for its visit. */
  approved: number | null;
  /** The saplings given on the day, written as one row. */
  given: number;
}

export const DEMO_PLANTINGS: readonly DemoPlanting[] = [
  // given to the volunteer, waiting for the visit
  {
    n: 65,
    name: 'মো. আজিজুল হক',
    father: 'মৃত আব্দুল মজিদ',
    kind: 'educational_institution',
    asked: 40,
    approved: null,
    given: 0,
  },
  {
    n: 66,
    name: 'রাশেদা বেগম',
    father: 'মো. নুরুল আমিন',
    kind: 'personal_garden',
    asked: 20,
    approved: null,
    given: 0,
  },
  // visited and approved, waiting for its saplings
  {
    n: 67,
    name: 'মো. সাইফুল ইসলাম',
    father: 'মো. আব্দুল কাদের',
    kind: 'personal_garden',
    asked: 30,
    approved: 30,
    given: 0,
  },
  // a part given, the rest still to come
  {
    n: 68,
    name: 'আব্দুর রহমান',
    father: 'মৃত সিরাজুল ইসলাম',
    kind: 'educational_institution',
    asked: 60,
    approved: 50,
    given: 20,
  },
];

export const DEMO_TREE_PLANTING = {
  code: 'TRP',
  /** The Dhaka volunteer (number n of `volunteer:n`) who visits and gives the saplings. */
  volunteer: 13,
  fund: { source: 'sadaqah', amount: '50000.00' },
  costPerSapling: '50.00',
  target: 1000,
  /** The saplings sent to the volunteer and received in full. */
  sent: 100,
} as const;

const VILLAGE = 'নমুনা গ্রাম 11';
const KINDS = [
  {
    code: 'educational_institution',
    label: { bn: 'শিক্ষাপ্রতিষ্ঠান', en: 'Educational institution' },
  },
  { code: 'personal_garden', label: { bn: 'ব্যক্তিগত বাগান', en: 'Personal garden' } },
];
type NameKeys = (name: string, father: string, village: string) => Record<string, unknown>;

/**
 * Writes the session. A dev database keeps what was done with it since: the states, the visits,
 * the dispatch and the rows are written once.
 */
export async function seedTreePlanting(
  ctx: SeedContext,
  at: { place: UnionRef; nameKeys: NameKeys },
): Promise<void> {
  const demo = DEMO_TREE_PLANTING;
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
    name_bn: 'বৃক্ষরোপণ',
    name_en: 'Tree Planting',
    ...ctx.audit(),
  });
  const projectId = seedId(`project:${demo.code}:2026`);
  const version = workflowVersionOf('open_application_visit');
  const definition = mergedWorkflowDefinitions().find(
    (t) => t.template === 'open_application_visit',
  )!;
  const rules = {
    volunteer_duties: {
      bn: 'আপনাকে দেওয়া প্রতিটি আবেদনের জায়গায় গিয়ে ছবিসহ যাচাই করবেন, তারপর অনুমোদিত চারা পৌঁছে দেবেন।',
      en: 'Visit the place of every application given to you with photos, then hand over the approved saplings.',
    },
    implementation_process: {
      bn: 'চারা দেওয়ার দিন প্রতিষ্ঠানে দলের ছবি, ব্যক্তিগত বাগানে প্ল্যাকার্ডসহ বাগানের ছবি তুলবেন।',
      en: "On the day, take the group photo at an institution and the garden's photo with the placard at a private garden.",
    },
    misconduct: {
      bn: 'অনুমোদনের বেশি চারা কাউকে দেওয়া যাবে না; নষ্ট চারার ছবি ও কারণ লিখবেন।',
      en: 'Never give more than approved; write the reason of saplings lost, with a photo.',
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
      name_bn: 'বৃক্ষরোপণ 2026',
      name_en: 'Tree Planting 2026',
      description: demoName('চালু প্রকল্প, ডেমো ডেটা'),
      status: 'active',
      activated_at: SEED_AT,
      workflow_definition_id: seedId(`workflow:open_application_visit:${version}`),
      workflow_version: version,
      workflow_snapshot: json(definition),
      per_volunteer_limit: 50,
      cost_per_beneficiary: demo.costPerSapling,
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
    { scope_key: `app:${projectId}`, last_value: DEMO_PLANTINGS.length },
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
  const components = startingComponents('open_application_visit', definition, {
    beneficiaryClasses: [],
    applicationKinds: KINDS,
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
      applications_counted: 0,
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

  const formVersionId = await seedForm(ctx, projectId, row, actor);

  const plantingId = (n: number) => row('application', String(n));
  for (const [i, p] of DEMO_PLANTINGS.entries()) {
    const name = demoName(p.name);
    const father = demoName(p.father);
    await ctx.upsert('beneficiaries', {
      id: seedId(`beneficiary:${p.n}`),
      nid: fakeNid(999 + p.n),
      birth_reg: null,
      name,
      father_or_husband_name: father,
      ...at.nameKeys(name, father, VILLAGE),
      mobile: fakeMobile(999 + p.n),
      gender_code: 'male',
      age_years: 35 + (p.n % 20),
      marital_status_code: 'married',
      education_code: 'secondary',
      division_id: place.division,
      district_id: place.district,
      upazila_id: place.upazila,
      union_id: place.union,
      village: VILLAGE,
      members_14_plus: 2,
      children_under_14: p.n % 3,
      daily_income: '400',
      ...ctx.audit(),
    });
    const approved = p.approved !== null;
    const written = await ctx.upsert(
      'applications',
      {
        id: plantingId(p.n),
        app_no: `${demo.code}-2026-${String(i + 1).padStart(5, '0')}`,
        project_id: projectId,
        form_version_id: formVersionId,
        beneficiary_id: seedId(`beneficiary:${p.n}`),
        owner_volunteer_id: volunteerId,
        // the person sent it through the public link; nobody signed in wrote it
        created_by_user_id: null,
        // an approved application waits for its saplings at work; a part given stands at
        // "distributed" with the rest still to come
        status: approved ? 'implementation' : 'submitted',
        stage: p.given > 0 ? 'distributed' : null,
        outcome: p.given > 0 ? 'partial' : null,
        kind_code: p.kind,
        requested_units: p.asked,
        approved_units: p.approved,
        region_location_id: place.division,
        district_id: place.district,
        union_id: place.union,
        submitted_at: SEED_AT,
        reviewed_at: approved ? SEED_AT : null,
        reviewed_by: approved ? userId('executive') : null,
        approved_at: approved ? SEED_AT : null,
        approved_by: approved ? rpm : null,
        ...ctx.audit(),
      },
      {
        insertOnly: [
          'beneficiary_id',
          'owner_volunteer_id',
          'status',
          'stage',
          'outcome',
          'approved_units',
          'reviewed_at',
          'reviewed_by',
          'approved_at',
          'approved_by',
          'updated_by',
        ],
      },
    );
    // the application is its volunteer's and the office's to go on with once it is there
    if (written !== 'inserted' || !approved) continue;
    // the volunteer's visit that recommended the number the approval fixed
    const visitActivity = row('activity', `visit:${p.n}`);
    await ctx.upsert('activities', {
      id: visitActivity,
      project_id: projectId,
      application_id: plantingId(p.n),
      type: 'visit',
      done_by: holder,
      done_at: SEED_AT,
      created_at: SEED_AT,
      created_by: holder,
      updated_by: holder,
    });
    await ctx.upsert('site_verifications', {
      id: row('site-verification', String(p.n)),
      application_id: plantingId(p.n),
      verified_by: holder,
      verified_on: SEED_AT.slice(0, 10),
      comment: demoName('জায়গা দেখা হয়েছে, চারা লাগানোর জায়গা আছে'),
      recommendation: 'approve',
      recommended_units: p.approved,
      activity_id: visitActivity,
      created_at: SEED_AT,
      created_by: holder,
      updated_by: holder,
    });
    if (p.given === 0) continue;
    // the saplings given on the seed's day, a part of the approved number; the photo the phone
    // announced never arrived, since a seed stores no files
    const given = row('activity', `distribution:${p.n}`);
    await ctx.upsert('activities', {
      id: given,
      project_id: projectId,
      application_id: plantingId(p.n),
      type: 'distribution',
      outcome: 'partial',
      done_by: holder,
      done_at: SEED_AT,
      created_at: SEED_AT,
      created_by: holder,
      updated_by: holder,
    });
    await ctx.upsert(
      'distributions',
      {
        activity_id: given,
        photo_count: 1,
        units: p.given,
        created_by: holder,
        updated_by: holder,
      },
      { key: ['activity_id'] },
    );
    await ctx.upsert('stock_movements', {
      id: row('stock-movement', `distributed:${p.n}`),
      project_id: projectId,
      volunteer_id: volunteerId,
      item: PACKAGE_ITEM,
      kind: 'distributed',
      quantity: p.given,
      activity_id: given,
      created_at: SEED_AT,
      created_by: holder,
    });
  }

  // the saplings sent to the volunteer, received in full on the seed's day
  const day = SEED_AT.slice(0, 10);
  const dispatch = await ctx.upsert(
    'stock_dispatches',
    {
      id: row('stock-dispatch', `${demo.volunteer}:1`),
      project_id: projectId,
      volunteer_id: volunteerId,
      quantity: demo.sent,
      dispatched_on: day,
      courier_address: json({ name: 'সুন্দরবন কুরিয়ার', address: 'সাভার শাখা' }),
      dispatched_by: rpm,
      received_quantity: demo.sent,
      received_on: day,
      planned_on: day,
      received_by: holder,
      received_at: SEED_AT,
      ...ctx.audit(),
    },
    {
      insertOnly: ['received_quantity', 'received_on', 'planned_on', 'received_by', 'received_at'],
    },
  );
  if (dispatch === 'inserted')
    for (const kind of ['sent', 'received'] as const)
      await ctx.upsert('stock_movements', {
        id: row('stock-movement', `${kind}:1`),
        project_id: projectId,
        volunteer_id: volunteerId,
        item: PACKAGE_ITEM,
        kind,
        quantity: demo.sent,
        created_at: SEED_AT,
        created_by: kind === 'sent' ? rpm : holder,
      });

  await ctx.upsert(
    'fund_sources',
    { id: row('fund-source', 'main'), project_id: projectId, ...demo.fund, ...ctx.audit() },
    { insertOnly: ['source', 'amount'] },
  );
  await syncBudget(ctx.db, projectId, actor);
}

/**
 * The session's application form, published once: the identity questions, the kind of the place,
 * the institution's name and the saplings asked, as the public link shows them.
 */
async function seedForm(
  ctx: SeedContext,
  projectId: string,
  row: (kind: string, key: string) => string,
  actor: string,
): Promise<string> {
  const formId = row('form', 'default');
  await ctx.upsert('forms', {
    id: formId,
    project_id: projectId,
    key: 'default',
    title_bn: 'বৃক্ষরোপণের আবেদন',
    title_en: 'Tree planting application',
    ...ctx.audit(),
  });
  const versionId = row('form-version', 'default:1');
  await ctx.upsert('form_versions', {
    id: versionId,
    form_id: formId,
    version_no: 1,
    ...ctx.audit(),
  });
  const written = await ctx.db.formSection.count({ where: { formVersionId: versionId } });
  if (written > 0) return versionId;
  const question = (
    fieldKey: string,
    type: string,
    label: { bn: string; en: string },
    extra: Record<string, unknown> = {},
  ) => ({
    fieldKey,
    libraryFieldKey: null,
    type,
    label,
    required: true,
    standardColumn: null,
    settings: {},
    options: [],
    ...extra,
  });
  const choice = (code: string, label: { bn: string; en: string }) => ({
    code,
    label,
    dependsOnOptionCode: null,
    allowsOtherText: false,
  });
  const definition = publishDefinitionSchema('beneficiary_application').parse({
    sections: [
      {
        key: 'identity',
        librarySectionKey: null,
        title: { bn: 'পরিচয়', en: 'Identity' },
        visibility: 'volunteer',
        condition: null,
        fields: [
          question(
            'nid_or_birth_reg',
            'short_text',
            {
              bn: 'জাতীয় পরিচয়পত্র বা জন্মনিবন্ধন নম্বর',
              en: 'NID or birth registration number',
            },
            { standardColumn: 'nid_or_birth_reg' },
          ),
          question(
            'name',
            'short_text',
            { bn: 'আবেদনকারীর নাম', en: "Applicant's name" },
            { standardColumn: 'name' },
          ),
          question(
            'father_or_husband_name',
            'short_text',
            { bn: 'পিতা বা স্বামীর নাম', en: "Father's or husband's name" },
            { standardColumn: 'father_or_husband_name' },
          ),
          question(
            'mobile',
            'phone',
            { bn: 'মোবাইল নম্বর', en: 'Mobile number' },
            { standardColumn: 'mobile' },
          ),
          question(
            'gender',
            'single_select',
            { bn: 'লিঙ্গ', en: 'Gender' },
            {
              standardColumn: 'gender_code',
              options: [
                choice('male', { bn: 'পুরুষ', en: 'Male' }),
                choice('female', { bn: 'নারী', en: 'Female' }),
              ],
            },
          ),
          question(
            'address',
            'bd_address',
            { bn: 'ঠিকানা', en: 'Address' },
            { standardColumn: 'division_id,district_id,upazila_id,union_id' },
          ),
          question(
            'village',
            'short_text',
            { bn: 'গ্রাম', en: 'Village' },
            { standardColumn: 'village' },
          ),
        ],
      },
      {
        key: 'planting',
        librarySectionKey: null,
        title: { bn: 'চারা', en: 'Saplings' },
        visibility: 'volunteer',
        condition: null,
        fields: [
          question(
            'application_kind',
            'radio',
            { bn: 'আবেদনের ধরন', en: 'Kind of application' },
            { options: KINDS.map((k) => choice(k.code, k.label)) },
          ),
          question(
            'institution_name',
            'short_text',
            { bn: 'প্রতিষ্ঠানের নাম', en: 'Name of the institution' },
            {
              required: false,
              logic: {
                show_if: { field: 'application_kind', op: 'eq', value: 'educational_institution' },
              },
            },
          ),
          question(
            'saplings_requested',
            'number',
            { bn: 'কয়টি চারা চান?', en: 'How many saplings are wanted?' },
            { settings: { validation: { min: 1, max: 100000 } } },
          ),
        ],
      },
    ],
  });
  await writeDefinitionRows(ctx.db, versionId, definition, actor);
  await ctx.db.formVersion.update({
    where: { id: versionId },
    data: { status: 'published', publishedAt: SEED_AT, publishedBy: actor },
  });
  return versionId;
}
