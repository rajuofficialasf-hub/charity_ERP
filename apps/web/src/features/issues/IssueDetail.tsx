import { formatDateTime } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Button,
  DescriptionList,
  Drawer,
  LoadingState,
  Stack,
  Text,
  Timeline,
  type TimelineStep,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { LoadError } from '../../components/LoadError';
import { issueDetail, type IssueDetail as IssueRecord, ISSUES_KEY } from './issues-api';
import { IssueStatus } from './IssueStatus';
import { OpenablePhoto } from '../photos/OpenablePhoto';
import { ReportReply, ReportText } from '../problem-reports/ReportParts';
import './issues.css';

/** What a reader may start on an issue. */
export type IssueMove = 'assign' | 'resolve' | 'reopen' | 'photos';

/**
 * One issue in full: what went wrong and where, who told it and who takes care of it, its photos,
 * its solution and everything that happened to it; below, the steps this reader may take now.
 */
export function IssueDetail({
  issueId,
  houseTo,
  note,
  mayAddPhotos,
  onMove,
  onClose,
}: {
  issueId: string;
  /** The page of the house, for a reader who has one. */
  houseTo?: (applicationId: string) => string;
  /** What the last step did, above the issue. */
  note: ReactNode;
  mayAddPhotos: (issue: IssueRecord) => boolean;
  onMove: (move: IssueMove, issue: IssueRecord) => void;
  onClose: () => void;
}) {
  const t = useTranslations('issues');
  const one = useQuery({
    queryKey: [...ISSUES_KEY, 'one', issueId],
    queryFn: () => issueDetail(issueId),
  });
  const issue = one.data;
  const moves: { move: IssueMove; label: string }[] = [];
  if (issue?.mayResolve) moves.push({ move: 'resolve', label: t('action.resolve') });
  if (issue?.mayAssign)
    moves.push({
      move: 'assign',
      label: t(issue.assignedTo ? 'action.reassign' : 'action.assign'),
    });
  if (issue?.mayReopen) moves.push({ move: 'reopen', label: t('action.reopen') });
  if (issue && mayAddPhotos(issue)) moves.push({ move: 'photos', label: t('action.add_photos') });
  return (
    <Drawer
      open
      title={t('detail.title')}
      onClose={onClose}
      actions={
        issue && moves.length > 0 ? (
          <Stack direction="row" gap={1} wrap>
            {moves.map(({ move, label }) => (
              <Button
                key={move}
                variant={move === 'resolve' ? 'primary' : 'secondary'}
                onClick={() => onMove(move, issue)}
              >
                {label}
              </Button>
            ))}
          </Stack>
        ) : undefined
      }
    >
      <Stack gap={3}>
        {note}
        {issue ? (
          <IssueBody issue={issue} houseTo={houseTo} />
        ) : one.isPending ? (
          <LoadingState />
        ) : one.error instanceof ApiFailure && one.error.status === 404 ? (
          <Text>{t('detail.not_found')}</Text>
        ) : (
          <LoadError error={one.error} onRetry={() => void one.refetch()} />
        )}
      </Stack>
    </Drawer>
  );
}

function IssueBody({
  issue,
  houseTo,
}: {
  issue: IssueRecord;
  houseTo: ((applicationId: string) => string) | undefined;
}) {
  const t = useTranslations('issues.detail');
  const to = useTranslations('issues.office');
  const locale = useLocale() as Locale;
  const at = (iso: string) => formatDateTime(new Date(iso), locale);
  const house = issue.application;
  const houseName = house
    ? [house.beneficiaryName, house.appNo ?? to('no_number')].filter(Boolean).join(' · ')
    : to('no_application');
  const photos = issue.photos.map((p, i) => ({
    fileId: p.fileId,
    alt: t('photo_alt', { number: String(i + 1) }),
  }));
  const steps: TimelineStep[] = issue.history.map((h, i) => ({
    id: String(i),
    title:
      h.action !== 'assigned'
        ? t(`event.${h.action}`)
        : h.assignee
          ? t('event.assigned', { name: h.assignee.name })
          : t('event.assigned_unknown'),
    ...(h.by ? { actor: h.by.name } : {}),
    time: at(h.at),
    ...(h.text ? { comment: <ReportText>{h.text}</ReportText> } : {}),
    status: i === issue.history.length - 1 ? 'current' : 'done',
  }));
  return (
    <>
      <DescriptionList
        items={[
          { label: t('status'), value: <IssueStatus status={issue.status} /> },
          { label: t('type'), value: localized(issue.type.label, locale) },
          { label: t('description'), value: <ReportText>{issue.description}</ReportText> },
          {
            label: t('application'),
            value:
              house?.id && houseTo ? <Link to={houseTo(house.id)}>{houseName}</Link> : houseName,
          },
          { label: t('raised_by'), value: issue.raisedBy.name },
          { label: t('raised_at'), value: at(issue.createdAt) },
          { label: t('holder'), value: issue.assignedTo?.name ?? to('no_holder') },
        ]}
      />
      {issue.resolution && (
        <ReportReply
          label={t('solution')}
          comment={issue.resolution.text}
          footer={t('solved_by', {
            name: issue.resolution.by.name,
            time: at(issue.resolution.at),
          })}
        />
      )}
      <Stack gap={1}>
        <h3 className="issue-part">{t('photos')}</h3>
        {photos.length ? (
          <Stack direction="row" gap={1} wrap>
            {photos.map((p, i) => (
              <OpenablePhoto key={p.fileId} photos={photos} index={i} title={t('photos')} />
            ))}
          </Stack>
        ) : (
          <Text tone="muted">{t('no_photos')}</Text>
        )}
      </Stack>
      <Stack gap={1}>
        <h3 className="issue-part">{t('history')}</h3>
        <Timeline steps={steps} showActor label={t('history')} />
      </Stack>
    </>
  );
}
