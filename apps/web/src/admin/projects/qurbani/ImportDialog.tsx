import { uuidv7 } from '@css/shared';
import { formatCount, formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  DONOR_IMPORT_KINDS,
  DONOR_SHEET_RULES,
  type DonorField,
  type DonorImportKind,
} from '@css/shared/qurbani';
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  DataTable,
  type DataTableExtendedColumn,
  Dialog,
  FileUpload,
  RadioGroup,
  Stack,
  Text,
} from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import type { DonorImportResult, DonorPreviewRow } from '../../../api/schemas';
import { ColumnPicker } from './ColumnPicker';
import {
  chooseDonorColumns,
  confirmDonorImport,
  type DonorPreview,
  sheetType,
  uploadDonorSheet,
} from './qurbani-api';

/** The rows the dialog lists: those the office should look at, never a whole sheet. */
const SHOWN_ROWS = 200;
// a row already in needs nothing, so the tally counts it and the list leaves it out
const needsLook = (row: DonorPreviewRow) =>
  row.status === 'refused' || row.status === 'probably' || row.needsCount || row.mismatch;
// a row probably already in waits for a tick, so every one of them is listed, before the rest
const lookOrder = (row: DonorPreviewRow) => (row.status === 'probably' ? 0 : 1);

/**
 * The import of a donor sheet: the kind of sheet and its file, then what each row would bring
 * (taken, refused with the reason, already in, probably already in, a count to give), a column the
 * import did not find chosen from the sheet's headers, and the confirm. A row probably already in
 * is taken as a new donor only when ticked. The confirm keeps one key per preview, so a second
 * press or a retry saves the donors once.
 */
export function ImportDialog({
  projectId,
  onClose,
  onDone,
}: {
  projectId: string;
  onClose: () => void;
  onDone: (result: DonorImportResult) => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const ti = useTranslations('admin.projects.qurbani.import_dialog');
  const tc = useTranslations('common.action');
  const tstate = useTranslations('common.state');
  const locale = useLocale() as Locale;
  const [kind, setKind] = useState<DonorImportKind>('ssl_sheet');
  const [preview, setPreview] = useState<{ value: DonorPreview; key: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [asNew, setAsNew] = useState<ReadonlySet<number>>(new Set());
  const show = (value: DonorPreview) => {
    setPreview((prev) => ({ value, key: prev?.value.id === value.id ? prev.key : uuidv7() }));
    setAsNew(new Set());
  };
  const upload = useMutation({
    mutationFn: ({ file, type }: { file: File; type: string }) =>
      uploadDonorSheet(projectId, kind, file, type),
    onSuccess: show,
  });
  const columns = useMutation({
    mutationFn: (chosen: Partial<Record<DonorField, number>>) =>
      chooseDonorColumns(preview?.value.id ?? '', chosen),
    onSuccess: show,
  });
  const confirm = useMutation({
    mutationFn: () =>
      confirmDonorImport(preview?.value.id ?? '', preview?.key ?? '', [...asNew].sort()),
    onSuccess: onDone,
  });
  const pending = upload.isPending || columns.isPending || confirm.isPending;
  // a refusal says why; a request that never reached the server says to try again
  const error = upload.error ?? columns.error ?? confirm.error;
  const failure = error
    ? error instanceof ApiFailure
      ? error.message
      : tstate('error.text')
    : null;
  const count = (n: number) => formatCount(n, locale);

  const add = (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const type = sheetType(file);
    if (!type) {
      setFileError(ti('wrong_type'));
      return;
    }
    setFileError(null);
    upload.mutate({ file, type });
  };
  const again = () => {
    setPreview(null);
    setAsNew(new Set());
    upload.reset();
    columns.reset();
    confirm.reset();
  };

  const p = preview?.value;
  const looked = p ? p.rows.filter(needsLook).sort((a, b) => lookOrder(a) - lookOrder(b)) : [];
  const probably = looked.filter((row) => row.status === 'probably').length;
  const shown = looked.slice(0, Math.max(SHOWN_ROWS, probably));
  const noPrices = p ? p.prices.cowShare === null && p.prices.goat === null : false;
  const nothing = p ? p.summary.taken + asNew.size === 0 : true;
  const rowStatus = (row: DonorPreviewRow) => (
    <span className="donor-state">
      <Chip
        tone={
          row.status === 'taken'
            ? 'success'
            : row.status === 'refused'
              ? 'error'
              : row.status === 'probably'
                ? 'warning'
                : 'neutral'
        }
      >
        {ti(`status.${row.status}`)}
      </Chip>
      {row.reason ? <Text tone="muted">{ti(`reason.${row.reason}`)}</Text> : null}
      {row.status === 'probably' ? (
        <Checkbox
          label={ti('take_new')}
          checked={asNew.has(row.line)}
          onChange={(on) =>
            setAsNew((prev) => {
              const next = new Set(prev);
              if (on) next.add(row.line);
              else next.delete(row.line);
              return next;
            })
          }
        />
      ) : null}
    </span>
  );
  const rowShares = (row: DonorPreviewRow) =>
    row.needsCount ? (
      <Chip tone="warning">{t('needs_count')}</Chip>
    ) : (
      <span className="donor-shares">
        <span>{t('shares_text', { cow: count(row.cowShares), goat: count(row.goats) })}</span>
        {row.mismatch ? <Chip tone="warning">{t('mismatch')}</Chip> : null}
        {row.proposed ? <Text tone="muted">{t('proposed')}</Text> : null}
      </span>
    );
  const rowColumns: DataTableExtendedColumn<DonorPreviewRow>[] = [
    {
      id: 'line',
      header: t('column.donor'),
      isRowHeader: true,
      cell: (row) => (
        <span className="admin-person-text">
          <span className="admin-person-name">{row.name ?? '—'}</span>
          <span className="admin-person-meta">{ti('line', { line: row.line })}</span>
        </span>
      ),
    },
    {
      id: 'amount',
      header: t('column.amount'),
      cell: (row) => (row.amount === null ? '—' : formatTaka(Number(row.amount), locale)),
    },
    { id: 'shares', header: t('column.shares'), cell: rowShares },
    { id: 'status', header: t('column.state'), cell: rowStatus },
  ];
  const tallies = p
    ? (
        [
          ['taken', p.summary.taken, 'success'],
          ['refused', p.summary.refused, 'error'],
          ['already', p.summary.already, 'neutral'],
          ['probably', p.summary.probably, 'warning'],
          ['needs_count', p.summary.needsCount, 'warning'],
          ['mismatch', p.summary.mismatch, 'warning'],
        ] as const
      ).filter(([key, n]) => key === 'taken' || n > 0)
    : [];

  return (
    <Dialog
      title={ti('title')}
      size="large"
      fullScreenOnPhone
      open
      onClose={onClose}
      dismissible={!pending}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {tc('cancel')}
          </Button>
          {p ? (
            <>
              <Button variant="secondary" onClick={again} disabled={pending}>
                {ti('again')}
              </Button>
              <Button
                onClick={() => confirm.mutate()}
                loading={confirm.isPending}
                disabled={pending || p.missing.length > 0 || nothing}
              >
                {ti('confirm')}
              </Button>
            </>
          ) : null}
        </>
      }
    >
      <Stack gap={2}>
        {failure ? <Alert tone="error">{failure}</Alert> : null}
        {p ? (
          <>
            <Text>
              <strong>{p.fileName}</strong>
            </Text>
            {p.missing.length || p.unmatched.length ? (
              <ColumnPicker
                key={p.headers.join('|') + p.missing.join(',') + p.unmatched.join(',')}
                headers={p.headers}
                missing={p.missing}
                unmatched={p.unmatched}
                pending={columns.isPending}
                onApply={(chosen) => columns.mutate(chosen)}
              />
            ) : null}
            <ul className="donor-tallies">
              {tallies.map(([key, n, tone]) => (
                <li key={key}>
                  <Chip tone={tone}>{ti(key, { count: count(n) })}</Chip>
                </li>
              ))}
            </ul>
            {noPrices && p.summary.needsCount > 0 ? (
              <Alert tone="info">{ti('no_prices')}</Alert>
            ) : null}
            {shown.length ? (
              <DataTable
                label={ti('rows')}
                columns={rowColumns}
                rows={shown}
                getRowId={(row) => String(row.line)}
                rowLabel={(row) => ti('line', { line: row.line })}
                cardRenderer={(row) => (
                  <div className="admin-person-card">
                    <span className="admin-person-name">
                      {row.name ?? '—'} · {ti('line', { line: row.line })}
                    </span>
                    <span>
                      {row.amount === null ? '—' : formatTaka(Number(row.amount), locale)}
                    </span>
                    <div>{rowShares(row)}</div>
                    <div>{rowStatus(row)}</div>
                  </div>
                )}
              />
            ) : null}
            {looked.length > shown.length ? (
              <Text tone="muted">
                {ti('rows_more', { count: count(looked.length - shown.length) })}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <RadioGroup
              label={ti('kind')}
              value={kind}
              onChange={(v) => setKind(v as DonorImportKind)}
              options={DONOR_IMPORT_KINDS.map((k) => ({ value: k, label: ti(k) }))}
              disabled={pending}
            />
            <FileUpload
              label={ti('file')}
              hint={ti('file_hint')}
              source="file"
              accept={['.xlsx', '.csv']}
              maxSize={DONOR_SHEET_RULES.maxBytes}
              maxSizeText={ti('max_size')}
              value={
                upload.isPending && upload.variables
                  ? [{ id: 'sheet', name: upload.variables.file.name, state: 'uploading' }]
                  : []
              }
              onAdd={add}
              onReject={(_file, reason) => setFileError(reason)}
              disabled={pending}
            />
            {fileError ? <Text tone="error">{fileError}</Text> : null}
            {upload.isPending ? <Text tone="muted">{ti('reading')}</Text> : null}
          </>
        )}
      </Stack>
    </Dialog>
  );
}
