import { type Locale, localized } from '@css/shared/i18n';
import { Alert, Card, Skeleton } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useAuth } from '../../lib/auth';
import { hasComponent } from '../../lib/components-on';
import type { AreaFilterValues } from '../AreaFilter';
import {
  canSeeAccounts,
  canSeeAlerts,
  canSeeApplications,
  canSeeDashboard,
  canSeeProjectOverview,
} from '../roles';
import { CARDS_KEY, seriesDetail, sessionSummary } from './cards-api';
import { StockTable } from './distribution/StockTable';
import { useFramedSession } from './frame/session-context';
import { ProjectFacts } from './ProjectFacts';
import { AlertsSection } from './summary/AlertsSection';
import { AreaTable } from './summary/AreaTable';
import { BudgetSection } from './summary/BudgetSection';
import { DASHBOARD_STALE_MS, dashboardFigures, dashboardKey } from './summary/dashboard-api';
import { DashboardFilters } from './summary/DashboardFilters';
import { DistributionFigures } from './summary/DistributionFigures';
import { ProgressCards } from './summary/ProgressCards';
import { SessionProgress } from './summary/SessionProgress';
import { StateFunnel } from './summary/StateFunnel';
import { VolunteerTable } from './summary/VolunteerTable';

const AREA_KEYS = ['divisionId', 'districtId', 'upazilaId', 'unionId'] as const;

/** The server refuses the dashboard to this reader, or they hold no area of the session. */
const refused = (error: unknown) =>
  error instanceof ApiFailure && (error.status === 403 || error.status === 404);

/**
 * The summary tab of a session, inside the session's frame (`frame/ProjectFrame.tsx`), which
 * reads the session and draws its header, its actions and its tabs. It is the session's dashboard
 * (docs/ui/SCREENS.md, "Project dashboard"), progress first: the strip of the stages, the filters
 * (the session among its project's sessions, and the area, kept in the address), the whole
 * session's progress for the holders of the overview, then for a reader of the dashboard the
 * figures inside their reach and the chosen area (the applications by state, the distribution,
 * the budget for who reads the account, the table per area, the volunteers and the stock account
 * of a session that distributes), and last the facts of the session. A draft shows its stages
 * and its facts only; a reader the server refuses the dashboard keeps the part above it.
 */
export function ProjectOverviewPage() {
  const { me } = useAuth();
  const t = useTranslations('admin.projects');
  const ts = useTranslations('admin.projects.summary');
  const tk = useTranslations('distribution.stock');
  const locale = useLocale() as Locale;
  const session = useFramedSession();
  const [params, setParams] = useSearchParams();
  const p = session?.project;
  const started = Boolean(p) && p?.status !== 'draft';
  const overview = Boolean(me && canSeeProjectOverview(me));
  const reads = Boolean(me && canSeeDashboard(me)) && started;
  const area: AreaFilterValues = Object.fromEntries(
    AREA_KEYS.flatMap((key) => {
      const id = params.get(key);
      return id ? [[key, id]] : [];
    }),
  );
  const summary = useQuery({
    queryKey: [...CARDS_KEY, 'session-summary', p?.id],
    queryFn: () => sessionSummary(p!.id),
    enabled: overview && Boolean(p),
  });
  // the sessions of the same project, read with the cover by the frame under the same key
  const series = useQuery({
    queryKey: [...CARDS_KEY, 'series-detail', p?.seriesId],
    queryFn: () => seriesDetail(p!.seriesId!),
    enabled: overview && Boolean(p?.seriesId),
  });
  const figures = useQuery({
    queryKey: [...dashboardKey(p?.id ?? ''), 'figures', area],
    queryFn: () => dashboardFigures(p!.id, area),
    enabled: reads,
    // another area keeps the figures on the page until its own arrive; another session does not
    placeholderData: (previous) => (previous?.projectId === p?.id ? previous : undefined),
    staleTime: DASHBOARD_STALE_MS,
  });
  if (!p || !me) return null;
  const setArea = (next: AreaFilterValues) => {
    const out = new URLSearchParams(params);
    for (const key of AREA_KEYS) {
      // eslint-disable-next-line security/detect-object-injection -- a fixed list of filter keys
      const id = next[key];
      if (id) out.set(key, id);
      else out.delete(key);
    }
    setParams(out, { replace: true });
  };
  // a session that gives things out, a Qurbani session's meat included
  const distributes = hasComponent(p, 'distribution');
  const dashboard = figures.data;
  const view = `${p.id}|${JSON.stringify(area)}`;
  return (
    <>
      <DocumentTitle
        title={t('detail.heading', { name: localized(p.name, locale), label: p.sessionLabel })}
      />
      <h2 className="app-sr-only">{t('frame.tab.summary')}</h2>
      <SessionProgress project={p} daysLeft={summary.data?.daysLeft} />
      <DashboardFilters
        projectId={p.id}
        sessions={series.data?.sessions ?? []}
        area={reads && !refused(figures.error) ? area : undefined}
        onArea={setArea}
      />
      {started && summary.data && (
        <ProgressCards projectId={p.id} counts={summary.data} distributes={distributes} />
      )}
      {started && summary.isPending && overview && <Skeleton shape="card" />}
      {started && summary.error && (
        <Card title={ts('progress')} headingLevel={3}>
          <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
        </Card>
      )}
      {reads && figures.isPending && <Skeleton shape="card" count={2} />}
      {reads && figures.error && !refused(figures.error) && (
        <Card title={ts('funnel.title')} headingLevel={3}>
          <LoadError error={figures.error} onRetry={() => void figures.refetch()} />
        </Card>
      )}
      {reads && dashboard && (
        <>
          {dashboard.reach === 'area' && <Alert tone="info">{ts('own_area')}</Alert>}
          <StateFunnel
            projectId={p.id}
            figures={dashboard}
            area={area}
            // the figures of the area before stay until the chosen one's arrive: meanwhile their
            // counts lead nowhere, since a link would open the list of the other area
            linked={canSeeApplications(me) && !figures.isPlaceholderData}
          />
          {dashboard.distribution && (
            <DistributionFigures approved={dashboard.approved} figures={dashboard.distribution} />
          )}
          {canSeeAlerts(me) && <AlertsSection projectId={p.id} />}
          {canSeeAccounts(me) && (
            <BudgetSection
              projectId={p.id}
              narrowed={dashboard.reach === 'area' || Object.keys(area).length > 0}
            />
          )}
          <AreaTable
            key={`areas|${view}`}
            projectId={p.id}
            area={area}
            distributes={Boolean(dashboard.distribution)}
          />
          <VolunteerTable
            key={`volunteers|${view}`}
            projectId={p.id}
            area={area}
            counts={dashboard.volunteers}
            distributes={Boolean(dashboard.distribution)}
          />
          {dashboard.distribution && <StockTable projectId={p.id} title={tk('title')} />}
        </>
      )}
      <Card title={ts('facts')} headingLevel={3}>
        <ProjectFacts project={p} />
      </Card>
    </>
  );
}
