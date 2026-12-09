import type { ProblemReportStatus } from '@css/shared/problem-reports';
import { Chip, type ColorTone, type ExtendedIconName, Icon } from '@/ui';
import { useTranslations } from 'use-intl';

const LOOK = new Map<ProblemReportStatus, { tone: ColorTone; icon: ExtendedIconName }>([
  ['new', { tone: 'info', icon: 'bell' }],
  ['in_progress', { tone: 'warning', icon: 'hourglass' }],
  ['resolved', { tone: 'success', icon: 'success' }],
]);

/** A report's status as a chip, with its icon and its word. */
export function ReportStatus({ status }: { status: ProblemReportStatus }) {
  const t = useTranslations('problem-reports.status');
  const look = LOOK.get(status)!;
  return (
    <Chip tone={look.tone}>
      <Icon name={look.icon} size={16} />
      {t(status)}
    </Chip>
  );
}
