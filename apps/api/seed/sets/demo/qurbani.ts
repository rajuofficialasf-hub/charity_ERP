import { componentSettingsSchema, demoName, fakeEmail, fakeMobile } from '@css/shared';
import { startingComponents } from '@css/shared/projects';
import { COW_SHARES } from '@css/shared/qurbani';
import { mergedWorkflowDefinitions } from '../../../src/workflow/templates.js';
import { json, SEED_AT, type SeedContext, seedId } from '../../context.js';
import { workflowVersionOf } from '../base/workflows.js';
import type { UnionRef } from './index.js';

/**
 * The Qurbani of the demo (docs/testing/DEMO_ACCOUNTS.md): one session at work in the Dhaka
 * division with donors from the website's sheet, the cash form and the office's hand, and their
 * animals each at a step of its own: a cow placed and not given yet, a cow given to the Dhaka
 * volunteer, a goat whose donor was told, and a donor still waiting for the placement. The photo
 * steps need photos, and a seed stores no files, so no animal stands past the advance notice.
 * Every donor is made up, with an example.org address.
 */
interface DemoDonor {
  key: string;
  source: 'ssl_sheet' | 'cash_form' | 'manual';
  name: string;
  amount: string;
  purpose: 'cow_share' | 'goat';
  cowShares: number;
  goats: number;
  approval: 'approved' | 'pending';
  /** The animal holding the donor's shares, by its key in DEMO_ANIMALS; null before placement. */
  animal: string | null;
}

interface DemoAnimal {
  key: string;
  type: 'cow' | 'goat';
  number: number;
  step: 'imported' | 'animal_allocated' | 'notified';
}

export const DEMO_QURBANI = {
  code: 'QRB',
  /** The Dhaka volunteer (number n of `volunteer:n`) who holds the given animals. */
  volunteer: 13,
  cowSharePrice: '14000',
  goatPrice: '16000',
} as const;

export const DEMO_ANIMALS: readonly DemoAnimal[] = [
  // placed, its shares not all taken, not given to anyone yet
  { key: 'cow-1', type: 'cow', number: 1, step: 'imported' },
  // full and given to the volunteer, its donors not told yet
  { key: 'cow-2', type: 'cow', number: 2, step: 'animal_allocated' },
  // given to the volunteer and its donor told by email and SMS
  { key: 'goat-1', type: 'goat', number: 1, step: 'notified' },
];

export const DEMO_DONORS: readonly DemoDonor[] = [
  {
    key: 'ssl-1',
    source: 'ssl_sheet',
    name: 'মো. রফিকুল ইসলাম',
    amount: '42000',
    purpose: 'cow_share',
    cowShares: 3,
    goats: 0,
    approval: 'approved',
    animal: 'cow-1',
  },
  {
    key: 'ssl-2',
    source: 'ssl_sheet',
    name: 'নাসরিন আক্তার',
    amount: '70000',
    purpose: 'cow_share',
    cowShares: 5,
    goats: 0,
    approval: 'approved',
    animal: 'cow-2',
  },
  {
    key: 'manual-1',
    source: 'manual',
    name: 'আব্দুল হালিম',
    amount: '28000',
    purpose: 'cow_share',
    cowShares: 2,
    goats: 0,
    approval: 'approved',
    animal: 'cow-2',
  },
  {
    key: 'cash-1',
    source: 'cash_form',
    name: 'মো. জাহাঙ্গীর আলম',
    amount: '16000',
    purpose: 'goat',
    cowShares: 0,
    goats: 1,
    approval: 'approved',
    animal: 'goat-1',
  },
  // approved after the last placement, so the next press places it
  {
    key: 'ssl-3',
    source: 'ssl_sheet',
    name: 'ফারহানা ইয়াসমিন',
    amount: '14000',
    purpose: 'cow_share',
    cowShares: 1,
    goats: 0,
    approval: 'approved',
    animal: null,
  },
  // a cash donor the office approved, waiting for the next placement with the one above
  {
    key: 'cash-2',
    source: 'cash_form',
    name: 'মো. কামরুল হাসান',
    amount: '14000',
    purpose: 'cow_share',
    cowShares: 1,
    goats: 0,
    approval: 'approved',
    animal: null,
  },
];

/**
 * Writes the session. A dev database keeps what was done with it since: the donors' approval and
 * placement, the animals' volunteer and step and the messages are written once.
 */
export async function seedQurbani(ctx: SeedContext, at: { place: UnionRef }): Promise<void> {
  const demo = DEMO_QURBANI;
  const { place } = at;
  const userId = (key: string) => seedId(`user:${key}`);
  const row = (kind: string, key: string) => seedId(`${kind}:${demo.code}:${key}`);
  const pm = userId('pm_hum');
  const rpm = userId('rpm_dhaka');
  const holder = userId(`volunteer_${demo.volunteer}`);

  const seriesId = seedId(`project-series:${demo.code}`);
  await ctx.upsert('project_series', {
    id: seriesId,
    program_id: seedId('program:HUM'),
    code: demo.code,
    name_bn: 'কুরবানি',
    name_en: 'Qurbani',
    ...ctx.audit(),
  });
  const projectId = seedId(`project:${demo.code}:2026`);
  const version = workflowVersionOf('qurbani');
  const definition = mergedWorkflowDefinitions().find((t) => t.template === 'qurbani')!;
  const rules = {
    volunteer_duties: {
      bn: 'আপনাকে দেওয়া প্রতিটি পশুর কুরবানির দিন পশুর, মাংসের ও প্যাকেটের ছবি অ্যাপ থেকে তুলবেন।',
      en: 'On the day, take the photos of each animal given to you, its meat and its packet, in the app.',
    },
    implementation_process: {
      bn: 'মাংস অনুমোদিত পরিবারগুলোর কাছে পৌঁছে দেবেন এবং আজকের বিতরণে লিখবেন।',
      en: "Hand the meat to the approved families and record it in today's distribution.",
    },
    misconduct: {
      bn: 'কোনো ডোনারের সঙ্গে নিজে যোগাযোগ করবেন না; ডোনারকে অফিস জানায়।',
      en: 'Never contact a donor yourself; the office tells the donors.',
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
      name_bn: 'কুরবানি 2026',
      name_en: 'Qurbani 2026',
      description: demoName('চালু প্রকল্প, ডেমো ডেটা'),
      status: 'active',
      activated_at: SEED_AT,
      workflow_definition_id: seedId(`workflow:qurbani:${version}`),
      workflow_version: version,
      workflow_snapshot: json(definition),
      per_volunteer_limit: 50,
      cost_per_beneficiary: '500.00',
      target_beneficiaries: 200,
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
  const components = startingComponents('qurbani', definition, {
    beneficiaryClasses: [],
    applicationKinds: [],
  });
  for (const c of components) {
    // an empty list of beneficiary types would hide the question, so the default stays
    const { beneficiary_class_options: _, ...base } = c.settings;
    // the PM's choices of the setup: the prices of a share and a goat, and a photo per family,
    // as the meat goes from door to door
    const settings =
      c.componentKey === 'donors_animals'
        ? { ...base, cow_share_price: demo.cowSharePrice, goat_price: demo.goatPrice }
        : c.componentKey === 'distribution'
          ? { ...base, rule: 'individual' }
          : base;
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

  for (const [i, d] of DEMO_DONORS.entries()) {
    const fromSheet = d.source === 'ssl_sheet';
    await ctx.upsert(
      'donors',
      {
        id: row('donor', d.key),
        project_id: projectId,
        source: d.source,
        transaction_id: fromSheet ? `QRBDEMO26${String(i + 1).padStart(3, '0')}` : null,
        name: demoName(d.name),
        mobile: fakeMobile(3000 + i),
        email: fakeEmail(`qurbani.donor${i + 1}`),
        amount: d.amount,
        purpose: d.purpose,
        cow_shares: d.cowShares,
        goat_count: d.goats,
        approval_status: d.approval,
        // a donor the office writes by hand is approved by the one who wrote it
        approved_by: d.approval === 'approved' && d.source !== 'ssl_sheet' ? rpm : null,
        placed_at: d.animal ? SEED_AT : null,
        ...ctx.audit(),
      },
      { insertOnly: ['approval_status', 'approved_by', 'placed_at', 'cow_shares', 'goat_count'] },
    );
  }

  for (const a of DEMO_ANIMALS) {
    const taken = DEMO_DONORS.filter((d) => d.animal === a.key).reduce(
      (sum, d) => sum + (a.type === 'cow' ? d.cowShares : d.goats),
      0,
    );
    const total = a.type === 'cow' ? COW_SHARES : 1;
    const given = a.step !== 'imported';
    const animalId = row('animal', a.key);
    const written = await ctx.upsert(
      'animals',
      {
        id: animalId,
        project_id: projectId,
        type: a.type,
        number: a.number,
        total_shares: total,
        status: given ? 'allocated' : taken === total ? 'full' : 'empty',
        flow_state: a.step,
        assigned_volunteer_id: given ? volunteerId : null,
        allocated_at: given ? SEED_AT : null,
        allocated_by: given ? rpm : null,
        spot_district_id: given ? place.district : null,
        spot_upazila_id: given ? place.upazila : null,
        spot_union_id: given ? place.union : null,
        ...ctx.audit(),
      },
      {
        insertOnly: [
          'status',
          'flow_state',
          'assigned_volunteer_id',
          'allocated_at',
          'allocated_by',
          'spot_district_id',
          'spot_upazila_id',
          'spot_union_id',
        ],
      },
    );
    if (written !== 'inserted') continue;
    for (const d of DEMO_DONORS.filter((x) => x.animal === a.key)) {
      await ctx.upsert('animal_shares', {
        id: row('animal-share', `${a.key}:${d.key}`),
        animal_id: animalId,
        donor_id: row('donor', d.key),
        shares: a.type === 'cow' ? d.cowShares : 1,
        ...ctx.audit(),
      });
      if (a.step !== 'notified') continue;
      // the advance notice went out by both channels
      for (const channel of ['email', 'sms'] as const)
        await ctx.upsert('donor_messages', {
          id: row('donor-message', `${a.key}:${d.key}:${channel}`),
          donor_id: row('donor', d.key),
          animal_id: animalId,
          kind: 'pre_notification',
          channel,
          status: 'sent',
          sent_at: SEED_AT,
          ...ctx.audit(),
        });
    }
  }
}
