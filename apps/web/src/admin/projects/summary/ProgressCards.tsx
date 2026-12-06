import { formatCount } from '@css/shared/format';
import { type Locale } from '@css/shared/i18n';
import { Card, Grid, ProgressBar, Stack, StatCard, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { SessionSummary } from '../cards-api';

/**
 * The progress of the whole session on four cards: the target, the applications received, the
 * people approved and the people whose work is complete (served, on a session that distributes),
 * the same for every holder of the overview as the project cards count them. Under them the
 * approved against the target and the completed against the approved. The number of applications
 * opens the applications tab.
 */
export function ProgressCards({
  projectId,
  counts,
  distributes,
}: {
  projectId: string;
  counts: SessionSummary;
  /** The session's work is a distribution, so its completed applications are called distributed. */
  distributes: boolean;
}) {
  const t = useTranslations('admin.projects.summary');
  const tp = useTranslations('admin.projects');
  const locale = useLocale() as Locale;
  const number = (n: number) => formatCount(n, locale);
  return (
    <section aria-label={t('progress')}>
      <Card
        title={t('progress')}
        headingLevel={3}
        action={
          <Text tone="muted" size="small">
            {t('whole_session')}
          </Text>
        }
      >
        <Stack gap={3}>
          <Grid columns={{ base: 2, lg: 4 }} gap={2}>
            <StatCard
              label={t('target')}
              value={counts.target === null ? tp('detail.none') : number(counts.target)}
              icon="users"
            />
            <StatCard
              label={t('applications')}
              value={number(counts.applications)}
              icon="clipboard"
              tone="info"
              to={`/admin/projects/${projectId}/applications`}
            />
            <StatCard
              label={t('approved')}
              value={number(counts.approved)}
              icon="verified"
              tone="success"
            />
            <StatCard
              label={t(distributes ? 'distributed' : 'completed')}
              value={number(counts.completed)}
              icon={distributes ? 'package' : 'clipboard-check'}
              tone="success"
            />
          </Grid>
          {counts.target ? (
            <ProgressBar label={t('approved_bar')} value={counts.approved} max={counts.target} />
          ) : null}
          {counts.approved ? (
            <ProgressBar
              label={t(distributes ? 'distributed_bar' : 'completed_bar')}
              value={counts.completed}
              max={counts.approved}
              tone="success"
            />
          ) : null}
        </Stack>
      </Card>
    </section>
  );
}
