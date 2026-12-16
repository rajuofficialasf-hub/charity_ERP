import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Tabs } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { IssueDetail } from './IssueDetail';
import { type IssueDetail as IssueRecord, ISSUES_KEY, issueSummary } from './issues-api';
import { type IssueOutcome, TextStepDialog } from './IssueSteps';
import { IssueTable } from './IssueTable';

const TABS = ['open', 'resolved'] as const;

/**
 * The problems of the project the server lets the volunteer see, by whether they still wait, with
 * the one opened in full: its solution is read there, and it is opened again or solved there by
 * whoever the server allows.
 */
export function SentIssues({
  projectId,
  params,
  change,
}: {
  projectId: string;
  params: URLSearchParams;
  /** Changes the view in the address. */
  change: (patch: Record<string, string | undefined>) => void;
}) {
  const t = useTranslations('issues');
  const locale = useLocale() as Locale;
  const [move, setMove] = useState<{ step: 'resolve' | 'reopen'; issue: IssueRecord } | null>(null);
  const [outcome, setOutcome] = useState<IssueOutcome | null>(null);
  const summary = useQuery({
    queryKey: [...ISSUES_KEY, projectId, 'summary'],
    queryFn: () => issueSummary(projectId),
  });
  const counts = summary.data?.counts;
  const status = params.get('status') === 'resolved' ? 'resolved' : 'open';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const openId = params.get('issue');
  return (
    <>
      <Tabs
        label={t('office.tabs')}
        value={status}
        onChange={(id) => change({ status: id === 'resolved' ? id : undefined, page: undefined })}
        items={TABS.map((s) => ({
          value: s,
          label: t(`status.${s}`),
          ...(counts
            ? {
                count: formatCount(
                  s === 'open' ? counts.new + counts.in_progress : counts.resolved,
                  locale,
                ),
              }
            : {}),
          content:
            s === status ? (
              <IssueTable
                projectId={projectId}
                view={{ status, page }}
                onPage={(n) => change({ page: n > 1 ? String(n) : undefined })}
                onOpen={(id) => {
                  setOutcome(null);
                  change({ issue: id });
                }}
              />
            ) : null,
        }))}
      />
      {openId && !move ? (
        <IssueDetail
          issueId={openId}
          note={
            outcome ? (
              <Alert
                tone={outcome === 'changed' ? 'warning' : 'success'}
                onDismiss={() => setOutcome(null)}
              >
                {t(`done.${outcome}`)}
              </Alert>
            ) : null
          }
          // the photos of a problem are taken with it, in the camera of the form
          mayAddPhotos={() => false}
          onMove={(step, issue) => {
            setOutcome(null);
            // giving a problem to a person is the office's step, which no volunteer is offered
            if (step === 'resolve' || step === 'reopen') setMove({ step, issue });
          }}
          onClose={() => {
            setOutcome(null);
            change({ issue: undefined });
          }}
        />
      ) : null}
      {move ? (
        <TextStepDialog
          issue={move.issue}
          step={move.step}
          onDone={(result) => {
            setMove(null);
            setOutcome(result);
          }}
          onCancel={() => setMove(null)}
        />
      ) : null}
    </>
  );
}
