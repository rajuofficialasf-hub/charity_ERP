import { uuidv7 } from '@css/shared';
import { formatCount, formatDecimal } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, ProgressBar, Stack, Text } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useLocationName } from '../../components/AddressNames';
import { ApiFailure } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { type Quota, quotas as loadQuotas } from '../projects/setup/setup-api';
import { canDecideApplications } from '../roles';
import {
  APPLICATIONS_KEY,
  askedComments,
  type CommentReason,
  nextWaitlisted,
  pullNext,
} from './applications-api';
import { DecisionDialog } from './DecisionDialog';
import { useRoomWarnings } from './room-warnings';
import { LoadError } from '../../components/LoadError';

/** The union and the district the list is filtered to, from the address, with their parents. */
export interface AreaFilter {
  divisionId?: string;
  upazilaId?: string;
  unionId?: string;
  districtId?: string;
}

/**
 * The quota areas of a project above its applications: each place's target, the applications
 * received and approved, a full quota marked (it only warns, never refuses), and "পরেরজনকে আনুন"
 * for each area the project weighs by. A project without quotas weighs as a whole and has one
 * pull; an area without a target of its own is pulled from once the list is filtered to it. A
 * session that approves by saplings has no pull, since each approval names its number.
 */
export function QuotaBars({
  projectId,
  area,
  pulls = true,
}: {
  projectId: string;
  area: AreaFilter;
  /** The session takes the one-click pull from the waitlist. */
  pulls?: boolean;
}) {
  const t = useTranslations('applications.office');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const { me } = useAuth();
  const decide = Boolean(pulls && me && canDecideApplications(me));
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: [...APPLICATIONS_KEY, projectId, 'quotas'],
    queryFn: () => loadQuotas(projectId),
  });
  const [asking, setAsking] = useState<{ areaId?: string; reasons: CommentReason[] } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const failure = (error: unknown) =>
    error instanceof ApiFailure ? error.message : tc('state.error.text');
  const pull = useMutation({
    // every click is its own request, so a pull refused for a missing comment is sent anew
    mutationFn: (input: { areaId?: string; comment?: string }) =>
      pullNext(projectId, uuidv7(), {
        ...(input.areaId ? { areaId: input.areaId } : {}),
        ...(input.comment ? { comment: input.comment } : {}),
      }),
    onSuccess: async (out) => {
      setAsking(null);
      setNotice({ tone: 'success', text: t('pull.done', { appNo: out.data.appNo ?? '' }) });
      await queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
    },
    onError: (error, input) => {
      const reasons = askedComments(error);
      if (reasons?.length) {
        setAsking({ areaId: input.areaId, reasons });
        return;
      }
      // the comment dialog shows its own failure and keeps the comment typed
      if (asking) return;
      setNotice({ tone: 'error', text: failure(error) });
    },
  });
  // the pull approves one more: past the target or the budget it warns, and goes ahead
  const warnings = useRoomWarnings(projectId, 1, Boolean(asking));
  if (list.isPending) return null;
  if (list.error) return <LoadError error={list.error} onRetry={() => void list.refetch()} />;
  const rows = list.data;
  const level = rows.some((q) => q.level === 'union')
    ? 'union'
    : rows.some((q) => q.level === 'district')
      ? 'district'
      : null;
  const filtered =
    level === 'union' ? area.unionId : level === 'district' ? area.districtId : undefined;
  const untargeted =
    filtered && !rows.some((q) => q.level === level && q.locationId === filtered)
      ? filtered
      : undefined;
  // the list of locations that names the area is its parent's
  const untargetedParent = level === 'union' ? area.upazilaId : area.divisionId;
  // the pull approves the next person and locks their answers, so it asks first; into a full
  // quota the comment the server would ask for is asked at once
  const start = (areaId?: string, full = false) => {
    setNotice(null);
    pull.reset();
    setAsking({ areaId, reasons: full ? ['quota_full'] : [] });
  };
  const dialog = asking ? (
    <DecisionDialog
      title={t('pull.title')}
      confirm={t('pull.title')}
      withReason={false}
      lead={<NextPerson projectId={projectId} areaId={asking.areaId} />}
      note={t('dialog.approve_note')}
      comments={asking.reasons}
      warnings={warnings}
      pending={pull.isPending}
      error={pull.error && !askedComments(pull.error) ? failure(pull.error) : null}
      onConfirm={({ comment }) => pull.mutate({ areaId: asking.areaId, comment })}
      onClose={() => {
        pull.reset();
        setAsking(null);
      }}
    />
  ) : null;
  const shown = notice ? (
    <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
      {notice.text}
    </Alert>
  ) : null;
  if (!rows.length)
    return decide ? (
      <Stack gap={2}>
        {shown}
        <div className="admin-pull-bar">
          <Text tone="muted">{t('pull.help')}</Text>
          <Button variant="secondary" size="small" loading={pull.isPending} onClick={() => start()}>
            {t('pull.title')}
          </Button>
        </div>
        {dialog}
      </Stack>
    ) : null;
  return (
    <Stack gap={2}>
      {shown}
      <Card
        title={t('quotas.title')}

        headingLevel={2}
      >
        {decide && <p className="admin-muted">{t('pull.help')}</p>}
        <ul className="admin-quota-list">
          {rows.map((q) => (
            <QuotaRow
              key={q.locationId}
              quota={q}
              locale={locale}
              pull={
                decide && q.level === level
                  ? (name) => (
                      <Button
                        variant="secondary"
                        size="small"
                        loading={pull.isPending && pull.variables?.areaId === q.locationId}
                        onClick={() => start(q.locationId, q.full)}
                      >
                        {t('pull.area', { name })}
                      </Button>
                    )
                  : null
              }
            />
          ))}
        </ul>
        {decide && untargeted ? (
          <UntargetedPull
            areaId={untargeted}
            parentId={untargetedParent}
            pending={pull.isPending}
            onPull={() => start(untargeted)}
          />
        ) : null}
      </Card>
      {dialog}
    </Stack>
  );
}

/** One quota: the place, its figures, a bar of the approvals against the target, and its pull. */
function QuotaRow({
  quota,
  locale,
  pull,
}: {
  quota: Quota;
  locale: Locale;
  pull: ((name: string) => ReactNode) | null;
}) {
  const t = useTranslations('applications.office.quotas');
  const name = localized(quota.locationName, locale);
  return (
    <li className="admin-quota-row">
      <div className="admin-quota-head">
        <strong>{name}</strong>
        <Text tone="muted">{t(`level.${quota.level}`)}</Text>
        {quota.full ? <Chip tone="warning">{t('full')}</Chip> : null}
      </div>
      <Text>
        {t('progress', {
          target: formatCount(quota.target, locale),
          received: formatCount(quota.received, locale),
          approved: formatCount(quota.approved, locale),
        })}
      </Text>
      <ProgressBar
        value={quota.approved}
        max={quota.target}
        label={t('bar', { name })}
        showValue={false}
        size="small"
        tone={quota.full ? 'warning' : 'primary'}
      />
      {pull ? <div>{pull(name)}</div> : null}
    </li>
  );
}

/** Who the pull would take now, read when its dialog opens: the name, the number and the score. */
function NextPerson({ projectId, areaId }: { projectId: string; areaId?: string }) {
  const t = useTranslations('applications.office');
  const locale = useLocale() as Locale;
  const next = useQuery({
    queryKey: [...APPLICATIONS_KEY, projectId, 'waitlist-next', areaId ?? null],
    queryFn: () => nextWaitlisted(projectId, areaId),
    // always the waitlist as it stands now
    staleTime: 0,
  });
  if (next.isPending || next.error) return null;
  const person = next.data;
  if (!person) return <Alert tone="warning">{t('pull.nobody')}</Alert>;
  const values = {
    name: person.beneficiaryName ?? t('unnamed'),
    appNo: person.appNo ?? t('no_number'),
  };
  return (
    <Alert tone="info">
      {person.totalScore === null
        ? t('pull.next_unscored', values)
        : t('pull.next', { ...values, score: formatDecimal(person.totalScore, 2, locale) })}
    </Alert>
  );
}

/** The pull of the area the list is filtered to, when that area has no target of its own. */
function UntargetedPull({
  areaId,
  parentId,
  pending,
  onPull,
}: {
  areaId: string;
  parentId: string | undefined;
  pending: boolean;
  onPull: () => void;
}) {
  const t = useTranslations('applications.office.pull');
  const locale = useLocale() as Locale;
  const name = useLocationName(parentId ?? null, areaId)?.[locale] ?? '';
  return (
    <div>
      <Button variant="secondary" size="small" loading={pending} onClick={onPull}>
        {t('area', { name })}
      </Button>
    </div>
  );
}
