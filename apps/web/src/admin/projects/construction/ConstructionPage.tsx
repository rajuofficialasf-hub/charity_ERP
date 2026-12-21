import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Alert, Stack, Text } from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../../components/DocumentTitle';
import { LoadError } from '../../../components/LoadError';
import { useAuth } from '../../../lib/auth';
import { ForbiddenContent } from '../../AdminLayout';
import { APPLICATIONS_KEY } from '../../applications/applications-api';
import { canListProjects } from '../../roles';
import { useFramedSession } from '../frame/session-context';
import { useTabView } from '../../use-tab-view';
import { type House, HOUSE_FILTER_KEYS, housesKey, houseSummary } from './construction-api';
import { HouseTable } from './HouseTable';
import { StageCounts } from './StageCounts';
import { type RefusedHouse, WorkersDialog } from './WorkersDialog';
import { workOf } from '../../../lib/work-kind';

/** What giving several houses their people did. */
interface Outcome {
  done: number;
  refused: { house: House; code: string | null }[];
}

/**
 * The construction tab of a session that builds houses, or the tube well tab of a safe water
 * session: how many approved houses, or tube wells, stand at each stage, and the list of them
 * with their people (a house has two, a tube well a paid volunteer at most). Ticked ones are
 * given their people in one go; the houses the server refuses are named with the reason and stay
 * ticked, unless somebody changed them in between. The server decides what the reader sees and may do, by area.
 */
export function ConstructionPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const session = useFramedSession();
  const t = useTranslations('construction.office');
  const te = useTranslations('errors');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const allowed = Boolean(me && canListProjects(me));
  const summary = useQuery({
    queryKey: [...housesKey(projectId), 'summary'],
    queryFn: () => houseSummary(projectId),
    enabled: allowed,
  });
  const view = useTabView(HOUSE_FILTER_KEYS);
  // the ticked houses, kept across the pages of one view: another filter or search chooses again
  const [chosen, setChosen] = useState<ReadonlyMap<string, House>>(new Map());
  const shown = JSON.stringify([view.filters, view.q]);
  const [tickedView, setTickedView] = useState(shown);
  if (tickedView !== shown) {
    setTickedView(shown);
    setChosen(new Map());
  }
  const [assigning, setAssigning] = useState<House[] | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  if (!me) return null;
  if (!allowed) return <ForbiddenContent />;
  const name = session ? localized(session.project.name, locale) : '';
  const work = workOf(session?.project.workflowKey);
  const s = summary.data;
  const count = (value: number) => formatCount(value, locale);

  const finish = (houses: House[], result: { done: number; refused: RefusedHouse[] }) => {
    const refused = result.refused.flatMap((r) => {
      const house = houses.find((h) => h.id === r.id);
      return house ? [{ house, code: r.code }] : [];
    });
    setAssigning(null);
    setOutcome({ done: result.done, refused });
    // a house somebody changed in between is ticked again from the list, which reads it afresh: the
    // version held here may be of a page no longer on the screen
    const retry = refused.filter((r) => r.code !== 'conflict.stale_version');
    setChosen(new Map(retry.map((r) => [r.house.id, r.house])));
    void queryClient.invalidateQueries({ queryKey: housesKey(projectId) });
    void queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
  };
  const reason = (code: string | null) =>
    code && te.has(code as never) ? te(code as never) : tc('state.error.text');

  return (
    <>
      <DocumentTitle title={t('title', { name, work: work.kind })} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('title', { name, work: work.kind })}</h2>
      {outcome ? (
        <Alert
          tone={outcome.refused.length ? 'warning' : 'success'}
          onDismiss={() => setOutcome(null)}
        >
          <Stack gap={1}>
            {outcome.done ? (
              <span>{t('done', { count: count(outcome.done), work: work.kind })}</span>
            ) : null}
            {outcome.refused.length ? (
              <span>{t('refused', { count: count(outcome.refused.length), work: work.kind })}</span>
            ) : null}
            {outcome.refused.map(({ house, code }) => (
              <Text key={house.id} size="small">
                {t('refused_row', {
                  house: house.beneficiaryName ?? house.appNo ?? t('unnamed'),
                  reason: reason(code),
                })}
              </Text>
            ))}
          </Stack>
        </Alert>
      ) : null}
      {summary.error ? (
        <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
      ) : (
        <StageCounts
          work={work}
          summary={s}
          stage={view.filters.stage}
          onStage={(stage) => view.change({ stage })}
        />
      )}
      <HouseTable
        work={work}
        projectId={projectId}
        view={view}
        summary={s}
        chosen={chosen}
        onChoose={setChosen}
        onAssign={setAssigning}
      />
      {assigning ? (
        <WorkersDialog
          work={work}
          projectId={projectId}
          houses={assigning}
          onClose={() => setAssigning(null)}
          onDone={(result) => finish(assigning, result)}
        />
      ) : null}
    </>
  );
}
