import { uuidv7 } from '@css/shared';
import type { HouseWorkerKind } from '@css/shared/construction';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Dialog, Form, LoadingState, RadioGroup, Text } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import type { HouseWorkerCandidate } from '../../../api/schemas';
import { showFailure, useSchemaResolver } from '../../../lib/form-schema';
import { DialogActions } from '../../DialogActions';
import { assignHouseWorkers, houseWorkerCandidates } from './construction-api';
import { type WorkOf, workOf } from '../../../lib/work-kind';

/** The answer that leaves a person of the house as they are. */
const KEEP = 'keep';
const FIELDS = z.object({ paid_volunteer: z.string(), local_daee: z.string() });
type WorkerFields = z.infer<typeof FIELDS>;

/** A house the dialog gives its people, with the version the page read. */
export interface ChosenHouse {
  id: string;
  etag: string;
}
/** A house the server refused, with the code that says why. */
export interface RefusedHouse {
  id: string;
  code: string | null;
}

/**
 * The paid volunteer and the Local দায়ী of one house or of several at once, among the people
 * working on the project in the houses' areas. Either may be left as it is. A person who may take
 * none of the chosen houses is shown but cannot be chosen, with the reason in their line. Each
 * house is decided on its own by the server, and the refused ones are handed back.
 */
export function WorkersDialog({
  work = workOf('construction'),
  projectId,
  houses,
  current,
  onClose,
  onDone,
}: {
  /** The kind of work: its words, and the people it is given (a tube well only a paid volunteer). */
  work?: WorkOf;
  projectId: string;
  houses: readonly ChosenHouse[];
  /** The people of the one house, marked in the list; none when several are chosen. */
  current?: Partial<Record<HouseWorkerKind, string>>;
  onClose: () => void;
  onDone: (outcome: { done: number; refused: RefusedHouse[] }) => void;
}) {
  const t = useTranslations('construction.dialog');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const w = { work: work.kind };
  const kinds = work.staged.gives;
  const ids = houses.map((h) => h.id);
  const candidates = useQuery({
    queryKey: ['house-worker-candidates', projectId, ids],
    queryFn: () => houseWorkerCandidates(projectId, ids),
    // who works where changes elsewhere: every opening waits for the current list
    gcTime: 0,
  });
  // one id per house, so a press repeated after a lost answer is the same request
  const [rows] = useState(() =>
    houses.map((h) => ({ clientUuid: uuidv7(), applicationId: h.id, ifMatch: h.etag })),
  );
  const [sent, setSent] = useState<{ choice: string; key: string } | null>(null);
  const form = useForm<WorkerFields>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: { paid_volunteer: KEEP, local_daee: KEEP },
  });
  const [paid, daee] = useWatch({ control: form.control, name: ['paid_volunteer', 'local_daee'] });
  const pending = form.formState.isSubmitting;
  const nothing = paid === KEEP && daee === KEEP;

  const send = async (values: WorkerFields) => {
    const choice = `${values.paid_volunteer}|${values.local_daee}`;
    const key = sent?.choice === choice ? sent.key : uuidv7();
    setSent({ choice, key });
    try {
      const { results } = await assignHouseWorkers(projectId, key, {
        houses: rows,
        ...(values.paid_volunteer === KEEP ? {} : { paidVolunteerUserId: values.paid_volunteer }),
        ...(values.local_daee === KEEP ? {} : { daeeUserId: values.local_daee }),
      });
      const houseOf = new Map(rows.map((r) => [r.clientUuid, r.applicationId]));
      const refused = results.flatMap((r) => {
        const id = houseOf.get(r.clientUuid);
        return r.result === 'done' || !id ? [] : [{ id, code: r.code }];
      });
      onDone({ done: results.length - refused.length, refused });
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
    }
  };

  const line = (c: HouseWorkerCandidate) =>
    [
      c.name,
      t('houses', { ...w, count: formatCount(c.activeCount, locale) }),
      ...(c.fits === 0
        ? [t('fits_none', w)]
        : c.fits < houses.length
          ? [
              t('fits_some', {
                ...w,
                count: formatCount(c.fits, locale),
                total: formatCount(houses.length, locale),
              }),
            ]
          : []),
    ].join(' · ');
  const listOf = (kind: HouseWorkerKind) =>
    (kind === 'paid_volunteer' ? candidates.data?.paidVolunteers : candidates.data?.daees) ?? [];
  const currentOf = (kind: HouseWorkerKind) =>
    kind === 'paid_volunteer' ? current?.paid_volunteer : current?.local_daee;
  const title = t('title', {
    ...w,
    n: houses.length,
    count: formatCount(houses.length, locale),
  });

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
          submitLabel={t('save')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={nothing}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={title}
        error={form.formState.errors.root?.server?.message}
      >
        {candidates.isPending ? (
          <LoadingState />
        ) : candidates.isError ? (
          <Alert tone="error">{tc('state.error.text')}</Alert>
        ) : (
          kinds.map((kind) =>
            listOf(kind).length === 0 ? (
              <Alert key={kind} tone="info">
                {t(kind === 'paid_volunteer' ? 'no_paid' : 'no_daee')}
              </Alert>
            ) : (
              <Controller
                key={kind}
                control={form.control}
                name={kind}
                render={({ field, fieldState }) => (
                  <RadioGroup
                    label={kind === 'paid_volunteer' ? t(kind, w) : t(kind)}
                    options={[
                      { value: KEEP, label: t('keep') },
                      ...listOf(kind)
                        .filter((c) => c.userId !== currentOf(kind))
                        .map((c) => ({ value: c.userId, label: line(c), disabled: c.fits === 0 })),
                    ]}
                    value={field.value}
                    onChange={field.onChange}
                    error={fieldState.error?.message}
                  />
                )}
              />
            ),
          )
        )}
        <Text tone="muted">{t('note')}</Text>
      </Form>
    </Dialog>
  );
}
