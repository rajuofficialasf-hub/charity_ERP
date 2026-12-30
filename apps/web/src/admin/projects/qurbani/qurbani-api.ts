import type {
  AnimalAllocation,
  DonorCreate,
  DonorImportColumns,
  DonorImportKind,
  DonorMessageSend,
  DonorPhotoNote,
  DonorShares,
} from '@css/shared/qurbani';
import { api } from '../../../api/client';
import type {
  Allocation,
  Animal,
  AnimalPage,
  AnimalPhotos,
  Donor,
  DonorImportResult,
  DonorMessagesResult,
  DonorPage,
  DonorPreview,
  Placement,
} from '../../../api/schemas';
import { PAGE_SIZE } from '../../list-paging';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { Animal, AnimalPhotos, Donor, DonorPreview };

/** The filters the donor tab keeps in the address. */
export const DONOR_FILTER_KEYS = [
  'source',
  'approval',
  'placed',
  'cancelled',
  'message',
  'photoPending',
] as const;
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

/** Why the photos of a donor's animals could not reach them, written or changed. */
export const writePhotoNote = (donor: Pick<Donor, 'id' | 'version'>, body: DonorPhotoNote) =>
  api<Donor>(`/donors/${donor.id}/photo-note`, {
    method: 'PUT',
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

/** The filters the animal tab keeps in the address: the spot by its four levels. */
export const ANIMAL_FILTER_KEYS = [
  'type',
  'state',
  'allocated',
  'full',
  'volunteerId',
  'divisionId',
  'districtId',
  'upazilaId',
  'unionId',
] as const;
export type AnimalFilterKey = (typeof ANIMAL_FILTER_KEYS)[number];
export type AnimalFilterValues = Partial<Record<AnimalFilterKey, string>>;

export const animalsKey = (projectId: string) => [...PROJECTS_KEY, 'animals', projectId] as const;

/** A page of the session's animals; the spot is asked by its deepest level chosen. */
export const animalPage = (projectId: string, filters: AnimalFilterValues, page: number) => {
  const { divisionId: _division, districtId, upazilaId, unionId, ...rest } = filters;
  return api<AnimalPage>(
    `/projects/${projectId}/animals${listQuery({
      ...rest,
      spotId: unionId ?? upazilaId ?? districtId,
      page: page > 1 ? String(page) : undefined,
      limit: String(PAGE_SIZE),
    })}`,
    { envelope: true },
  );
};

/** One animal as it is now. */
export const getAnimal = (animalId: string) => api<Animal>(`/animals/${animalId}`);

/** An animal's photos as the office checks them before the photo email. */
export const animalPhotos = (animalId: string) => api<AnimalPhotos>(`/animals/${animalId}/photos`);

/** Tells the donors of the chosen animals: the pre-notification, or the email with the photos. */
export const sendDonorMessages = (projectId: string, key: string, body: DonorMessageSend) =>
  api<DonorMessagesResult>(`/projects/${projectId}/donor-messages`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });

/** Sends a donor's failed message again. */
export const resendDonorMessage = (messageId: string) =>
  api<{ id: string; status: string }>(`/donor-messages/${messageId}/resend`, {
    method: 'POST',
    body: {},
  });

export const volunteerAnimalsKey = (projectId: string, userId: string) =>
  [...animalsKey(projectId), 'volunteer', userId] as const;

/** The animals one volunteer holds on a session. */
export const volunteerAnimals = (projectId: string, userId: string) =>
  api<Animal[]>(`/projects/${projectId}/volunteers/${userId}/animals`);

/** Gives animals to a volunteer with the Qurbani spot; the whole request or nothing. */
export const allocateAnimals = (projectId: string, userId: string, body: AnimalAllocation) =>
  api<Allocation>(`/projects/${projectId}/volunteers/${userId}/animals`, {
    method: 'PUT',
    body,
  });

/** Cancels an animal's allocation with a reason. */
export const deallocateAnimal = (animalId: string, reason: string) =>
  api<Animal>(`/animals/${animalId}/deallocate`, { method: 'POST', body: { reason } });
