import type { AttentionKind } from '@css/shared';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { AttentionCard, type ExtendedIconName, Icon, Skeleton } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../components/LoadError';
import { useSyncAttention } from '../sync/use-sync-store';
import { ATTENTION_KEY, attention, byUrgency } from './home-api';

/** What the person does about each kind of item: the words on its action. */
type Verb =
  'view' | 'review' | 'verify' | 'decide' | 'fix' | 'consent' | 'assign' | 'resolve' | 'finish';

const VERB: Record<AttentionKind, Verb> = {
  unread_notifications: 'view',
  consent_pending: 'consent',
  corrections: 'fix',
  edit_answered: 'view',
  registrations_pending: 'review',
  staff_registrations_pending: 'review',
  edit_requests_pending: 'decide',
  projects_draft: 'view',
  deadlines_soon: 'view',
  handovers_open: 'finish',
  unlocks_to_fill: 'fix',
  unlocks_to_verify: 'verify',
  verifications_pending: 'verify',
  applications_waiting: 'review',
  media_referrals_new: 'decide',
  media_review_waiting: 'review',
  media_sent_back: 'fix',
  media_on_hold: 'view',
  issues_new: 'assign',
  issues_assigned: 'resolve',
  alerts_open: 'view',
  sync_failed: 'view',
  sync_verifying: 'view',
  photos_pending: 'view',
};

const LOOK: Record<AttentionKind, { icon: ExtendedIconName; tone: 'info' | 'warning' }> = {
  unread_notifications: { icon: 'bell', tone: 'info' },
  consent_pending: { icon: 'checklist', tone: 'warning' },
  corrections: { icon: 'file-edit', tone: 'warning' },
  edit_answered: { icon: 'success', tone: 'info' },
  registrations_pending: { icon: 'user-check', tone: 'info' },
  staff_registrations_pending: { icon: 'user-check', tone: 'info' },
  edit_requests_pending: { icon: 'file', tone: 'info' },
  projects_draft: { icon: 'folder-edit', tone: 'info' },
  deadlines_soon: { icon: 'schedule', tone: 'warning' },
  handovers_open: { icon: 'transfer', tone: 'warning' },
  unlocks_to_fill: { icon: 'unlock', tone: 'warning' },
  unlocks_to_verify: { icon: 'unlock', tone: 'info' },
  verifications_pending: { icon: 'user-check', tone: 'info' },
  applications_waiting: { icon: 'checklist', tone: 'info' },
  media_referrals_new: { icon: 'video', tone: 'info' },
  media_review_waiting: { icon: 'video', tone: 'info' },
  media_sent_back: { icon: 'video', tone: 'warning' },
  media_on_hold: { icon: 'pause', tone: 'warning' },
  issues_new: { icon: 'warning', tone: 'info' },
  issues_assigned: { icon: 'warning', tone: 'warning' },
  alerts_open: { icon: 'warning', tone: 'warning' },
  sync_failed: { icon: 'offline', tone: 'warning' },
  sync_verifying: { icon: 'user-check', tone: 'info' },
  photos_pending: { icon: 'camera', tone: 'warning' },
};

/**
 * "Needs your attention", the first list of every home: what waits for the person now, each item
 * with its count in large type and the action that opens the list holding it; the first one's
 * action is the dark button. One calm line when nothing waits. A module's own home passes its
 * `kinds`. A volunteer's items of this phone (records that could not be sent, records under
 * verification, photos still to go) come first, before the server's; the unread notifications,
 * which the band and the bell already count, come last.
 */
export function AttentionList({ kinds }: { kinds?: readonly AttentionKind[] } = {}) {
  const t = useTranslations('home.attention');
  const locale = useLocale() as Locale;
  // a page of one module shows only its own items
  const shown = (item: { kind: AttentionKind }) => !kinds || kinds.includes(item.kind);
  const local = useSyncAttention().filter(shown);
  // asked again each time the home opens: the person may just have acted on an item
  const items = useQuery({
    queryKey: ATTENTION_KEY,
    queryFn: attention,
    staleTime: 0,
    refetchOnMount: 'always',
    select: (page) => page.data.filter(shown),
  });
  return (
    <section className="my-work-attention" aria-labelledby="attention-title">
      <h2 id="attention-title" className="my-work-heading">
        {t('title')}
      </h2>
      {items.isPending ? (
        <Skeleton shape="card" />
      ) : items.error ? (
        <LoadError error={items.error} onRetry={() => void items.refetch()} />
      ) : items.data.length + local.length === 0 ? (
        <p className="my-work-clear">
          <Icon name="success" size={20} />
          {t('empty')}
        </p>
      ) : (
        <ul className="my-work-list">
          {byUrgency([...local, ...items.data]).map((item, i) => {
            const count = formatCount(item.count, locale);
            const action = t(`do.${VERB[item.kind]}`);
            return (
              <li key={item.kind}>
                <AttentionCard
                  {...LOOK[item.kind]}
                  count={count}
                  title={t(`task.${item.kind}`, { n: item.count })}
                  actionLabel={action}
                  // the whole sentence with its count is the link's name
                  label={t('row', {
                    task: t(`kind.${item.kind}`, { n: item.count, count }),
                    action,
                  })}
                  lead={i === 0}
                  to={item.href}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
