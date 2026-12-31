import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { COMPONENT_KEYS } from '../src/components.js';
import { componentSettingsSchema } from '../src/jsonb/component-settings.js';
import { type WorkflowDefinition } from '../src/jsonb/workflow-definition.js';
import { mergeWorkflowTemplates } from '../src/workflow/merge.js';
import {
  BUDGET_LIMIT_PAISA,
  componentsCheck,
  editableIn,
  extendDeadlineSchema,
  fromPaisa,
  DEFAULT_IDENTITY_RULES,
  fundSourcesSchema,
  IDENTITY_FIELDS,
  IDENTITY_RULE_SETTINGS,
  identityRules,
  limitRequired,
  plannedBudgetPaisa,
  PROJECT_TRANSITIONS,
  setupCheck,
  type SetupInput,
  startingComponents,
  sumPaisa,
  syllabusSchema,
  toPaisa,
  transitionFor,
  usedBucketOf,
  WORKFLOW_KEYS,
  workflowKeySchema,
} from '../src/projects/index.js';

// The workflow templates as the seed stores them: each yaml merged with its `extends` chain.
const dir = join(__dirname, '../../../docs/architecture/workflow-templates');
const templates = readdirSync(dir)
  .filter((f) => f.endsWith('.yaml'))
  .map(
    (f) =>
      yaml.load(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown> & {
        template: string;
      },
  );
const definition = (key: string): WorkflowDefinition => mergeWorkflowTemplates(key, templates);

const classes = [{ code: 'widow', label: { bn: 'বিধবা', en: 'Widow' } }];
const kinds = [
  {
    code: 'educational_institution',
    label: { bn: 'শিক্ষাপ্রতিষ্ঠান', en: 'Educational institution' },
  },
  { code: 'personal_garden', label: { bn: 'ব্যক্তিগত বাগান', en: 'Personal garden' } },
];
const start = (key: (typeof WORKFLOW_KEYS)[number]) =>
  startingComponents(definition(key), {
    beneficiaryClasses: classes,
    applicationKinds: kinds,
  });
const row = (rows: ReturnType<typeof start>, key: string) =>
  rows.find((r) => r.componentKey === key)!;

describe('the starting components of a workflow', () => {
  it.each(WORKFLOW_KEYS)('%s: one row per component, the template decides which are on', (key) => {
    const rows = start(key);
    expect(rows.map((r) => r.componentKey)).toEqual([...COMPONENT_KEYS]);
    expect(rows.filter((r) => r.enabled).map((r) => r.componentKey)).toEqual(
      COMPONENT_KEYS.filter((k) => definition(key).components?.includes(k)),
    );
  });

  it.each(WORKFLOW_KEYS)('%s: every enabled component with a rule has valid settings', (key) => {
    for (const r of start(key)) {
      const empty = Object.keys(r.settings).length === 0;
      // a photo rule the PM must choose ("per project") starts without its rule on purpose
      if (r.componentKey === 'distribution' && !('rule' in r.settings)) continue;
      if (!empty || r.enabled)
        expect(
          componentSettingsSchema(r.componentKey).safeParse(r.settings).success,
          r.componentKey,
        ).toBe(true);
    }
  });

  it('leaves the photo rule open when the workflow says the PM chooses it, keeping the source', () => {
    for (const key of ['distribution', 'qurbani'] as const)
      expect(row(start(key), 'distribution').settings, key).toEqual({
        source: {
          distribution_proof: 'camera_only',
          construction_proof: 'camera_only',
          evidence: 'camera_only',
          voucher: 'camera_or_gallery',
          payment_copy: 'camera_or_gallery',
        },
      });
  });

  it('copies a fixed photo rule and spreads the single photo source over the proof photos', () => {
    expect(row(start('construction'), 'distribution').settings).toEqual({
      rule: 'individual',
      source: {
        distribution_proof: 'camera_only',
        construction_proof: 'camera_only',
        evidence: 'camera_only',
        voucher: 'camera_or_gallery',
        payment_copy: 'camera_or_gallery',
      },
    });
    expect(row(start('open_application_visit'), 'distribution').settings).toMatchObject({
      rule: 'per_application_type',
    });
  });

  it('starts a distribution and a Qurbani project asking the document and the mobile only where there is one, and only telling of a repeat', () => {
    for (const key of ['distribution', 'qurbani'] as const) {
      const settings = row(start(key), 'application_form').settings;
      expect(settings, key).toMatchObject({
        identity_document: 'optional',
        mobile: 'optional',
        repeat_person: 'tell',
        repeat_family: 'tell',
      });
      expect(identityRules(settings), key).toEqual({
        document: 'optional',
        mobile: 'optional',
        repeatPerson: 'tell',
        repeatFamily: 'tell',
      });
    }
  });

  it('names no identity setting for every other workflow, which then asks both and holds both', () => {
    const others = WORKFLOW_KEYS.filter((key) => key !== 'distribution' && key !== 'qurbani');
    expect(others).toHaveLength(4);
    for (const key of others) {
      const settings = row(start(key), 'application_form').settings;
      for (const name of Object.values(IDENTITY_RULE_SETTINGS))
        expect(settings, `${key} ${name}`).not.toHaveProperty(name);
      expect(identityRules(settings), key).toEqual(DEFAULT_IDENTITY_RULES);
    }
  });

  it('turns the workflow stages into bilingual stage settings', () => {
    const stages = row(start('implementation_evidence'), 'stages').settings as {
      list: { key: string; label: { bn: string; en: string }; photo_required?: boolean }[];
    };
    expect(stages.list[0]).toEqual({
      key: 'training',
      label: { bn: 'দাওয়াহ ক্লাস', en: 'Dawah classes' },
    });
    expect(stages.list.find((s) => s.key === 'purchase')?.photo_required).toBe(true);
    for (const key of WORKFLOW_KEYS) {
      const settings = row(start(key), 'stages').settings;
      if (Object.keys(settings).length)
        expect(componentSettingsSchema('stages').safeParse(settings).success, key).toBe(true);
    }
  });

  it('gives the beneficiary types to every workflow and the application kinds to tree planting', () => {
    expect(row(start('construction'), 'application_form').settings).toEqual({
      beneficiary_class_options: classes,
    });
    expect(row(start('distribution'), 'application_form').settings).toMatchObject({
      beneficiary_class_options: classes,
    });
    expect(row(start('open_application_visit'), 'application_form').settings).toEqual({
      beneficiary_class_options: classes,
      application_kinds: kinds,
    });
  });

  it('switches dawah on where the workflow enables it', () => {
    expect(row(start('implementation_evidence'), 'dawah').enabled).toBe(true);
    expect(row(start('construction'), 'dawah').enabled).toBe(false);
  });
});

describe('the component settings limits', () => {
  it('refuses an unknown key and a list over its maximum', () => {
    expect(
      componentSettingsSchema('rating_criteria').safeParse({ criteria: [], extra: 1 }).success,
    ).toBe(false);
    const stage = (i: number) => ({ key: `s${i}`, label: { bn: 'ধাপ', en: 'Stage' } });
    const list = (n: number) => Array.from({ length: n }, (_, i) => stage(i));
    expect(componentSettingsSchema('stages').safeParse({ list: list(30) }).success).toBe(true);
    expect(componentSettingsSchema('stages').safeParse({ list: list(31) }).success).toBe(false);
    const long = { code: 'x', label: { bn: 'ক'.repeat(201), en: 'x' } };
    expect(componentSettingsSchema('rating_criteria').safeParse({ criteria: [long] }).success).toBe(
      false,
    );
  });
});

describe('the project lifecycle', () => {
  it('allows exactly the five transitions', () => {
    expect(PROJECT_TRANSITIONS).toEqual({
      activate: { from: ['draft'], to: 'active' },
      cancel: { from: ['draft'], to: 'cancelled' },
      start_closing: { from: ['active'], to: 'closing' },
      close: { from: ['closing'], to: 'closed' },
      reopen: { from: ['closing', 'closed'], to: 'active' },
    });
    expect(transitionFor('close', 'active')).toBeNull();
    expect(transitionFor('reopen', 'closed')).toBe('active');
    expect(transitionFor('reopen', 'draft')).toBeNull();
  });

  it('keeps the identity and the end date fixed once active, and everything once closing', () => {
    expect(IDENTITY_FIELDS).toEqual(['period', 'workflowKey']);
    for (const field of [...IDENTITY_FIELDS, 'applyFrom', 'applyTo', 'name'] as const)
      expect(editableIn('draft', field), field).toBe(true);
    for (const field of IDENTITY_FIELDS) expect(editableIn('active', field), field).toBe(false);
    expect(editableIn('active', 'applyTo')).toBe(false);
    expect(editableIn('active', 'applyFrom')).toBe(true);
    expect(editableIn('active', 'name')).toBe(true);
    expect(editableIn('active', 'components')).toBe(true);
    for (const status of ['closing', 'closed', 'cancelled'] as const)
      expect(editableIn(status, 'name'), status).toBe(false);
  });
});

describe('money in paisa', () => {
  it('reads an amount as whole paisa', () => {
    expect(toPaisa('1000.5')).toBe(100050n);
    expect(toPaisa('0.07')).toBe(7n);
    expect(toPaisa('12')).toBe(1200n);
    expect(() => toPaisa('-1')).toThrow(RangeError);
    expect(() => toPaisa('1.005')).toThrow(RangeError);
    expect(() => toPaisa('1,000')).toThrow(RangeError);
  });

  it('adds amounts without floating point error', () => {
    expect(sumPaisa(['1000.10', '499.90'])).toBe(150000n);
    expect(sumPaisa(['0.10', '0.20'])).toBe(30n);
    expect(fromPaisa(150000n)).toBe('1500.00');
    expect(fromPaisa(7n)).toBe('0.07');
  });

  it('plans the budget as cost per beneficiary times the target, exactly at any size', () => {
    expect(plannedBudgetPaisa('1000.50', 100)).toBe(10005000n);
    expect(plannedBudgetPaisa('999999999999.99', 9_000_000)).toBe(899999999999991000000n);
    expect(plannedBudgetPaisa(null, 100)).toBeNull();
    expect(plannedBudgetPaisa('1000', null)).toBeNull();
  });
});

describe('the activation check', () => {
  const complete: SetupInput = {
    name: { bn: 'শীতবস্ত্র', en: 'Winter' },
    year: 2026,
    workflowKey: 'distribution',
    applyFrom: '2026-11-01',
    applyTo: '2026-12-31',
    perVolunteerLimit: 50,
    limitRequired: true,
    costPerBeneficiary: '1000.00',
    targetBeneficiaries: 100,
    fundSources: [{ source: 'zakat', amount: '100000.00' }],
    areaCount: 1,
    components: [
      { componentKey: 'distribution', enabled: true, settings: { rule: 'group' } },
      { componentKey: 'stages', enabled: false, settings: {} },
    ],
    rules: {
      volunteer_duties: { bn: 'দায়িত্ব', en: 'Duties' },
      implementation_process: { bn: 'প্রক্রিয়া', en: 'Process' },
      misconduct: { bn: 'অনিয়ম', en: 'Misconduct' },
    },
    dawahEnabled: false,
    publishedForm: true,
  };

  it('finds nothing missing in a complete setup', () => {
    expect(setupCheck(complete)).toEqual([]);
  });

  it('needs a published form only while the application-form component is on', () => {
    const withForm = {
      ...complete,
      components: [
        ...complete.components,
        { componentKey: 'application_form', enabled: true, settings: {} },
      ],
    };
    expect(setupCheck({ ...withForm, publishedForm: true })).toEqual([]);
    expect(setupCheck({ ...withForm, publishedForm: false })).toEqual(['form']);
    expect(
      setupCheck({
        ...withForm,
        publishedForm: false,
        components: [
          ...complete.components,
          { componentKey: 'application_form', enabled: false, settings: {} },
        ],
      }),
    ).toEqual([]);
  });

  it('checks the components on their own, as an active project keeps them', () => {
    expect(componentsCheck(complete.components)).toEqual([]);
    expect(
      componentsCheck([
        ...complete.components,
        { componentKey: 'public_link', enabled: true, settings: {} },
      ]),
    ).toEqual(['component:public_link']);
  });

  it('lists each missing item', () => {
    expect(
      setupCheck({
        ...complete,
        name: { bn: 'শীতবস্ত্র', en: ' ' },
        year: null,
        workflowKey: null,
        applyFrom: null,
        perVolunteerLimit: null,
        costPerBeneficiary: null,
        targetBeneficiaries: null,
        fundSources: [],
        areaCount: 0,
        components: [
          { componentKey: 'distribution', enabled: true, settings: {} },
          { componentKey: 'rating_criteria', enabled: true, settings: {} },
        ],
        rules: { misconduct: { bn: 'অনিয়ম', en: 'Misconduct' } },
      }),
    ).toEqual([
      'name',
      'year',
      'workflow',
      'window',
      'limit',
      'cost',
      'target',
      'fund_sources',
      'area',
      'photo_rule',
      'component:rating_criteria',
      'rules:volunteer_duties',
      'rules:implementation_process',
    ]);
  });

  it('needs the rules texts, and the Local দায়ী duties only while dawah is on', () => {
    expect(setupCheck({ ...complete, rules: {} })).toEqual([
      'rules:volunteer_duties',
      'rules:implementation_process',
      'rules:misconduct',
    ]);
    expect(setupCheck({ ...complete, dawahEnabled: true })).toEqual(['rules:daee_duties']);
    expect(
      setupCheck({
        ...complete,
        dawahEnabled: true,
        rules: {
          ...(complete.rules as object),
          daee_duties: { bn: 'দায়ীর দায়িত্ব', en: 'Daee duties' },
        },
      }),
    ).toEqual([]);
  });

  it('checks the values, not only their presence', () => {
    expect(setupCheck({ ...complete, applyFrom: '2027-01-01' })).toEqual(['window']);
    expect(setupCheck({ ...complete, perVolunteerLimit: 0 })).toEqual(['limit']);
    expect(setupCheck({ ...complete, perVolunteerLimit: 2.5 })).toEqual(['limit']);
    expect(
      setupCheck({
        ...complete,
        costPerBeneficiary: '0.00',
        fundSources: [{ source: 'zakat', amount: '0.00' }],
      }),
    ).toEqual(['cost']);
    expect(setupCheck({ ...complete, targetBeneficiaries: 0 })).toEqual(['target']);
  });

  it('lists an unreadable amount instead of failing', () => {
    expect(setupCheck({ ...complete, costPerBeneficiary: 'abc' })).toEqual(['cost']);
    expect(
      setupCheck({ ...complete, fundSources: [{ source: 'zakat', amount: '1,00,000' }] }),
    ).toEqual(['fund_sources_total']);
  });

  it('needs a photo rule even where the distribution component is off', () => {
    expect(
      setupCheck({
        ...complete,
        components: [{ componentKey: 'distribution', enabled: false, settings: { source: {} } }],
      }),
    ).toEqual(['photo_rule']);
    expect(
      setupCheck({
        ...complete,
        components: [
          { componentKey: 'distribution', enabled: false, settings: { rule: 'individual' } },
        ],
      }),
    ).toEqual([]);
    expect(setupCheck({ ...complete, components: [] })).toEqual(['photo_rule']);
  });

  it('needs one fund whose amount is the planned budget, to the paisa', () => {
    expect(
      setupCheck({ ...complete, fundSources: [{ source: 'zakat', amount: '99999.99' }] }),
    ).toEqual(['fund_sources_total']);
    // a project has one fund, so two that add up are still refused
    expect(
      setupCheck({
        ...complete,
        fundSources: [
          { source: 'zakat', amount: '60000.10' },
          { source: 'sadaqah', amount: '39999.90' },
        ],
      }),
    ).toEqual(['fund_sources']);
  });

  it('does not ask for a limit where the workflow has none', () => {
    expect(setupCheck({ ...complete, perVolunteerLimit: null, limitRequired: false })).toEqual([]);
  });

  it('ignores the settings of a component that is off', () => {
    expect(
      setupCheck({
        ...complete,
        components: [
          ...complete.components,
          { componentKey: 'rating_criteria', enabled: false, settings: {} },
        ],
      }),
    ).toEqual([]);
  });
});

describe('the setup request bodies', () => {
  it('takes the budget with the fund sources, and keeps a syllabus topic once', () => {
    const topic = { id: '0190a000-0000-7000-8000-000000000001', title: { bn: 'ক', en: 'A' } };
    expect(syllabusSchema.safeParse({ topics: [topic, topic] }).success).toBe(false);
    expect(syllabusSchema.safeParse({ topics: [topic, { title: topic.title }] }).success).toBe(
      true,
    );
    expect(
      fundSourcesSchema.safeParse({
        costPerBeneficiary: '90.00',
        targetBeneficiaries: 10,
        fundSources: [{ source: 'zakat', amount: '900.00' }],
      }).success,
    ).toBe(true);
    expect(fundSourcesSchema.safeParse({ costPerBeneficiary: null, fundSources: [] }).success).toBe(
      false,
    );
  });

  it('knows the largest budget the column holds', () => {
    expect(plannedBudgetPaisa('999999999999.99', 1)! < BUDGET_LIMIT_PAISA).toBe(true);
    expect(plannedBudgetPaisa('1000000', 1_000_000)! >= BUDGET_LIMIT_PAISA).toBe(true);
  });
});

describe('the lifecycle helpers', () => {
  it('names in each template the components its projects start with', () => {
    // the starting components of the shipped workflows, as the component table of the
    // specification lists them
    expect(Object.fromEntries(WORKFLOW_KEYS.map((k) => [k, definition(k).components]))).toEqual({
      distribution: [
        'application_form',
        'volunteer_assignment',
        'dispatch_receive',
        'distribution',
        'volunteer_expenses',
        'rating_criteria',
      ],
      construction: [
        'application_form',
        'volunteer_assignment',
        'site_verification',
        'stages',
        'issue_log',
        'follow_up',
        'rating_criteria',
      ],
      advance_voucher: [
        'application_form',
        'volunteer_assignment',
        'stages',
        'issue_log',
        'beneficiary_payment',
        'vouchers',
        'rating_criteria',
      ],
      implementation_evidence: [
        'application_form',
        'volunteer_assignment',
        'site_verification',
        'dawah',
        'exams',
        'beneficiary_payment',
        'materials_placard',
        'vouchers',
        'follow_up',
        'rating_criteria',
      ],
      open_application_visit: [
        'application_form',
        'public_link',
        'volunteer_assignment',
        'dispatch_receive',
        'site_verification',
        'volunteer_expenses',
        'rating_criteria',
      ],
      qurbani: [
        'application_form',
        'volunteer_assignment',
        'dispatch_receive',
        'distribution',
        'volunteer_expenses',
        'donors_animals',
        'rating_criteria',
      ],
    });
  });

  it('starts a project of a template the repository does not ship with the components it lists', () => {
    const meat = {
      ...definition('distribution'),
      template: 'meat_share',
      components: ['distribution' as const],
    };
    const on = startingComponents(meat, {
      beneficiaryClasses: classes,
      applicationKinds: kinds,
    })
      .filter((r) => r.enabled)
      .map((r) => r.componentKey);
    expect(on).toEqual(['distribution']);
  });

  it('takes any template key of the right shape in a request, never a malformed one', () => {
    for (const key of ['distribution', 'meat_share', 'flood_relief_2'])
      expect(workflowKeySchema.safeParse(key).success, key).toBe(true);
    for (const key of ['Bad-Key', '_common', '9lives', '', 'a'.repeat(65)])
      expect(workflowKeySchema.safeParse(key).success, key).toBe(false);
  });

  it('counts as used the actual expense only where the template says so', () => {
    for (const key of WORKFLOW_KEYS)
      expect(usedBucketOf(definition(key).money), key).toBe(
        ['advance_voucher', 'implementation_evidence'].includes(key) ? 'actual_expense' : 'spent',
      );
  });

  it('needs a per-volunteer limit except where applications come from the public', () => {
    for (const key of WORKFLOW_KEYS)
      expect(limitRequired(definition(key)), key).toBe(key !== 'open_application_visit');
  });

  it('takes a deadline extension only as a date with a reason', () => {
    expect(
      extendDeadlineSchema.safeParse({ newApplyTo: '2027-01-15', reason: 'শীত বেশি' }).success,
    ).toBe(true);
    expect(extendDeadlineSchema.safeParse({ newApplyTo: '2027-01-15' }).success).toBe(false);
    expect(
      extendDeadlineSchema.safeParse({ newApplyTo: '15/01/2027', reason: 'শীত বেশি' }).success,
    ).toBe(false);
  });
});
