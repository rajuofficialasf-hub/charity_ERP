import { formatCount } from '@css/shared/format';
import { type Locale } from '@css/shared/i18n';
import { Card, Grid, StatCard } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { DashboardFigures } from './dashboard-api';

/**
 * How far the distribution of a session has come inside the reader's reach: the people approved,
 * those served with their photos in, those served whose photos are still missing, those absent or
 * set for a later day, and those the session will not serve. The packages are counted in the
 * stock account further down the page.
 */
export function DistributionFigures({
  approved,
  figures,
}: {
  approved: number;
  figures: NonNullable<DashboardFigures['distribution']>;
}) {
  const t = useTranslations('admin.projects.summary.distribution');
  const locale = useLocale() as Locale;
  const number = (n: number) => formatCount(n, locale);
  // named by its title, so its figures are read as one place
  return (
    <section aria-label={t('title')}>
      <Card title={t('title')} icon="package" headingLevel={3}>
        <Grid columns={{ base: 2, md: 3, lg: 5 }} gap={2}>
          <StatCard label={t('approved')} value={number(approved)} />
          <StatCard label={t('distributed')} value={number(figures.distributed)} tone="success" />
          <StatCard
            label={t('photos_missing')}
            value={number(figures.photosMissing)}
            tone="warning"
            variant={figures.photosMissing ? 'tinted' : 'plain'}
          />
          <StatCard
            label={t('absent_or_later')}
            value={number(figures.absentOrLater)}
            tone="info"
          />
          <StatCard label={t('not_distributed')} value={number(figures.notDistributed)} />
        </Grid>
      </Card>
    </section>
  );
}
