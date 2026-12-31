import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { budgetsPerUnit } from '@css/shared/projects';
import { Card, DescriptionList, Grid, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { ProjectAccount } from './accounts-api';
import { taka } from '../../../features/expenses/amounts';
import { buildsHouses } from '../../../lib/work-kind';

/**
 * What the beneficiaries cost and what the volunteers spend on the work, on two cards of their
 * own: the two are never added together, so no figure here sums them. Beside each other where the
 * screen has room, or one above the other when the page gives them one column (`stacked`). The
 * money used for the beneficiaries is the bucket the session's workflow template counts as used:
 * the actual expense where the work books it so (a tube well's verified vouchers, a family's
 * completed purchase), and the money spent elsewhere.
 */
export function CostLines({
  account,
  workflowKey,
  stacked = false,
}: {
  account: ProjectAccount;
  workflowKey?: string;
  stacked?: boolean;
}) {
  const t = useTranslations('admin.money.account');
  const locale = useLocale() as Locale;
  const b = account.beneficiaryCost;
  const o = account.operationalExpenses;
  // a tree planting session counts saplings, not people
  const perUnit = budgetsPerUnit(workflowKey);
  // each card named by its title, so its figures are read as one place
  return (
    <Grid columns={stacked ? { base: 1 } : { base: 1, md: 2 }} gap={3}>
      <section aria-label={t('beneficiary.title')}>
        <Card title={t('beneficiary.title')} icon="users" headingLevel={3}>
          <DescriptionList
            items={[
              {
                label: t(perUnit ? 'beneficiary.per_sapling' : 'beneficiary.per'),
                value: b.costPerBeneficiary === null ? null : taka(b.costPerBeneficiary, locale),
              },
              {
                label: t(perUnit ? 'beneficiary.target_saplings' : 'beneficiary.target'),
                value:
                  b.targetBeneficiaries === null
                    ? null
                    : formatCount(b.targetBeneficiaries, locale),
              },
              { label: t('beneficiary.approved'), value: taka(b.approved, locale) },
              account.usedBucket === 'actual_expense'
                ? {
                    label: t('beneficiary.actual'),
                    value: taka(account.buckets.actual_expense, locale),
                  }
                : {
                    // a completed house's fixed cost is booked as spent, on its construction
                    label: t(buildsHouses(workflowKey) ? 'beneficiary.built' : 'beneficiary.spent'),
                    value: taka(b.spent, locale),
                  },
            ]}
          />
        </Card>
      </section>
      <section aria-label={t('operational.title')}>
        <Card title={t('operational.title')} icon="user" headingLevel={3}>
          <DescriptionList
            items={[
              { label: t('operational.claimed'), value: taka(o.claimed, locale) },
              { label: t('operational.verified'), value: taka(o.verified, locale) },
              { label: t('operational.paid'), value: taka(o.paid, locale) },
            ]}
          />
          <Text tone="muted" size="small">
            {t('operational.apart')}
          </Text>
        </Card>
      </section>
    </Grid>
  );
}
