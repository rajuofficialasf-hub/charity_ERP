import { formatCount, formatDate, formatTaka } from '@css/shared/format';
import { isEvidenceStage } from '@css/shared';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, ConfirmDialog, Stack, Text } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { LoadError } from '../../components/LoadError';
import { workOfRecord } from '../../lib/work-kind';
import { PhotoRow } from '../../features/photos/PhotoRow';
import {
  applicationEvidence,
  type ApplicationEvidence,
  closeNotInstalled,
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
type Step =
  { kind: 'verify' | 'return'; item: Item } | { kind: 'complete' } | { kind: 'not_installed' };
/** What was done, for the page's notice. */
export type EvidenceStep = Step['kind'];

/**
 * The evidence of an application on the review page. A self-reliance family's purchase: the
 * support paid, the placard with its photo, the vouchers with theirs and their total, and how the
 * total stands to the payment, which is shown and never booked. A tube well's vouchers from its
 * first advance on, with how the verified ones stand to the advances: the actual expense, the
 * money to come back, or the advance still to send before the work completes. An official who
 * sent none of an item verifies it, which locks it, or sends it back with the reason; once
 * everything that counts is verified, the evidence is completed and the application with it. A
 * tube well whose work stopped is closed as not installed, with a reason.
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
  // a tube well takes vouchers from its first advance on
  const tubeWell = workOfRecord(a)?.kind === 'tube_well';
  const shown = tubeWell ? a.stage !== null : isEvidenceStage(a.stage);
  const evidence = useQuery({
    queryKey: evidenceKey(a.id),
    queryFn: () => applicationEvidence(a.id),
    enabled: shown,
  });
  if (shown && evidence.error && !evidence.data)
    return <EvidenceFailed error={evidence.error} onRetry={() => void evidence.refetch()} />;
  // a stage of the same name on another workflow has no support payment: nothing to show
  if (!shown || !evidence.data || !(tubeWell || evidence.data.paid)) return null;
  return (
    <EvidenceCard evidence={evidence.data} tubeWell={tubeWell} etag={etag} onDecided={onDecided} />
  );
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
  tubeWell,
  etag,
  onDecided,
}: {
  evidence: ApplicationEvidence;
  /** The vouchers of a tube well, settled against its advances, with no placard. */
  tubeWell: boolean;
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
        : s.kind === 'not_installed'
          ? closeNotInstalled(e.applicationId, etag, reason)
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
        : // a short advance says what more to send, in the page's own words
          decide.error.code === 'payment.advance_short' && decide.error.params?.amount
          ? t('settlement.short_refused', { amount: money(decide.error.params.amount) })
          : decide.error.message
      : te('text')
    : null;
  const settlement = e.settlement ?? null;
  const waiting = e.vouchers.filter((v) => v.status === 'submitted').length;
  const sent = e.placard !== null || e.returnedPlacards.length > 0 || e.vouchers.length > 0;
  const counted = e.vouchers.filter((v) => v.status !== 'rejected');
  // a photo still on its way, of the placard or a voucher that counts; a placard or voucher sent
  // back waits for the volunteer, not for a photo
  const missingPhoto =
    (e.placard !== null && e.placard.photos.length === 0) ||
    counted.some((v) => v.photos.length === 0);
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
  const start = (kind: 'complete' | 'not_installed') => {
    decide.reset();
    setStep({ kind });
  };
  return (
    <Card
      title={tubeWell ? t('title_tube_well') : t('title')}
      headingLevel={2}
      action={
        e.mayComplete || e.mayCloseNotInstalled ? (
          <Stack direction="row" gap={1} wrap>
            {e.mayCloseNotInstalled ? (
              <Button variant="secondary" size="small" onClick={() => start('not_installed')}>
                {t('not_installed')}
              </Button>
            ) : null}
            {e.mayComplete ? (
              <Button variant="primary" size="small" onClick={() => start('complete')}>
                {tubeWell ? t('complete_tube_well') : t('complete')}
              </Button>
            ) : null}
          </Stack>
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
        {settlement ? <Settlement settlement={settlement} /> : null}
        {tubeWell && !e.locked && !e.mayComplete && waiting && e.stage === 'voucher_submitted' ? (
          <Text tone="muted">{t('waiting_vouchers', { count: formatCount(waiting, locale) })}</Text>
        ) : null}
        {!sent && !tubeWell ? <Text tone="muted">{t('not_sent')}</Text> : null}
        {!e.locked && resend.length ? (
          <Alert tone="warning">{t('waiting_resend', { items: resend.join(', ') })}</Alert>
        ) : null}
        {tubeWell ? null : (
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
        )}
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
        {sent && !e.locked ? (
          missingPhoto ? (
            <Text tone="muted">{t('photos_pending')}</Text>
          ) : waiting === 0 ? (
            <Text tone="muted">{t('nothing_waiting')}</Text>
          ) : null
        ) : null}
      </Stack>
      {step?.kind === 'complete' ? (
        <ConfirmDialog
          open
          title={tubeWell ? t('complete_title_tube_well') : t('complete_title')}
          message={tubeWell ? t('complete_message_tube_well') : t('complete_message')}
          consequences={[
            ...(e.paid ? [t('confirm_expense', { amount: money(e.paid.amount) })] : []),
            ...(settlement
              ? [
                  t('confirm_settle', { amount: money(settlement.actualExpense) }),
                  ...(Number(settlement.returned) > 0
                    ? [t('confirm_return', { amount: money(settlement.returned) })]
                    : []),
                ]
              : []),
            t('confirm_complete'),
            ...(resend.length ? [t('complete_without', { items: resend.join(', ') })] : []),
          ]}
          confirmLabel={tubeWell ? t('complete_tube_well') : t('complete')}
          pending={decide.isPending}
          onConfirm={(reason) => decide.mutate({ step, reason })}
          onCancel={() => setStep(null)}
        />
      ) : null}
      {step?.kind === 'not_installed' ? (
        <ConfirmDialog
          open
          title={t('not_installed_title')}
          message={t('not_installed_message')}
          confirmLabel={t('not_installed')}
          tone="danger"
          reasonRequired
          reasonLabel={t('not_installed_reason')}
          pending={decide.isPending}
          onConfirm={(reason) => decide.mutate({ step, reason })}
          onCancel={() => setStep(null)}
        />
      ) : null}
      {step && (step.kind === 'verify' || step.kind === 'return') ? (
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

/**
 * How a tube well's verified vouchers stand to its advances: the figures, and the advance still to
 * send while the vouchers pass them, or that the settlement is booked.
 */
function Settlement({
  settlement: s,
}: {
  settlement: NonNullable<ApplicationEvidence['settlement']>;
}) {
  const t = useTranslations('applications.office.evidence.settlement');
  const locale = useLocale() as Locale;
  const money = (value: string) => formatTaka(Number(value), locale);
  const figures = [
    { key: 'advances', amount: s.advances },
    { key: 'verified', amount: s.verified },
    { key: 'actual_expense', amount: s.actualExpense },
    { key: 'returned', amount: s.returned },
  ] as const;
  return (
    <Stack gap={2}>
      <ul className="money-figures" aria-label={t('label')}>
        {figures.map((f) => (
          <li key={f.key}>
            <Text tone="muted">{t(f.key)}</Text>
            <strong>{money(f.amount)}</strong>
          </li>
        ))}
      </ul>
      {s.settled ? (
        <Alert tone="success">{t('settled')}</Alert>
      ) : Number(s.short) > 0 ? (
        <Alert tone="warning">{t('short', { amount: money(s.short) })}</Alert>
      ) : null}
    </Stack>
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
