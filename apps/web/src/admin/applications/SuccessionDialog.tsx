import {
  NO_RECEIVER_RELATIONS,
  SUCCESSION_LIMITS,
  SUCCESSION_OUTCOMES,
} from '@css/shared/construction';
import { REPORTED_STATUSES } from '@css/shared/distribution';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Alert,
  Dialog,
  Form,
  FormSelectField,
  FormTextField,
  RadioGroup,
  Stack,
  Text,
  useToast,
} from '@/ui';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { decideSuccession, type HouseProgress } from '../../features/construction/progress-api';
import { useReferenceList } from '../../features/expenses/expenses-api';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';

/** The answer for a receiver the profile's family list does not hold. */
const UNLISTED = 'unlisted';

const REQUIRED = 'validation.required';
const FIELDS = z
  .object({
    status: z.enum(REPORTED_STATUSES, { message: REQUIRED }),
    outcome: z.enum(SUCCESSION_OUTCOMES, { message: REQUIRED }),
    /** A member of the list, or that the list does not hold them. */
    receiver: z.string(),
    name: z.string().trim().max(SUCCESSION_LIMITS.name, 'validation.too_long'),
    relationshipCode: z.string(),
    reason: z.string().trim().min(1, REQUIRED).max(SUCCESSION_LIMITS.reason, 'validation.too_long'),
  })
  .superRefine((v, ctx) => {
    if (v.outcome !== 'family_member') return;
    const need = (path: 'receiver' | 'name' | 'relationshipCode') => {
      if (!v[path]) ctx.addIssue({ code: 'custom', path: [path], message: REQUIRED });
    };
    need('receiver');
    if (v.receiver !== UNLISTED) return;
    need('name');
    need('relationshipCode');
  });
type Fields = z.input<typeof FIELDS>;

/**
 * The final approver's decision on a house whose owner died or moved away: what happened, and
 * either who in the family receives the house, from the profile's list or by name and relation, or
 * that it is not built. The reason is always asked. The decision is sent under the version the
 * page read, so a house that changed in between is read again first.
 */
export function SuccessionDialog({
  house: h,
  onDone,
  onClose,
}: {
  house: HouseProgress;
  onDone: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('construction.succession');
  const tr = useTranslations('distribution.status');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const listed = h.familyMembers;
  const form = useForm<Fields>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: {
      // a later decision is about the same event, whose word is known
      status: h.successions[0]?.status,
      outcome: undefined,
      receiver: listed.length ? '' : UNLISTED,
      name: '',
      relationshipCode: '',
      reason: '',
    },
    reValidateMode: 'onSubmit',
  });
  const [outcome, receiver] = useWatch({ control: form.control, name: ['outcome', 'receiver'] });
  const names = outcome === 'family_member' && receiver === UNLISTED;
  const relations = useReferenceList('relationship');
  const pending = form.formState.isSubmitting;
  const toast = useToast();

  const send = async (v: Fields) => {
    try {
      await decideSuccession(h.applicationId, h.etag, {
        status: v.status,
        outcome: v.outcome,
        reason: v.reason.trim(),
        ...(v.outcome === 'not_built'
          ? {}
          : v.receiver === UNLISTED
            ? { name: v.name.trim(), relationshipCode: v.relationshipCode }
            : { familyMemberId: v.receiver }),
      });
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    // told where the official is looking, not only at the page's top
    toast.success(
      v.outcome === 'not_built'
        ? t('done.not_built')
        : t('done.family_member', {
            name:
              v.receiver === UNLISTED
                ? v.name.trim()
                : (listed.find((m) => m.id === v.receiver)?.name ?? ''),
          }),
    );
    onDone();
  };

  return (
    <Dialog
      title={t('title')}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('action.cancel')}
          onCancel={onClose}
          submitLabel={t('send')}
          submitVariant={outcome === 'not_built' ? 'danger' : undefined}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={t('title')}
        error={form.formState.errors.root?.server?.message}
      >
        <Controller
          control={form.control}
          name="status"
          render={({ field, fieldState }) => (
            <RadioGroup
              label={t('status')}
              required
              options={REPORTED_STATUSES.map((value) => ({ value, label: tr(value) }))}
              value={field.value ?? null}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={form.control}
          name="outcome"
          render={({ field, fieldState }) => (
            <RadioGroup
              label={t('outcome.label')}
              required
              options={SUCCESSION_OUTCOMES.map((value) => ({
                value,
                label: t(`outcome.${value}`),
              }))}
              value={field.value ?? null}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
        {outcome === 'family_member' ? (
          <Stack gap={3}>
            {listed.length ? (
              <Controller
                control={form.control}
                name="receiver"
                render={({ field, fieldState }) => (
                  <RadioGroup
                    label={t('receiver.label')}
                    required
                    options={[
                      ...listed.map((m) => ({
                        value: m.id,
                        label: m.relationship
                          ? t('person', {
                              name: m.name,
                              relationship: localized(m.relationship, locale),
                            })
                          : m.name,
                      })),
                      { value: UNLISTED, label: t('receiver.unlisted') },
                    ]}
                    value={field.value || null}
                    onChange={field.onChange}
                    error={fieldState.error?.message}
                  />
                )}
              />
            ) : (
              <Text tone="muted">{t('receiver.none_listed')}</Text>
            )}
            {names ? (
              <>
                <FormTextField name="name" label={t('receiver.name')} required />
                <FormSelectField
                  name="relationshipCode"
                  label={t('receiver.relationship')}
                  required
                  options={(relations.data ?? [])
                    .filter((r) => r.active && !NO_RECEIVER_RELATIONS.includes(r.code))
                    .map((r) => ({ value: r.code, label: localized(r.label, locale) }))}
                />
                {relations.isError ? <Alert tone="error">{tc('state.error.text')}</Alert> : null}
              </>
            ) : null}
            <Text tone="muted">{t('note.family_member')}</Text>
          </Stack>
        ) : null}
        {outcome === 'not_built' ? <Alert tone="warning">{t('note.not_built')}</Alert> : null}
        <FormTextField name="reason" label={t('reason')} rows={3} required />
        {h.successions.length ? null : <Text tone="muted">{t('note.profile')}</Text>}
      </Form>
    </Dialog>
  );
}
