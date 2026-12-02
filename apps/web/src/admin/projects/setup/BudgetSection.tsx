import { formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { FUND_SOURCES, isAmount, plannedBudgetPaisa, sumPaisa } from '@css/shared/projects';
import { Alert, Button, Form, FormTextField, IconButton, SelectField, TextField } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { useSchemaResolver } from '../../../lib/form-schema';
import { type FundSource, saveFundSources } from './setup-api';
import { SaveNotice, SetupSection, useSetup, useStepSave } from './setup-context';
import { useRowKeys } from '../../../lib/use-row-keys';

type Row = { source: FundSource['source']; label: string; amount: string };

const MAX_SOURCES = 10;

/**
 * The cost and target as typed, and the fund sources: each an amount in Taka and, for a donor,
 * the donor's name. Whether the total meets the planned budget is the step's to say.
 */
const BUDGET_SCHEMA = z.object({
  cost: z.string(),
  target: z.string(),
  rows: z.array(
    z
      .object({ source: z.enum(FUND_SOURCES), label: z.string(), amount: z.string() })
      .refine((r) => isAmount(r.amount) && (r.source !== 'donor' || r.label.trim() !== '')),
  ),
});
type BudgetFields = { cost: string; target: string; rows: Row[] };

/** A target of whole beneficiaries, one at least. */
const isTarget = (target: string) => /^\d+$/.test(target) && Number(target) > 0;

/** Paisa as taka through the central formatter (a budget stays far below 2^53 paisa). */
const taka = (paisa: bigint | null, locale: Locale) =>
  paisa === null ? '—' : formatTaka(Number(paisa) / 100, locale);

/** A stored amount as typed: a whole amount without its ".00", as every other amount shows. */
const typed = (amount: string | null | undefined) => (amount ?? '').replace(/\.00$/, '');

/**
 * Cost per beneficiary × target, and the fund sources that pay for it, saved together: once the
 * project is active their total always equals the planned budget.
 */
export function BudgetSection({ sources }: { sources: FundSource[] }) {
  const { project, editable, refresh } = useSetup();
  const t = useTranslations('admin.projects.setup');
  const tz = useTranslations('admin.projects.wizard');
  const locale = useLocale() as Locale;
  const form = useForm<BudgetFields>({
    resolver: useSchemaResolver(BUDGET_SCHEMA),
    defaultValues: {
      cost: typed(project.costPerBeneficiary),
      target:
        project.targetBeneficiaries === null || project.targetBeneficiaries === undefined
          ? ''
          : String(project.targetBeneficiaries),
      rows: sources.map((s) => ({
        source: s.source,
        label: s.label ?? '',
        amount: typed(s.amount),
      })),
    },
    reValidateMode: 'onSubmit',
  });
  const { cost, target, rows } = useWatch({ control: form.control }) as BudgetFields;
  const setRows = (next: Row[]) => form.setValue('rows', next);
  const can = editable('fundSources') && editable('costPerBeneficiary');

  const amountsOk = BUDGET_SCHEMA.safeParse({ cost, target, rows }).success;
  const targetOk = isTarget(target);
  const planned = isAmount(cost) && targetOk ? plannedBudgetPaisa(cost, Number(target)) : null;
  const total = amountsOk ? sumPaisa(rows.map((r) => r.amount)) : null;
  const equal = planned !== null && total === planned;

  const save = useMutation({
    mutationFn: ({ cost, target, rows }: BudgetFields) =>
      saveFundSources(project.id, {
        ...(isAmount(cost) ? { costPerBeneficiary: cost } : {}),
        ...(isTarget(target) ? { targetBeneficiaries: Number(target) } : {}),
        fundSources: rows.map((r) => ({
          source: r.source,
          amount: r.amount,
          ...(r.label.trim() ? { label: r.label.trim() } : {}),
        })),
      }),
  });
  const before = JSON.stringify({
    cost: typed(project.costPerBeneficiary),
    target: String(project.targetBeneficiaries ?? ''),
    rows: sources.map((s) => ({ source: s.source, label: s.label ?? '', amount: typed(s.amount) })),
  });
  const changed = can && JSON.stringify({ cost, target, rows }) !== before;
  const invalid = !amountsOk
    ? tz('budget_invalid')
    : project.status !== 'draft' && !equal
      ? t('fund_mismatch')
      : undefined;
  const store = async () => {
    await save.mutateAsync(form.getValues());
    await refresh();
  };
  const problem = useStepSave({ changed, invalid, save: store });
  // the wizard's buttons save the step; Enter in a field only checks it, as before
  const submit = () => undefined;
  const keys = useRowKeys(rows.length);
  const setRow = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <SetupSection id="budget" title={t('section.budget')}>
      <Form form={form} onSubmit={submit} label={t('section.budget')}>
        <div className="admin-setup-grid">
          <FormTextField name="cost" type="money" label={t('cost')} readOnly={!can} />
          <FormTextField name="target" type="integer" label={t('target')} readOnly={!can} />
        </div>
        <p className="admin-muted">{t('planned', { amount: taka(planned, locale) })}</p>
        <h3 className="admin-setup-subtitle">{t('fund_sources')}</h3>
        {rows.map((r, i) => (
          <div key={keys.keys[i]} className="admin-setup-row">
            <SelectField
              label={t('fund_source')}
              value={r.source}
              onChange={(id) => id && setRow(i, { source: id as Row['source'] })}
              disabled={!can}
              searchable={false}
              options={FUND_SOURCES.map((s) => ({ value: s, label: t(`source.${s}`) }))}
            />
            {r.source === 'donor' && (
              <TextField
                label={t('donor_name')}
                required
                maxLength={200}
                value={r.label}
                onChange={(label) => setRow(i, { label })}
                readOnly={!can}
              />
            )}
            <TextField
              type="money"
              label={t('amount')}
              value={r.amount}
              onChange={(amount) => setRow(i, { amount })}
              readOnly={!can}
            />
            {can && (
              // at its own size, so its round focus ring is not drawn out as wide as a field
              <span className="admin-setup-order">
                <IconButton
                  label={t('remove_source', { number: String(i + 1) })}
                  icon="delete"
                  onClick={() => {
                    keys.remove(i);
                    setRows(rows.filter((_, j) => j !== i));
                  }}
                />
              </span>
            )}
          </div>
        ))}
        {can && rows.length < MAX_SOURCES && (
          <Button
            variant="text"
            size="small"
            startIcon="add"
            onClick={() => setRows([...rows, { source: 'general', label: '', amount: '' }])}
          >
            {t('add_source')}
          </Button>
        )}
        <p className="admin-muted">{t('fund_total', { amount: taka(total, locale) })}</p>
        {planned !== null && total !== null && !equal && (
          <Alert tone={project.status === 'draft' ? 'info' : 'warning'}>{t('fund_mismatch')}</Alert>
        )}
        <SaveNotice mutation={save} problem={problem} />
      </Form>
    </SetupSection>
  );
}
