import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { ISSUE_LIMITS, issueRaisePayloadSchema } from '@css/shared/issues';
import {
  Button,
  Card,
  Combobox,
  Form,
  FormSelectField,
  FormSubmitButton,
  FormTextField,
  Stack,
} from '@/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import type { z } from 'zod';
import type { IssueSet } from '../../api/schemas/sync';
import { useSchemaResolver } from '../../lib/form-schema';
import { photoMessage } from '../applications/use-local-records';
import { TakenPhotos, useTakenPhotos } from '../photos/TakenPhotos';
import { loadIssuesStore } from './use-phone-issues';

/** How a house is named to its volunteer: the person and the application number. */
export function useHouseLabel() {
  const t = useTranslations('issues.office');
  return (house: Pick<IssueSet['houses'][number], 'appNo' | 'beneficiaryName'>) =>
    [house.beneficiaryName, house.appNo ?? t('no_number')].filter(Boolean).join(' · ');
}

type Told = z.infer<typeof issueRaisePayloadSchema>;

/**
 * A problem told on the site: its type, the house where the project builds houses, what went
 * wrong and photos of it. It is kept on the phone and goes to the office with the network.
 */
export function RaiseIssueForm({
  set,
  houseId,
  onSaved,
  onCancel,
}: {
  set: IssueSet;
  /** The house the form was opened for. */
  houseId: string | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('issues.raise_dialog');
  const tp = useTranslations('issues.phone');
  const tq = useTranslations('sync');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const houseLabel = useHouseLabel();
  // the form leaves with the address a moment later: a second press in between would tell it twice
  const [kept, setKept] = useState(false);
  const taken = useTakenPhotos(ISSUE_LIMITS.photos);
  const [house, setHouse] = useState(
    set.houses.some((h) => h.applicationId === houseId) ? houseId : null,
  );
  const form = useForm<Told>({
    resolver: useSchemaResolver(issueRaisePayloadSchema),
    defaultValues: { typeCode: '', description: '' },
  });
  const save = async (told: Told) => {
    try {
      const store = await loadIssuesStore();
      await store.queueIssue({
        projectId: set.projectId,
        applicationId: house,
        told,
        photos: taken.photos,
      });
      setKept(true);
      onSaved();
    } catch (error) {
      form.setError('root.server', { message: photoMessage(error, tq) ?? tc('state.error.text') });
    }
  };
  return (
    <Card title={t('title')}>
      <Form
        form={form}
        onSubmit={save}
        label={t('title')}
        error={form.formState.errors.root?.server?.message}
      >
        <FormSelectField
          name="typeCode"
          label={t('type')}
          options={set.types.map((x) => ({ value: x.code, label: localized(x.label, locale) }))}
          required
        />
        {set.houses.length > 0 ? (
          <Combobox
            label={t('house')}
            hint={t('house_hint')}
            options={set.houses.map((h) => ({ value: h.applicationId, label: houseLabel(h) }))}
            value={house}
            onChange={setHouse}
          />
        ) : null}
        <FormTextField
          name="description"
          label={t('description')}
          hint={tp('description_hint')}
          rows={4}
          maxLength={ISSUE_LIMITS.description}
          required
        />
        <TakenPhotos
          taken={taken}
          source={set.photoSource}
          cameraTitle={tp('camera_title')}
          hint={
            taken.full
              ? tp('photo_limit', { count: formatCount(ISSUE_LIMITS.photos, locale) })
              : tp('photos_hint')
          }
        />
        <Stack direction="row" gap={1} wrap>
          <FormSubmitButton disabled={taken.preparing || kept}>{t('submit')}</FormSubmitButton>
          <Button variant="text" onClick={onCancel}>
            {tc('action.cancel')}
          </Button>
        </Stack>
      </Form>
    </Card>
  );
}
