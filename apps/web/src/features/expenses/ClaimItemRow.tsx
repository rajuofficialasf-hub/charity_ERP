import { maxSizeOf } from '@css/shared/files';
import {
  Button,
  FileUpload,
  FormSection,
  FormSelectField,
  FormTextField,
  type SelectOption,
  type UploadState,
} from '@/ui';
import { useEffect } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { FileImage } from '../../components/FileImage';
import { useFileUpload } from '../../lib/use-file-upload';
import { amountOnly } from './amounts';
import type { ClaimFields } from './ClaimForm';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const PHOTO_LIMIT = maxSizeOf('voucher', 'image/jpeg') ?? undefined;
/** A photo in these states is not on the claim yet. */
const ON_THE_WAY: ReadonlySet<UploadState> = new Set([
  'selected',
  'compressing',
  'queued',
  'uploading',
]);

/**
 * One item of a claim: its category, its amount, its voucher photo (uploaded onto the claim at
 * once, the form told while it is still on the way) and a description, which says why when there
 * is no voucher.
 */
export function ClaimItemRow({
  form,
  index,
  claimId,
  options,
  onRemove,
  onUploading,
}: {
  form: UseFormReturn<ClaimFields>;
  index: number;
  claimId: string;
  options: readonly SelectOption[];
  /** Absent on the only item: a claim keeps one at least. */
  onRemove?: () => void;
  /** Whether this item's voucher photo is still uploading; false again once the item goes. */
  onUploading: (uploading: boolean) => void;
}) {
  const t = useTranslations('projects.expenses.form');
  const voucher = `items.${index}.voucherFileId` as const;
  const voucherId = useWatch({ control: form.control, name: voucher });
  const upload = useFileUpload({
    kind: 'voucher',
    entityType: 'expense_claim',
    entityId: claimId,
    slot: 'voucher',
    source: 'gallery',
    onUploaded: (file) => form.setValue(voucher, file.id, { shouldDirty: true }),
  });
  const uploading = upload.items.some((item) => ON_THE_WAY.has(item.state));
  useEffect(() => {
    onUploading(uploading);
  }, [uploading, onUploading]);
  useEffect(() => () => onUploading(false), [onUploading]);
  const number = index + 1;
  return (
    <FormSection title={t('item', { number })}>
      <FormSelectField
        name={`items.${index}.categoryCode`}
        label={t('category')}
        options={options}
        required
      />
      <FormTextField
        name={`items.${index}.amount`}
        label={t('amount')}
        required
        inputMode="decimal"
        maxLength={15}
        normalize={amountOnly}
      />
      {voucherId && upload.items.length === 0 ? (
        <div className="expenses-voucher">
          <FileImage fileId={voucherId} alt={t('voucher')} />
          <Button
            variant="text"
            size="small"
            onClick={() => form.setValue(voucher, '', { shouldDirty: true })}
          >
            {t('remove_voucher')}
          </Button>
        </div>
      ) : (
        <FileUpload
          label={t('voucher')}
          source="camera_or_gallery"
          accept={PHOTO_TYPES}
          maxSize={PHOTO_LIMIT}
          maxFiles={1}
          value={upload.items}
          onAdd={(files) => upload.add(files.slice(0, 1))}
          onRemove={(id) => {
            upload.remove(id);
            form.setValue(voucher, '', { shouldDirty: true });
          }}
          onRetry={upload.retry}
        />
      )}
      <FormTextField
        name={`items.${index}.description`}
        label={t('description')}
        hint={t('description_hint')}
        maxLength={500}
      />
      {onRemove && (
        <Button variant="text" size="small" startIcon="delete" onClick={onRemove}>
          {t('remove', { number })}
        </Button>
      )}
    </FormSection>
  );
}
