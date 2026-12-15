import { FOLLOW_UP_QUESTIONS, type FollowUpAnswers } from '@css/shared/beneficiaries';
import { formatCount, formatDate, formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Chip, DescriptionList, Stack, Text } from '@/ui';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FileImage } from '../../components/FileImage';
import { LoadError } from '../../components/LoadError';
import { useAuth } from '../../lib/auth';
import { PhotosDialog } from '../PhotosDialog';
import {
  FOLLOW_UP_PAGE_SIZE,
  type FollowUp,
  followUpPage,
  followUpsKey,
} from './beneficiaries-api';
import { FollowUpDialog } from './FollowUpDialog';

/** The kind and slot of a follow-up's photos. */
const FOLLOW_UP_PHOTO = 'followup_photo';

/**
 * The follow-ups of a beneficiary on the profile, newest first by the day of the check: how and
 * when the official checked, of which project, the answers and the remark, with the photos. An
 * official who may record one writes it here, also after the project closed, and adds photos to
 * their own follow-up of a project.
 */
export function FollowUps({
  beneficiaryId,
  calls,
  mayRecord,
  projects,
  onRecorded,
}: {
  beneficiaryId: string;
  /** How many calls of the call log the person has. */
  calls: number;
  mayRecord: boolean;
  /** The person's projects the official sees, with their names in the page's language. */
  projects: readonly { id: string; name: string }[];
  /** A follow-up is in: the profile reads its counts again. */
  onRecorded: () => void;
}) {
  const t = useTranslations('admin.beneficiaries.profile.follow_up');
  const locale = useLocale() as Locale;
  const me = useAuth().me?.id;
  const client = useQueryClient();
  const [recording, setRecording] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: followUpsKey(beneficiaryId),
    queryFn: ({ pageParam }) => followUpPage(beneficiaryId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) =>
      pages.length * FOLLOW_UP_PAGE_SIZE < last.meta.total ? pages.length + 1 : undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const refresh = () => client.invalidateQueries({ queryKey: followUpsKey(beneficiaryId) });

  return (
    <Stack gap={2}>
      {mayRecord && (
        <div>
          <Button
            variant="secondary"
            size="small"
            startIcon="add"
            onClick={() => setRecording(true)}
          >
            {t('record')}
          </Button>
        </div>
      )}
      {calls > 0 && <Text tone="muted">{t('calls', { count: formatCount(calls, locale) })}</Text>}
      {list.error ? (
        <LoadError
          title={t('load_failed')}
          error={list.error}
          onRetry={() => void list.refetch()}
        />
      ) : list.isPending ? null : rows.length === 0 ? (
        <Text tone="muted">{t('none')}</Text>
      ) : (
        <Stack gap={3}>
          {rows.map((f) => (
            <FollowUpRow
              key={f.id}
              followUp={f}
              onAddPhotos={
                mayRecord && f.project && f.evaluatedBy.id === me
                  ? () => setAdding(f.id)
                  : undefined
              }
            />
          ))}
        </Stack>
      )}
      {list.hasNextPage && (
        <div>
          <Button
            variant="text"
            size="small"
            loading={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t('more')}
          </Button>
        </div>
      )}
      {recording && (
        <FollowUpDialog
          beneficiaryId={beneficiaryId}
          projects={projects}
          onClose={() => setRecording(false)}
          onRecorded={(made) => {
            void refresh();
            onRecorded();
            // a follow-up of a project goes on to its photos
            setRecording(false);
            if (made.project) setAdding(made.id);
          }}
        />
      )}
      {adding && (
        <PhotosDialog
          kind={FOLLOW_UP_PHOTO}
          entityType="followup_evaluation"
          entityId={adding}
          texts={{
            title: t('photos.title'),
            field: t('photos.field'),
            hint: t('photos.hint'),
            failed: t('photos.failed'),
          }}
          onClose={() => setAdding(null)}
          onSent={refresh}
        />
      )}
    </Stack>
  );
}

function FollowUpRow({
  followUp: f,
  onAddPhotos,
}: {
  followUp: FollowUp;
  onAddPhotos?: () => void;
}) {
  const t = useTranslations('admin.beneficiaries.profile.follow_up');
  const locale = useLocale() as Locale;
  const by = t('by', { name: f.evaluatedBy.name, date: formatDate(f.evaluatedOn) });
  const value = (code: keyof FollowUpAnswers, answer: boolean | number | string) =>
    typeof answer === 'boolean'
      ? t(answer ? 'yes' : 'no')
      : typeof answer === 'number' && code !== 'main_problem'
        ? formatTaka(answer, locale)
        : String(answer);
  const answered = FOLLOW_UP_QUESTIONS.flatMap(({ code }) => {
    const answer = f.answers[code];
    return answer === undefined
      ? []
      : [{ label: t(`question.${code}`), value: value(code, answer) }];
  });
  return (
    <section aria-label={by}>
      <Stack gap={1}>
        <Stack direction="row" gap={1} wrap align="center">
          <Text>{by}</Text>
          <Chip size="small">{t(`method.${f.method}`)}</Chip>
          <Text tone="muted">
            {f.project ? (locale === 'en' ? f.project.nameEn : f.project.nameBn) : t('no_project')}
          </Text>
        </Stack>
        {answered.length > 0 && <DescriptionList items={answered} />}
        {f.remarks && <Text>{f.remarks}</Text>}
        {f.photos.length > 0 && (
          <div className="admin-visit-photos">
            {f.photos.map((id, i) => (
              <FileImage key={id} fileId={id} alt={t('photo', { number: i + 1 })} />
            ))}
          </div>
        )}
        {onAddPhotos && (
          <div>
            <Button variant="text" size="small" startIcon="camera" onClick={onAddPhotos}>
              {t('add_photos')}
            </Button>
          </div>
        )}
      </Stack>
    </section>
  );
}
