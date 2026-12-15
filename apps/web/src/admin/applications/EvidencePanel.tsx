import { formatCount, formatDate, formatTaka } from '@css/shared/format';
import { isEvidenceStage } from '@css/shared';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, ConfirmDialog, Stack, Text } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { LoadError } from '../../components/LoadError';
import { PhotoRow } from '../../features/photos/PhotoRow';
import {
  applicationEvidence,
  type ApplicationEvidence,
  completeEvidence,
  type OfficeApplication,
  returnEvidenceItem,
  verifyEvidenceItem,
} from './applications-api';

const STATUS_TONE = { submitted: 'info', verified: 'success', rejected: 'error' } as const;

export const evidenceKey = (id: string) => ['admin', 'applications', id, 'evidence'] as const;

/** A placard or a voucher as the dialogs name it. */
type Item = { id: string; name: string };
type Decided = { by: { name: string }; at: string };
/** What the official is about to do. */
type Step = { kind: 'verify' | 'return'; item: Item } | { kind: 'complete' };
/** What was done, for the page's notice. */
export type EvidenceStep = Step['kind'];

/**
 * The purchase evidence of a self-reliance application on the review page: the support paid, the
 * placard with its photo, the vouchers with theirs and their total, and how the total stands to
 * the payment, which is shown and never booked. An official who sent none of an item verifies it,
 * which locks it, or sends it back with the reason; once everything that counts is verified, the
 * evidence is completed and the application with it.
 */
export function EvidencePanel({
  application: a,
  etag,
  onDecided,
}: {
  application: OfficeApplication;
  etag: string;
  onDecided: (step: EvidenceStep) => Promise<unknown>;
}) {
  const shown = isEvidenceStage(a.stage);
  const evidence = useQuery({
    queryKey: evidenceKey(a.id),
    queryFn: () => applicationEvidence(a.id),
    enabled: shown,
  });
  if (shown && evidence.error && !evidence.data)
    return <EvidenceFailed error={evidence.error} onRetry={() => void evidence.refetch()} />;
  // a stage of the same name on another workflow has no support payment: nothing to show
  if (!shown || !evidence.data?.paid) return null;
  return <EvidenceCard evidence={evidence.data} etag={etag} onDecided={onDecided} />;
}

/** The evidence could not be read: said in its place, so it never looks as if none was sent. */
function EvidenceFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useTranslations('applications.office.evidence');
  return (
    <Card title={t('title')} headingLevel={2}>
      <LoadError title={t('load_failed')} error={error} onRetry={onRetry} />
    </Card>
  );
}

function EvidenceCard({
  evidence: e,
  etag,
  onDecided,
}: {
  evidence: ApplicationEvidence;
  etag: string;
  onDecided: (step: EvidenceStep) => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.evidence');
  const to = useTranslations('applications.office');
  const te = useTranslations('common.state.error');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step | null>(null);
  const money = (value: string) => formatTaka(Number(value), locale);
  const decide = useMutation({
    mutationFn: ({ step: s, reason }: { step: Step; reason: string }) =>
      s.kind === 'complete'
        ? completeEvidence(e.applicationId, etag)
        : s.kind === 'verify'
          ? verifyEvidenceItem(e.applicationId, s.item.id, etag)
          : returnEvidenceItem(e.applicationId, s.item.id, etag, reason),
    // the next decision needs the version this one made, so the dialog waits for the read
    onSuccess: (_, { step: s }) =>
      Promise.all([
        onDecided(s.kind),
        queryClient.invalidateQueries({ queryKey: evidenceKey(e.applicationId) }),
      ]),
    onSettled: () => setStep(null),
  });
  const failure = decide.error
    ? decide.error instanceof ApiFailure
      ? decide.error.status === 412
        ? to('stale')
        : decide.error.message
      : te('text')
    : null;
  const sent = e.placard !== null || e.returnedPlacards.length > 0 || e.vouchers.length > 0;
  const counted = e.vouchers.filter((v) => v.status !== 'rejected');
  const ask = (kind: 'verify' | 'return', item: Item) => {
    decide.reset();
    setStep({ kind, item });
  };
  const resend = [
    ...(e.toResend.placard ? [t('resend_placard')] : []),
    ...(e.toResend.vouchers
      ? [t('resend_vouchers', { count: formatCount(e.toResend.vouchers, locale) })]
      : []),
  ];
  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        e.mayComplete ? (
          <Button
            variant="primary"
            size="small"
            onClick={() => {
              decide.reset();
              setStep({ kind: 'complete' });
            }}
          >
            {t('complete')}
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
            {e.completed
              ? ` ${t('completed_by', { name: e.completed.by.name, date: formatDate(e.completed.at) })}`
              : ''}
          </Alert>
        ) : null}
        {failure ? <Alert tone="error">{failure}</Alert> : null}
        {!sent ? <Text tone="muted">{t('not_sent')}</Text> : null}
        {!e.locked && resend.length ? (
          <Alert tone="warning">{t('waiting_resend', { items: resend.join(', ') })}</Alert>
        ) : null}
        <section aria-label={t('placard')}>
          <Stack gap={2}>
            <Text>
              <strong>{t('placard')}</strong>
            </Text>
            {e.placard ? (
              <EvidenceItem
                name={t('placard')}
                status={e.placard.verified ? 'verified' : 'submitted'}
                verified={e.placard.verified}
                returned={null}
                by={{ by: e.placard.by, at: e.placard.at }}
                comment={e.placard.comment}
                photos={e.placard.photos.map((fileId, i) => ({
                  fileId,
                  alt: t('placard_photo', { number: i + 1 }),
                }))}
                onVerify={
                  e.placard.mayVerify
                    ? () => ask('verify', { id: e.placard!.activityId, name: t('placard') })
                    : undefined
                }
                onReturn={
                  e.placard.mayReturn
                    ? () => ask('return', { id: e.placard!.activityId, name: t('placard') })
                    : undefined
                }
              />
            ) : (
              <Text tone="muted">{t('placard_none')}</Text>
            )}
            {e.returnedPlacards.map((p) => (
              <EvidenceItem
                key={p.activityId}
                name={t('placard')}
                status="rejected"
                verified={null}
                returned={p.returned}
                by={{ by: p.by, at: p.at }}
                comment={p.comment}
                photos={p.photos.map((fileId, i) => ({
                  fileId,
                  alt: t('placard_photo', { number: i + 1 }),
                }))}
              />
            ))}
          </Stack>
        </section>
        <section aria-label={t('vouchers')}>
          <Stack gap={2}>
            <Text>
              <strong>{t('vouchers')}</strong>
            </Text>
            {e.vouchers.length === 0 ? <Text tone="muted">{t('vouchers_none')}</Text> : null}
            {e.vouchers.map((v) => {
              const name = t('voucher_name', { amount: money(v.amount) });
              return (
                <EvidenceItem
                  key={v.id}
                  name={name}
                  heading={money(v.amount)}
                  status={v.status}
                  verified={v.verified}
                  returned={v.returned}
                  photos={v.photos.map((fileId) => ({
                    fileId,
                    alt: t('voucher_photo', { amount: money(v.amount) }),
                  }))}
                  onVerify={v.mayVerify ? () => ask('verify', { id: v.id, name }) : undefined}
                  onReturn={v.mayReturn ? () => ask('return', { id: v.id, name }) : undefined}
                />
              );
            })}
            {counted.length ? (
              <Text>
                <strong>{t('total', { amount: money(e.vouchersTotal) })}</strong>
              </Text>
            ) : null}
            {e.difference && counted.length ? (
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
      {step?.kind === 'complete' ? (
        <ConfirmDialog
          open
          title={t('complete_title')}
          message={t('complete_message')}
          consequences={[
            ...(e.paid ? [t('confirm_expense', { amount: money(e.paid.amount) })] : []),
            t('confirm_complete'),
            ...(resend.length ? [t('complete_without', { items: resend.join(', ') })] : []),
          ]}
          confirmLabel={t('complete')}
          pending={decide.isPending}
          onConfirm={(reason) => decide.mutate({ step, reason })}
          onCancel={() => setStep(null)}
        />
      ) : null}
      {step && step.kind !== 'complete' ? (
        <ConfirmDialog
          open
          title={t(`${step.kind}_title`, { name: step.item.name })}
          message={t(`${step.kind}_message`)}
          confirmLabel={t(step.kind)}
          {...(step.kind === 'return'
            ? { tone: 'danger' as const, reasonRequired: true, reasonLabel: t('return_reason') }
            : {})}
          pending={decide.isPending}
          onConfirm={(reason) => decide.mutate({ step, reason })}
          onCancel={() => setStep(null)}
        />
      ) : null}
    </Card>
  );
}

/** One placard or voucher: its state, who decided on it and why, its photos and its two moves. */
function EvidenceItem({
  name,
  heading,
  status,
  verified,
  returned,
  by,
  comment,
  photos,
  onVerify,
  onReturn,
}: {
  name: string;
  heading?: ReactNode;
  status: keyof typeof STATUS_TONE;
  verified: Decided | null;
  returned: (Decided & { reason: string }) | null;
  by?: Decided;
  comment?: string | null;
  photos: readonly { fileId: string; alt: string }[];
  onVerify?: () => void;
  onReturn?: () => void;
}) {
  const t = useTranslations('applications.office.evidence');
  return (
    <div role="group" aria-label={name}>
      <Stack gap={1}>
        <Stack direction="row" gap={1} wrap align="center">
          {heading ? <Text>{heading}</Text> : null}
          <Chip tone={STATUS_TONE[status]} size="small">
            {t(`voucher_status.${status}`)}
          </Chip>
          {by ? (
            <Text tone="muted">
              {t('placard_by', { name: by.by.name, date: formatDate(by.at) })}
            </Text>
          ) : null}
        </Stack>
        {comment ? <Text>{comment}</Text> : null}
        {verified ? (
          <Text tone="muted">
            {t('verified_by', { name: verified.by.name, date: formatDate(verified.at) })}
          </Text>
        ) : null}
        {returned ? (
          <>
            <Text>{t('returned_reason', { reason: returned.reason })}</Text>
            <Text tone="muted">
              {t('returned_by', { name: returned.by.name, date: formatDate(returned.at) })}
            </Text>
          </>
        ) : null}
        {photos.length ? (
          <PhotoRow photos={photos} title={name} />
        ) : (
          <Text tone="muted">{t('voucher_no_photo')}</Text>
        )}
        {onVerify || onReturn ? (
          <Stack direction="row" gap={1} wrap>
            {onVerify ? (
              <Button variant="secondary" size="small" onClick={onVerify}>
                {t('verify')}
              </Button>
            ) : null}
            {onReturn ? (
              <Button variant="text" size="small" onClick={onReturn}>
                {t('return')}
              </Button>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </div>
  );
}
