import { uuidv7 } from '@css/shared';
import {
  DISTRIBUTION_OUTCOMES,
  type DistributionOutcome,
  distributionRowBodySchema,
  OUTCOME_RULES,
  packageItems,
  ROW_PHOTOS_MAX,
} from '@css/shared/distribution';
import { isoDateInDhaka } from '@css/shared/format';
import { Alert, Button, Dialog, SelectField, Skeleton, Stack, Text, type UploadItem } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import {
  emptyDraft,
  type RowDraft,
  RowDetails,
  type RowErrors,
  type RowField,
  takesUnits,
  unitsTyped,
} from '../../../features/distribution/RowDetails';
import { DialogActions } from '../../DialogActions';
import { components } from '../setup/setup-api';
import { implementationOf, recordRow, type VolunteerStock } from './distribution-api';
import { RowPhotosField, useRowPhotos } from './row-photos';

const ROW_FIELDS: readonly RowField[] = ['reason', 'laterDate', 'items', 'status', 'units'];
/**
 * Records the day's outcome of one of a volunteer's applications for the volunteer, as an RPM or a
 * Project Executive of the area does when the volunteer cannot: the application, the outcome and
 * what it asks. The audit names the official and the volunteer. Damaged goods take their photos
 * here, sent to the row once it is written; a photo that does not go is sent again from here or
 * added later from the row's alert. Other rows carry no photo, so the application completes once
 * the photos its rule asks are uploaded.
 */
export function RecordForVolunteer({
  projectId,
  account,
  unit = 'package',
  onClose,
  onDone,
}: {
  projectId: string;
  account: Pick<VolunteerStock, 'volunteerId' | 'volunteerName'>;
  /** What the session counts: saplings on tree planting, where a row asks its number. */
  unit?: 'sapling' | 'package';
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
  // the damage photos picked before the row is written, and the row they then go to
  const [picked, setPicked] = useState<{ id: string; file: File }[]>([]);
  const [photoError, setPhotoError] = useState<string>();
  const [rowId, setRowId] = useState<string | null>(null);
  const photos = useRowPhotos(rowId);
  const started = useRef(false);
  useEffect(() => {
    if (!rowId || started.current) return;
    started.current = true;
    photos.add(picked.map((p) => p.file));
  }, [rowId, picked, photos]);
  useEffect(() => {
    if (rowId && photos.sent) onDone();
  }, [rowId, photos.sent, onDone]);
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
  const countsUnits = unit === 'sapling';
  // the saplings approved, while none were given; after a part the server knows what is left
  const unitsLeft =
    countsUnits && chosen && chosen.outcome !== 'partial' ? (chosen.approvedUnits ?? null) : null;
  // a partly given package takes only the rest of it; a partial needs two items to tell apart;
  // an application counts its damaged goods once, while saplings, counted, may be lost on any
  // day, also after a part was given
  const outcomes = DISTRIBUTION_OUTCOMES.filter((o) =>
    chosen?.outcome === 'partial'
      ? o === 'distributed' || (countsUnits && OUTCOME_RULES[o].damages)
      : (o !== 'partial' || (items.data?.length ?? 0) >= 2) &&
        !(OUTCOME_RULES[o].damages && chosen?.outcome === 'damaged' && !countsUnits),
  );
  const damages = Boolean(draft && OUTCOME_RULES[draft.outcome].damages);

  const save = async () => {
    if (!draft || !chosen) return;
    const rule = OUTCOME_RULES[draft.outcome];
    const reason = draft.reason.trim();
    const units = countsUnits && takesUnits(draft.outcome) ? unitsTyped(draft.units) : null;
    if (countsUnits && takesUnits(draft.outcome) && units === null) {
      setErrors({ units: t('units_needed') });
      return;
    }
    const body = {
      clientUuid,
      outcome: draft.outcome,
      on: today,
      photoCount: rule.damages ? picked.length : 0,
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
      ...(units !== null ? { units } : {}),
    };
    const parsed = distributionRowBodySchema.safeParse(body);
    if (!parsed.success) {
      const found: RowErrors = {};
      setPhotoError(undefined);
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'photoCount') {
          setPhotoError(
            te.has(issue.message as never) ? te(issue.message as never) : issue.message,
          );
          continue;
        }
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
      const row = await recordRow(chosen.id, parsed.data);
      // the damage photos go to the row now; the dialog closes once they are in
      if (rule.damages) setRowId(row.id);
      else onDone();
    } catch (error) {
      // a number past what the application still waits for is told at its field
      const over = error instanceof ApiFailure && error.details.find((d) => d.path === 'units');
      if (over)
        setErrors({ units: te.has(over.code as never) ? te(over.code as never) : over.message });
      else setFailure(error instanceof ApiFailure ? error.message : String(error));
    } finally {
      setPending(false);
    }
  };

  const title = t('title', { name: account.volunteerName });
  const field = (
    <RowPhotosField
      label={t('damage_photos')}
      hint={rowId ? undefined : t('damage_hint')}
      error={rowId ? undefined : photoError}
      value={
        rowId
          ? photos.items
          : picked.map((p): UploadItem => ({
              id: p.id,
              name: p.file.name,
              state: 'selected',
              removable: true,
            }))
      }
      onAdd={(files) => {
        if (rowId) return;
        setPhotoError(undefined);
        setPicked((list) =>
          [...list, ...files.map((file) => ({ id: uuidv7(), file }))].slice(0, ROW_PHOTOS_MAX),
        );
      }}
      onRemove={(id) => {
        if (!rowId) setPicked((list) => list.filter((p) => p.id !== id));
      }}
      onRetry={photos.retry}
    />
  );
  return (
    <Dialog
      title={title}
      size="medium"
      open
      // a written row is closed as done, its photos sent or left for the alert
      onClose={rowId ? onDone : onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        rowId ? (
          <Button variant="secondary" onClick={onDone}>
            {tc('close')}
          </Button>
        ) : (
          <DialogActions
            cancelLabel={tc('cancel')}
            onCancel={onClose}
            submitLabel={t('submit')}
            onSubmit={() => void save()}
            pending={pending}
            disabled={!draft || !chosen}
          />
        )
      }
    >
      {rowId ? (
        <Stack gap={2}>
          {photos.stopped ? (
            <Alert tone="warning">{t('photo_failed')}</Alert>
          ) : (
            <Text tone="muted">{t('sending')}</Text>
          )}
          {field}
        </Stack>
      ) : waiting.isPending || items.isPending ? (
        <Skeleton shape="text" />
      ) : !waiting.data?.length ? (
        <Text tone="muted">{t('none', { unit })}</Text>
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
                const next = outcome as DistributionOutcome;
                // a row that hands over starts at the saplings approved, when none were given
                setDraft(
                  emptyDraft(
                    next,
                    unitsLeft !== null && OUTCOME_RULES[next].handsOver ? String(unitsLeft) : '',
                  ),
                );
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
              countsUnits={countsUnits}
              unitsLeft={unitsLeft}
              today={today}
              errors={errors}
              onChange={setDraft}
              onTakePhoto={() => undefined}
              onClear={() => setDraft(null)}
            />
          )}
          {damages && field}
          <Text tone="muted" size="small">
            {t('photos')}
          </Text>
        </Stack>
      )}
    </Dialog>
  );
}
