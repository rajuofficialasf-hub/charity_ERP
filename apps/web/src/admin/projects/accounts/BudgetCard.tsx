import { formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Card, DescriptionList, type DescriptionItem, Skeleton } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { accountKey, type ProjectAccount, projectAccount } from './accounts-api';

/** A project's account, read once for the card, the cost lines and the buckets. */
export const useAccount = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: accountKey(projectId),
    queryFn: () => projectAccount(projectId),
    enabled: enabled && Boolean(projectId),
  });

/** An amount the API wrote as a decimal string, in taka with English digits. */
export const taka = (amount: string, locale: Locale) => formatTaka(Number(amount), locale);

/**
 * The budget of a session on a card: planned, used and remaining, and on the account tab the fund
 * it is paid from. A session without a cost or a target says its budget is not set.
 */
export function BudgetCard({
  projectId,
  withFund = false,
}: {
  projectId: string;
  withFund?: boolean;
}) {
  const t = useTranslations('admin.money.account.budget');
  const ts = useTranslations('admin.projects.setup.source');
  const locale = useLocale() as Locale;
  const account = useAccount(projectId);
  if (account.isPending) return <Skeleton shape="card" />;
  if (account.error)
    return (
      <Card title={t('title')} icon="money" headingLevel={3}>
        <LoadError error={account.error} onRetry={() => void account.refetch()} />
      </Card>
    );
  const a: ProjectAccount = account.data;
  const items: DescriptionItem[] = [
    { label: t('planned'), value: a.planned === null ? t('no_plan') : taka(a.planned, locale) },
    { label: t('used'), value: taka(a.used, locale) },
    { label: t('remaining'), value: taka(a.remaining, locale) },
  ];
  if (withFund && a.fund)
    items.push({
      label: t('fund'),
      value: a.fund.label ? `${ts(a.fund.source)} · ${a.fund.label}` : ts(a.fund.source),
    });
  return (
    <Card title={t('title')} icon="money" headingLevel={3}>
      <DescriptionList items={items} layout="grid" columns={withFund ? 4 : 3} />
    </Card>
  );
}
