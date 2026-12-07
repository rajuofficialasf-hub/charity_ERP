import { formatCount } from '@css/shared/format';
import { type Locale } from '@css/shared/i18n';
import { Card, Stack, Text } from '@/ui';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { stateLabel } from '../../../features/applications/status';
import type { AreaFilterValues } from '../../AreaFilter';
import { listQuery } from '../../list-query';
import type { DashboardFigures } from './dashboard-api';
import './dashboard.css';

interface Row {
  state: string;
  label: string;
  count: number;
}

/**
 * The applications of a session by the state they stand in, in the order the work moves through
 * the states, each with a bar of its share of the applications counted; the waitlisted and the
 * rejected stand apart under them. A count opens the session's applications list with that state
 * and the chosen area, for a reader who may open the list. A session without an application says
 * so above its zeros.
 */
export function StateFunnel({
  projectId,
  figures,
  area,
  linked,
}: {
  projectId: string;
  figures: DashboardFigures;
  area: AreaFilterValues;
  /** The reader may open the session's applications list. */
  linked: boolean;
}) {
  const t = useTranslations('admin.projects.summary.funnel');
  const ts = useTranslations('applications.status');
  const locale = useLocale() as Locale;
  const total = figures.applications;
  const row = (r: Row) => {
    const name = linked ? (
      <Link
        className="dash-funnel-name"
        to={`/admin/projects/${projectId}/applications${listQuery({ status: r.state, ...area })}`}
      >
        {r.label}
      </Link>
    ) : (
      <span className="dash-funnel-name">{r.label}</span>
    );
    return (
      <li key={r.state} className="dash-funnel-row">
        {name}
        <span className="dash-funnel-count">{formatCount(r.count, locale)}</span>
        {/* a picture of the share only; the count beside the name says it */}
        <span className="dash-funnel-track" aria-hidden="true">
          <span
            className="dash-funnel-fill"
            style={{ '--bar': `${total ? (r.count / total) * 100 : 0}%` } as CSSProperties}
          />
        </span>
      </li>
    );
  };
  return (
    <Card title={t('title')} headingLevel={3}>
      <Stack gap={3}>
        {total === 0 ? <Text tone="muted">{t('empty')}</Text> : null}
        <ol className="dash-funnel" aria-label={t('title')}>
          {figures.funnel.map((f) =>
            row({ state: f.state, label: stateLabel(ts, f.state), count: f.count }),
          )}
        </ol>
        <ul className="dash-funnel dash-funnel-beside" aria-label={t('beside')}>
          {row({
            state: 'waitlisted',
            label: stateLabel(ts, 'waitlisted'),
            count: figures.waitlisted,
          })}
          {row({ state: 'rejected', label: stateLabel(ts, 'rejected'), count: figures.rejected })}
        </ul>
      </Stack>
    </Card>
  );
}
