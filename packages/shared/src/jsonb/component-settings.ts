import { z } from 'zod';
import { type ComponentKey, isComponentKey } from '../components.js';
import { boundedLabel as label, code64 } from './common.js';
import { isAmount, toPaisa } from '../projects/budget.js';

// project_components.settings (docs/database/json-schemas/project-component-settings.schema.json).
// The schema to apply is chosen by project_components.component_key; components without settings
// store {} (the docs schema uses anyOf so that {} stays valid). Every object is strict and every
// list and label has a maximum, so a caller cannot store unbounded configuration.
const codeLabel = z.strictObject({
  code: code64,
  label,
  active: z.boolean().optional(),
});
const codeLabels = (max: number) => z.array(codeLabel).max(max);
export const photoSource = z.enum(['camera_only', 'camera_or_gallery']);
export const photoRule = z.enum(['group', 'individual', 'both', 'per_application_type']);
/** Whether an application must answer a question, or answers it only when there is an answer. */
export const identityRequirement = z.enum(['required', 'optional']);
/** What a second appearance does at review: it is only told, or it holds the approval for a reason. */
export const repeatRule = z.enum(['tell', 'hold']);

/**
 * What a project's application asks about identity and contact, and what a repeated person or
 * family does. Each is optional: a project that says nothing behaves as `identityRules` of
 * `projects/identity-rules.ts` reads it, which is the one reader of these keys.
 */
export const identitySettingsShape = {
  identity_document: identityRequirement.optional(),
  mobile: identityRequirement.optional(),
  repeat_person: repeatRule.optional(),
  repeat_family: repeatRule.optional(),
};

/**
 * The review checklist of a project: the items an official checks before sending an application
 * for approval, and whether every item must be answered first. `reviewChecklist` of
 * `projects/review-checklist.ts` is the one reader, with the starting items for a project that
 * says nothing.
 */
export const reviewChecklistSettings = z.strictObject({
  required: z.boolean(),
  items: codeLabels(20),
});

/**
 * The items of a distribution project's package, each named once; `packageItems` of
 * `distribution/package.ts` is the one reader. The API locks the list once the project has a
 * dispatch.
 */
export const packageItemsSchema = z
  .array(z.strictObject({ code: code64, label }))
  .max(30)
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.code))
        ctx.addIssue({
          code: 'custom',
          path: [index, 'code'],
          message: 'validation.package_item_repeated',
        });
      seen.add(item.code);
    });
  });

const price = z
  .string()
  .trim()
  .refine((a) => isAmount(a) && toPaisa(a) > 0n, 'validation.failed');

export const componentSettingsSchemas = {
  application_form: z.strictObject({
    form_ids: z.array(z.uuid()).max(20).optional(),
    beneficiary_class_options: codeLabels(30).optional(),
    application_kinds: codeLabels(20).optional(),
    ...identitySettingsShape,
    review_checklist: reviewChecklistSettings.optional(),
  }),
  public_link: z.strictObject({
    enabled: z.boolean(),
    token: z.string().min(16).max(128).optional(),
    form_ids: z.array(z.uuid()).max(20).optional(),
  }),
  volunteer_assignment: z.strictObject({ team_members_allowed: z.boolean().optional() }),
  dispatch_receive: z.strictObject({ package_items: packageItemsSchema.optional() }),
  photo_rule: z.strictObject({
    rule: photoRule,
    source: z
      .strictObject({
        distribution_proof: photoSource.optional(),
        construction_proof: photoSource.optional(),
        evidence: photoSource.optional(),
        voucher: photoSource.optional(),
        payment_copy: photoSource.optional(),
      })
      .optional(),
    dedup_identical: z.boolean().optional(),
  }),
  stages: z.strictObject({
    list: z
      .array(
        z.strictObject({
          key: z
            .string()
            .max(64)
            .regex(/^[a-z][a-z0-9_]*$/),
          label,
          photo_required: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(30),
  }),
  issue_log: z.strictObject({ issue_types: codeLabels(50).optional() }),
  // the codes of the admin's expense category list this project ticks; none set means all of them
  volunteer_expenses: z.strictObject({ categories: z.array(code64).max(50).optional() }),
  rating_criteria: z.strictObject({ criteria: codeLabels(5) }),
  scoring: z.strictObject({
    criteria: z
      .array(
        z.strictObject({
          key: z.string().max(64),
          label,
          max_points: z.number().min(0).max(100),
          rule: z.record(z.string(), z.unknown()),
        }),
      )
      .max(20),
  }),
  follow_up: z.strictObject({ questions: codeLabels(50).optional() }),
  dawah: z.strictObject({
    family_attendance: z.boolean().optional(),
    gender_split: z.boolean().optional(),
  }),
  // the session's prices in taka, from which a donor's counts are proposed
  donors_animals: z.strictObject({
    cow_share_price: price.optional(),
    goat_price: price.optional(),
  }),
} as const;

export type ComponentWithSettings = keyof typeof componentSettingsSchemas;

/** Settings of a component that has no settings definition: always the empty object. */
export const emptySettingsSchema = z.strictObject({});

/**
 * Which settings definition a component uses. Components not listed store {}.
 * `scoring` belongs to application_form and is configured with the quotas in Phase 2.
 */
export const COMPONENT_SETTINGS_DEFINITION: Partial<Record<ComponentKey, ComponentWithSettings>> = {
  application_form: 'application_form',
  public_link: 'public_link',
  volunteer_assignment: 'volunteer_assignment',
  dispatch_receive: 'dispatch_receive',
  distribution: 'photo_rule',
  stages: 'stages',
  issue_log: 'issue_log',
  volunteer_expenses: 'volunteer_expenses',
  rating_criteria: 'rating_criteria',
  follow_up: 'follow_up',
  dawah: 'dawah',
  donors_animals: 'donors_animals',
};

/* eslint-disable security/detect-object-injection -- componentKey is checked against COMPONENT_KEYS */
export function componentSettingsSchema(componentKey: string): z.ZodType {
  const definition = isComponentKey(componentKey)
    ? COMPONENT_SETTINGS_DEFINITION[componentKey]
    : undefined;
  return definition ? componentSettingsSchemas[definition] : emptySettingsSchema;
}
/* eslint-enable security/detect-object-injection */
