import { formatCount, formatDateLong } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { SummaryBanner } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { useSyncAttention } from '../sync/use-sync-store';
import { ATTENTION_KEY, attention, attentionItems, byUrgency } from './home-api';

/**
 * The welcome band: the greeting, the date, how many tasks wait for the person and how many
 * notifications are unread, both counted from what the home's "needs your attention" list shows
 * (the server's items and the phone's own), and one action that opens the first task of that list.
 */
export function TodayBanner() {
  const t = useTranslations('home.today');
  const locale = useLocale() as Locale;
  const items = useQuery({ queryKey: ATTENTION_KEY, queryFn: attention, select: attentionItems });
  const list = items.data ?? [];
  const unread = list.find((item) => item.kind === 'unread_notifications')?.count ?? 0;
  // what the list below shows, in its order: the phone's own items, then the server's
  const local = useSyncAttention();
  const waiting = byUrgency([...local, ...list]).filter(
    (item) => item.kind !== 'unread_notifications',
  );
  const tasks = waiting.reduce((sum, item) => sum + item.count, 0);
  const first = waiting[0];
  const date = formatDateLong(new Date(), locale);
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
