import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { animalAllocationSchema } from '@css/shared/qurbani';
import {
  Alert,
  Button,
  DataTable,
  type DataTableExtendedColumn,
  Dialog,
  SelectField,
  Stack,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import type { Allocation } from '../../api/schemas';
import { LoadError } from '../../components/LoadError';
import { AddressFields } from '../../features/registration/AddressFields';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { PAGE_SIZE } from '../list-paging';
import {
  type Animal,
  allocateAnimals,
  animalPage,
  animalsKey,
} from '../projects/qurbani/qurbani-api';

/** The place a volunteer's animals are sacrificed at, as the address fields hold it. */
interface Spot {
  divisionId: string | null;
  districtId: string | null;
  upazilaId: string | null;
  unionId: string | null;
}
interface AllocateFields {
  animalIds: string[];
  spot: Spot;
}

const SCHEMA = z
  .object({
    animalIds: z.array(z.string()),
    spot: z.object({
      divisionId: z.string().nullable(),
      districtId: z.string().nullable(),
      upazilaId: z.string().nullable(),
      unionId: z.string().nullable(),
    }),
  })
  .transform((v) => ({
    animalIds: v.animalIds,
    spot: {
      districtId: v.spot.districtId ?? '',
      upazilaId: v.spot.upazilaId ?? '',
      unionId: v.spot.unionId ?? '',
    },
  }))
  .pipe(animalAllocationSchema);

/**
 * The animals given to a volunteer of a Qurbani session, on the volunteer's profile: the animals
 * not yet given, a page at a time and by kind, ticked, with the spot of the Qurbani, which starts
 * from the volunteer's own area. The server gives the whole request or nothing (a fifth goat and
 * an animal already given are refused with the reason) and warns of each cow with free shares.
 */
export function AllocateDialog({
  projectId,
  userId,
  volunteerName,
  area,
  onClose,
  onDone,
}: {
  projectId: string;
  userId: string;
  volunteerName: string;
  /** The volunteer's own area, where the spot starts. */
  area: Spot;
  onClose: () => void;
  onDone: (allocation: Allocation) => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const tl = useTranslations('admin.volunteers.animals');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const count = (n: number) => formatCount(n, locale);
  const form = useForm<AllocateFields>({
    resolver: useSchemaResolver(SCHEMA),
    defaultValues: { animalIds: [], spot: area },
    reValidateMode: 'onSubmit',
  });
  const { animalIds } = useWatch({ control: form.control }) as AllocateFields;
  const pending = form.formState.isSubmitting;
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: [...animalsKey(projectId), 'free', type, page],
    queryFn: () => animalPage(projectId, { allocated: 'no', ...(type ? { type } : {}) }, page),
  });
  const rows = list.data?.data ?? [];
  const total = typeof list.data?.meta.total === 'number' ? list.data.meta.total : rows.length;
  const name = (a: Pick<Animal, 'type' | 'number'>) => t(`animal.${a.type}`, { number: a.number });
  const save = async (v: AllocateFields) => {
    try {
      const body = SCHEMA.parse(v);
      onDone(await allocateAnimals(projectId, userId, body));
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
    }
  };
  const columns: DataTableExtendedColumn<Animal>[] = [
    { id: 'animal', header: tl('column.animal'), cell: name, isRowHeader: true },
    {
      id: 'shares',
      header: tl('column.shares'),
      cell: (a) =>
        tl(a.full ? 'shares_full' : 'shares_free', {
          taken: count(a.taken),
          total: count(a.totalShares),
          free: count(a.free),
        }),
    },
  ];
  const failure = form.formState.errors.root?.server?.message;
  // a level left empty puts its error under that level; any of them asks for the whole spot
  const spotError = Boolean(form.formState.errors.spot);

  return (
    <Dialog
      title={tl('dialog_title', { name: volunteerName })}
      size="large"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('action.cancel')}
          onCancel={onClose}
          submitLabel={tl('submit')}
          onSubmit={() => void form.handleSubmit(save)()}
          pending={pending}
          disabled={animalIds.length === 0}
        />
      }
    >
      <Stack gap={2}>
        {failure ? <Alert tone="error">{failure}</Alert> : null}
        <Alert tone="info">{tl('rule')}</Alert>
        <fieldset className="admin-filter-group">
          <legend>{tl('spot')}</legend>
          <Controller
            control={form.control}
            name="spot"
            render={({ field }) => (
              <AddressFields
                value={field.value}
                onChange={(a) => field.onChange(a)}
                errors={spotError ? { unionId: tl('spot_needed') } : undefined}
              />
            )}
          />
        </fieldset>
        <SelectField
          label={tl('type')}
          value={type}
          options={(['cow', 'goat'] as const).map((v) => ({
            value: v,
            label: t(`animals.type.${v}`),
          }))}
          onChange={(v) => {
            setType(v);
            setPage(1);
          }}
        />
        <DataTable
          label={tl('free_animals')}
          columns={columns}
          rows={rows}
          getRowId={(a) => a.id}
          rowLabel={name}
          loading={list.isPending}
          selectionMode="multiple"
          selectedIds={new Set(animalIds)}
          onSelectionChange={(ids) => form.setValue('animalIds', [...ids])}
          error={
            list.error ? (
              <LoadError error={list.error} onRetry={() => void list.refetch()} />
            ) : undefined
          }
          emptyTitle={tl('none_free')}
          cardRenderer={(a) => <strong>{name(a)}</strong>}
        />
        {page > 1 || page * PAGE_SIZE < total ? (
          <Stack direction="row" gap={1}>
            {page > 1 ? (
              <Button variant="text" onClick={() => setPage(page - 1)}>
                {tl('previous')}
              </Button>
            ) : null}
            {page * PAGE_SIZE < total ? (
              <Button variant="text" onClick={() => setPage(page + 1)}>
                {tl('next')}
              </Button>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </Dialog>
  );
}
