import { componentSettingsSchema, demoName } from '@css/shared';
import { houseProgress, type ProgressOutcome } from '@css/shared/construction';
import {
  projectStages,
  startingComponents,
  STAGES_COMPONENT,
  WORKERS_ASSIGNED_STAGE,
} from '@css/shared/projects';
import { standsAt } from '../../../src/applications/construction-state.js';
import { STABLE_ID_TIME } from '../../../src/core/stable-id.js';
import { syncBudget } from '../../../src/services/budget-ledger.js';
import { mergedWorkflowDefinitions } from '../../../src/workflow/templates.js';
import { json, SEED_AT, type SeedContext, seedId } from '../../context.js';
import { SYSTEM_ACTOR_ID } from '../base/index.js';
import { workflowVersionOf } from '../base/workflows.js';
import type { UnionRef } from './index.js';

/**
 * The house construction of the demo (docs/testing/DEMO_ACCOUNTS.md): one session at work in the
 * Rangpur division with five houses, each at a step of its own, and three issues. The paid
 * volunteer and the Local দায়ী are the demo's own of that division, so their phones hold the
 * houses; the Procurement Team member works on the session and has one issue to solve.
 */
interface DemoUpdate {
  stage: string;
  outcome: ProgressOutcome;
  /** Days after the seed's date. */
  day: number;
  comment?: string;
}
interface DemoHouse {
  /** The person, number n of `beneficiary:n`, who has no other application. */
  n: number;
  status: 'reviewed' | 'approved' | 'implementation';
  updates: readonly DemoUpdate[];
}

const DONE = 'stage_done';

export const DEMO_HOUSES: readonly DemoHouse[] = [
  // the work goes on at the wall, three stages done
  {
    n: 46,
    status: 'implementation',
    updates: [
      { stage: 'materials_arrived', outcome: DONE, day: 2 },
      { stage: 'earth_filling', outcome: DONE, day: 5 },
      { stage: 'foundation', outcome: DONE, day: 11 },
      { stage: 'wall', outcome: 'in_progress', day: 13, comment: 'দুই পাশের দেয়াল উঠেছে' },
    ],
  },
  // stuck at the foundation, with its issue
  {
    n: 47,
    status: 'implementation',
    updates: [
      { stage: 'materials_arrived', outcome: DONE, day: 3 },
      { stage: 'earth_filling', outcome: DONE, day: 7 },
      { stage: 'foundation', outcome: 'blocked', day: 12 },
    ],
  },
  // both people given, nothing written yet: the house to walk from its first stage to the end
  { n: 48, status: 'implementation', updates: [] },
  // approved, and nobody given yet
  { n: 49, status: 'approved', updates: [] },
  // reviewed, and waiting for the Program Manager's approval
  { n: 50, status: 'reviewed', updates: [] },
];

export const DEMO_CONSTRUCTION = {
  code: 'GHR',
  /** The volunteer (number n of `volunteer:n`) who brought the applications. */
  bringer: 12,
  paid: 20,
  daee: 18,
  fund: { source: 'sadaqah', amount: '1500000.00' },
  costPerHouse: '150000.00',
  target: 10,
} as const;

interface DemoIssue {
  key: string;
  /** The house (number n of its person), or none for the whole session. */
  house?: number;
  type: string;
  description: string;
  day: number;
  raisedBy: string;
  assignedTo?: string;
  resolved?: { by: string; day: number; text: string };
}

export const DEMO_ISSUES: readonly DemoIssue[] = [
  // told with the stuck update of the second house, and given to the Procurement Team
  {
    key: 'bricks',
    house: 47,
    type: 'material_shortage',
    description: 'ভিত্তির ইট অর্ধেক এসেছে, বাকি ইট না আসায় কাজ বন্ধ',
    day: 12,
    raisedBy: `volunteer_${DEMO_CONSTRUCTION.paid}`,
    assignedTo: 'procurement',
  },
  {
    key: 'wall',
    house: 46,
    type: 'poor_workmanship',
    description: 'উত্তর পাশের দেয়াল একটু বাঁকা হয়েছে',
    day: 14,
    raisedBy: `volunteer_${DEMO_CONSTRUCTION.daee}`,
  },
  {
    key: 'rain',
    type: 'weather',
    description: 'টানা বৃষ্টিতে রাস্তায় পানি, ট্রাক ঢুকতে পারছে না',
    day: 4,
    raisedBy: `volunteer_${DEMO_CONSTRUCTION.paid}`,
    resolved: { by: 'rpm_rangpur', day: 6, text: 'পানি নেমেছে, ট্রাক যাচ্ছে' },
  },
];

const DAY = 24 * 60 * 60 * 1000;
/** Noon in Dhaka on a day after the seed's date. */
const noon = (day: number) => new Date(STABLE_ID_TIME + day * DAY + DAY / 4).toISOString();

/**
 * A stable id whose time part is the update's own: where a house stands is read from its updates
 * in the order of their ids, as the API writes them.
 */
function timedId(key: string, at: string): string {
  const time = new Date(at).getTime().toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}${seedId(key).slice(13)}`;
}

/**
 * Writes the session. A dev database keeps what was done with it since: the states, the people of
 * the houses and the issues are written once.
 */
export async function seedConstruction(
  ctx: SeedContext,
  homeOf: (n: number) => UnionRef,
): Promise<void> {
  const demo = DEMO_CONSTRUCTION;
  const userId = (key: string) => seedId(`user:${key}`);
  const row = (kind: string, key: string) => seedId(`${kind}:${demo.code}:${key}`);
  const place = homeOf(DEMO_HOUSES[0]!.n);
  const pm = userId('pm_err');
  const rpm = userId('rpm_rangpur');

  const seriesId = seedId(`project-series:${demo.code}`);
  await ctx.upsert('project_series', {
    id: seriesId,
    program_id: seedId('program:ERR'),
    code: demo.code,
    name_bn: 'ঘর নির্মাণ',
    name_en: 'House Construction',
    ...ctx.audit(),
  });
  const projectId = seedId(`project:${demo.code}:2026`);
  const version = workflowVersionOf('construction');
  const definition = mergedWorkflowDefinitions().find((t) => t.template === 'construction')!;
  const rules = {
    volunteer_duties: {
      bn: 'প্রতিদিন ঘরের কাজের অগ্রগতি ছবিসহ জানাবেন, সমস্যা হলে সেদিনই লিখবেন।',
      en: 'Report the progress of the house each day with photos, and a problem on the same day.',
    },
    implementation_process: {
      bn: 'একটি ধাপ শেষ হলে ছবি তুলে পরের ধাপে যাবেন।',
      en: 'Take a photo when a stage is done, then go on to the next one.',
    },
    misconduct: {
      bn: 'ঘরের মালামাল অন্য কাজে দেওয়া যাবে না।',
      en: 'The materials of a house go to no other work.',
    },
  };
  await ctx.upsert(
    'projects',
    {
      id: projectId,
      program_id: seedId('program:ERR'),
      series_id: seriesId,
      code: demo.code,
      year: 2026,
      period_from: '2026-01-01',
      period_to: '2026-12-31',
      name_bn: 'ঘর নির্মাণ 2026',
      name_en: 'House Construction 2026',
      description: demoName('চালু প্রকল্প, ডেমো ডেটা'),
      status: 'active',
      activated_at: SEED_AT,
      workflow_definition_id: seedId(`workflow:construction:${version}`),
      workflow_version: version,
      workflow_snapshot: json(definition),
      per_volunteer_limit: 50,
      cost_per_beneficiary: demo.costPerHouse,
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
    { scope_key: `app:${projectId}`, last_value: DEMO_HOUSES.length },
    { key: ['scope_key'], insertOnly: ['last_value'] },
  );
  await ctx.upsert(
    'project_areas',
    {
      id: row('project-area', 'rpm_rangpur'),
      project_id: projectId,
      location_id: place.division,
      rpm_user_id: rpm,
      ...ctx.audit(),
    },
    { insertOnly: ['rpm_user_id'] },
  );
  // the Procurement Team member reads the whole session
  await ctx.upsert(
    'project_staff',
    {
      id: row('project-staff', 'procurement'),
      project_id: projectId,
      user_id: userId('procurement'),
      role_key: 'procurement_team',
      area_location_id: null,
      can_view: true,
      can_edit: false,
      can_delete: false,
      granted_by: pm,
      ...ctx.audit(),
    },
    { insertOnly: ['user_id', 'can_view', 'can_edit', 'can_delete'] },
  );
  const components = startingComponents('construction', definition, {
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

  for (const [n, permissionSet] of [
    [demo.bringer, 'application_distribution'],
    [demo.paid, 'work_progress'],
    [demo.daee, 'application_distribution_dawah'],
  ] as const) {
    const assignmentId = row('project-volunteer', String(n));
    await ctx.upsert(
      'project_volunteers',
      {
        id: assignmentId,
        project_id: projectId,
        volunteer_id: seedId(`volunteer:${n}`),
        region_location_id: place.division,
        permission_set: permissionSet,
        is_paid: n === demo.paid,
        consent_status: 'accepted',
        consent_at: SEED_AT,
        assigned_by: rpm,
        applications_counted: n === demo.bringer ? DEMO_HOUSES.length : 0,
        ...ctx.audit(),
      },
      { insertOnly: ['is_paid', 'consent_status', 'consent_at', 'applications_counted'] },
    );
    await ctx.upsert('project_consents', {
      id: row('project-consent', String(n)),
      project_id: projectId,
      volunteer_id: seedId(`volunteer:${n}`),
      project_volunteer_id: assignmentId,
      rules_version: 1,
      decision: 'accepted',
      parts: ['volunteer_duties', 'implementation_process', 'misconduct'],
      created_by: userId(`volunteer_${n}`),
    });
  }

  const formId = row('form', 'demo');
  await ctx.upsert('forms', {
    id: formId,
    project_id: projectId,
    key: 'demo_houses',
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

  const paidUser = userId(`volunteer_${demo.paid}`);
  const houseId = (n: number) => row('application', String(n));
  const updateId = (n: number, u: DemoUpdate) =>
    timedId(`activity:${demo.code}:${n}:${u.stage}:${u.outcome}`, noon(u.day));
  for (const [i, house] of DEMO_HOUSES.entries()) {
    const home = homeOf(house.n);
    const approved = house.status !== 'reviewed';
    const working = house.status === 'implementation';
    const progress = houseProgress(
      stageKeys,
      house.updates.map((u) => ({ ...u, id: updateId(house.n, u), at: new Date(noon(u.day)) })),
    );
    const written = await ctx.upsert(
      'applications',
      {
        id: houseId(house.n),
        app_no: `${demo.code}-2026-${String(i + 1).padStart(5, '0')}`,
        project_id: projectId,
        form_version_id: formVersionId,
        beneficiary_id: seedId(`beneficiary:${house.n}`),
        owner_volunteer_id: seedId(`volunteer:${demo.bringer}`),
        created_by_user_id: userId(`volunteer_${demo.bringer}`),
        status: house.status,
        stage: working ? standsAt(progress, WORKERS_ASSIGNED_STAGE) : null,
        region_location_id: home.division,
        district_id: home.district,
        union_id: home.union,
        submitted_at: SEED_AT,
        reviewed_at: SEED_AT,
        reviewed_by: rpm,
        approved_at: approved ? SEED_AT : null,
        approved_by: approved ? pm : null,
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
    // the house is the owner's to go on with once it is there
    if (written !== 'inserted' || !working) continue;
    for (const [kind, n] of [
      ['paid_volunteer', demo.paid],
      ['local_daee', demo.daee],
    ] as const)
      await ctx.upsert('work_assignments', {
        id: row('work-assignment', `${house.n}:${kind}`),
        project_id: projectId,
        assignee_user_id: userId(`volunteer_${n}`),
        kind,
        target_type: 'application',
        target_id: houseId(house.n),
        active_from: SEED_AT.slice(0, 10),
        ...ctx.audit(),
      });
    for (const u of house.updates) {
      const id = updateId(house.n, u);
      await ctx.upsert('activities', {
        id,
        project_id: projectId,
        application_id: houseId(house.n),
        type: 'construction',
        stage: u.stage,
        outcome: u.outcome,
        done_by: paidUser,
        done_at: noon(u.day),
        comment: u.comment ?? null,
        // a finished stage announced its photo, which the demo's phone never sent
        photos_expected: u.outcome === DONE ? 1 : 0,
        client_uuid: id,
        created_at: noon(u.day),
        created_by: paidUser,
        updated_by: paidUser,
      });
    }
    for (const s of progress.stages.filter((x) => progress.started && x.status !== 'pending'))
      await ctx.upsert('construction_stages', {
        id: row('construction-stage', `${house.n}:${s.key}`),
        application_id: houseId(house.n),
        stage_key: s.key,
        status: s.status,
        started_at: s.startedAt?.toISOString() ?? null,
        completed_at: s.completedAt?.toISOString() ?? null,
        last_activity_id: s.lastUpdateId,
        created_by: paidUser,
        updated_by: paidUser,
      });
  }

  for (const issue of DEMO_ISSUES) {
    const stuck = DEMO_HOUSES.find((h) => h.n === issue.house)?.updates.find(
      (u) => u.outcome === 'blocked' && u.day === issue.day,
    );
    await ctx.upsert(
      'issues',
      {
        id: timedId(`issue:${demo.code}:${issue.key}`, noon(issue.day)),
        project_id: projectId,
        application_id: issue.house ? houseId(issue.house) : null,
        type_code: issue.type,
        description: issue.description,
        status: issue.resolved ? 'resolved' : issue.assignedTo ? 'in_progress' : 'new',
        raised_by: userId(issue.raisedBy),
        assigned_to: issue.assignedTo ? userId(issue.assignedTo) : null,
        resolution: issue.resolved?.text ?? null,
        resolved_by: issue.resolved ? userId(issue.resolved.by) : null,
        resolved_at: issue.resolved ? noon(issue.resolved.day) : null,
        // the problem of a stuck update carries the update's own id
        client_uuid: stuck ? updateId(issue.house!, stuck) : null,
        created_at: noon(issue.day),
        created_by: userId(issue.raisedBy),
        updated_by: userId(issue.raisedBy),
      },
      {
        insertOnly: [
          'status',
          'assigned_to',
          'resolution',
          'resolved_by',
          'resolved_at',
          'updated_by',
        ],
      },
    );
  }

  await ctx.upsert(
    'fund_sources',
    { id: row('fund-source', 'main'), project_id: projectId, ...demo.fund, ...ctx.audit() },
    { insertOnly: ['source', 'amount'] },
  );
  await syncBudget(ctx.db, projectId, ctx.actorId ?? SYSTEM_ACTOR_ID);
}
