import { PROGRESS_LIMITS, PROGRESS_OUTCOMES } from '@css/shared/construction';
import { formatCount, isoDateInDhaka } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Button, Form, FormSubmitButton, Text } from '@/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import type { ConstructionSet } from '../../api/schemas/sync';
import { useSchemaResolver } from '../../lib/form-schema';
import { photoMessage } from '../applications/use-local-records';
import { TakenPhotos, useTakenPhotos } from '../photos/TakenPhotos';
import type { HouseNow } from './house-now';
import {
  emptyProgress,
  progressFields,
  type ProgressValues,
  progressWords,
} from './progress-fields';
import { ProgressFields } from './ProgressFields';
import { loadConstructionStore } from './use-houses';

/**
 * The day's update of one house, kept on the phone with its photos: the stage goes on, is done
 * (with at least one photo) or is stuck (with its problem, unless an earlier one is still open).
 */
export function HouseForm({
  projectId,
  set,
  house,
  name,
  onSaved,
  onCancel,
}: {
  projectId: string;
  set: ConstructionSet;
  house: HouseNow;
  name: string;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('construction');
  const te = useTranslations('errors.validation');
  const tq = useTranslations('sync');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  // what the form was opened for: a sync may move the house on under it
  const [opened] = useState({ stage: house.currentStage!, needsProblem: !house.stuckIssueOpen });
  const taken = useTakenPhotos(PROGRESS_LIMITS.photos);
  const { photos } = taken;
  const [noPhoto, setNoPhoto] = useState(false);
  const form = useForm<ProgressValues>({
    resolver: useSchemaResolver(progressFields(opened.needsProblem)),
    defaultValues: emptyProgress(isoDateInDhaka(new Date())),
    reValidateMode: 'onSubmit',
  });
  const outcome = useWatch({ control: form.control, name: 'outcome' });
  const stuck = outcome === 'blocked';
  // a project without an issue log has nowhere to keep a problem, so no stage of it is told stuck
  const outcomes = PROGRESS_OUTCOMES.filter(
    (o) => o !== 'blocked' || !opened.needsProblem || set.issueTypes.length > 0,
  );

  const save = async (values: ProgressValues) => {
    const photoMissing = values.outcome === 'stage_done' && photos.length === 0;
    setNoPhoto(photoMissing);
    if (photoMissing) return;
    try {
      const store = await loadConstructionStore();
      await store.queueUpdate({
        projectId,
        applicationId: house.applicationId,
        update: {
          stage: opened.stage,
          outcome: values.outcome,
          // the day of the save: the page may have been open since yesterday
          on: isoDateInDhaka(new Date()),
          ...progressWords(values, values.outcome === 'blocked' && opened.needsProblem),
        },
        photos,
      });
      onSaved();
    } catch (error) {
      form.setError('root.server', { message: photoMessage(error, tq) ?? tc('state.error.text') });
    }
  };

  const stage = set.stages.find((s) => s.key === opened.stage);
  const title = t('progress.dialog.title', { stage: stage ? localized(stage.label, locale) : '' });
  return (
    <Form
      form={form}
      onSubmit={save}
      label={title}
      error={form.formState.errors.root?.server?.message}
    >
      <ProgressFields
        form={form}
        outcomes={outcomes}
        types={set.issueTypes}
        tellsProblem={stuck && opened.needsProblem}
      >
        {stuck && !opened.needsProblem ? (
          <Text tone="muted" size="small">
            {t('today.stuck_open')}
          </Text>
        ) : null}
      </ProgressFields>
      <TakenPhotos
        taken={taken}
        source={set.photoSource}
        cameraTitle={t('today.camera_title', { name })}
        hint={
          taken.full
            ? t('today.photo_limit', { count: formatCount(PROGRESS_LIMITS.photos, locale) })
            : outcome === 'stage_done'
              ? t('progress.dialog.photos_needed')
              : t('progress.dialog.photos_hint')
        }
        error={noPhoto && photos.length === 0 ? te('stage_photo') : undefined}
      />
      <div className="construction-line">
        <FormSubmitButton disabled={taken.preparing}>{t('progress.dialog.send')}</FormSubmitButton>
        <Button variant="text" onClick={onCancel}>
          {tc('action.cancel')}
        </Button>
      </div>
    </Form>
  );
}
