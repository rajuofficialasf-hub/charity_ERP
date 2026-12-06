import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Card, LinkButton, Skeleton, Stack, Text } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import { LoadError } from '../../../components/LoadError';
import { AlertList } from '../../alerts/AlertRow';
import { ALERTS_KEY, ALERTS_STALE_MS, sessionAlerts } from '../../alerts/alerts-api';
import { useAlertClose } from '../../alerts/CloseAlertDialog';
import './dashboard.css';

/** The part of the address a notice of an alert ends with. */
const ANCHOR = 'alerts';

/**
 * The open alerts of a session on its dashboard, for a reader of the session's alerts: each with
 * its kind, what it found, where and since when, and its close for who may close it. The server
 * lists only what the reader reaches; a reader it refuses sees no section. An address that ends
 * at the alerts (a notice's link) brings the section into view.
 */
export function AlertsSection({ projectId }: { projectId: string }) {
  const t = useTranslations('admin.alerts');
  const locale = useLocale() as Locale;
  const { hash } = useLocation();
  const section = useRef<HTMLElement>(null);
  const { ask, dialog, notice } = useAlertClose();
  const list = useQuery({
    queryKey: [...ALERTS_KEY, 'session', projectId, 'open'],
    queryFn: () => sessionAlerts(projectId, 'open'),
    staleTime: ALERTS_STALE_MS,
  });
  const shown = list.isSuccess;
  useEffect(() => {
    if (shown && hash === `#${ANCHOR}`) section.current?.scrollIntoView?.();
  }, [shown, hash]);
  // the server keeps the alerts from this reader: the dashboard shows no section
  if (list.error instanceof ApiFailure && [403, 404].includes(list.error.status)) return null;
  const alerts = list.data?.data ?? [];
  const more = (list.data?.meta.total ?? 0) - alerts.length;
  return (
    <section id={ANCHOR} ref={section} className="dash-anchor" aria-label={t('title')}>
      <Card
        title={t('title')}
        icon="warning"
        headingLevel={3}
        action={
          <LinkButton variant="text" to={`/admin/alerts?projectId=${projectId}`}>
            {t('all')}
          </LinkButton>
        }
      >
        <Stack gap={2}>
          {notice}
          {list.isPending ? (
            <Skeleton count={2} />
          ) : list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : alerts.length === 0 ? (
            <Text tone="muted">{t('empty.open')}</Text>
          ) : (
            <AlertList label={t('title')} alerts={alerts} withProject={false} onClose={ask} />
          )}
          {more > 0 && (
            <Text tone="muted">{t('more', { n: more, count: formatCount(more, locale) })}</Text>
          )}
        </Stack>
      </Card>
      {dialog}
    </section>
  );
}
