import { uuidv7 } from '@css/shared';
import {
  DISTRIBUTION_OUTCOMES,
  type DistributionOutcome,
  distributionRowBodySchema,
  OUTCOME_RULES,
  packageItems,
} from '@css/shared/distribution';
import { isoDateInDhaka } from '@css/shared/format';
import { Alert, Dialog, SelectField, Skeleton, Stack, Text } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import {
  emptyDraft,
  type RowDraft,
  RowDetails,
  type RowErrors,
  type RowField,
} from '../../../features/distribution/RowDetails';
import { DialogActions } from '../../DialogActions';
import { components } from '../setup/setup-api';
import { implementationOf, recordRow, type VolunteerStock } from './distribution-api';

const ROW_FIELDS: readonly RowField[] = ['reason', 'laterDate', 'items', 'status'];

/**
 * Records the day's outcome of one of a volunteer's applications for the volunteer, as an RPM or a
 * Project Executive of the area does when the volunteer cannot: the application, the outcome and
 * what it asks. The audit names the official and the volunteer. A row written here carries no
 * photo, so the application completes once the photos its rule asks are uploaded.
 */
export function RecordForVolunteer({
  projectId,
  account,
  onClose,
  onDone,
}: {
  projectId: string;
  account: Pick<VolunteerStock, 'volunteerId' | 'volunteerName'>;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('distribution.office.record_dialog');
  const to = useTranslations('distribution.outcome');
  const te = useTranslations('errors');
  const tc = useTranslations('common.action');
  const [today] = useState(() => isoDateInDhaka(new Date()));
  // one id for this row, so a second press answers the first one
  const [clientUuid] = useState(() => uuidv7());
  const [applicationId, setApplicationId] = useState('');
  const [draft, setDraft] = useState<RowDraft | null>(null);
  const [errors, setErrors] = useState<RowErrors>({});
  const [failure, setFailure] = useState<string>();
  const [pending, setPending] = useState(false);
  const waiting = useQuery({
    queryKey: ['distribution', 'office', projectId, 'waiting', account.volunteerId],
    queryFn: async () =>
      // a partly given package still waits for the rest; a whole one waits for nothing
      (await implementationOf(projectId, account.volunteerId)).filter(
        (a) => a.stage !== 'distributed' || a.outcome === 'partial',
      ),
  });
  const items = useQuery({
    queryKey: ['distribution', 'office', projectId, 'package'],
    queryFn: async () =>
      packageItems(
        (await components(projectId)).find((c) => c.componentKey === 'dispatch_receive')?.settings,
      ),
  });
  const chosen = waiting.data?.find((a) => a.id === applicationId);
  // a partly given package takes only the rest of it; a partial needs two items to tell apart;
  // damaged goods need their photo, which only the volunteer's phone takes, so the office never
  // records them here
  const outcomes = DISTRIBUTION_OUTCOMES.filter((o) =>
    chosen?.outcome === 'partial'
      ? o === 'distributed'
      : (o !== 'partial' || (items.data?.length ?? 0) >= 2) && !OUTCOME_RULES[o].damages,
  );

  const save = async () => {
    if (!draft || !chosen) return;
    const rule = OUTCOME_RULES[draft.outcome];
    const reason = draft.reason.trim();
    const body = {
      clientUuid,
      outcome: draft.outcome,
      on: today,
      photoCount: 0,
      ...(rule.reason !== 'none' && reason ? { reason } : {}),
      ...(rule.laterDate && draft.laterDate ? { laterDate: draft.laterDate } : {}),
      ...(rule.items
        ? {
            items: (items.data ?? []).map((p) => ({
              code: p.code,
              received: draft.items.includes(p.code),
            })),
          }
        : {}),
      ...(rule.status && draft.status ? { status: draft.status } : {}),
    };
    const parsed = distributionRowBodySchema.safeParse(body);
    if (!parsed.success) {
      const found: RowErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as RowField;
        if (ROW_FIELDS.includes(field))
          found[field] ??= te.has(issue.message as never)
            ? te(issue.message as never)
            : issue.message;
      }
      setErrors(found);
      return;
    }
    setErrors({});
    setFailure(undefined);
    setPending(true);
    try {
      await recordRow(chosen.id, parsed.data);
      onDone();
    } catch (error) {
      setFailure(error instanceof ApiFailure ? error.message : String(error));
    } finally {
      setPending(false);
    }
  };

  const title = t('title', { name: account.volunteerName });
  return (
    <Dialog
      title={title}
      size="medium"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={t('submit')}
          onSubmit={() => void save()}
          pending={pending}
          disabled={!draft || !chosen}
        />
      }
    >
      {waiting.isPending || items.isPending ? (
        <Skeleton shape="text" />
      ) : !waiting.data?.length ? (
        <Text tone="muted">{t('none')}</Text>
      ) : (
        <Stack gap={2}>
          {failure && <Alert tone="error">{failure}</Alert>}
          <SelectField
            label={t('application')}
            placeholder={t('choose')}
            required
            value={applicationId}
            onChange={(id) => {
              setApplicationId(id);
              setDraft(null);
              setErrors({});
            }}
            options={waiting.data.map((a) => ({
              value: a.id,
              label: [a.appNo, a.beneficiaryName].filter(Boolean).join(' · '),
            }))}
          />
          {chosen && (
            <SelectField
              label={t('outcome')}
              placeholder={t('choose')}
              required
              value={draft?.outcome ?? ''}
              onChange={(outcome) => {
                setDraft(emptyDraft(outcome as DistributionOutcome));
                setErrors({});
              }}
              options={outcomes.map((o) => ({ value: o, label: to(o) }))}
            />
          )}
          {draft && (
            <RowDetails
              draft={draft}
              photosNeeded={0}
              packageItems={items.data ?? []}
              today={today}
              errors={errors}
              onChange={setDraft}
              onTakePhoto={() => undefined}
              onClear={() => setDraft(null)}
            />
          )}
          <Text tone="muted" size="small">
            {t('photos')}
          </Text>
        </Stack>
      )}
    </Dialog>
  );
}
