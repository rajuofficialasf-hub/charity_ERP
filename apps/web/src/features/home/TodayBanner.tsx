import { formatCount, formatDateLong } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { SummaryBanner } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { useSyncAttention } from '../sync/use-sync-store';
import { ATTENTION_KEY, attention, attentionItems, byUrgency } from './home-api';

/**
 * The welcome band: the greeting, the date, how many tasks wait for the person and how many
 * notifications are unread, both read from the home's own "needs your attention" list, and one
 * action that opens the first task of that list.
 */
export function TodayBanner() {
  const t = useTranslations('home.today');
  const locale = useLocale() as Locale;
  const items = useQuery({ queryKey: ATTENTION_KEY, queryFn: attention, select: attentionItems });
  const list = items.data ?? [];
  const unread = list.find((item) => item.kind === 'unread_notifications')?.count ?? 0;
  const tasks = list
    .filter((item) => item.kind !== 'unread_notifications')
    .reduce((sum, item) => sum + item.count, 0);
  const date = formatDateLong(new Date(), locale);
  // the task the list below shows first: the phone's own items, then the server's
  const local = useSyncAttention();
  const first = byUrgency([...local, ...list]).find((item) => item.kind !== 'unread_notifications');
  return (
    <SummaryBanner
      title={t('greeting')}
      label={t('title')}
      action={first ? { label: t('start'), to: first.href } : undefined}
      subtitle={
        items.isSuccess
          ? `${date} · ${tasks > 0 ? t('waiting', { n: tasks, count: formatCount(tasks, locale) }) : t('clear')}`
          : date
      }
      items={
        items.isSuccess
          ? [
              { label: t('tasks'), value: formatCount(tasks, locale), icon: 'checklist' },
              { label: t('unread'), value: formatCount(unread, locale), icon: 'bell' },
            ]
          : []
      }
    />
  );
}
