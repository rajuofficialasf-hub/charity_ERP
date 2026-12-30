import { Text } from '@/ui';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import { BudgetCard, useAccount } from '../accounts/BudgetCard';
import { CostLines } from '../accounts/CostLines';
import { useFramedSession } from '../frame/session-context';

/**
 * The budget of a session on its dashboard, for a reader of its account: planned, used and
 * remaining, then what the beneficiaries cost and what the volunteers spend on the work on two
 * cards that are never added together. It is always the whole session's budget; where the figures
 * around it are of an area, a line says that this one is not. A reader the server refuses the
 * account sees no budget here.
 */
export function BudgetSection({ projectId, narrowed }: { projectId: string; narrowed: boolean }) {
  const t = useTranslations('admin.projects.summary');
  const account = useAccount(projectId);
  const session = useFramedSession();
  // the server keeps the account from this reader: the dashboard shows no budget
  if (account.error instanceof ApiFailure && [403, 404].includes(account.error.status)) return null;
  return (
    <>
      <BudgetCard projectId={projectId} />
      {narrowed && <Text tone="muted">{t('budget_whole')}</Text>}
      {account.data && (
        <CostLines account={account.data} workflowKey={session?.project.workflowKey} />
      )}
    </>
  );
}
