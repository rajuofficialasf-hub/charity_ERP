import type { Me } from '@css/shared/auth';
import { formatCount, formatDate, formatDateTime } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Card,
  Chip,
  type ColorTone,
  type ExtendedIconName,
  Icon,
  LinkButton,
  Skeleton,
  StatCard,
  Text,
} from '@/ui';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { CARDS_KEY, seriesCards } from '../../admin/projects/cards-api';
import { canSeeProjectOverview } from '../../admin/roles';
import { TEMPLATES_KEY, templates } from '../../admin/templates/templates-api';
import { MEDIA_KEY, mediaSummary } from '../media/media-api';
import { MY_PROJECTS_KEY, myProjects } from '../projects/my-projects-api';
import { useConstructionSets } from '../construction/use-houses';
import { useDistributionSets } from '../distribution/use-today';
import { MY_APPLICATIONS_KEY } from '../applications/applications-api';
import { ownListOf, TAB_IDS } from '../applications/own-lists';
import {
  HOME_PROJECT_STATES,
  HOME_PROJECTS_KEY,
  type HomeProjectState,
  LATEST_NOTIFICATIONS_KEY,
  latestNotifications,
  projectCount,
  runningProjects,
} from './home-api';
import { ApiFailure } from '../../api/client';
import { LoadError } from '../../components/LoadError';
import { Loaded } from './Loaded';
import { ProjectTile } from './ProjectTile';
import type { LiveWidget } from './widgets';

/** The volunteer's projects as cards: the applications used of the limit, and what comes next. */
function MyProjects() {
  const t = useTranslations('home.widget');
  const tm = useTranslations('projects.mine');
  const locale = useLocale() as Locale;
  const list = useQuery({ queryKey: MY_PROJECTS_KEY, queryFn: myProjects });
  return (
    <section className="home-projects" aria-labelledby="home-my-projects">
      <h2 id="home-my-projects" className="my-work-heading">
        {t('my_projects')}
      </h2>
      <Loaded query={list} empty={tm('empty')} isEmpty={(d) => d.length === 0}>
        {(projects) => (
          <ul className="home-project-list">
            {projects.map((p) => {
              const open = p.status !== 'closed';
              return (
                <ProjectTile
                  key={p.projectId}
                  to={`/my-projects/${p.projectId}`}
                  seed={p.projectId}
                  name={localized(p.name, locale)}
                  progress={
                    open && p.perVolunteerLimit !== null
                      ? {
                          label: t('limit_used', {
                            used: formatCount(p.applicationsCounted, locale),
                            limit: formatCount(p.perVolunteerLimit, locale),
                          }),
                          value: p.applicationsCounted,
                          max: p.perVolunteerLimit,
                        }
                      : undefined
                  }
                  line={
                    open && p.applyTo ? t('deadline', { date: formatDate(p.applyTo) }) : undefined
                  }
                >
                  {p.consentStatus === 'pending' && (
                    <Chip tone="warning" size="small">
                      <Icon name="error" size={16} />
                      {t('consent_needed')}
                    </Chip>
                  )}
                  {!open && (
                    <Chip tone="neutral" size="small">
                      {tm('closed')}
                    </Chip>
                  )}
                </ProjectTile>
              );
            })}
          </ul>
        )}
      </Loaded>
    </section>
  );
}

/** The volunteer's own applications counted by tab, each count opening its tab. */
function MyApplications() {
  const t = useTranslations('home.widget');
  const tl = useTranslations('applications.list');
  const locale = useLocale() as Locale;
  // the same queries as the own list, so the counts and the list agree
  const counts = useQueries({
    queries: TAB_IDS.map((id) => ({
      queryKey: [...MY_APPLICATIONS_KEY, id],
      queryFn: () => ownListOf(id),
    })),
  });
  const failed = counts.find((c) => c.error);
  return (
    <Card
      title={t('my_applications')}
      headingLevel={2}
      action={
        <LinkButton variant="text" to="/my-applications">
          {t('all_applications')}
        </LinkButton>
      }
    >
      {failed?.error instanceof ApiFailure && failed.error.status === 403 ? (
        // the own applications open only on a project the volunteer works on: without one the
        // server refuses, and the card says so as the own list does, not of a failure
        <Text tone="muted">{tl('no_project')}</Text>
      ) : failed ? (
        // a count that could not be read is never shown as zero
        <LoadError error={failed.error} onRetry={() => counts.forEach((c) => void c.refetch())} />
      ) : counts.some((c) => c.isPending) ? (
        <Skeleton shape="text" />
      ) : (
        <ul className="my-work-list">
          {TAB_IDS.map((id, i) => {
            const page = counts[i]!.data;
            const total = page ? (page.meta.total ?? page.data.length) : 0;
            return (
              <li key={id} className="my-work-row">
                <Link to={`/my-applications?tab=${id}`}>{tl(id)}</Link>
                <span className="my-work-muted">{formatCount(total, locale)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** A main volunteer's teams, one per project where they may build one. */
function MyTeam() {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const list = useQuery({ queryKey: MY_PROJECTS_KEY, queryFn: myProjects });
  // a closed project's team is done: nothing to change there
  const leading = (list.data ?? []).filter((p) => p.leadsTeam && p.status !== 'closed');
  if (leading.length === 0) return null;
  return (
    <Card title={t('my_team')} headingLevel={2}>
      <ul className="my-work-list">
        {leading.map((p) => (
          <li key={p.projectId}>
            <Link to={`/my-projects/${p.projectId}/team`}>
              {t('team_of', { project: localized(p.name, locale) })}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * The running projects an official works on, as cards. Who reads the overview of the projects gets
 * each card's cover, how many are approved of the target and what waits for them, from the cards
 * the projects tab already reads.
 */
function OfficialProjects({ me }: { me: Me }) {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const list = useQuery({ queryKey: HOME_PROJECTS_KEY, queryFn: runningProjects });
  const cards = useQuery({
    // the key of the projects tab's own read of every series, so the two share one answer
    queryKey: [...CARDS_KEY, 'series', null],
    queryFn: () => seriesCards(),
    enabled: canSeeProjectOverview(me),
  });
  // the card of the series whose current session this project is
  const cardOf = (projectId: string) => cards.data?.find((c) => c.current?.id === projectId);
  return (
    <section className="home-projects" aria-labelledby="home-official-projects">
      <div className="my-work-row home-projects-head">
        <h2 id="home-official-projects" className="my-work-heading">
          {t('official_projects')}
        </h2>
        <LinkButton variant="text" to="/admin/projects">
          {t('all_projects')}
        </LinkButton>
      </div>
      <Loaded query={list} empty={t('official_projects_empty')} isEmpty={(d) => d.length === 0}>
        {(projects) => (
          <ul className="home-project-list">
            {projects.map((p) => {
              const card = cardOf(p.id);
              const now = card?.current;
              const approved = now ? formatCount(now.approved, locale) : '';
              const reviews = card?.todo?.reviewsWaiting ?? 0;
              const waitlisted = card?.todo?.waitlisted ?? 0;
              return (
                <ProjectTile
                  key={p.id}
                  to={`/admin/projects/${p.id}`}
                  seed={card?.id ?? p.id}
                  coverFileId={card?.coverFileId}
                  name={t('session_name', {
                    name: localized(p.name, locale),
                    label: p.sessionLabel,
                  })}
                  progress={
                    now?.target
                      ? {
                          label: t('approved_of', {
                            approved,
                            target: formatCount(now.target, locale),
                          }),
                          value: now.approved,
                          max: now.target,
                        }
                      : undefined
                  }
                  line={
                    now && now.daysLeft !== null
                      ? t('days_left', {
                          n: now.daysLeft,
                          count: formatCount(now.daysLeft, locale),
                        })
                      : p.applyTo
                        ? t('deadline', { date: formatDate(p.applyTo) })
                        : undefined
                  }
                >
                  {reviews > 0 && (
                    <Chip tone="warning" size="small">
                      {t('reviews_waiting', { n: reviews, count: formatCount(reviews, locale) })}
                    </Chip>
                  )}
                  {waitlisted > 0 && (
                    <Chip tone="info" size="small">
                      {t('waitlisted_count', {
                        n: waitlisted,
                        count: formatCount(waitlisted, locale),
                      })}
                    </Chip>
                  )}
                </ProjectTile>
              );
            })}
          </ul>
        )}
      </Loaded>
    </section>
  );
}

/** The running projects a Procurement Team member works on, each opening its issues. */
function ProjectIssues() {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const list = useQuery({ queryKey: HOME_PROJECTS_KEY, queryFn: runningProjects });
  return (
    <Card title={t('procurement_issues')} headingLevel={2}>
      <Loaded query={list} empty={t('official_projects_empty')} isEmpty={(d) => d.length === 0}>
        {(projects) => (
          <ul className="my-work-list">
            {projects.map((p) => (
              <li key={p.id} className="my-work-row">
                <Link to={`/admin/projects/${p.id}/issues`}>
                  {t('session_name', { name: localized(p.name, locale), label: p.sessionLabel })}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Card>
  );
}

/** The icon and tone of each state's count. */
const STATE_LOOK: Record<HomeProjectState, { icon: ExtendedIconName; tone: ColorTone }> = {
  draft: { icon: 'file-edit', tone: 'neutral' },
  active: { icon: 'play', tone: 'success' },
  closing: { icon: 'hourglass', tone: 'warning' },
  closed: { icon: 'lock', tone: 'neutral' },
};

/** One count per project state, each opening the list of that state. */
function StateCount({ status }: { status: HomeProjectState }) {
  const t = useTranslations('admin.projects.status');
  const count = useQuery({
    queryKey: [...HOME_PROJECTS_KEY, 'count', status],
    queryFn: () => projectCount(status),
  });
  // a count that could not be read is never shown as zero
  if (count.error)
    return <LoadError title={t(status)} error={count.error} onRetry={() => void count.refetch()} />;
  if (count.isPending) return <Skeleton shape="stat" />;
  return (
    <StatCard
      label={t(status)}
      value={count.data}
      to={`/admin/projects?status=${status}`}
      // eslint-disable-next-line security/detect-object-injection -- a state key of a constant table
      {...STATE_LOOK[status]}
    />
  );
}

/** A Program Manager's projects by state, a card each, across the top of the home. */
export function ProjectStates() {
  const t = useTranslations('home.widget');
  return (
    <section className="my-work-states" aria-labelledby="project-states-title">
      <h2 id="project-states-title" className="my-work-sr-only">
        {t('project_states')}
      </h2>
      {HOME_PROJECT_STATES.map((s) => (
        <StateCount key={s} status={s} />
      ))}
    </section>
  );
}

function Templates() {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const list = useQuery({ queryKey: TEMPLATES_KEY, queryFn: () => templates() });
  return (
    <Card
      title={t('templates')}
      headingLevel={2}
      action={
        <LinkButton variant="text" to="/admin/templates">
          {t('open_templates')}
        </LinkButton>
      }
    >
      <Loaded query={list} empty="" isEmpty={() => false}>
        {(active) => (
          <Text>
            {t('templates_count', {
              n: active.length,
              count: formatCount(active.length, locale),
            })}
          </Text>
        )}
      </Loaded>
    </Card>
  );
}

/** The newest five notifications, unread ones marked. */
function LatestNotifications() {
  const t = useTranslations('home.widget');
  const tn = useTranslations('notifications');
  const locale = useLocale() as Locale;
  const list = useQuery({ queryKey: LATEST_NOTIFICATIONS_KEY, queryFn: latestNotifications });
  return (
    <Card
      title={t('notifications')}
      headingLevel={2}
      action={
        <LinkButton variant="text" to="/notifications">
          {t('all_notifications')}
        </LinkButton>
      }
    >
      <Loaded query={list} empty={t('notifications_empty')} isEmpty={(d) => d.length === 0}>
        {(entries) => (
          <ul className="my-work-list">
            {entries.map((n) => (
              <li key={n.id} className="my-work-row">
                <Icon name="bell" size={16} />
                {n.link ? <Link to={n.link}>{n.title}</Link> : <span>{n.title}</span>}
                {!n.readAt && (
                  <Chip tone="info" size="small">
                    {tn('unread')}
                  </Chip>
                )}
                <span className="my-work-muted">{formatDateTime(n.createdAt, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Card>
  );
}

/** The Media Team's counts and the way into their home. */
function MediaWork() {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const summary = useQuery({ queryKey: [...MEDIA_KEY, 'summary'], queryFn: mediaSummary });
  return (
    <Card
      title={t('media_work')}
      headingLevel={2}
      action={
        <LinkButton variant="text" to="/media">
          {t('open_media')}
        </LinkButton>
      }
    >
      <Loaded query={summary} empty="" isEmpty={() => false}>
        {({ overall }) => (
          <Text>
            {t('media_counts', {
              new: formatCount(overall.new, locale),
              progress: formatCount(
                overall.inProgress + overall.waitingForShooting + overall.inEditing,
                locale,
              ),
              published: formatCount(overall.published + overall.done, locale),
            })}
          </Text>
        )}
      </Loaded>
    </Card>
  );
}

/** The projects of the day's work, each opening its own page, with how much waits on it. */
function TodayProjects({
  title,
  page,
  rows,
}: {
  title: string;
  /** The last part of the page's address. */
  page: 'distribution' | 'construction';
  rows: readonly { projectId: string; count: string }[];
}) {
  const locale = useLocale() as Locale;
  // the names come from the volunteer's projects, the network's or the phone's copy
  const projects = useQuery({ queryKey: MY_PROJECTS_KEY, queryFn: myProjects });
  const nameOf = (id: string) => {
    const p = projects.data?.find((x) => x.projectId === id);
    return p ? localized(p.name, locale) : title;
  };
  return (
    <Card title={title} headingLevel={2}>
      <ul className="my-work-list">
        {rows.map((r) => (
          <li key={r.projectId} className="my-work-row">
            <Link to={`/my-projects/${r.projectId}/${page}`}>{nameOf(r.projectId)}</Link>
            <span className="my-work-muted">{r.count}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * The distribution projects whose data set the phone holds, with the count still waiting for a
 * package; nothing when the phone holds none.
 */
function TodayDistribution() {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const sets = useDistributionSets();
  if (!sets.data?.length) return null;
  return (
    <TodayProjects
      title={t('today_distribution')}
      page="distribution"
      rows={sets.data.map((s) => ({
        projectId: s.projectId,
        count: t('waiting_count', { count: formatCount(s.waiting.length, locale) }),
      }))}
    />
  );
}

/** The construction projects whose houses the phone holds; nothing when it holds none. */
function TodayConstruction() {
  const t = useTranslations('home.widget');
  const locale = useLocale() as Locale;
  const sets = useConstructionSets();
  const held = sets.data?.filter((s) => s.houses.length > 0) ?? [];
  if (!held.length) return null;
  return (
    <TodayProjects
      title={t('today_construction')}
      page="construction"
      rows={held.map((s) => ({
        projectId: s.projectId,
        count: t('houses_count', {
          n: s.houses.length,
          count: formatCount(s.houses.length, locale),
        }),
      }))}
    />
  );
}

/** One widget of the home that exists by now. */
export function LiveWidgetCard({ widget, me }: { widget: LiveWidget; me: Me }) {
  switch (widget) {
    case 'my_projects':
      return <MyProjects />;
    case 'my_team':
      return <MyTeam />;
    case 'my_applications':
      return <MyApplications />;
    case 'official_projects':
      return <OfficialProjects me={me} />;
    case 'project_states':
      return <ProjectStates />;
    case 'templates':
      return <Templates />;
    case 'media_work':
      return <MediaWork />;
    case 'notifications':
      return <LatestNotifications />;
    case 'today_distribution':
      return <TodayDistribution />;
    case 'today_construction':
      return <TodayConstruction />;
    case 'procurement_issues':
      return <ProjectIssues />;
  }
}
