import { formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, DescriptionList, Drawer, Stack, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import { OpenablePhoto } from '../../features/photos/OpenablePhoto';
import type { ProblemReport } from '../../features/problem-reports/problem-reports-api';
import { ReportReply, ReportText } from '../../features/problem-reports/ReportParts';
import { ReportStatus } from '../../features/problem-reports/ReportStatus';
import type { ReportMove } from './StatusDialog';

/**
 * One report in full for its reader: who sent it and when, what they wrote, the page, the app and
 * the phone it came from, its photo and its reply; the moves this reader may make now. The page
 * is shown as text, never as a link.
 */
export function ReportDetail({
  report,
  onMove,
  onClose,
}: {
  report: ProblemReport;
  onMove: (move: ReportMove) => void;
  onClose: () => void;
}) {
  const t = useTranslations('problem-reports.detail');
  const ta = useTranslations('problem-reports.admin');
  const tl = useTranslations('common.language');
  const locale = useLocale() as Locale;
  const at = (iso: string) => formatDateTime(new Date(iso), locale);
  const language = report.language === 'en' ? 'en' : 'bn';
  const moves: ReportMove[] = !report.mayManage
    ? []
    : report.status === 'new'
      ? ['in_progress', 'resolved']
      : report.status === 'in_progress'
        ? ['resolved']
        : [];
  return (
    <Drawer
      open
      title={t('title')}
      onClose={onClose}
      actions={
        moves.length > 0 ? (
          <Stack direction="row" gap={1} wrap>
            {moves.map((move) => (
              <Button
                key={move}
                variant={move === 'resolved' ? 'primary' : 'secondary'}
                onClick={() => onMove(move)}
              >
                {ta(move === 'resolved' ? 'resolve' : 'start')}
              </Button>
            ))}
          </Stack>
        ) : undefined
      }
    >
      <Stack gap={3}>
        <DescriptionList
          items={[
            { label: t('status'), value: <ReportStatus status={report.status} /> },
            {
              label: t('reporter'),
              value: `${report.reporter.name} · ${ta(reporterKind(report))}`,
            },
            { label: t('sent'), value: at(report.createdAt) },
            {
              label: t('description'),
              value: <ReportText>{report.description}</ReportText>,
            },
            { label: t('page'), value: report.pagePath ?? '' },
            { label: t('app_version'), value: report.appVersion ?? '' },
            { label: t('device'), value: report.userAgent ?? '' },
            { label: t('language'), value: tl(language) },
          ]}
        />
        {report.photo && (
          <Stack gap={1}>
            <Text tone="muted">{t('photo')}</Text>
            <OpenablePhoto
              photos={[{ fileId: report.photo.fileId, alt: t('photo_alt') }]}
              index={0}
            />
          </Stack>
        )}
        {report.resolution && (
          <ReportReply
            label={t('resolution')}
            comment={report.resolution.comment}
            footer={t('resolved_by', {
              name: report.resolution.by.name,
              time: at(report.resolution.at),
            })}
          />
        )}
      </Stack>
    </Drawer>
  );
}

/** The key of the reporter's kind under the readers' texts. */
export const reporterKind = (report: ProblemReport) =>
  report.reporter.kind === 'volunteer' ? ('kind.volunteer' as const) : ('kind.staff' as const);
