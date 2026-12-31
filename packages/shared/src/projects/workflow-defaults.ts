import { z } from 'zod';
import { COMPONENT_KEYS, type ComponentKey } from '../components.js';
import { identitySettingsShape, photoRule, photoSource } from '../jsonb/component-settings.js';
import type { WorkflowDefinition } from '../jsonb/workflow-definition.js';

/**
 * The workflow templates the repository ships (the yaml files of
 * docs/architecture/workflow-templates/), for the seed and the tests. A project may be made from any
 * template the database holds, a new file included, so no request or screen is limited to these.
 */
export const WORKFLOW_KEYS = [
  'distribution',
  'construction',
  'advance_voucher',
  'implementation_evidence',
  'open_application_visit',
  'qurbani',
] as const;
/** A workflow template's key: any template the database holds, not only the shipped ones. */
export type WorkflowKey = string;

/** The shape of a workflow template's key (the `template` field of its file, never `_common`). */
export const workflowKeySchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/);

export interface CodeLabel {
  code: string;
  label: { bn: string; en: string };
}

export interface StartingComponent {
  componentKey: ComponentKey;
  enabled: boolean;
  settings: Record<string, unknown>;
}

/**
 * Whether the workflow counts applications against a per-volunteer limit (its `limit_counts`
 * default lists the counted states). A workflow whose applications come from the public counts
 * none, so its projects need no limit.
 */
export function limitRequired(definition: Pick<WorkflowDefinition, 'defaults'>): boolean {
  const counts = definition.defaults?.limit_counts;
  return Array.isArray(counts) && counts.length > 0;
}

/**
 * The photo rule of a workflow, a project-wide setting kept on the `distribution` row (the one
 * component with the photo-rule settings) whether that component is on or not. A fixed rule is
 * copied; "per project" means the PM must choose, so the rule starts missing and the activation
 * check reports it. The workflow's single photo source applies to the proof photos; vouchers and
 * payment copies start with the gallery allowed, as the owner's photo-source decision allows it
 * for vouchers and paper documents.
 */
function photoRuleSettings(defaults: Record<string, unknown>): Record<string, unknown> {
  const rule = photoRule.safeParse(defaults.photo_rule);
  const proof = photoSource.safeParse(defaults.photo_source);
  const source = proof.success ? proof.data : 'camera_only';
  return {
    ...(rule.success ? { rule: rule.data } : {}),
    source: {
      distribution_proof: source,
      construction_proof: source,
      evidence: source,
      voucher: 'camera_or_gallery',
      payment_copy: 'camera_or_gallery',
    },
  };
}

/**
 * What the application of a new project asks about identity and contact, and what a repeat does:
 * only what the workflow's defaults name. A workflow that says nothing leaves the keys out, and
 * the project then reads as the defaults of `identityRules`. These are starting values of a new
 * project only; nothing writes them into a project that exists.
 */
function identitySettings(defaults: Record<string, unknown>): Record<string, unknown> {
  const named = z.object(identitySettingsShape).safeParse(defaults);
  if (!named.success) return {};
  return Object.fromEntries(Object.entries(named.data).filter(([, value]) => value !== undefined));
}

/** The workflow's stages as stage settings; the activity stays in the workflow snapshot only. */
function stageSettings(definition: WorkflowDefinition): Record<string, unknown> {
  const list = definition.stages?.list ?? [];
  if (list.length === 0) return {};
  return {
    list: list.map((s) => ({
      key: s.key,
      label: { bn: s.label_bn, en: s.label_en },
      ...(s.photo_required === undefined ? {} : { photo_required: s.photo_required }),
    })),
  };
}

/**
 * Every component row of a new project: switched on where the workflow's template lists it in
 * `components` (the PM switches any of them afterwards; nothing here is a rule about what a project
 * may use), with starting
 * settings from the workflow definition and the per-project list defaults (the beneficiary types
 * of the approved default list, and the application kinds of the workflow, labelled from the reference lists).
 */
export function startingComponents(
  definition: WorkflowDefinition,
  lists: { beneficiaryClasses: CodeLabel[]; applicationKinds: CodeLabel[] },
): StartingComponent[] {
  const defaults = definition.defaults ?? {};
  const enabled = new Set<ComponentKey>(definition.components ?? []);
  if (defaults.dawah === 'enabled') enabled.add('dawah');
  // the application kinds of an open-application workflow (tree planting) are workflow overrides
  const types = definition.overrides?.application_types;
  const kindCodes: unknown[] = Array.isArray(types) ? types : [];
  const kinds = lists.applicationKinds.filter((k) => kindCodes.includes(k.code));
  const settings: Partial<Record<ComponentKey, Record<string, unknown>>> = {
    application_form: {
      beneficiary_class_options: lists.beneficiaryClasses,
      ...(kinds.length ? { application_kinds: kinds } : {}),
      ...identitySettings(defaults),
    },
    distribution: photoRuleSettings(defaults),
    stages: stageSettings(definition),
    rating_criteria: { criteria: [] },
    ...(enabled.has('public_link') ? { public_link: { enabled: true } } : {}),
  };
  return COMPONENT_KEYS.map((componentKey) => ({
    componentKey,
    enabled: enabled.has(componentKey),
    // eslint-disable-next-line security/detect-object-injection -- componentKey comes from COMPONENT_KEYS
    settings: settings[componentKey] ?? {},
  }));
}
