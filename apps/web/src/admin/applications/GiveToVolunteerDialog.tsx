import { uuidv7 } from '@css/shared';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Combobox, Dialog, Form, LoadingState, Text } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import type { Assignment } from '../../api/schemas';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { assignments, volunteersKey } from '../projects/volunteers/project-volunteers-api';
import { giveToVolunteer } from './applications-api';

const FIELDS = z.object({ volunteer: z.string().min(1) });
type GiveFields = z.infer<typeof FIELDS>;

/** The pages of the project's volunteers the dialog reads at most, a hundred a page. */
const MAX_PAGES = 10;

/** An application the dialog gives, with the version the list showed. */
export interface ChosenApplication {
  id: string;
  etag: string;
}
/** An application the server refused, with the code that says why. */
export interface RefusedApplication {
  id: string;
  code: string | null;
}

/** Every volunteer working on the project in the caller's areas, page after page. */
async function workingVolunteers(projectId: string): Promise<Assignment[]> {
  const out: Assignment[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const read = await assignments(projectId, cursor);
    out.push(...read.data);
    cursor = read.meta.nextCursor ?? null;
    if (!cursor) break;
  }
  return out;
}

/**
 * Tree planting applications given to one volunteer of the project, who makes their field visit
 * and later gives their saplings. Only a volunteer who agreed to the project's rules is offered.
 * Each application is decided on its own by the server, and the refused ones are handed back.
 */
export function GiveToVolunteerDialog({
  projectId,
  applications,
  onClose,
  onDone,
}: {
  projectId: string;
  applications: readonly ChosenApplication[];
  onClose: () => void;
  onDone: (outcome: { done: number; refused: RefusedApplication[] }) => void;
}) {
  const t = useTranslations('applications.office.give');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const volunteers = useQuery({
    queryKey: [...volunteersKey(projectId), 'working'],
    queryFn: () => workingVolunteers(projectId),
    // who works on the project changes elsewhere: every opening waits for the current list
    gcTime: 0,
  });
  // one id per application, so a press repeated after a lost answer is the same request
  const [rows] = useState(() =>
    applications.map((a) => ({ clientUuid: uuidv7(), applicationId: a.id, ifMatch: a.etag })),
  );
  const [sent, setSent] = useState<{ volunteer: string; key: string } | null>(null);
  const form = useForm<GiveFields>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: { volunteer: '' },
  });
  const chosen = useWatch({ control: form.control, name: 'volunteer' });
  const pending = form.formState.isSubmitting;
  const working = (volunteers.data ?? []).filter((v) => v.consentStatus === 'accepted');

  const send = async ({ volunteer }: GiveFields) => {
    const key = sent?.volunteer === volunteer ? sent.key : uuidv7();
    setSent({ volunteer, key });
    try {
      const { results } = await giveToVolunteer(projectId, key, {
        volunteerUserId: volunteer,
        applications: rows,
      });
      const applicationOf = new Map(rows.map((r) => [r.clientUuid, r.applicationId]));
      const refused = results.flatMap((r) => {
        const id = applicationOf.get(r.clientUuid);
        return r.result === 'done' || !id ? [] : [{ id, code: r.code }];
      });
      onDone({ done: results.length - refused.length, refused });
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
    }
  };

  const title = t('dialog.title', { count: formatCount(applications.length, locale) });
  return (
    <Dialog
      title={title}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('action.cancel')}
          onCancel={onClose}
          submitLabel={t('dialog.send')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={!chosen}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={title}
        error={form.formState.errors.root?.server?.message}
      >
        {volunteers.isPending ? (
          <LoadingState />
        ) : volunteers.isError ? (
          <Alert tone="error">{tc('state.error.text')}</Alert>
        ) : working.length === 0 ? (
          <Alert tone="info">{t('dialog.none')}</Alert>
        ) : (
          <Controller
            control={form.control}
            name="volunteer"
            render={({ field, fieldState }) => (
              <Combobox
                label={t('dialog.volunteer')}
                hint={t('dialog.volunteer_hint')}
                required
                options={working.map((v) => ({
                  value: v.userId,
                  label: t('dialog.option', {
                    name: v.displayName,
                    count: formatCount(v.applicationsCounted, locale),
                  }),
                }))}
                value={field.value || null}
                onChange={(value) => field.onChange(value ?? '')}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
        )}
        <Text tone="muted">{t('dialog.note')}</Text>
      </Form>
    </Dialog>
  );
}
