import { formatDate, formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, ConfirmDialog, Stack, Text } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { FileImage } from '../../components/FileImage';
import {
  applicationEvidence,
  type ApplicationEvidence,
  type OfficeApplication,
  verifyEvidence,
} from './applications-api';

/** The stages in which an application of the self-reliance workflow has evidence to read. */
const EVIDENCE_STAGES = new Set(['payment', 'purchase', 'verified']);
const STATUS_TONE: Record<string, 'info' | 'success' | 'error'> = {
  submitted: 'info',
  verified: 'success',
  rejected: 'error',
};

export const evidenceKey = (id: string) => ['admin', 'applications', id, 'evidence'] as const;

/**
 * The purchase evidence of a self-reliance application on the review page: the support paid, the
 * placard with its photo, the vouchers with theirs and their total, and how the total stands to
 * the payment, which is shown and never booked. An official who sent none of it verifies it as a
 * whole, which locks it for good; then the panel says so, with nothing left to change.
 */
export function EvidencePanel({
  application: a,
  etag,
  onVerified,
}: {
  application: OfficeApplication;
  etag: string;
  onVerified: () => Promise<unknown>;
}) {
  const shown = EVIDENCE_STAGES.has(a.stage ?? '');
  const evidence = useQuery({
    queryKey: evidenceKey(a.id),
    queryFn: () => applicationEvidence(a.id),
    enabled: shown,
  });
  // a stage of the same name on another workflow has no support payment: nothing to show
  if (!shown || !evidence.data?.paid) return null;
  return <EvidenceCard evidence={evidence.data} etag={etag} onVerified={onVerified} />;
}

function EvidenceCard({
  evidence: e,
  etag,
  onVerified,
}: {
  evidence: ApplicationEvidence;
  etag: string;
  onVerified: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.evidence');
  const to = useTranslations('applications.office');
  const te = useTranslations('common.state.error');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const money = (value: string) => formatTaka(Number(value), locale);
  const verify = useMutation({
    mutationFn: () => verifyEvidence(e.applicationId, etag),
    onSuccess: async () => {
      setConfirming(false);
      await Promise.all([
        onVerified(),
        queryClient.invalidateQueries({ queryKey: evidenceKey(e.applicationId) }),
      ]);
    },
    onError: () => setConfirming(false),
  });
  const failure = verify.error
    ? verify.error instanceof ApiFailure && verify.error.status === 412
      ? to('stale')
      : verify.error instanceof ApiFailure
        ? verify.error.message
        : te('text')
    : null;
  const sent = e.placard !== null || e.vouchers.length > 0;
  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        e.mayVerify ? (
          <Button variant="primary" size="small" onClick={() => setConfirming(true)}>
            {t('verify')}
          </Button>
        ) : null
      }
    >
      <Stack gap={3}>
        {e.paid ? (
          <Text tone="muted">
            {t('paid', { amount: money(e.paid.amount), date: formatDate(e.paid.paidOn) })}
          </Text>
        ) : null}
        {e.locked ? (
          <Alert tone="success">
            {t('locked')}
            {e.verified
              ? ` ${t('verified_by', { name: e.verified.by.name, date: formatDate(e.verified.at) })}`
              : ''}
          </Alert>
        ) : null}
        {failure ? <Alert tone="error">{failure}</Alert> : null}
        {!sent ? <Text tone="muted">{t('not_sent')}</Text> : null}
        <section aria-label={t('placard')}>
          <Stack gap={1}>
            <Text>
              <strong>{t('placard')}</strong>
            </Text>
            {e.placard ? (
              <>
                <Text tone="muted">
                  {t('placard_by', {
                    name: e.placard.by.name,
                    date: formatDate(e.placard.at),
                  })}
                </Text>
                {e.placard.comment ? <Text>{e.placard.comment}</Text> : null}
                {e.placard.photos.length ? (
                  <div className="admin-visit-photos">
                    {e.placard.photos.map((id, i) => (
                      <FileImage key={id} fileId={id} alt={t('placard_photo', { number: i + 1 })} />
                    ))}
                  </div>
                ) : (
                  <Text tone="muted">{t('voucher_no_photo')}</Text>
                )}
              </>
            ) : (
              <Text tone="muted">{t('placard_none')}</Text>
            )}
          </Stack>
        </section>
        <section aria-label={t('vouchers')}>
          <Stack gap={2}>
            <Text>
              <strong>{t('vouchers')}</strong>
            </Text>
            {e.vouchers.length === 0 ? <Text tone="muted">{t('vouchers_none')}</Text> : null}
            {e.vouchers.map((v) => (
              <Stack key={v.id} gap={1}>
                <Stack direction="row" gap={1} wrap align="center">
                  <Text>{money(v.amount)}</Text>
                  <Chip tone={STATUS_TONE[v.status] ?? 'info'} size="small">
                    {t.has(`voucher_status.${v.status}` as 'voucher_status.submitted')
                      ? t(`voucher_status.${v.status}` as 'voucher_status.submitted')
                      : v.status}
                  </Chip>
                </Stack>
                {v.photos.length ? (
                  <div className="admin-visit-photos">
                    {v.photos.map((id) => (
                      <FileImage
                        key={id}
                        fileId={id}
                        alt={t('voucher_photo', { amount: money(v.amount) })}
                      />
                    ))}
                  </div>
                ) : (
                  <Text tone="muted">{t('voucher_no_photo')}</Text>
                )}
              </Stack>
            ))}
            {e.vouchers.length ? (
              <Text>
                <strong>{t('total', { amount: money(e.vouchersTotal) })}</strong>
              </Text>
            ) : null}
            {e.difference && e.vouchers.length ? (
              <Text>
                {t(`difference.${e.difference.kind}`, { amount: money(e.difference.amount) })}
              </Text>
            ) : null}
          </Stack>
        </section>
        {sent && !e.locked && !e.photosComplete ? (
          <Text tone="muted">{t('photos_pending')}</Text>
        ) : null}
      </Stack>
      <ConfirmDialog
        open={confirming}
        title={t('confirm_title')}
        message={t('confirm_message')}
        consequences={[
          ...(e.paid ? [t('confirm_expense', { amount: money(e.paid.amount) })] : []),
          t('confirm_complete'),
        ]}
        confirmLabel={t('verify')}
        pending={verify.isPending}
        onConfirm={() => verify.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Card>
  );
}
