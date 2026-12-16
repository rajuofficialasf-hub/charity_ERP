import { formatCount, formatDateTime } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Button, Card, LinkButton, Stack, StatusChip, type StatusKey, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { IssueSet } from '../../api/schemas/sync';
import type { QueuedIssue } from '../../offline/issues-store';
import { ReportText } from '../problem-reports/ReportParts';
import { failureReason } from '../sync/failure-reason';
import { useHouseLabel } from './RaiseIssueForm';

/** A problem the phone still holds: what was told, its way to the office, and what came back. */
export function QueuedIssueCard({
  issue,
  set,
  onDrop,
}: {
  issue: QueuedIssue;
  set: IssueSet | null;
  onDrop: () => void;
}) {
  const t = useTranslations('issues.phone');
  const to = useTranslations('issues.office');
  const th = useTranslations('construction.today');
  const ta = useTranslations('applications.sync');
  const te = useTranslations('errors');
  const tc = useTranslations('sync.centre');
  const locale = useLocale() as Locale;
  const houseLabel = useHouseLabel();
  const type = set?.types.find((x) => x.code === issue.typeCode);
  const house = set?.houses.find((h) => h.applicationId === issue.applicationId);
  const aboutHouse = house ? houseLabel(house) : null;
  const about = issue.applicationId ? aboutHouse : to('no_application');
  const { photosRefused, photosWaiting } = issue;
  const chips: { status: StatusKey; label: string }[] = [];
  if (issue.state !== 'synced')
    chips.push({ status: `sync_${issue.state}`, label: ta(issue.state) });
  if (photosRefused.length)
    chips.push({
      status: 'sync_failed',
      label: th('photos_refused', {
        n: photosRefused.length,
        count: formatCount(photosRefused.length, locale),
      }),
    });
  if (photosWaiting)
    chips.push({
      status: 'photo_pending',
      label: th('photos_waiting', {
        n: photosWaiting,
        count: formatCount(photosWaiting, locale),
      }),
    });
  return (
    <Card title={type ? localized(type.label, locale) : issue.typeCode} headingLevel={3}>
      <Stack gap={1}>
        <Stack direction="row" gap={1} wrap>
          {chips.map((c) => (
            <StatusChip key={c.label} status={c.status} label={c.label} />
          ))}
        </Stack>
        {about ? <Text tone="muted">{about}</Text> : null}
        {issue.description ? (
          <ReportText>{issue.description}</ReportText>
        ) : (
          <Text tone="muted">{t('no_words')}</Text>
        )}
        <Text tone="muted" size="small">
          {tc('saved_at', { time: formatDateTime(issue.createdAt, locale) })}
        </Text>
        {photosRefused.map((p) => (
          <div key={p.id}>
            <Text size="small" tone="error">
              {th('photo_refused', {
                reason: failureReason(te, p.failureCode, null, ta('failed')),
              })}
            </Text>
            <LinkButton variant="text" startIcon="camera" to={`?retake=${p.id}`}>
              {tc('refused.retake')}
            </LinkButton>
          </div>
        ))}
        {issue.state === 'failed' ? (
          <div>
            <Text size="small" tone="error">
              {t('refused', {
                reason: failureReason(te, issue.failureCode, issue.failureParams, ta('failed')),
              })}
            </Text>
            <Button variant="text" size="small" onClick={onDrop}>
              {t('drop')}
            </Button>
          </div>
        ) : null}
      </Stack>
    </Card>
  );
}
