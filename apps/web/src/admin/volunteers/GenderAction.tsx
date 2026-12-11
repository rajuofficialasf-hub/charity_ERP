import {
  GENDERS,
  type VolunteerGenderRequest,
  volunteerGenderRequestSchema,
} from '@css/shared/registration';
import { Button, Dialog, Form, RadioGroup, Text } from '@/ui';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { setVolunteerGender } from './volunteers-api';

/**
 * The office sets the gender of a volunteer who registered before the form asked it, or corrects a
 * wrong one. The volunteer changes their own through an edit request.
 */
export function GenderAction({
  volunteerId,
  name,
  gender,
  onDone,
}: {
  volunteerId: string;
  name: string;
  gender: VolunteerGenderRequest['gender'] | null;
  onDone: (message: string) => void;
}) {
  const t = useTranslations('admin.volunteers.gender');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" startIcon="user" onClick={() => setOpen(true)}>
        {gender ? t('change') : t('set')}
      </Button>
      {open && (
        <GenderDialog
          volunteerId={volunteerId}
          name={name}
          gender={gender}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            onDone(t('done'));
          }}
        />
      )}
    </>
  );
}

function GenderDialog({
  volunteerId,
  name,
  gender,
  onClose,
  onDone,
}: {
  volunteerId: string;
  name: string;
  gender: VolunteerGenderRequest['gender'] | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('admin.volunteers.gender');
  const tf = useTranslations('registration');
  const tc = useTranslations('common');
  const form = useForm<VolunteerGenderRequest>({
    resolver: useSchemaResolver(volunteerGenderRequestSchema),
    defaultValues: gender ? { gender } : {},
    reValidateMode: 'onSubmit',
  });
  const ready = volunteerGenderRequestSchema.safeParse(useWatch({ control: form.control })).success;
  const pending = form.formState.isSubmitting;

  const send = async ({ gender: chosen }: VolunteerGenderRequest) => {
    try {
      await setVolunteerGender(volunteerId, chosen);
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    onDone();
  };

  return (
    <Dialog
      title={t('title', { name })}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      actions={
        <DialogActions
          cancelLabel={tc('action.cancel')}
          onCancel={onClose}
          submitLabel={t('save')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={!ready}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={t('title', { name })}
        error={form.formState.errors.root?.server?.message}
      >
        <Controller
          control={form.control}
          name="gender"
          render={({ field }) => (
            <RadioGroup
              label={tf('form.gender')}
              options={GENDERS.map((value) => ({ value, label: tf(`lists.gender.${value}`) }))}
              value={field.value ?? ''}
              onChange={(value) => field.onChange(value as VolunteerGenderRequest['gender'])}
            />
          )}
        />
        <Text tone="muted">{t('note')}</Text>
      </Form>
    </Dialog>
  );
}
