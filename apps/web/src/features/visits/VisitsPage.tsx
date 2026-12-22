import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { APPLICATION_KIND_LIST } from '@css/shared/projects';
import { Card, Chip, EmptyState, LinkButton, Skeleton, Text } from '@/ui';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import type { QueuedVisit } from '../../offline/visits-store';
import { useReferenceName } from '../expenses/expenses-api';
import { useProjectQueuedVisits, useVisitSet } from './visits-api';
import { type VisitApplication, VISIT_TONE, visitDue, visitState } from './visit-state';
import './visits.css';

/**
 * The tree planting applications given to the volunteer that wait for their field visit, as the
 * phone holds them: each with its kind, place and the saplings asked, where its visit stands and
 * the way to make it, also without network.
 */
export function VisitsPage() {
  const t = useTranslations('projects.visits');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <VisitList />
        </>
      )}
    </AccountPage>
  );
}

function VisitList() {
  const { projectId = '' } = useParams();
  const t = useTranslations('projects.visits');
  const tm = useTranslations('projects.mine');
  const set = useVisitSet(projectId);
  const queued = useProjectQueuedVisits(projectId);
  if (set.isPending || queued.isPending) return <Skeleton shape="card" />;
  const rows = set.data?.applications ?? [];
  return (
    <div className="visits-page">
      <Link to={`/my-projects/${projectId}`}>{tm('back')}</Link>
      <Text tone="muted">{t('intro')}</Text>
      {rows.length === 0 ? (
        <EmptyState icon="folder" title={t('empty')} />
      ) : (
        rows.map((a) => (
          <VisitCard
            key={a.applicationId}
            projectId={projectId}
            application={a}
            queued={queued.data ?? []}
          />
        ))
      )}
    </div>
  );
}

function VisitCard({
  projectId,
  application: a,
  queued,
}: {
  projectId: string;
  application: VisitApplication;
  queued: readonly QueuedVisit[];
}) {
  const t = useTranslations('projects.visits');
  const locale = useLocale() as Locale;
  const kindName = useReferenceName(APPLICATION_KIND_LIST);
  const state = visitState(a, queued);
  const due = visitDue(state);
  return (
    <Card
      title={a.beneficiaryName ?? a.appNo ?? ''}
      icon="map-pin"
      action={<Chip tone={VISIT_TONE[state]}>{t(`state.${state}`)}</Chip>}
    >
      <div className="visits-stack">
        <Text tone="muted">
          {[a.appNo, a.kindCode ? kindName(a.kindCode) : null, a.village]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {a.requestedUnits !== null ? (
          <Text>{t('asked', { count: formatCount(a.requestedUnits, locale) })}</Text>
        ) : null}
        <LinkButton
          variant={due ? 'primary' : 'secondary'}
          to={`/my-projects/${projectId}/visits/${a.applicationId}`}
        >
          {due ? t('open') : t('read')}
        </LinkButton>
      </div>
    </Card>
  );
}
