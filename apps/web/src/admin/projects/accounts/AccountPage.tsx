import { type Locale, localized } from '@css/shared/i18n';
import { Grid, Stack } from '@/ui';
import { useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../../components/DocumentTitle';
import { useAuth } from '../../../lib/auth';
import { ForbiddenContent } from '../../AdminLayout';
import { canSeeAccounts, canWorkClaims } from '../../roles';
import { useFramedSession } from '../frame/session-context';
import { BucketTable } from './BucketTable';
import { BudgetCard, useAccount } from './BudgetCard';
import { ClaimsTable } from './ClaimsTable';
import { CostLines } from './CostLines';
import { LedgerRows } from './LedgerRows';
import { PaidAhead } from './PaidAhead';
import { SupportDue } from './SupportDue';

/** The workflow whose support is paid only after the final exam, from the families waiting. */
const EXAM_GATED = 'implementation_evidence';

/**
 * The account tab of a session: the budget with its fund, what the beneficiaries cost and what
 * the volunteers spend on the work as two lines never added together, every bucket of the
 * ledger, the claims sent with their decisions, and the ledger rows. On a self-reliance session,
 * whoever records payments also finds the families whose support waits after the final exam; on
 * a safe water session, the money paid ahead and what of it is still out, per tube well. Whoever
 * holds the project's budget and ledger reads it; the server decides each read by scope.
 */
export function AccountPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const session = useFramedSession();
  const t = useTranslations('admin.money.account');
  const locale = useLocale() as Locale;
  const allowed = Boolean(me && canSeeAccounts(me));
  const account = useAccount(projectId, allowed);
  if (!me) return null;
  if (!allowed) return <ForbiddenContent />;
  const name = session ? localized(session.project.name, locale) : '';
  const paysSupport = session?.project.workflowKey === EXAM_GATED && canWorkClaims(me);

  return (
    <>
      <DocumentTitle title={t('title', { name })} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('title', { name })}</h2>
      <Stack gap={3}>
        <BudgetCard projectId={projectId} withFund />
        {paysSupport && <SupportDue projectId={projectId} />}
        {account.data?.paidAhead && (
          <PaidAhead projectId={projectId} totals={account.data.paidAhead} />
        )}
        {/* the two costs beside the buckets; the claims and the ledger need the whole width */}
        {account.data && (
          <Grid columns={{ base: 1, lg: 2 }} gap={3}>
            <CostLines account={account.data} workflowKey={session?.project.workflowKey} stacked />
            <BucketTable account={account.data} />
          </Grid>
        )}
        <ClaimsTable projectId={projectId} />
        <LedgerRows projectId={projectId} />
      </Stack>
    </>
  );
}
