import type { IssueStatus as Status } from '@css/shared/issues';
import { Chip, type ColorTone, type ExtendedIconName, Icon } from '@/ui';
import { useTranslations } from 'use-intl';

const LOOK = new Map<Status, { tone: ColorTone; icon: ExtendedIconName }>([
  ['new', { tone: 'info', icon: 'bell' }],
  ['in_progress', { tone: 'warning', icon: 'hourglass' }],
  ['resolved', { tone: 'success', icon: 'success' }],
]);

/** An issue's status as a chip, with its icon and its word. */
export function IssueStatus({ status }: { status: Status }) {
  const t = useTranslations('issues.status');
  const look = LOOK.get(status)!;
  return (
    <Chip tone={look.tone}>
      <Icon name={look.icon} size={16} />
      {t(status)}
    </Chip>
  );
}
