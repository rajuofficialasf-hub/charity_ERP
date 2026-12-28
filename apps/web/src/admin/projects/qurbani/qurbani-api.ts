import type {
  DonorCreate,
  DonorImportColumns,
  DonorImportKind,
  DonorShares,
} from '@css/shared/qurbani';
import { api } from '../../../api/client';
import type {
  Donor,
  DonorImportResult,
  DonorPage,
  DonorPreview,
  Placement,
} from '../../../api/schemas';
import { PAGE_SIZE } from '../../list-paging';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { Donor, DonorPreview };

/** The filters the donor tab keeps in the address. */
export const DONOR_FILTER_KEYS = ['source', 'approval', 'placed', 'cancelled', 'message'] as const;
export type DonorFilterKey = (typeof DONOR_FILTER_KEYS)[number];
export type DonorFilterValues = Partial<Record<DonorFilterKey, string>>;

export const donorsKey = (projectId: string) => [...PROJECTS_KEY, 'donors', projectId] as const;

/** A page of the session's donors, newest first. */
export const donorPage = (projectId: string, filters: DonorFilterValues, q: string, page: number) =>
  api<DonorPage>(
    `/projects/${projectId}/donors${listQuery({
      ...filters,
      q: q || undefined,
      page: page > 1 ? String(page) : undefined,
      limit: String(PAGE_SIZE),
    })}`,
    { envelope: true },
  );

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The type a donor sheet is sent as: the file's own, or read from its name when it gives none. */
export function sheetType(file: Pick<File, 'name' | 'type'>): string | null {
  if (file.type === XLSX || file.type === 'text/csv') return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) return XLSX;
  if (name.endsWith('.csv')) return 'text/csv';
  return null;
}

/** Uploads a donor sheet and reads what each of its rows would bring; nothing is saved yet. */
export const uploadDonorSheet = async (
  projectId: string,
  kind: DonorImportKind,
  file: File,
  type: string,
) =>
  api<DonorPreview>(
    `/projects/${projectId}/donor-imports${listQuery({ kind, fileName: file.name })}`,
    { method: 'POST', rawBody: await file.arrayBuffer(), headers: { 'Content-Type': type } },
  );

/** Names the columns of the fields the import did not find, and reads the preview again. */
export const chooseDonorColumns = (importId: string, columns: DonorImportColumns['columns']) =>
  api<DonorPreview>(`/donor-imports/${importId}/columns`, { method: 'PUT', body: { columns } });

/** Saves the donors of a preview; the rows probably already in that are ticked come in as new. */
export const confirmDonorImport = (importId: string, key: string, newLines: number[]) =>
  api<DonorImportResult>(`/donor-imports/${importId}/confirm`, {
    method: 'POST',
    body: { newLines },
    headers: { 'Idempotency-Key': key },
  });

/** A donor entered by hand; the writer is the approver. */
export const createDonor = (projectId: string, key: string, body: DonorCreate) =>
  api<Donor>(`/projects/${projectId}/donors`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });

/** A donor's counts changed while they are not yet placed. */
export const changeDonorShares = (donor: Pick<Donor, 'id' | 'version'>, body: DonorShares) =>
  api<Donor>(`/donors/${donor.id}/shares`, {
    method: 'PATCH',
    body,
    headers: { 'If-Match': donor.version },
  });

/** A donor cancelled with a reason. */
export const cancelDonor = (donorId: string, reason: string) =>
  api<Donor>(`/donors/${donorId}/cancel`, { method: 'POST', body: { reason } });

/** Places the shares of every approved donor not yet placed in animals. */
export const placeDonors = (projectId: string, key: string) =>
  api<Placement>(`/projects/${projectId}/animal-placement`, {
    method: 'POST',
    body: {},
    headers: { 'Idempotency-Key': key },
  });
