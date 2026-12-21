import { formatDecimal } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, LinkButton, ProfileBanner, ProgressBar, Skeleton } from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../components/LoadError';
import { ApplicationFacts, ApplicationMarks } from './ApplicationFacts';
import { applicationKey, APPLICATIONS_KEY, officeApplication } from './applications-api';
import { DecisionBar, type DecisionNotice } from './DecisionBar';
import { scoreMax } from './ScoreBreakdown';
import { Signals } from './Signals';

/**
 * The application opened from the list, beside it on a wide screen: who it is, where it stands,
 * the score, what the official should know before deciding, and the moves the official may make
 * now, which stay at the panel's foot. The whole record, with its answers and its history, is one
 * press away.
 */
export function ApplicationPanel({
  applicationId,
  lead,
  onNext,
  onClose,
}: {
  applicationId: string;
  /** What the list's row says of the application and the record does not: the area, the wait. */
  lead?: readonly { label: string; value: ReactNode }[];
  /** Opens the application after this one in the list, offered once a move was made. */
  onNext?: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('applications.office');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<DecisionNotice | null>(null);
  // a notice belongs to the application it was written of
  const [noticeOf, setNoticeOf] = useState(applicationId);
  if (noticeOf !== applicationId) {
    setNoticeOf(applicationId);
    setNotice(null);
  }
  const one = useQuery({
    queryKey: applicationKey(applicationId),
    queryFn: () => officeApplication(applicationId),
  });
  const bar = (
    <div className="application-panel-bar">
      <LinkButton variant="text" to={`/admin/applications/${applicationId}`} endIcon="arrow-right">
        {t('panel.open_full')}
      </LinkButton>
      <Button variant="text" startIcon="close" onClick={onClose}>
        {tc('action.close')}
      </Button>
    </div>
  );
  const a = one.data?.data;
  return (
    <section className="application-panel" aria-label={t('panel.label')}>
      {bar}
      {!a ? (
        <div className="application-panel-body">
          {one.error ? (
            <LoadError error={one.error} onRetry={() => void one.refetch()} />
          ) : (
            <Skeleton shape="card" />
          )}
        </div>
      ) : (
        <>
          <div className="application-panel-body">
            <ProfileBanner
              name={a.beneficiaryName ?? t('unnamed')}
              compact
              headingLevel={2}
              status={<ApplicationMarks application={a} />}
              facts={[{ id: 'number', label: t('number'), value: a.appNo ?? t('no_number') }]}
            />
            {notice ? (
              <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
                {notice.text}
              </Alert>
            ) : null}
            {notice?.tone === 'success' && onNext ? (
              <Button variant="secondary" endIcon="arrow-right" onClick={onNext}>
                {t('panel.next')}
              </Button>
            ) : null}
            <ApplicationFacts application={a} lead={lead} />
            {typeof a.totalScore === 'number' && a.scoreItems ? (
              <ProgressBar
                label={t('panel.score', {
                  score: formatDecimal(a.totalScore, 2, locale),
                  max: formatDecimal(scoreMax(a.scoreItems), 2, locale),
                })}
                value={a.totalScore}
                max={scoreMax(a.scoreItems)}
                showValue={false}
              />
            ) : null}
            <Signals application={a} />
          </div>
          <DecisionBar
            application={a}
            etag={one.data?.meta.etag ?? ''}
            place="panel"
            onNotice={setNotice}
            // the record's key starts with the list's, so one invalidation reads both again
            onChanged={() => queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY })}
            onStale={() => one.refetch()}
            onDeleted={onClose}
          />
        </>
      )}
    </section>
  );
}
