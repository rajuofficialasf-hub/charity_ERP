import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Card, Skeleton, Stack, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { HouseSummary } from '../../../api/schemas';
import './construction.css';

/**
 * How many of the houses the reader reaches stand where, in the order the work moves: without
 * people yet, ready to start, at each stage of the project, completed. A short line each, so the
 * list of houses stays near the top on a phone.
 */
export function StageCounts({ summary }: { summary: HouseSummary | undefined }) {
  const t = useTranslations('construction.office.counts');
  const locale = useLocale() as Locale;
  const rows = [
    { key: 'not_started', label: t('not_started'), count: summary?.notStarted },
    { key: 'ready', label: t('ready'), count: summary?.ready },
    ...(summary?.stages ?? []).map((s) => ({
      key: s.key,
      label: localized(s.label, locale),
      count: s.count,
    })),
    { key: 'completed', label: t('completed'), count: summary?.completed },
    // a house that ended without being built is rare, so its line stands only when there is one
    ...(summary?.notBuilt
      ? [{ key: 'not_built', label: t('not_built'), count: summary.notBuilt }]
      : []),
  ];
  return (
    <Card title={t('label')} headingLevel={3}>
      <Stack gap={3}>
        <Text tone="muted">
          {summary ? (
            t('total', { n: summary.total, count: formatCount(summary.total, locale) })
          ) : (
            <Skeleton shape="text" />
          )}
        </Text>
        <ol className="house-stages" aria-label={t('label')} aria-busy={!summary || undefined}>
          {rows.map((r) => (
            <li key={r.key} className="house-stage">
              <span>{r.label}</span>
              <span className="house-stage-count">
                {r.count === undefined ? '…' : formatCount(r.count, locale)}
              </span>
            </li>
          ))}
        </ol>
      </Stack>
    </Card>
  );
}
