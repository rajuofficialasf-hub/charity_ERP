import { APPROVAL_ROOM_MAX } from '@css/shared/projects';
import { useQuery } from '@tanstack/react-query';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { useLocale, useTranslations } from 'use-intl';
import { approvalRoom, approvalRoomKey } from './applications-api';

/**
 * What the approvals about to be made would pass, in the approver's words: the project's target
 * and its budget. A warning only, read while `enabled`; nothing when the room has no room to tell.
 * On tree planting the count and the target are saplings.
 */
export function useRoomWarnings(
  projectId: string,
  count: number,
  enabled: boolean,
  saplings = false,
): string[] {
  const t = useTranslations('applications.office.decision.room');
  const locale = useLocale() as Locale;
  const asked = Math.min(Math.max(count, 1), APPROVAL_ROOM_MAX);
  const room = useQuery({
    queryKey: approvalRoomKey(projectId, asked),
    queryFn: () => approvalRoom(projectId, asked),
    enabled: enabled && Boolean(projectId),
  });
  if (!enabled || !room.data) return [];
  const { target, targetRoom, warnings } = room.data;
  return warnings.map((w) =>
    w === 'over_budget'
      ? t('over_budget')
      : saplings
        ? targetRoom !== null && targetRoom > 0
          ? t('over_target_saplings_part', {
              count: formatCount(count, locale),
              over: formatCount(count - targetRoom, locale),
            })
          : t('over_target_saplings', { target: formatCount(target ?? 0, locale) })
        : count > 1 && targetRoom !== null
          ? t('over_target_bulk', {
              count: formatCount(count, locale),
              over: formatCount(Math.min(count, count - targetRoom), locale),
            })
          : t('over_target', { target: formatCount(target ?? 0, locale) }),
  );
}
