import type { StatusReportDecision } from '@css/shared/distribution';
import { formatDate, formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, DescriptionList, Stack, Text } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import type { OfficeApplication } from '../../api/schemas/office-applications';
import { decideReport } from './applications-api';
import { DecisionDialog } from './DecisionDialog';

type Report = NonNullable<OfficeApplication['distributionReport']>;

const TONE = {
  pending: 'warning',
  confirmed: 'error',
  declined: 'success',
  reverted: 'info',
} as const satisfies Record<Report['state'], string>;

/**
 * The death or relocation reported on the distribution day, as the office reads it: what was
 * reported, by whom and why, its decision if any, and the decisions the reader may take now,
 * each with its reason. A pending report the reader cannot decide names who will, and the person's
 * other application whose confirmed report keeps their status is named, by its number only where
 * the reader reaches it.
 */
export function DistributionReport({
  applicationId,
  report,
  decisions,
  onDecided,
}: {
  applicationId: string;
  report: Report;
  decisions: readonly StatusReportDecision[];
  onDecided: (notice: string) => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.report');
  const ts = useTranslations('distribution.status');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const [step, setStep] = useState<StatusReportDecision | null>(null);
  const decide = useMutation({
    mutationFn: ({ decision, reason }: { decision: StatusReportDecision; reason: string }) =>
      decideReport(applicationId, decision, reason),
    onSuccess: async (_, { decision }) => {
      setStep(null);
      await onDecided(t(`done.${decision}`));
    },
  });
  return (
    <Card title={t('title')} headingLevel={2}>
      <Stack gap={3}>
        <Stack direction="row" gap={2} wrap>
          <Chip tone={TONE[report.state]}>{t(`state.${report.state}`)}</Chip>
        </Stack>
        <DescriptionList
          items={[
            { label: t('status'), value: ts(report.reportedStatus) },
            ...(report.reason ? [{ label: t('reason'), value: report.reason }] : []),
            {
              label: t('reported'),
              value: t('by_on', { name: report.reportedBy, date: formatDate(report.reportedOn) }),
            },
            ...(report.decidedBy && report.decidedAt
              ? [
                  {
                    label: t('decided'),
                    value: t('by_on', {
                      name: report.decidedBy,
                      date: formatDateTime(report.decidedAt, locale),
                    }),
                  },
                ]
              : []),
            ...(report.decisionReason
              ? [{ label: t('decision_reason'), value: report.decisionReason }]
              : []),
          ]}
        />
        {report.statusKeptBy ? (
          <Alert tone="info">
            {report.statusKeptBy.applicationId && report.statusKeptBy.appNo ? (
              <span>
                {t('kept_by.named', { appNo: report.statusKeptBy.appNo })}{' '}
                <Link to={`/admin/applications/${report.statusKeptBy.applicationId}`}>
                  {t('kept_by.open')}
                </Link>
              </span>
            ) : (
              <span>{t('kept_by.unnamed')}</span>
            )}
          </Alert>
        ) : null}
        {decisions.length ? (
          <Stack direction="row" gap={2} wrap>
            {decisions.map((decision) => (
              <Button
                key={decision}
                variant={decision === 'confirm' ? 'primary' : 'secondary'}
                size="small"
                onClick={() => setStep(decision)}
              >
                {t(`action.${decision}`)}
              </Button>
            ))}
          </Stack>
        ) : report.state === 'pending' ? (
          <Text tone="muted">{t('waiting')}</Text>
        ) : null}
      </Stack>
      {step ? (
        <DecisionDialog
          title={t(`dialog.${step}`)}
          confirm={t(`action.${step}`)}
          note={t(`note.${step}`)}
          danger={step === 'confirm'}
          pending={decide.isPending}
          error={
            decide.error
              ? decide.error instanceof ApiFailure
                ? decide.error.message
                : tc('state.error.text')
              : null
          }
          onConfirm={({ reason }) => decide.mutate({ decision: step, reason: reason ?? '' })}
          onClose={() => {
            decide.reset();
            setStep(null);
          }}
        />
      ) : null}
    </Card>
  );
}
