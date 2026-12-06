import { formatCount, formatDate, isoDateInDhaka } from '@css/shared/format';
import { type Locale } from '@css/shared/i18n';
import { Alert, Card, Stack, Text, Timeline, type TimelineStep } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { Project } from '../projects-api';
import { sessionStage, type Stage, STAGES } from '../stage';

/**
 * The summary's strip of the session's stages with the dates the record keeps, the current one
 * marked; under it the days left to apply while the window is open, which only the holders of the
 * overview are told. A cancelled session says so instead.
 */
export function SessionProgress({
  project: p,
  daysLeft: left,
}: {
  project: Project;
  /** The days left to apply, as the session's counts give them. */
  daysLeft: number | null | undefined;
}) {
  const t = useTranslations('admin.projects.summary');
  const locale = useLocale() as Locale;
  const today = isoDateInDhaka(new Date());
  const stage = sessionStage(p.status, p.applyTo, today);
  if (!stage)
    return (
      <Card title={t('stages')} headingLevel={3}>
        <Alert tone="info">{t('cancelled')}</Alert>
      </Card>
    );
  const at = STAGES.indexOf(stage);
  const window =
    p.applyFrom && p.applyTo
      ? t('window', { from: formatDate(p.applyFrom), to: formatDate(p.applyTo) })
      : undefined;
  const timeOf = (s: Stage): string | undefined => {
    if (s === 'open') {
      if (stage === 'open' && p.applyFrom && today < p.applyFrom)
        return t('starts', { date: formatDate(p.applyFrom) });
      return window;
    }
    if (s === 'ended') return p.applyTo ? formatDate(p.applyTo) : undefined;
    if (s === 'closed') return p.closedAt ? formatDate(p.closedAt) : undefined;
    return undefined;
  };
  const steps: TimelineStep[] = STAGES.map((s, i) => ({
    id: s,
    title: t(`stage.${s}`),
    time: timeOf(s),
    status: i < at ? 'done' : i === at ? 'current' : 'upcoming',
  }));
  const daysLeft = stage === 'open' ? left : null;
  return (
    <Card title={t('stages')} headingLevel={3}>
      <Stack gap={3}>
        <Timeline label={t('stages')} steps={steps} orientation="horizontal" />
        {daysLeft !== null && daysLeft !== undefined && (
          <Text tone="muted">
            {daysLeft === 0
              ? t('last_day')
              : daysLeft === 1
                ? t('one_day_left')
                : t('days_left', { days: formatCount(daysLeft, locale) })}
          </Text>
        )}
      </Stack>
    </Card>
  );
}
