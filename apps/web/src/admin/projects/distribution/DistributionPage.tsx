import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { budgetsPerUnit } from '@css/shared/projects';
import { Alert, Button, Stack } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../../components/DocumentTitle';
import { useAuth } from '../../../lib/auth';
import { ForbiddenContent } from '../../AdminLayout';
import { canListProjects, canWorkStock } from '../../roles';
import { useFramedSession } from '../frame/session-context';
import { DispatchDialog } from './DispatchDialog';
import { dispatchesKey, stockKey, type VolunteerStock } from './distribution-api';
import { DispatchList } from './DispatchList';
import { DistributionDays } from './DistributionDays';
import { RecordForVolunteer } from './RecordForVolunteer';
import { StockTable } from './StockTable';
import { VerifyDialog } from './VerifyDialog';

type Verifying = VolunteerStock & { remainder: NonNullable<VolunteerStock['remainder']> };

/**
 * The distribution tab of a session: the project's stock account and each volunteer's in the
 * caller's areas, the packages sent with their receipts, and for the RPM and the Project
 * Executive the dispatch of packages, the verification of a remaining figure and a row recorded
 * for a volunteer. The server decides every action by area.
 */
export function DistributionPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const session = useFramedSession();
  const t = useTranslations('distribution.office');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState<Verifying | null>(null);
  const [recording, setRecording] = useState<VolunteerStock | null>(null);
  const [notice, setNotice] = useState<string>();
  if (!me) return null;
  if (!canListProjects(me)) return <ForbiddenContent />;
  const name = session ? localized(session.project.name, locale) : '';
  // packages go out while the project runs; a closing project still settles its accounts
  const status = session?.project.status;
  const works = canWorkStock(me);
  // a tree planting session sends and counts saplings
  const saplings = budgetsPerUnit(session?.project.workflowKey);
  const unit = saplings ? 'sapling' : 'package';
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: stockKey(projectId) });
    void queryClient.invalidateQueries({ queryKey: dispatchesKey(projectId) });
  };

  return (
    <>
      <DocumentTitle title={t('title', { name })} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('title', { name })}</h2>
      {works && status === 'active' && (
        <Stack direction="row" justify="end">
          <Button startIcon="package" onClick={() => setSending(true)}>
            {t('send')}
          </Button>
        </Stack>
      )}
      {notice && (
        <Alert tone="success" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Alert>
      )}
      <StockTable
        projectId={projectId}
        named
        onVerify={
          works && (status === 'active' || status === 'closing')
            ? (account) => setVerifying(account as Verifying)
            : undefined
        }
        onRecord={works && status === 'active' ? setRecording : undefined}
      />
      <DispatchList projectId={projectId} unit={unit} />
      <DistributionDays projectId={projectId} saplings={saplings} />
      {sending && (
        <DispatchDialog
          projectId={projectId}
          unit={unit}
          onClose={() => setSending(false)}
          onDone={(sent) => {
            setSending(false);
            setNotice(
              t('notice.sent', {
                name: sent.volunteerName,
                count: formatCount(sent.quantity, locale),
                unit,
              }),
            );
            refresh();
          }}
        />
      )}
      {verifying && (
        <VerifyDialog
          projectId={projectId}
          unit={unit}
          account={verifying}
          onClose={() => setVerifying(null)}
          onDone={() => {
            setNotice(t('notice.verified', { name: verifying.volunteerName }));
            setVerifying(null);
            refresh();
          }}
        />
      )}
      {recording && (
        <RecordForVolunteer
          projectId={projectId}
          account={recording}
          unit={unit}
          onClose={() => setRecording(null)}
          onDone={() => {
            setNotice(t('notice.recorded', { name: recording.volunteerName }));
            setRecording(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
