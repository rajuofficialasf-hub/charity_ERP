import {
  endedUndone,
  HOUSES_PER_REQUEST,
  type HouseWorkerKind,
  NOT_STARTED,
} from '@css/shared/construction';
import { formatCount, formatTaka, isoDateInDhaka } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  type ActiveFilter,
  Button,
  Chip,
  DataTable,
  type DataTableExtendedColumn,
  FilterBar,
  SelectField,
  Text,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import type { HouseSummary } from '../../../api/schemas';
import { LoadError } from '../../../components/LoadError';
import { useAuth } from '../../../lib/auth';
import { AreaFilter } from '../../AreaFilter';
import { numberedPaging } from '../../list-paging';
import { canAssignVolunteers } from '../../roles';
import type { useTabView } from '../../use-tab-view';
import { type House, type HouseFilterKey, housePage, housesKey } from './construction-api';
import type { WorkOf } from '../../../lib/work-kind';

const personOf = (house: House, kind: HouseWorkerKind) =>
  kind === 'paid_volunteer' ? house.paidVolunteer : house.daee;

/**
 * The approved houses of a project: each with its area, the stage it stands at and its two
 * people, the missing one marked, filtered by the stage, the paid volunteer, the person still
 * missing and the area. Ticked houses stay ticked from page to page, and are handed up to be given
 * their people.
 */
type Money = NonNullable<House['money']>;
/** A tube well's money, in the order the account reads it. */
const MONEY: readonly { key: keyof Money; of: (m: Money) => string }[] = [
  { key: 'advances', of: (m) => m.advances },
  { key: 'vouchersVerified', of: (m) => m.vouchersVerified },
  { key: 'outstanding', of: (m) => m.outstanding },
];

export function HouseTable({
  work,
  projectId,
  view,
  summary,
  chosen,
  onChoose,
  onAssign,
}: {
  /** The kind of work listed: its words, and the people it is given. */
  work: WorkOf;
  projectId: string;
  /** The filters, the search and the page, kept in the address. */
  view: ReturnType<typeof useTabView<HouseFilterKey>>;
  /** The stages and the paid volunteers the filters offer, once read. */
  summary: HouseSummary | undefined;
  chosen: ReadonlyMap<string, House>;
  onChoose: (houses: ReadonlyMap<string, House>) => void;
  onAssign: (houses: House[]) => void;
}) {
  const { me } = useAuth();
  const t = useTranslations('construction.office');
  const locale = useLocale() as Locale;
  const w = { work: work.kind };
  const kinds = work.staged.gives;
  const { filters, setFilters, change, q, onSearch, initialSearch, page, cursor, goTo } = view;
  const list = useQuery({
    queryKey: [...housesKey(projectId), 'list', filters, q, page, cursor],
    queryFn: () => housePage(projectId, filters, q, page, cursor),
  });
  const rows = list.data?.data ?? [];
  const today = isoDateInDhaka(new Date());
  const selected = new Set(chosen.keys());
  const choose = (ids: ReadonlySet<string>) => {
    const known = new Map([...chosen, ...rows.map((r) => [r.id, r] as const)]);
    onChoose(
      new Map(
        [...ids].flatMap((id) => {
          const house = known.get(id);
          return house ? [[id, house] as const] : [];
        }),
      ),
    );
  };
  // a ticked house the page shows again is sent with the version just read
  const fresh = new Map(rows.map((r) => [r.id, r]));
  const ticked = [...chosen.values()].map((h) => fresh.get(h.id) ?? h);
  const tooMany = ticked.length > HOUSES_PER_REQUEST;
  const allAllowed = ticked.every((h) => h.mayAssignWorkers);

  const stageLabel = (key: string) => {
    if (key === NOT_STARTED) return t('counts.not_started', w);
    if (key === work.staged.entryStage) return t('counts.ready');
    const stage = summary?.stages.find((s) => s.key === key);
    return stage ? localized(stage.label, locale) : key;
  };
  // the days are counted on the calendar of Dhaka, as the updates are
  const sinceUpdate = (day: string | null) => {
    if (!day) return t('no_update');
    const n = Math.max(0, (Date.parse(today) - Date.parse(day)) / 86_400_000);
    return t('updated', { n, count: formatCount(n, locale) });
  };
  const stageOf = (house: House) =>
    endedUndone(work.staged, house) ? (
      <Chip tone="neutral">{t('counts.not_built', w)}</Chip>
    ) : house.status === 'completed' || house.status === 'closed' ? (
      <Chip tone="success">{t('counts.completed')}</Chip>
    ) : house.stage === null ? (
      <Chip tone="warning">{t('counts.not_started', w)}</Chip>
    ) : (
      <span className="house-stage">
        <Chip tone="info">{stageLabel(house.stage)}</Chip>
        {house.stuck ? <Chip tone="error">{t('stuck')}</Chip> : null}
        {house.status === 'implementation' ? (
          <Text tone="muted">{sinceUpdate(house.updatedOn)}</Text>
        ) : null}
      </span>
    );
  const person = (house: House, kind: HouseWorkerKind) =>
    personOf(house, kind)?.name ?? <Text tone="muted">{t('missing')}</Text>;
  const title = (house: House) => (
    <span className="admin-person-text">
      <Link to={`/admin/applications/${house.id}`} className="admin-person-name">
        {house.beneficiaryName ?? t('unnamed')}
      </Link>
      <span className="admin-person-meta">{house.appNo ?? t('no_number')}</span>
    </span>
  );
  const taka = (amount: string) => formatTaka(Number(amount), locale);
  const area = (house: House) =>
    [localized(house.unionName, locale), localized(house.districtName, locale)].join(', ');

  const columns: DataTableExtendedColumn<House>[] = [
    { id: 'house', header: t('column.house', w), cell: title, isRowHeader: true },
    { id: 'area', header: t('column.area'), cell: area, priority: 3 },
    { id: 'stage', header: t('column.stage'), cell: stageOf },
    ...kinds.map((kind) => ({
      id: kind,
      header: t(`column.${kind}`),
      cell: (house: House) => person(house, kind),
    })),
    // a tube well's money, for a reader of the ledger
    ...(rows.some((r) => r.money)
      ? MONEY.map(({ key, of }) => ({
          id: key,
          header: t(`column.${key}`),
          cell: (house: House) => (house.money ? taka(of(house.money)) : ''),
          priority: 2 as const,
        }))
      : []),
  ];
  const named = summary?.paidVolunteers ?? [];
  const missing = kinds.find((k) => k === filters.missing);
  const activeFilters: ActiveFilter[] = [
    ...(filters.stage
      ? [
          {
            id: 'stage',
            label: `${t('filter.stage')}: ${stageLabel(filters.stage)}`,
            onRemove: () => change({ stage: undefined }),
          },
        ]
      : []),
    ...(filters.paidVolunteerUserId
      ? [
          {
            id: 'person',
            label: `${t('filter.person')}: ${named.find((p) => p.userId === filters.paidVolunteerUserId)?.name ?? '…'}`,
            onRemove: () => change({ paidVolunteerUserId: undefined }),
          },
        ]
      : []),
    ...(missing
      ? [
          {
            id: 'missing',
            label: `${t('filter.missing')}: ${t(`column.${missing}`)}`,
            onRemove: () => change({ missing: undefined }),
          },
        ]
      : []),
    ...(filters.divisionId
      ? [
          {
            id: 'area',
            label: t('filter.area'),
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
  const meta = list.data?.meta;

  return (
    <DataTable
      label={t('table', w)}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      rowLabel={(r) => r.beneficiaryName ?? r.appNo ?? r.id}
      selectionMode={me && canAssignVolunteers(me) ? 'multiple' : 'none'}
      selectedIds={selected}
      onSelectionChange={choose}
      bulkActions={
        <>
          {tooMany ? (
            <Text tone="muted">
              {t('too_many', { ...w, max: formatCount(HOUSES_PER_REQUEST, locale) })}
            </Text>
          ) : allAllowed ? null : (
            <Text tone="muted">{t('none_allowed', w)}</Text>
          )}
          <Button
            variant="primary"
            size="small"
            disabled={!ticked.length || tooMany || !allAllowed}
            onClick={() => onAssign(ticked)}
          >
            {t('assign', w)}
          </Button>
        </>
      }
      loading={list.isPending}
      error={
        list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
      emptyTitle={t('empty', w)}
      toolbar={
        <FilterBar
          onSearch={onSearch}
          initialSearch={initialSearch}
          searchPlaceholder={t('search')}
          collapsible
          activeFilters={activeFilters}
          onClearFilters={() => setFilters({})}
        >
          <>
            <AreaFilter legend={t('filter.area')} filters={filters} change={change} levels={4} />
            <fieldset className="admin-filter-group">
              <legend>{t('filter.group_other')}</legend>
              <SelectField
                label={t('filter.stage')}
                value={filters.stage ?? ''}
                options={[
                  NOT_STARTED,
                  work.staged.entryStage,
                  ...(summary?.stages.map((s) => s.key) ?? []),
                ].map((key) => ({ value: key, label: stageLabel(key) }))}
                onChange={(id) => change({ stage: id || undefined })}
              />
              <SelectField
                label={t('filter.person')}
                value={filters.paidVolunteerUserId ?? ''}
                options={named.map((p) => ({ value: p.userId, label: p.name }))}
                onChange={(id) => change({ paidVolunteerUserId: id || undefined })}
              />
              <SelectField
                label={t('filter.missing')}
                value={filters.missing ?? ''}
                options={kinds.map((k) => ({ value: k, label: t(`column.${k}`) }))}
                onChange={(id) => change({ missing: id || undefined })}
              />
            </fieldset>
          </>
        </FilterBar>
      }
      cursorPagination={
        meta
          ? numberedPaging({
              meta,
              shown: rows.length,
              page,
              goTo,
              locale,
              summary: (values) => t('summary', { ...values, ...w }),
            })
          : undefined
      }
      cardRenderer={(r) => (
        <div className="admin-person-card">
          {title(r)}
          {/* a stage's name may be long: it takes its own line rather than leaving the card */}
          <div>{stageOf(r)}</div>
          <span>{area(r)}</span>
          {kinds.map((kind) => (
            <span key={kind}>
              {t(`column.${kind}`)}: {person(r, kind)}
            </span>
          ))}
          {r.money
            ? MONEY.map(({ key, of }) => (
                <span key={key}>
                  {t(`column.${key}`)}: {taka(of(r.money!))}
                </span>
              ))
            : null}
        </div>
      )}
    />
  );
}
