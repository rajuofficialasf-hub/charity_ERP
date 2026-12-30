import { formatCount, formatDateTime, formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { DONOR_APPROVALS, DONOR_MESSAGE_STATUSES, DONOR_SOURCES } from '@css/shared/qurbani';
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
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { PAGE_SIZE } from '../../list-paging';
import type { useTabView } from '../../use-tab-view';
import { type Donor, type DonorFilterKey, donorPage, donorsKey } from './qurbani-api';

const YES_NO = ['yes', 'no'] as const;

/**
 * The donors of a Qurbani session: each with where they came from, the amount, the counts (the
 * ones proposed from the amount and the ones that do not match it marked, a missing count asked
 * for), and where they stand, filtered by source, approval, placement, cancel and message state.
 * A donor not yet placed may have the counts changed; one not cancelled may be cancelled. Each
 * donor the close of the session counts shows whether the photos of their animals went, or why
 * they could not, and a reader who sends the donors' messages writes that reason.
 */
export function DonorTable({
  projectId,
  view,
  mayManage,
  onShares,
  onCancel,
  onResend,
  resending = null,
  onPhotoNote,
}: {
  projectId: string;
  view: ReturnType<typeof useTabView<DonorFilterKey>>;
  /** Whether the reader may change counts and cancel donors. */
  mayManage: boolean;
  onShares: (donor: Donor) => void;
  onCancel: (donor: Donor) => void;
  /** Sends a failed message again; absent for a reader who does not send the donors' messages. */
  onResend?: (messageId: string) => void;
  /** The message being sent again, whose button waits for the answer. */
  resending?: string | null;
  /** Writes why a donor's photos could not reach them; absent for a reader who does not send. */
  onPhotoNote?: (donor: Donor) => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const locale = useLocale() as Locale;
  const { filters, setFilters, change, q, onSearch, initialSearch, page, goTo } = view;
  const list = useQuery({
    queryKey: [...donorsKey(projectId), 'list', filters, q, page],
    queryFn: () => donorPage(projectId, filters, q, page),
  });
  const rows = list.data?.data ?? [];
  const count = (n: number) => formatCount(n, locale);

  const title = (d: Donor) => (
    <span className="admin-person-text">
      <span className="admin-person-name">{d.name}</span>
      <span className="admin-person-meta">
        {[
          d.mobileUnreadable ? t('unreadable') : d.mobile,
          d.emailUnreadable ? t('unreadable') : d.email,
        ]
          .filter(Boolean)
          .join(' · ') || t('no_contact')}
      </span>
      {d.transactionId ? <span className="admin-person-meta">{d.transactionId}</span> : null}
    </span>
  );
  const shares = (d: Donor) =>
    d.cowShares + d.goats === 0 ? (
      <Chip tone="warning">{t('needs_count')}</Chip>
    ) : (
      <span className="donor-shares">
        <span>{t('shares_text', { cow: count(d.cowShares), goat: count(d.goats) })}</span>
        {d.mismatch ? <Chip tone="warning">{t('mismatch')}</Chip> : null}
        {d.sharesProposed ? <Text tone="muted">{t('proposed')}</Text> : null}
      </span>
    );
  const state = (d: Donor) => (
    <span className="donor-state">
      {d.cancelled ? (
        <Chip tone="neutral">{t('state.cancelled')}</Chip>
      ) : d.approvalStatus !== 'approved' ? (
        <Chip tone={d.approvalStatus === 'rejected' ? 'error' : 'warning'}>
          {t(`state.${d.approvalStatus}`)}
        </Chip>
      ) : d.placed ? (
        <Chip tone="success">{t('state.placed')}</Chip>
      ) : (
        <Chip tone="info">{t('state.waiting')}</Chip>
      )}
      {d.animals.length ? (
        <Text tone="muted">
          {d.animals.map((a) => t(`animal.${a.type}`, { number: a.number })).join(', ')}
        </Text>
      ) : null}
    </span>
  );
  // how the donor was told of each animal: a line per message, a failed one sent again by hand
  const messages = (d: Donor) =>
    d.messages.length ? (
      <ul className="donor-messages">
        {d.messages.map((m) => {
          const animal = d.animals.find((a) => a.id === m.animalId);
          return (
            <li key={m.id}>
              <Text size="small" tone={m.status === 'failed' ? 'error' : 'default'}>
                {t('message_line', {
                  animal: animal ? t(`animal.${animal.type}`, { number: animal.number }) : '',
                  kind: t(
                    `message_kind.${m.kind === 'animal_photos' ? 'animal_photos' : 'pre_notification'}`,
                  ),
                  channel: t(`channel.${m.channel === 'sms' ? 'sms' : 'email'}`),
                  status: t(`message.${m.status}`),
                })}
              </Text>
              {m.status === 'failed' && onResend ? (
                <Button
                  variant="text"
                  size="small"
                  loading={resending === m.id}
                  disabled={resending !== null}
                  onClick={() => onResend(m.id)}
                >
                  {t('resend')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    ) : (
      <Text tone="muted">{t('no_messages')}</Text>
    );
  // whether the photos went, as the close of the session counts the donor, and the reason written
  const photos = (d: Donor) =>
    d.photoState === null ? null : (
      <span className="donor-state">
        <Chip
          tone={
            d.photoState === 'sent' ? 'success' : d.photoState === 'noted' ? 'neutral' : 'warning'
          }
        >
          {t(`photo_state.${d.photoState}`)}
        </Chip>
        {d.photoNote ? (
          <>
            <Text size="small">{d.photoNote.text}</Text>
            <Text size="small" tone="muted">
              {t('photo_note_by', {
                name: d.photoNote.by.name,
                at: formatDateTime(d.photoNote.at, locale),
              })}
            </Text>
          </>
        ) : null}
        {onPhotoNote && d.photoState !== 'sent' ? (
          <Button variant="text" size="small" onClick={() => onPhotoNote(d)}>
            {d.photoNote ? t('change_note') : t('write_note')}
          </Button>
        ) : null}
      </span>
    );
  const actions = (d: Donor) =>
    mayManage && !d.cancelled ? (
      <span className="donor-actions">
        {d.placed ? null : (
          <Button variant="secondary" size="small" onClick={() => onShares(d)}>
            {t('change_shares')}
          </Button>
        )}
        <Button variant="secondary" size="small" onClick={() => onCancel(d)}>
          {t('cancel')}
        </Button>
      </span>
    ) : null;

  const columns: DataTableExtendedColumn<Donor>[] = [
    { id: 'donor', header: t('column.donor'), cell: title, isRowHeader: true },
    {
      id: 'source',
      header: t('column.source'),
      cell: (d) => <Chip tone="neutral">{t(`source.${d.source}`)}</Chip>,
      priority: 3,
    },
    { id: 'amount', header: t('column.amount'), cell: (d) => formatTaka(Number(d.amount), locale) },
    { id: 'shares', header: t('column.shares'), cell: shares },
    { id: 'state', header: t('column.state'), cell: state },
    { id: 'messages', header: t('column.messages'), cell: messages, priority: 2 },
    { id: 'photos', header: t('column.photos'), cell: photos },
    ...(mayManage ? [{ id: 'actions', header: t('column.actions'), cell: actions }] : []),
  ];

  const yesNo = YES_NO.map((v) => ({ value: v, label: t(`filter.${v}`) }));
  const chosen = (key: DonorFilterKey, label: string, text: string): ActiveFilter[] =>
    // eslint-disable-next-line security/detect-object-injection -- one of the tab's filter keys
    filters[key]
      ? [{ id: key, label: `${label}: ${text}`, onRemove: () => change({ [key]: undefined }) }]
      : [];
  const activeFilters: ActiveFilter[] = [
    ...chosen(
      'source',
      t('filter.source'),
      filters.source ? t(`source.${filters.source as 'manual'}`) : '',
    ),
    ...chosen(
      'approval',
      t('filter.approval'),
      filters.approval ? t(`approval.${filters.approval as 'pending'}`) : '',
    ),
    ...chosen(
      'placed',
      t('filter.placed'),
      filters.placed ? t(`filter.${filters.placed as 'yes'}`) : '',
    ),
    ...chosen(
      'cancelled',
      t('filter.cancelled'),
      filters.cancelled ? t(`filter.${filters.cancelled as 'yes'}`) : '',
    ),
    ...chosen(
      'message',
      t('filter.message'),
      filters.message ? t(`message.${filters.message as 'sent'}`) : '',
    ),
    ...chosen(
      'photoPending',
      t('filter.photo_pending'),
      filters.photoPending ? t(`filter.${filters.photoPending as 'yes'}`) : '',
    ),
  ];
  const total = typeof list.data?.meta.total === 'number' ? list.data.meta.total : rows.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE), page);
  const from = rows.length ? (page - 1) * PAGE_SIZE + 1 : 0;

  return (
    <DataTable
      label={t('table')}
      columns={columns}
      rows={rows}
      getRowId={(d) => d.id}
      rowLabel={(d) => d.name}
      loading={list.isPending}
      error={
        list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
      emptyTitle={t('empty')}
      toolbar={
        <FilterBar
          onSearch={onSearch}
          initialSearch={initialSearch}
          searchPlaceholder={t('search')}
          collapsible
          activeFilters={activeFilters}
          onClearFilters={() => setFilters({})}
        >
          <fieldset className="admin-filter-group">
            <legend>{t('filter.group')}</legend>
            <SelectField
              label={t('filter.source')}
              value={filters.source ?? ''}
              options={DONOR_SOURCES.map((s) => ({ value: s, label: t(`source.${s}`) }))}
              onChange={(v) => change({ source: v || undefined })}
            />
            <SelectField
              label={t('filter.approval')}
              value={filters.approval ?? ''}
              options={DONOR_APPROVALS.map((a) => ({ value: a, label: t(`approval.${a}`) }))}
              onChange={(v) => change({ approval: v || undefined })}
            />
            <SelectField
              label={t('filter.placed')}
              value={filters.placed ?? ''}
              options={yesNo}
              onChange={(v) => change({ placed: v || undefined })}
            />
            <SelectField
              label={t('filter.cancelled')}
              value={filters.cancelled ?? ''}
              options={yesNo}
              onChange={(v) => change({ cancelled: v || undefined })}
            />
            <SelectField
              label={t('filter.message')}
              value={filters.message ?? ''}
              options={DONOR_MESSAGE_STATUSES.map((m) => ({ value: m, label: t(`message.${m}`) }))}
              onChange={(v) => change({ message: v || undefined })}
            />
            <SelectField
              label={t('filter.photo_pending')}
              value={filters.photoPending ?? ''}
              options={yesNo}
              onChange={(v) => change({ photoPending: v || undefined })}
            />
          </fieldset>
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
      cardRenderer={(d) => (
        <div className="admin-person-card">
          {title(d)}
          <span>
            <Chip tone="neutral">{t(`source.${d.source}`)}</Chip>{' '}
            {formatTaka(Number(d.amount), locale)}
          </span>
          <div>{shares(d)}</div>
          <div>{state(d)}</div>
          <div>{messages(d)}</div>
          {photos(d)}
          {actions(d)}
        </div>
      )}
    />
  );
}
