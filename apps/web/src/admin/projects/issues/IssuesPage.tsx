import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  ISSUE_ENTITY,
  ISSUE_PERSON_FILTERS,
  ISSUE_PHOTO,
  ISSUE_STATUS_FILTERS,
} from '@css/shared/issues';
import { Alert, Button, FilterBar, SelectField, Stack, Tabs } from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import type { IssueSummary } from '../../../api/schemas';
import { DocumentTitle } from '../../../components/DocumentTitle';
import { LoadError } from '../../../components/LoadError';
import {
  type IssueDetail as IssueRecord,
  ISSUES_KEY,
  type IssueStatusFilter,
  issueSummary,
} from '../../../features/issues/issues-api';
import { IssueDetail, type IssueMove } from '../../../features/issues/IssueDetail';
import { type IssueOutcome, TextStepDialog } from '../../../features/issues/IssueSteps';
import { IssueTable } from '../../../features/issues/IssueTable';
import { useAuth } from '../../../lib/auth';
import { buildsHouses } from '../../../lib/work-kind';
import { ForbiddenContent } from '../../AdminLayout';
import { PhotosDialog } from '../../PhotosDialog';
import { canListProjects } from '../../roles';
import { useFramedSession } from '../frame/session-context';
import { AssignDialog, RaiseDialog } from './IssueDialogs';

const statusOf = (text: string | null): IssueStatusFilter =>
  ISSUE_STATUS_FILTERS.find((s) => s === text) ?? 'open';

/** The order of the tabs: what still waits first. */
const TABS: readonly IssueStatusFilter[] = ['open', 'new', 'in_progress', 'resolved'];

const countOf = (counts: IssueSummary['counts'], status: IssueStatusFilter) => {
  if (status === 'open') return counts.new + counts.in_progress;
  if (status === 'new') return counts.new;
  return status === 'in_progress' ? counts.in_progress : counts.resolved;
};

/**
 * The issue log of a session: what still waits, what is new, what somebody works on and what was
 * solved, by type and by the reader's own part. An issue opens in full beside the list, named by
 * the address (a notice and the home link there), where it is given to a person, solved or opened
 * again. The server decides the rows and the steps.
 */
export function IssuesPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const session = useFramedSession();
  const t = useTranslations('issues');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [move, setMove] = useState<{ move: IssueMove; issue: IssueRecord } | null>(null);
  const [raising, setRaising] = useState(false);
  const [outcome, setOutcome] = useState<IssueOutcome | null>(null);
  const allowed = Boolean(me && canListProjects(me));
  const summary = useQuery({
    queryKey: [...ISSUES_KEY, projectId, 'summary'],
    queryFn: () => issueSummary(projectId),
    enabled: allowed,
  });
  if (!me) return null;
  if (!allowed) return <ForbiddenContent />;

  const name = session ? localized(session.project.name, locale) : '';
  const openId = params.get('issue');
  const status = statusOf(params.get('status'));
  const typeCode = params.get('type') ?? undefined;
  const person = ISSUE_PERSON_FILTERS.find((p) => p === params.get('person'));
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  /** Changes the view in the address; another filter starts at the first page. */
  const change = (patch: Record<string, string | undefined>) =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        if (!('issue' in patch) && !('page' in patch)) next.delete('page');
        for (const [key, value] of Object.entries(patch))
          if (value) next.set(key, value);
          else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const finish = (result: IssueOutcome) => {
    setMove(null);
    setOutcome(result);
  };
  const types = summary.data?.types ?? [];
  const typeName = (code: string) => {
    const type = types.find((x) => x.code === code);
    return type ? localized(type.label, locale) : code;
  };
  const mayRaise = Boolean(summary.data?.mayRaise);
  const activeFilters = [
    ...(typeCode
      ? [
          {
            id: 'type',
            label: `${t('office.filter.type')}: ${typeName(typeCode)}`,
            onRemove: () => change({ type: undefined }),
          },
        ]
      : []),
    ...(person
      ? [
          {
            id: 'person',
            label: t(`office.person.${person}`),
            onRemove: () => change({ person: undefined }),
          },
        ]
      : []),
  ];

  return (
    <>
      <DocumentTitle title={t('office.title', { name })} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('office.title', { name })}</h2>
      {summary.error && <LoadError error={summary.error} onRetry={() => void summary.refetch()} />}
      <Stack gap={2}>
        {mayRaise && (
          <div>
            <Button startIcon="add" onClick={() => setRaising(true)}>
              {t('office.raise')}
            </Button>
          </div>
        )}
        <FilterBar
          activeFilters={activeFilters}
          onClearFilters={() => change({ type: undefined, person: undefined })}
        >
          <>
            <SelectField
              label={t('office.filter.type')}
              value={typeCode ?? ''}
              options={types.map((x) => ({ value: x.code, label: localized(x.label, locale) }))}
              onChange={(value) => change({ type: value || undefined })}
            />
            <SelectField
              label={t('office.filter.person')}
              value={person ?? ''}
              options={ISSUE_PERSON_FILTERS.map((p) => ({
                value: p,
                label: t(`office.person.${p}`),
              }))}
              onChange={(value) => change({ person: value || undefined })}
            />
          </>
        </FilterBar>
        <Tabs
          label={t('office.tabs')}
          value={status}
          onChange={(id) => change({ status: id === 'open' ? undefined : id })}
          items={TABS.map((s) => ({
            value: s,
            label: t(`status.${s}`),
            ...(summary.data
              ? { count: formatCount(countOf(summary.data.counts, s), locale) }
              : {}),
            content:
              s === status ? (
                <IssueTable
                  projectId={projectId}
                  view={{ status, typeCode, person, page }}
                  onPage={(n) => change({ page: n > 1 ? String(n) : undefined })}
                  onOpen={(id) => {
                    setOutcome(null);
                    change({ issue: id });
                  }}
                />
              ) : null,
          }))}
        />
      </Stack>
      {openId && !move && !raising && (
        <IssueDetail
          issueId={openId}
          houseTo={(id) => `/admin/applications/${id}`}
          note={
            outcome && (
              <Alert
                tone={outcome === 'changed' ? 'warning' : 'success'}
                onDismiss={() => setOutcome(null)}
              >
                {t(`done.${outcome}`)}
              </Alert>
            )
          }
          // a project at work takes photos from whoever told the issue and whoever solved it
          mayAddPhotos={(issue) =>
            mayRaise && [issue.raisedBy.id, issue.resolution?.by.id].includes(me.id)
          }
          onMove={(next, issue) => {
            setOutcome(null);
            setMove({ move: next, issue });
          }}
          onClose={() => {
            setOutcome(null);
            change({ issue: undefined });
          }}
        />
      )}
      {move?.move === 'assign' && (
        <AssignDialog issue={move.issue} onDone={finish} onCancel={() => setMove(null)} />
      )}
      {(move?.move === 'resolve' || move?.move === 'reopen') && (
        <TextStepDialog
          issue={move.issue}
          step={move.move}
          onDone={finish}
          onCancel={() => setMove(null)}
        />
      )}
      {move?.move === 'photos' && (
        <PhotosDialog
          kind={ISSUE_PHOTO}
          entityType={ISSUE_ENTITY}
          entityId={move.issue.id}
          texts={{
            title: t('photos_dialog.title'),
            field: t('photos_dialog.field'),
            hint: t('photos_dialog.hint'),
            failed: t('photos_dialog.failed'),
          }}
          onClose={() => setMove(null)}
          onSent={() => queryClient.invalidateQueries({ queryKey: ISSUES_KEY })}
        />
      )}
      {raising && (
        <RaiseDialog
          projectId={projectId}
          types={types}
          houses={buildsHouses(session?.project.workflowKey)}
          onDone={(issue) => {
            setRaising(false);
            setOutcome('raised');
            change({ issue: issue.id });
          }}
          onCancel={() => setRaising(false)}
        />
      )}
    </>
  );
}
