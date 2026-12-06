import { toEnglishDigits } from '@css/shared';
import { claimItemsSchema, MAX_CLAIM_ITEMS } from '@css/shared/expenses';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Form, FormSubmitButton, Text } from '@/ui';
import { useCallback, useMemo, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { useOnline } from '../../components/shell/use-online';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { taka, typedTotal } from './amounts';
import { ClaimItemRow } from './ClaimItemRow';
import { type Claim, saveItems, sendClaim, useCategoryName } from './expenses-api';

/** An item as typed: every field text, an empty description or voucher left out when sent. */
const ROW = z.object({
  categoryCode: z.string().min(1),
  amount: z.string().min(1),
  description: z.string(),
  voucherFileId: z.string(),
});
const FIELDS = z.object({ items: z.array(ROW) });
export type ClaimFields = z.infer<typeof FIELDS>;

/** The request's items from what was typed. */
const itemsOf = (values: ClaimFields) =>
  values.items.map((i) => ({
    categoryCode: i.categoryCode,
    amount: toEnglishDigits(i.amount.trim()),
    ...(i.description.trim() ? { description: i.description.trim() } : {}),
    ...(i.voucherFileId ? { voucherFileId: i.voucherFileId } : {}),
  }));

/** The form checks what the API checks: each item's amount, and its voucher or its reason. */
const SCHEMA = FIELDS.transform((v) => ({ items: itemsOf(v) })).pipe(claimItemsSchema);

const EMPTY_ROW = { categoryCode: '', amount: '', description: '', voucherFileId: '' };

/**
 * The items of a draft or of a claim sent back: a category of the project's list, an amount, a
 * voucher photo or the reason there is none. The total follows what is typed. The draft is kept,
 * or kept and sent in one press; both need the network, and both wait while a voucher photo is
 * still uploading, so no photo is left off its item.
 */
export function ClaimForm({
  claim,
  categories,
  onChanged,
  onSent,
}: {
  claim: Claim;
  categories: readonly string[];
  onChanged: (claim: Claim) => void;
  onSent: (claim: Claim) => void;
}) {
  const t = useTranslations('projects.expenses');
  const te = useTranslations('common.state.error');
  const locale = useLocale() as Locale;
  const online = useOnline();
  const name = useCategoryName();
  const [note, setNote] = useState<string>();
  const [saving, setSaving] = useState(false);
  // the items whose voucher photo is still on the way, by their row
  const [uploads, setUploads] = useState<ReadonlySet<string>>(() => new Set());
  const uploading = uploads.size > 0;
  const uploadingIn = useCallback(
    (row: string) => (on: boolean) =>
      setUploads((now) => {
        if (now.has(row) === on) return now;
        const next = new Set(now);
        if (on) next.add(row);
        else next.delete(row);
        return next;
      }),
    [],
  );
  const form = useForm<ClaimFields>({
    resolver: useSchemaResolver(SCHEMA),
    defaultValues: {
      items: claim.items.length
        ? claim.items.map((i) => ({
            categoryCode: i.categoryCode,
            amount: i.amount,
            description: i.description ?? '',
            voucherFileId: i.voucherFileId ?? '',
          }))
        : [EMPTY_ROW],
    },
    reValidateMode: 'onSubmit',
  });
  const rows = useFieldArray({ control: form.control, name: 'items' });
  const typed = useWatch({ control: form.control, name: 'items' });
  // a category no longer on the project's list keeps its place on an item that already uses it
  const used = useMemo(() => claim.items.map((i) => i.categoryCode), [claim.items]);
  const options = useMemo(
    () =>
      [...categories, ...used.filter((c) => !categories.includes(c))].map((code) => ({
        value: code,
        label: name(code),
      })),
    [categories, used, name],
  );

  const save = async (values: ClaimFields) => {
    if (uploading) return;
    setNote(undefined);
    setSaving(true);
    try {
      onChanged(await saveItems(claim, itemsOf(values)));
      setNote(t('form.saved'));
    } catch (failure) {
      showFailure(form, failure, te('text'));
    } finally {
      setSaving(false);
    }
  };
  const send = async (values: ClaimFields) => {
    if (uploading) return;
    setNote(undefined);
    let kept: Claim;
    try {
      kept = await saveItems(claim, itemsOf(values));
    } catch (failure) {
      showFailure(form, failure, te('text'));
      return;
    }
    onChanged(kept);
    try {
      onSent(await sendClaim(kept.id));
    } catch (failure) {
      showFailure(form, failure, te('text'));
    }
  };

  return (
    <Form
      form={form}
      onSubmit={send}
      label={t('form.label')}
      error={form.formState.errors.root?.server?.message}
    >
      <div className="expenses-stack">
        {rows.fields.map((row, index) => (
          <ClaimRow
            key={row.id}
            row={row.id}
            uploadingIn={uploadingIn}
            form={form}
            index={index}
            claimId={claim.id}
            options={options}
            onRemove={rows.fields.length > 1 ? () => rows.remove(index) : undefined}
          />
        ))}
        <Button
          variant="secondary"
          startIcon="add"
          disabled={rows.fields.length >= MAX_CLAIM_ITEMS}
          onClick={() => rows.append(EMPTY_ROW)}
        >
          {t('form.add')}
        </Button>
        <div className="expenses-total" aria-live="polite">
          <span>{t('total')}</span>
          <strong>{taka(typedTotal(typed), locale)}</strong>
        </div>
        {note && (
          <Alert tone="success" onDismiss={() => setNote(undefined)}>
            {note}
          </Alert>
        )}
        {!online && <Text tone="muted">{t('form.offline')}</Text>}
        {uploading && <Text tone="muted">{t('form.uploading')}</Text>}
        <div className="expenses-actions">
          <Button
            variant="secondary"
            disabled={!online || uploading || form.formState.isSubmitting}
            loading={saving}
            onClick={() => void form.handleSubmit(save)()}
          >
            {t('form.save')}
          </Button>
          <FormSubmitButton variant="primary" disabled={!online || saving || uploading}>
            {t('form.send')}
          </FormSubmitButton>
        </div>
      </div>
    </Form>
  );
}

/** One item's row, told by its own key whether its voucher photo is still uploading. */
function ClaimRow({
  row,
  uploadingIn,
  ...props
}: Omit<Parameters<typeof ClaimItemRow>[0], 'onUploading'> & {
  row: string;
  uploadingIn: (row: string) => (on: boolean) => void;
}) {
  const onUploading = useMemo(() => uploadingIn(row), [uploadingIn, row]);
  return <ClaimItemRow {...props} onUploading={onUploading} />;
}
