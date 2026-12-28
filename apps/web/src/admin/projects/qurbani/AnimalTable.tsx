import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { ANIMAL_FLOW_STATES, ANIMAL_PHOTO_KINDS } from '@css/shared/qurbani';
import {
  type ActiveFilter,
  Button,
  Chip,
  type ColorTone,
  DataTable,
  type DataTableExtendedColumn,
  FilterBar,
  SelectField,
  Text,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { spotName } from '../../../features/qurbani/animal-name';
import { AreaFilter } from '../../AreaFilter';
import { PAGE_SIZE } from '../../list-paging';
import type { useTabView } from '../../use-tab-view';
import { type Animal, type AnimalFilterKey, animalPage, animalsKey } from './qurbani-api';

const YES_NO = ['yes', 'no'] as const;
const STATE_TONE: Record<Animal['state'], ColorTone> = {
  imported: 'warning',
  animal_allocated: 'info',
  notified: 'info',
  photos_sent: 'success',
  voucher: 'success',
};

/**
 * The animals of a Qurbani session: each with its shares taken of its total and the free ones
 * marked, its volunteer with the mobile, its spot, its step, its photos and how its donors were
 * told, filtered by kind, step, allocation, fullness and spot. Rows are ticked for the messages;
 * a row opens the animal with its shares by donor and its photos.
 */
export function AnimalTable({
  projectId,
  view,
  selected,
  onSelect,
  bulkActions,
  onOpen,
}: {
  projectId: string;
  view: ReturnType<typeof useTabView<AnimalFilterKey>>;
  /** The ticked animals, kept by the page across the list's pages; null when nothing is ticked. */
  selected: ReadonlyMap<string, Animal> | null;
  onSelect: ((animals: Map<string, Animal>) => void) | null;
  bulkActions?: ReactNode;
  onOpen: (animal: Animal) => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const ta = useTranslations('admin.projects.qurbani.animals');
  const locale = useLocale() as Locale;
  const { filters, setFilters, change, page, goTo } = view;
  const list = useQuery({
    queryKey: [...animalsKey(projectId), 'list', filters, page],
    queryFn: () => animalPage(projectId, filters, page),
  });
  const rows = list.data?.data ?? [];
  // a ticked animal on this page follows the list as it is read again (a photo in, a step on),
  // so the press sends what the office sees now, never what it was when ticked
  useEffect(() => {
    if (!selected || !onSelect || !list.data) return;
    const fresh = list.data.data.filter((a) => selected.has(a.id) && selected.get(a.id) !== a);
    if (fresh.length === 0) return;
    const next = new Map(selected);
    for (const a of fresh) next.set(a.id, a);
    onSelect(next);
  }, [list.data, selected, onSelect]);
  const count = (n: number) => formatCount(n, locale);
  const name = (a: Pick<Animal, 'type' | 'number'>) => t(`animal.${a.type}`, { number: a.number });

  const shares = (a: Animal) => (
    <span className="donor-shares">
      <span>{ta('taken', { taken: count(a.taken), total: count(a.totalShares) })}</span>
      {a.full ? null : <Chip tone="warning">{ta('free', { count: count(a.free) })}</Chip>}
    </span>
  );
  const volunteer = (a: Animal) =>
    a.volunteer ? (
      <span className="admin-person-text">
        <span className="admin-person-name">{a.volunteer.name}</span>
        {a.volunteer.mobile ? (
          <span className="admin-person-meta">{a.volunteer.mobile}</span>
        ) : null}
      </span>
    ) : (
      <Text tone="muted">{ta('no_volunteer')}</Text>
    );
  const spot = (a: Animal) => spotName(a.spot, locale) ?? <Text tone="muted">{ta('no_spot')}</Text>;
  const state = (a: Animal) => (
    <span className="donor-state">
      <Chip tone={STATE_TONE[a.state]}>{ta(`state.${a.state}`)}</Chip>
      {a.messages.map((m) => (
        <Text key={`${m.kind}:${m.status}`} tone={m.status === 'failed' ? 'error' : 'muted'}>
          {ta('message_line', {
            kind: ta(`kind.${m.kind === 'animal_photos' ? 'animal_photos' : 'pre_notification'}`),
            status: t(`message.${m.status as 'sent'}`),
            count: count(m.count),
          })}
        </Text>
      ))}
    </span>
  );
  const photos = (a: Animal) =>
    a.volunteer ? (
      <Chip tone={a.photos.length === ANIMAL_PHOTO_KINDS.length ? 'success' : 'neutral'}>
        {ta('photos', { count: count(a.photos.length), total: count(ANIMAL_PHOTO_KINDS.length) })}
      </Chip>
    ) : null;
  const open = (a: Animal) => (
    <Button variant="secondary" size="small" onClick={() => onOpen(a)}>
      {ta('open')}
    </Button>
  );

  const columns: DataTableExtendedColumn<Animal>[] = [
    {
      id: 'animal',
      header: ta('column.animal'),
      cell: (a) => <strong>{name(a)}</strong>,
      isRowHeader: true,
    },
    { id: 'shares', header: ta('column.shares'), cell: shares },
    { id: 'volunteer', header: ta('column.volunteer'), cell: volunteer },
    { id: 'spot', header: ta('column.spot'), cell: spot, priority: 3 },
    { id: 'state', header: ta('column.state'), cell: state },
    { id: 'photos', header: ta('column.photos'), cell: photos, priority: 2 },
    { id: 'open', header: t('column.actions'), cell: open },
  ];

  const yesNo = YES_NO.map((v) => ({ value: v, label: t(`filter.${v}`) }));
  const chosen = (key: AnimalFilterKey, label: string, text: string): ActiveFilter[] =>
    // eslint-disable-next-line security/detect-object-injection -- one of the tab's filter keys
    filters[key]
      ? [{ id: key, label: `${label}: ${text}`, onRemove: () => change({ [key]: undefined }) }]
      : [];
  const activeFilters: ActiveFilter[] = [
    ...chosen('type', ta('filter.type'), filters.type ? ta(`type.${filters.type as 'cow'}`) : ''),
    ...chosen(
      'state',
      ta('filter.state'),
      filters.state ? ta(`state.${filters.state as 'imported'}`) : '',
    ),
    ...chosen(
      'allocated',
      ta('filter.allocated'),
      filters.allocated ? t(`filter.${filters.allocated as 'yes'}`) : '',
    ),
    ...chosen('full', ta('filter.full'), filters.full ? t(`filter.${filters.full as 'yes'}`) : ''),
    ...(filters.volunteerId
      ? [
          {
            id: 'volunteerId',
            label: ta('filter.volunteer'),
            onRemove: () => change({ volunteerId: undefined }),
          },
        ]
      : []),
    // a division alone narrows nothing: the animals' spot starts at the district
    ...(filters.districtId || filters.upazilaId || filters.unionId
      ? [
          {
            id: 'spot',
            label: ta('filter.spot_chosen'),
            onRemove: () =>
              change({
                divisionId: undefined,
                districtId: undefined,
                upazilaId: undefined,
                unionId: undefined,
              }),
          },
        ]
      : []),
  ];
  const total = typeof list.data?.meta.total === 'number' ? list.data.meta.total : rows.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE), page);
  const from = rows.length ? (page - 1) * PAGE_SIZE + 1 : 0;

  return (
    <DataTable
      label={ta('table')}
      columns={columns}
      rows={rows}
      getRowId={(a) => a.id}
      rowLabel={name}
      loading={list.isPending}
      error={
        list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
      emptyTitle={ta('empty')}
      emptyDescription={ta('empty_hint')}
      {...(selected && onSelect
        ? {
            selectionMode: 'multiple' as const,
            selectedIds: new Set(selected.keys()),
            onSelectionChange: (ids: Set<string>) =>
              onSelect(
                new Map(
                  [...ids].flatMap((id) => {
                    const animal = rows.find((a) => a.id === id) ?? selected.get(id);
                    return animal ? [[id, animal] as const] : [];
                  }),
                ),
              ),
            bulkActions,
          }
        : {})}
      toolbar={
        <FilterBar collapsible activeFilters={activeFilters} onClearFilters={() => setFilters({})}>
          <fieldset className="admin-filter-group">
            <legend>{t('filter.group')}</legend>
            <SelectField
              label={ta('filter.type')}
              value={filters.type ?? ''}
              options={(['cow', 'goat'] as const).map((v) => ({
                value: v,
                label: ta(`type.${v}`),
              }))}
              onChange={(v) => change({ type: v || undefined })}
            />
            <SelectField
              label={ta('filter.state')}
              value={filters.state ?? ''}
              options={ANIMAL_FLOW_STATES.map((s) => ({ value: s, label: ta(`state.${s}`) }))}
              onChange={(v) => change({ state: v || undefined })}
            />
            <SelectField
              label={ta('filter.allocated')}
              value={filters.allocated ?? ''}
              options={yesNo}
              onChange={(v) => change({ allocated: v || undefined })}
            />
            <SelectField
              label={ta('filter.full')}
              value={filters.full ?? ''}
              options={yesNo}
              onChange={(v) => change({ full: v || undefined })}
            />
          </fieldset>
          <AreaFilter legend={ta('filter.spot')} filters={filters} change={change} />
        </FilterBar>
      }
      cursorPagination={
        list.data
          ? {
              page,
              pageCount,
              onPage: (p) => goTo(p),
              hasPrevious: page > 1,
              hasNext: page < pageCount,
              onPrevious: () => goTo(page - 1),
              onNext: () => goTo(page + 1),
              summary: t('summary', {
                from: count(from),
                to: count(from ? from + rows.length - 1 : 0),
                total: count(total),
              }),
            }
          : undefined
      }
      cardRenderer={(a) => (
        <div className="admin-person-card">
          <strong>{name(a)}</strong>
          <div>{shares(a)}</div>
          <div>{volunteer(a)}</div>
          <div>{spot(a)}</div>
          <div>{state(a)}</div>
          <div>{photos(a)}</div>
          {open(a)}
        </div>
      )}
    />
  );
}
