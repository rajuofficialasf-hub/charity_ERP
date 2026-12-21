import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { NOT_STARTED } from '@css/shared/construction';
import { WORKERS_ASSIGNED_STAGE } from '@css/shared/projects';
import { Card, Skeleton, Stack, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { HouseSummary } from '../../../api/schemas';
import { type WorkOf, workOf } from '../../../lib/work-kind';
import './construction.css';

/**
 * How many of the houses the reader reaches stand where, in the order the work moves: without
 * people yet, ready to start, at each stage of the project, completed. Each count the list can
 * filter by is a button that narrows the list below to its houses, and shows all again on a
 * second press; a few to a row, so the list of houses stays near the top on a phone.
 */
export function StageCounts({
  work = workOf('construction'),
  summary,
  stage,
  onStage,
}: {
  /** The kind of work the counts are of. */
  work?: WorkOf;
  summary: HouseSummary | undefined;
  /** The stage the list is narrowed to now. */
  stage?: string | undefined;
  /** Narrows the list to a stage, or shows every house again. */
  onStage?: (stage: string | undefined) => void;
}) {
  const t = useTranslations('construction.office.counts');
  const locale = useLocale() as Locale;
  const w = { work: work.kind };
  const rows: { key: string; label: string; count: number | undefined; filter?: string }[] = [
    {
      key: 'not_started',
      label: t('not_started', w),
      count: summary?.notStarted,
      filter: NOT_STARTED,
    },
    { key: 'ready', label: t('ready'), count: summary?.ready, filter: WORKERS_ASSIGNED_STAGE },
    ...(summary?.stages ?? []).map((s) => ({
      key: s.key,
      label: localized(s.label, locale),
      count: s.count,
      filter: s.key,
    })),
    { key: 'completed', label: t('completed'), count: summary?.completed },
    // a house that ended without being built is rare, so its line stands only when there is one
    ...(summary?.notBuilt
      ? [{ key: 'not_built', label: t('not_built', w), count: summary.notBuilt }]
      : []),
  ];
  return (
    <Card title={t('label', w)} headingLevel={3}>
      <Stack gap={3}>
        <Text tone="muted">
          {summary ? (
            t('total', { ...w, n: summary.total, count: formatCount(summary.total, locale) })
          ) : (
            <Skeleton shape="text" />
          )}
        </Text>
        <ol className="house-stages" aria-label={t('label', w)} aria-busy={!summary || undefined}>
          {rows.map((r) => {
            const parts = (
              <>
                <span className="house-stage-name">{r.label}</span>
                <span className="house-stage-count">
                  {r.count === undefined ? '…' : formatCount(r.count, locale)}
                </span>
              </>
            );
            const filter = r.filter;
            return (
              <li key={r.key} className="house-stage-step" data-empty={r.count === 0 || undefined}>
                {filter && onStage ? (
                  <button
                    type="button"
                    className="house-stage-box"
                    aria-pressed={stage === filter}
                    onClick={() => onStage(stage === filter ? undefined : filter)}
                  >
                    {parts}
                  </button>
                ) : (
                  <div className="house-stage-box">{parts}</div>
                )}
              </li>
            );
          })}
        </ol>
      </Stack>
    </Card>
  );
}
