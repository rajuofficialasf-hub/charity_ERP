import { toEnglishDigits, uuidv7 } from '@css/shared';
import { dispatchCreateSchema } from '@css/shared/distribution';
import { isoDateInDhaka } from '@css/shared/format';
import { Dialog, Form, FormDateField, FormSelectField, FormTextField, Skeleton, Text } from '@/ui';
import { type InfiniteData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { StockUnit } from './distribution-api';
import { z } from 'zod';
import { showFailure, useSchemaResolver } from '../../../lib/form-schema';
import { DialogActions } from '../../DialogActions';
import { profileKey, volunteerProfile } from '../../volunteers/volunteers-api';
import { assignments, volunteersKey } from '../volunteers/project-volunteers-api';
import { createDispatch, type Dispatch, dispatchesKey } from './distribution-api';

/** The dispatch as typed: the numbers as text, empty fields as empty text. */
const FIELDS = z.object({
  volunteerId: z.string(),
  quantity: z.string(),
  dispatchedOn: z.string(),
  courierName: z.string(),
  courierAddress: z.string(),
  note: z.string(),
});
type DispatchFields = z.infer<typeof FIELDS>;

/** The request's body from what was typed; the courier office only when both parts are written. */
const bodyOf = (v: DispatchFields) => ({
  volunteerId: v.volunteerId,
  quantity: v.quantity === '' ? Number.NaN : Number(v.quantity),
  dispatchedOn: v.dispatchedOn,
  ...(v.courierName.trim() && v.courierAddress.trim()
    ? { courierAddress: { name: v.courierName.trim(), address: v.courierAddress.trim() } }
    : {}),
  ...(v.note.trim() ? { note: v.note.trim() } : {}),
});

/**
 * The dispatch's own rules, with a chosen volunteer and a courier office written whole or left
 * empty (the server then takes the profile's), each problem on its own field.
 */
const SCHEMA = FIELDS.superRefine((v, ctx) => {
  if (!v.volunteerId)
    ctx.addIssue({ code: 'custom', path: ['volunteerId'], message: 'validation.required' });
  const name = v.courierName.trim();
  const address = v.courierAddress.trim();
  if (name && !address)
    ctx.addIssue({ code: 'custom', path: ['courierAddress'], message: 'validation.required' });
  if (address && !name)
    ctx.addIssue({ code: 'custom', path: ['courierName'], message: 'validation.required' });
})
  .transform(bodyOf)
  .pipe(dispatchCreateSchema);
const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');

/**
 * Sends packages to one volunteer working on the project in the caller's areas: the volunteer,
 * the number, the day and the courier office, filled from the volunteer's profile and changed when
 * needed. Without a courier address the server takes the profile's, and refuses when there is none.
 */
export function DispatchDialog({
  projectId,
  unit = 'package',
  onClose,
  onDone,
}: {
  projectId: string;
  /** What the session sends: packages, or saplings on tree planting. */
  unit?: StockUnit;
  onClose: () => void;
  onDone: (sent: Dispatch) => void;
}) {
  const t = useTranslations('distribution.office.dispatch');
  const tc = useTranslations('common.action');
  const ts = useTranslations('common.state.error');
  // one key for this dispatch, so a second press while the first is on its way answers the first
  const [key] = useState(() => uuidv7());
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const volunteers = useQuery({
    queryKey: [...volunteersKey(projectId), 'for-dispatch'],
    queryFn: async () => (await assignments(projectId, null)).data,
  });
  // only a volunteer who accepted the project's rules works on it
  const working = useMemo(
    () => (volunteers.data ?? []).filter((a) => a.consentStatus === 'accepted'),
    [volunteers.data],
  );
  const form = useForm<DispatchFields>({
    resolver: useSchemaResolver(SCHEMA),
    defaultValues: {
      volunteerId: '',
      quantity: '',
      dispatchedOn: today,
      courierName: '',
      courierAddress: '',
      note: '',
    },
    reValidateMode: 'onSubmit',
  });
  const chosen = useWatch({ control: form.control, name: 'volunteerId' });
  const profile = useQuery({
    queryKey: profileKey(chosen),
    queryFn: () => volunteerProfile(chosen),
    enabled: Boolean(chosen),
  });
  const fromProfile = profile.data?.courierAddress ?? null;
  // without one on the profile, the office this volunteer was last sent to, from the session's
  // dispatch list the page already holds
  const queryClient = useQueryClient();
  const lastSent = useMemo(() => {
    if (!chosen) return null;
    const pages = queryClient.getQueryData<InfiniteData<{ data: Dispatch[] }>>(
      dispatchesKey(projectId),
    );
    const theirs = (pages?.pages ?? [])
      .flatMap((p) => p.data)
      .filter((d) => d.volunteerId === chosen)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    return theirs[0]?.courierAddress ?? null;
  }, [chosen, projectId, queryClient]);
  // known once the profile is read, which may still have one of its own
  const courier = profile.data ? (fromProfile ?? lastSent) : null;
  // the two fields follow the chosen volunteer: empty while their profile loads or if it cannot
  // be read, then their courier office, never the one of a volunteer chosen before
  useEffect(() => {
    form.setValue('courierName', courier?.name ?? '');
    form.setValue('courierAddress', courier?.address ?? '');
  }, [chosen, courier, form]);
  const pending = form.formState.isSubmitting;
  const loadingProfile = Boolean(chosen) && profile.isPending;

  const send = async (values: DispatchFields) => {
    // Enter in a field sends too: not before the volunteer's courier office is known
    if (loadingProfile) return;
    let sent: Dispatch;
    try {
      sent = await createDispatch(projectId, key, dispatchCreateSchema.parse(bodyOf(values)));
    } catch (failure) {
      showFailure(form, failure, ts('text'));
      return;
    }
    onDone(sent);
  };

  return (
    <Dialog
      title={t('title')}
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
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={working.length === 0 || loadingProfile}
        />
      }
    >
      {volunteers.isPending ? (
        <Skeleton shape="text" />
      ) : working.length === 0 ? (
        <Text tone="muted">{t('no_volunteers')}</Text>
      ) : (
        <Form
          form={form}
          onSubmit={send}
          label={t('title')}
          error={form.formState.errors.root?.server?.message}
        >
          <FormSelectField
            name="volunteerId"
            label={t('volunteer')}
            placeholder={t('choose')}
            required
            options={working.map((a) => ({ value: a.volunteerId, label: a.displayName }))}
          />
          <FormTextField
            name="quantity"
            label={t('quantity', { unit })}
            required
            inputMode="numeric"
            maxLength={6}
            normalize={digitsOnly}
          />
          <FormDateField name="dispatchedOn" label={t('dispatched_on')} required max={today} />
          {chosen && profile.isPending ? (
            <Skeleton shape="text" />
          ) : chosen ? (
            <>
              <Text tone={courier ? 'muted' : 'default'} size="small">
                {fromProfile
                  ? t('courier_hint')
                  : courier
                    ? t('courier_last')
                    : t('courier_missing')}
              </Text>
              <FormTextField name="courierName" label={t('courier_name')} maxLength={200} />
              <FormTextField
                name="courierAddress"
                label={t('courier_address')}
                rows={2}
                maxLength={500}
              />
            </>
          ) : null}
          <FormTextField name="note" label={t('note')} rows={2} maxLength={500} />
        </Form>
      )}
    </Dialog>
  );
}
