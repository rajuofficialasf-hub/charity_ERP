import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, ConfirmDialog, Stack, Text } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import { type StockUnit, verifyRemainder, type VolunteerStock } from './distribution-api';

/**
 * Verifies a volunteer's remaining figure as the office read it, which settles those packages:
 * the figure can no longer change, and a movement after the reading refuses the verification.
 */
export function VerifyDialog({
  projectId,
  account,
  unit = 'package',
  onClose,
  onDone,
}: {
  projectId: string;
  /** What the session sends: packages, or saplings on tree planting. */
  unit?: StockUnit;
  account: VolunteerStock & { remainder: NonNullable<VolunteerStock['remainder']> };
  onClose: () => void;
  onDone: (verified: VolunteerStock) => void;
}) {
  const t = useTranslations('distribution.office.verify_dialog');
  const to = useTranslations('distribution.office');
  const locale = useLocale() as Locale;
  const verify = useMutation({
    mutationFn: () => verifyRemainder(projectId, account.volunteerId, account.remainder.version),
    onSuccess: onDone,
  });
  const { remainder } = account;
  return (
    <ConfirmDialog
      open
      title={t('title', { name: account.volunteerName })}
      message={
        <Stack gap={1}>
          <Text>{t('figure', { count: formatCount(remainder.quantity, locale), unit })}</Text>
          {remainder.note && <Text tone="muted">{t('note', { note: remainder.note })}</Text>}
          {verify.error instanceof ApiFailure && <Alert tone="error">{verify.error.message}</Alert>}
        </Stack>
      }
      consequences={[t('settles')]}
      confirmLabel={to('verify')}
      pending={verify.isPending}
      onConfirm={() => verify.mutate()}
      onCancel={onClose}
    />
  );
}
