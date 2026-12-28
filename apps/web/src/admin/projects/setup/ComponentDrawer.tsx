import {
  type ComponentKey,
  identityRequirement,
  photoRule,
  photoSource,
  repeatRule,
} from '@css/shared';
import { type Locale, localized } from '@css/shared/i18n';
import {
  FINAL_PHOTO_STAGE,
  IDENTITY_RULE_SETTINGS,
  identityRules,
  projectExpenseCategories,
  type ReviewChecklist,
  reviewChecklist,
  WORK_COMPLETED_STAGE,
} from '@css/shared/projects';
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Dialog,
  Form,
  IconButton,
  RadioGroup,
  SelectField,
  Stack,
  Switch,
  Text,
  TextField,
} from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { ApiFailure } from '../../../api/client';
import { listKey, referenceItems } from '../../settings/settings-api';
import { keepSavedComponent, type ProjectComponent, updateComponent } from './setup-api';
import { useSetup } from './setup-context';
import { amountOnly } from '../../../features/expenses/amounts';
import { useSchemaResolver } from '../../../lib/form-schema';

type Settings = Record<string, unknown>;
interface Item {
  code: string;
  label: { bn: string; en: string };
  active?: boolean;
}
interface Stage {
  key: string;
  label: { bn: string; en: string };
  photo_required?: boolean;
}

type ListKey =
  | 'beneficiary_class_options'
  | 'application_kinds'
  | 'criteria'
  | 'issue_types'
  | 'review_checklist'
  | 'package_items';
type FlagKey =
  'enabled' | 'team_members_allowed' | 'family_attendance' | 'gender_split' | 'dedup_identical';

/** The code-and-label lists of each component and their maximum length (the settings schemas). */
const LISTS: Partial<Record<ComponentKey, { key: ListKey; max: number; active?: boolean }[]>> = {
  application_form: [
    { key: 'beneficiary_class_options', max: 30, active: true },
    { key: 'application_kinds', max: 20, active: true },
  ],
  rating_criteria: [{ key: 'criteria', max: 5 }],
  issue_log: [{ key: 'issue_types', max: 50, active: true }],
  dispatch_receive: [{ key: 'package_items', max: 30 }],
};
/** On and off settings of each component. */
const FLAGS: Partial<Record<ComponentKey, FlagKey[]>> = {
  volunteer_assignment: ['team_members_allowed'],
  dawah: ['family_attendance', 'gender_split'],
  distribution: ['dedup_identical'],
};
/**
 * The settings that read as on until someone turns them off: a near-duplicate photo is warned of
 * by the rule (docs/BUSINESS_RULES.md, the photo rule), so its switch starts on.
 */
const ON_UNTIL_OFF: ReadonlySet<FlagKey> = new Set(['dedup_identical']);
const PHOTO_KINDS = [
  'distribution_proof',
  'construction_proof',
  'evidence',
  'voucher',
  'payment_copy',
] as const;
const MAX_STAGES = 30;

/** A new code that no entry of the list has yet (codes and stage keys are snake case). */
const freshCode = (taken: string[], prefix: string) => {
  let n = taken.length + 1;
  while (taken.includes(`${prefix}_${n}`)) n += 1;
  return `${prefix}_${n}`;
};
const asItems = (value: unknown): Item[] => (Array.isArray(value) ? (value as Item[]) : []);
const get = (settings: Settings, key: string) =>
  Object.hasOwn(settings, key) ? Object.getOwnPropertyDescriptor(settings, key)?.value : undefined;

/** The settings as one value: the server checks them against the component's settings schema. */
const DRAWER_SCHEMA = z.object({ settings: z.record(z.string(), z.unknown()) });
type DrawerFields = z.infer<typeof DRAWER_SCHEMA>;

/**
 * The settings of one component in a dialog, with fields per its settings schema: the photo rule
 * and photo sources, what the application asks about identity and contact, lists of codes with labels (rating criteria up to five, beneficiary types,
 * application kinds, issue types, expense categories, follow-up questions), the stages in their
 * order, and on-off settings. The server checks the settings against the schema; its field errors
 * show here.
 */
export function ComponentDrawer({
  component,
  readOnly,
  onClose,
  onSaved,
}: {
  component: ProjectComponent;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { project } = useSetup();
  const t = useTranslations('admin.projects.setup.drawer');
  const tk = useTranslations('admin.projects.component');
  const tc = useTranslations('common.action');
  const key = component.componentKey as ComponentKey;
  const queries = useQueryClient();
  const form = useForm<DrawerFields>({
    resolver: useSchemaResolver(DRAWER_SCHEMA),
    defaultValues: { settings: { ...(component.settings ?? {}) } },
  });
  const settings = useWatch({ control: form.control, name: 'settings' });
  const setSettings = (next: Settings) => form.setValue('settings', next);
  const set = (name: string, value: unknown) => setSettings({ ...settings, [name]: value });
  const save = useMutation({
    mutationFn: (v: DrawerFields) =>
      updateComponent(project.id, key, component.etag ?? '', { settings: v.settings }),
    onSuccess: (saved) => {
      keepSavedComponent(queries, project.id, saved);
      onSaved();
    },
  });
  // Enter in a field submits too; a save already on its way is not sent again
  const submit = (v: DrawerFields) => {
    if (!readOnly && !save.isPending) save.mutate(v);
  };
  const error = save.error instanceof ApiFailure ? save.error : undefined;
  const title = t('title', { name: tk(key) });

  return (
    <Dialog
      title={title}
      size="large"
      fullScreenOnPhone
      open
      onClose={onClose}
      dismissible={!save.isPending}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            {tc(readOnly ? 'close' : 'cancel')}
          </Button>
          {readOnly ? null : (
            <Button onClick={() => void form.handleSubmit(submit)()} loading={save.isPending}>
              {tc('save')}
            </Button>
          )}
        </>
      }
    >
      <Form
        form={form}
        onSubmit={submit}
        label={title}
        error={error && (error.status === 412 ? t('stale') : error.message)}
      >
        {error && error.details.length > 0 && (
          <ul>
            {error.details.map((d) => (
              <li key={d.path}>{t('field_error', { field: d.path ?? '' })}</li>
            ))}
          </ul>
        )}
        {key === 'distribution' && (
          <PhotoRule settings={settings} onChange={setSettings} readOnly={readOnly} />
        )}
        {key === 'application_form' && (
          <ApplicationAsks settings={settings} onChange={set} readOnly={readOnly} />
        )}
        {key === 'application_form' && (
          <ReviewChecklistPart
            checklist={reviewChecklist(settings)}
            onChange={(checklist) => set('review_checklist', checklist)}
            readOnly={readOnly}
          />
        )}
        {key === 'volunteer_expenses' && (
          <ExpenseCategories
            settings={settings}
            onChange={(codes) => set('categories', codes)}
            readOnly={readOnly}
          />
        )}
        {key === 'donors_animals' && (
          <Prices settings={settings} onChange={set} readOnly={readOnly} />
        )}
        {key === 'stages' && (
          <Stages
            items={Array.isArray(get(settings, 'list')) ? (get(settings, 'list') as Stage[]) : []}
            onChange={(items) => set('list', items)}
            readOnly={readOnly}
          />
        )}
        {/* eslint-disable-next-line security/detect-object-injection -- a ComponentKey of a constant table */}
        {(LISTS[key] ?? []).map((list) => (
          <CodeLabelList
            key={list.key}
            name={list.key}
            max={list.max}
            withActive={list.active === true}
            items={asItems(get(settings, list.key))}
            onChange={(items) => set(list.key, items)}
            readOnly={readOnly}
          />
        ))}
        {/* eslint-disable-next-line security/detect-object-injection -- a ComponentKey of a constant table */}
        {(FLAGS[key] ?? []).map((flag) => (
          <Switch
            label={t(`flag.${flag}`)}
            key={flag}
            checked={
              ON_UNTIL_OFF.has(flag) ? get(settings, flag) !== false : get(settings, flag) === true
            }
            onChange={(on) => set(flag, on)}
            disabled={readOnly}
          />
        ))}
      </Form>
    </Dialog>
  );
}

/**
 * The categories of the admin's expense category list this project's volunteers may claim: every
 * active one is ticked until the PM unticks some, and one stays ticked at least. The ticked codes
 * are saved; a label is always the admin's, so every report names a category the same way.
 */
function ExpenseCategories({
  settings,
  onChange,
  readOnly,
}: {
  settings: Settings;
  onChange: (codes: string[]) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer');
  const locale = useLocale() as Locale;
  const list = useQuery({
    queryKey: listKey('expense_category_default'),
    queryFn: () => referenceItems('expense_category_default'),
  });
  if (list.isError) return <Text tone="error">{t('expenses.failed')}</Text>;
  const active = (list.data ?? []).filter((item) => item.active);
  const codes = active.map((item) => item.code);
  return (
    <CheckboxGroup
      label={t('list.categories')}
      hint={t('expenses.hint')}
      columns={2}
      value={list.data ? projectExpenseCategories(settings, codes) : []}
      onChange={(ticked) => {
        if (ticked.length) onChange(codes.filter((code) => ticked.includes(code)));
      }}
      options={active.map((item) => ({ value: item.code, label: localized(item.label, locale) }))}
      disabled={readOnly || !list.data}
    />
  );
}

/**
 * The prices of a Qurbani session, from which a donor's counts are proposed: one cow share and one
 * goat, in taka. An emptied field is no price; the server checks each as an amount above zero.
 */
function Prices({
  settings,
  onChange,
  readOnly,
}: {
  settings: Settings;
  onChange: (name: string, value: unknown) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer');
  const price = (name: 'cow_share_price' | 'goat_price', label: string) => (
    <TextField
      label={label}
      value={(get(settings, name) as string | undefined) ?? ''}
      onChange={(typed) => {
        // an amount typed in Bengali digits is kept, written in English digits
        const amount = amountOnly(typed);
        onChange(name, amount ? amount : undefined);
      }}
      inputMode="decimal"
      maxLength={20}
      disabled={readOnly}
    />
  );
  return (
    <>
      <Text tone="muted">{t('price.hint')}</Text>
      <div className="admin-setup-grid">
        {price('cow_share_price', t('price.cow_share'))}
        {price('goat_price', t('price.goat'))}
      </div>
    </>
  );
}

function PhotoRule({
  settings,
  onChange,
  readOnly,
}: {
  settings: Settings;
  onChange: (next: Settings) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer');
  const sources = (get(settings, 'source') ?? {}) as Settings;
  return (
    <>
      <RadioGroup
        label={t('photo_rule')}
        required
        value={(get(settings, 'rule') as string | undefined) ?? ''}
        onChange={(rule) => onChange({ ...settings, rule })}
        options={photoRule.options.map((r) => ({ value: r, label: t(`rule.${r}`) }))}
        disabled={readOnly}
      />
      <div className="admin-setup-grid">
        {PHOTO_KINDS.map((kind) => (
          <SelectField
            key={kind}
            label={t(`photo_kind.${kind}`)}
            value={(get(sources, kind) as string | undefined) ?? ''}
            onChange={(id) =>
              onChange({ ...settings, source: { ...sources, [kind]: id || undefined } })
            }
            disabled={readOnly}
            searchable={false}
            options={photoSource.options.map((s) => ({ value: s, label: t(`source.${s}`) }))}
          />
        ))}
      </div>
    </>
  );
}

/**
 * What the application of this project asks about identity and contact, and what a second
 * appearance of the same person or family does at review. Each choice shows what the project
 * reads as today, the default where it never said anything; only a choice the PM makes is
 * written into the settings.
 */
function ApplicationAsks({
  settings,
  onChange,
  readOnly,
}: {
  settings: Settings;
  onChange: (name: string, value: string) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer.asks');
  const rules = identityRules(settings);
  /* eslint-disable security/detect-object-injection -- rule is a key of the two constant tables */
  const choices = [
    ...(['document', 'mobile'] as const).map((rule) => {
      const name = IDENTITY_RULE_SETTINGS[rule];
      return {
        name,
        label: t(`${name}.label`),
        value: rules[rule],
        options: identityRequirement.options.map((o) => ({ value: o, label: t(`${name}.${o}`) })),
      };
    }),
    ...(['repeatPerson', 'repeatFamily'] as const).map((rule) => {
      const name = IDENTITY_RULE_SETTINGS[rule];
      return {
        name,
        label: t(`${name}.label`),
        value: rules[rule],
        options: repeatRule.options.map((o) => ({ value: o, label: t(`${name}.${o}`) })),
      };
    }),
  ];
  /* eslint-enable security/detect-object-injection */
  return (
    <fieldset className="admin-setup-fieldset">
      <legend>{t('title')}</legend>
      <Stack gap={2}>
        <Text tone="muted">{t('hint')}</Text>
        {choices.map((choice) => (
          <RadioGroup
            key={choice.name}
            label={choice.label}
            value={choice.value}
            onChange={(value) => onChange(choice.name, value)}
            options={choice.options}
            disabled={readOnly}
          />
        ))}
      </Stack>
    </fieldset>
  );
}

/**
 * The review checklist of the project: the items the office checks on every application, the
 * starting three until the PM changes them, and whether every item must be checked before an
 * application goes for approval. Nothing is written until the PM changes something.
 */
function ReviewChecklistPart({
  checklist,
  onChange,
  readOnly,
}: {
  checklist: ReviewChecklist;
  onChange: (checklist: ReviewChecklist) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer.checklist');
  return (
    <Stack gap={1}>
      <CodeLabelList
        name="review_checklist"
        max={20}
        withActive={false}
        items={checklist.items}
        onChange={(items) =>
          onChange({ ...checklist, items: items.map(({ code, label }) => ({ code, label })) })
        }
        readOnly={readOnly}
      />
      <Text tone="muted">{t('hint')}</Text>
      <Switch
        label={t('required')}
        checked={checklist.required}
        onChange={(required) => onChange({ ...checklist, required })}
        disabled={readOnly}
      />
    </Stack>
  );
}

/** A list of codes with labels in both languages; a new item gets a fresh code. */
function CodeLabelList({
  name,
  max,
  withActive,
  items,
  onChange,
  readOnly,
}: {
  name: ListKey;
  max: number;
  withActive: boolean;
  items: Item[];
  onChange: (items: Item[]) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer');
  const setItem = (i: number, patch: Partial<Item>) =>
    onChange(items.map((item, j) => (j === i ? { ...item, ...patch } : item)));
  return (
    <fieldset className="admin-setup-fieldset">
      <legend>{t(`list.${name}`)}</legend>
      {/* the beneficiary types are kept with the project and its templates; the form's own
          question holds the choices an applicant sees */}
      {name === 'beneficiary_class_options' || name === 'package_items' ? (
        <p className="admin-muted">{t(`list_about.${name}`)}</p>
      ) : null}
      {items.map((item, i) => (
        <div key={item.code} className="admin-setup-row">
          <TextField
            label={t('label_bn', { number: String(i + 1) })}
            maxLength={200}
            value={item.label.bn}
            onChange={(bn) => setItem(i, { label: { ...item.label, bn } })}
            readOnly={readOnly}
          />
          <TextField
            label={t('label_en', { number: String(i + 1) })}
            maxLength={200}
            lang="en"
            value={item.label.en}
            onChange={(en) => setItem(i, { label: { ...item.label, en } })}
            readOnly={readOnly}
          />
          {withActive && (
            <Checkbox
              label={t('in_use')}
              checked={item.active !== false}
              onChange={(active) => setItem(i, { active })}
              disabled={readOnly}
            />
          )}
          {!readOnly && (
            // at its own size, so its round focus ring is not drawn out as wide as a field
            <span className="admin-setup-order">
              <IconButton
                label={t('remove', { number: String(i + 1) })}
                icon="delete"
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              />
            </span>
          )}
        </div>
      ))}
      {!readOnly && (
        <Button
          variant="text"
          size="small"
          startIcon="add"
          disabled={items.length >= max}
          onClick={() =>
            onChange([
              ...items,
              {
                code: freshCode(
                  items.map((i) => i.code),
                  'item',
                ),
                label: { bn: '', en: '' },
              },
            ])
          }
        >
          {t('add', { max: String(max) })}
        </Button>
      )}
    </fieldset>
  );
}

/**
 * The stages in their order, each with a photo requirement. Where the list ends with the final
 * photo of a house or the finished work of a tube well, that one keeps its place, a new stage
 * comes before it, and every finished stage needs a photo, so there is nothing to tick.
 */
function Stages({
  items,
  onChange,
  readOnly,
}: {
  items: Stage[];
  onChange: (items: Stage[]) => void;
  readOnly: boolean;
}) {
  const t = useTranslations('admin.projects.setup.drawer');
  const last = items.at(-1)?.key;
  const about =
    last === FINAL_PHOTO_STAGE
      ? t('list_about.stages')
      : last === WORK_COMPLETED_STAGE
        ? t('list_about.stages_tube_well')
        : null;
  const lastFixed = about !== null;
  const movable = lastFixed ? items.length - 1 : items.length;
  const move = (i: number, by: number) => {
    const next = [...items];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item!);
    onChange(next);
  };
  const setItem = (i: number, patch: Partial<Stage>) =>
    onChange(items.map((item, j) => (j === i ? { ...item, ...patch } : item)));
  return (
    <fieldset className="admin-setup-fieldset">
      <legend>{t('list.stages')}</legend>
      {about && <p className="admin-muted">{about}</p>}
      {items.map((item, i) => (
        <div key={item.key} className="admin-setup-row">
          <TextField
            label={t('label_bn', { number: String(i + 1) })}
            maxLength={200}
            value={item.label.bn}
            onChange={(bn) => setItem(i, { label: { ...item.label, bn } })}
            readOnly={readOnly}
          />
          <TextField
            label={t('label_en', { number: String(i + 1) })}
            maxLength={200}
            lang="en"
            value={item.label.en}
            onChange={(en) => setItem(i, { label: { ...item.label, en } })}
            readOnly={readOnly}
          />
          {!lastFixed && (
            <Checkbox
              label={t('photo_required')}
              checked={item.photo_required === true}
              onChange={(photo_required) => setItem(i, { photo_required })}
              disabled={readOnly}
            />
          )}
          {!readOnly && i < movable && (
            <span className="admin-setup-order">
              <IconButton
                label={t('up', { number: String(i + 1) })}
                icon="arrow-up"

                disabled={i === 0}
                onClick={() => move(i, -1)}
              />
              <IconButton
                label={t('down', { number: String(i + 1) })}
                icon="arrow-down"

                disabled={i === movable - 1}
                onClick={() => move(i, 1)}
              />
              <IconButton
                label={t('remove', { number: String(i + 1) })}
                icon="delete"

                onClick={() => onChange(items.filter((_, j) => j !== i))}
              />
            </span>
          )}
        </div>
      ))}
      {!readOnly && (
        <Button
          variant="text"
          size="small"
          startIcon="add"
          disabled={items.length >= MAX_STAGES}
          onClick={() =>
            onChange([
              ...items.slice(0, movable),
              {
                key: freshCode(
                  items.map((i) => i.key),
                  'stage',
                ),
                label: { bn: '', en: '' },
                ...(lastFixed && { photo_required: true }),
              },
              ...items.slice(movable),
            ])
          }
        >
          {t('add', { max: String(MAX_STAGES) })}
        </Button>
      )}
    </fieldset>
  );
}
