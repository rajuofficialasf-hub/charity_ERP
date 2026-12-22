import { formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  budgetsPerUnit,
  FUND_SOURCES,
  fromPaisa,
  isAmount,
  plannedBudgetPaisa,
} from '@css/shared/projects';
import { Alert, Form, FormTextField, SelectField, TextField } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { useSchemaResolver } from '../../../lib/form-schema';
import { type FundSource, saveFundSources } from './setup-api';
import { SaveNotice, SetupSection, useSetup, useStepSave } from './setup-context';

/**
 * The cost and target as typed, and the project's one fund: its kind ('' while a draft has none
 * yet) and, for a donor, the donor's name. The fund's amount is the planned budget.
 */
const BUDGET_SCHEMA = z
  .object({
    cost: z.string(),
    target: z.string(),
    source: z.union([z.enum(FUND_SOURCES), z.literal('')]),
    label: z.string(),
  })
  .refine((b) => b.source !== 'donor' || b.label.trim() !== '');
type BudgetFields = z.infer<typeof BUDGET_SCHEMA>;

/** A target of whole beneficiaries, one at least. */
const isTarget = (target: string) => /^\d+$/.test(target) && Number(target) > 0;

/** Paisa as taka through the central formatter (a budget stays far below 2^53 paisa). */
const taka = (paisa: bigint | null, locale: Locale) =>
  paisa === null ? '—' : formatTaka(Number(paisa) / 100, locale);

/** A stored amount as typed: a whole amount without its ".00", as every other amount shows. */
const typed = (amount: string | null | undefined) => (amount ?? '').replace(/\.00$/, '');

/**
 * Cost per beneficiary × target, and the one fund that pays for it, saved together: the fund's
 * amount is always the planned budget. Its kind may change until the project's first approval.
 */
export function BudgetSection({ sources }: { sources: FundSource[] }) {
  const { project, editable, refresh } = useSetup();
  const t = useTranslations('admin.projects.setup');
  const tz = useTranslations('admin.projects.wizard');
  const locale = useLocale() as Locale;
  // a tree planting session budgets and aims by saplings
  const perSapling = budgetsPerUnit(project.workflowKey);
  // a project from before the one-fund rule may hold more; the first stands for them
  const fund = sources[0];
  const form = useForm<BudgetFields>({
    resolver: useSchemaResolver(BUDGET_SCHEMA),
    defaultValues: {
      cost: typed(project.costPerBeneficiary),
      target:
        project.targetBeneficiaries === null || project.targetBeneficiaries === undefined
          ? ''
          : String(project.targetBeneficiaries),
      source: fund?.source ?? '',
      label: fund?.label ?? '',
    },
    reValidateMode: 'onSubmit',
  });
  const { cost, target, source, label } = useWatch({ control: form.control }) as BudgetFields;
  const can = editable('fundSources') && editable('costPerBeneficiary');

  const targetOk = isTarget(target);
  const planned = isAmount(cost) && targetOk ? plannedBudgetPaisa(cost, Number(target)) : null;
  const amount = planned === null ? null : fromPaisa(planned);

  const save = useMutation({
    mutationFn: ({ cost, target, source, label }: BudgetFields) =>
      saveFundSources(project.id, {
        ...(isAmount(cost) ? { costPerBeneficiary: cost } : {}),
        ...(isTarget(target) ? { targetBeneficiaries: Number(target) } : {}),
        fundSources: source
          ? [
              {
                source,
                amount: amount ?? '0',
                ...(source === 'donor' && label.trim() ? { label: label.trim() } : {}),
              },
            ]
          : [],
      }),
  });
  const before = JSON.stringify({
    cost: typed(project.costPerBeneficiary),
    target: String(project.targetBeneficiaries ?? ''),
    source: fund?.source ?? '',
    label: fund?.label ?? '',
    amount: fund ? fund.amount : null,
  });
  const changed =
    can &&
    JSON.stringify({ cost, target, source, label, amount: source ? amount : null }) !== before;
  const invalid = !BUDGET_SCHEMA.safeParse({ cost, target, source, label }).success
    ? tz('budget_invalid')
    : project.status !== 'draft' && (!source || amount === null)
      ? t('fund_missing')
      : undefined;
  const store = async () => {
    await save.mutateAsync(form.getValues());
    await refresh();
  };
  const problem = useStepSave({ changed, invalid, save: store });
  // the wizard's buttons save the step; Enter in a field only checks it, as before
  const submit = () => undefined;

  return (
    <SetupSection id="budget" title={t('section.budget')}>
      <Form form={form} onSubmit={submit} label={t('section.budget')}>
        <div className="admin-setup-grid">
          <FormTextField
            name="cost"
            type="money"
            label={perSapling ? t('cost_sapling') : t('cost')}
            readOnly={!can}
          />
          <FormTextField
            name="target"
            type="integer"
            label={perSapling ? t('target_sapling') : t('target')}
            readOnly={!can}
          />
        </div>
        <p className="admin-muted">{t('planned', { amount: taka(planned, locale) })}</p>
        <h3 className="admin-setup-subtitle">{t('fund')}</h3>
        <div className="admin-setup-row">
          <SelectField
            label={t('fund_kind')}
            hint={t('fund_kind_hint')}
            value={source}
            onChange={(id) => form.setValue('source', (id ?? '') as BudgetFields['source'])}
            disabled={!can}
            searchable={false}
            options={[
              ...(project.status === 'draft' ? [{ value: '', label: t('fund_none') }] : []),
              ...FUND_SOURCES.map((s) => ({ value: s, label: t(`source.${s}`) })),
            ]}
          />
          {source === 'donor' && (
            <TextField
              label={t('donor_name')}
              required
              maxLength={200}
              value={label}
              onChange={(next) => form.setValue('label', next)}
              readOnly={!can}
            />
          )}
        </div>
        {source && (
          <p className="admin-muted">
            {perSapling
              ? t('fund_amount_sapling', { amount: taka(planned, locale) })
              : t('fund_amount', { amount: taka(planned, locale) })}
          </p>
        )}
        {sources.length > 1 && <Alert tone="warning">{t('fund_several')}</Alert>}
        <SaveNotice mutation={save} problem={problem} />
      </Form>
    </SetupSection>
  );
}
