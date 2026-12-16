import type {
  ConstructionUpdateBody,
  StepBackBody,
  SuccessionBody,
} from '@css/shared/construction';
import { api } from '../../api/client';
import type { HouseProgress } from '../../api/schemas';
import { saveFile } from '../../lib/save-file';

export type { HouseProgress };
export type HouseUpdate = HouseProgress['updates'][number];
export type HouseStage = HouseProgress['stages'][number];

/** The kind of an update's photos, which is their slot too. */
export const HOUSE_PHOTO = 'construction_proof';

/** Where a house stands, with its updates and what the reader may do. */
export const houseProgress = (id: string) => api<HouseProgress>(`/applications/${id}/construction`);

/** One update of the house's current stage; the client id makes a second press the first. */
export const recordProgress = (id: string, body: ConstructionUpdateBody) =>
  api<HouseProgress>(`/applications/${id}/construction`, { method: 'PUT', body });

/** The writer takes back their latest update, on its own day. */
export const withdrawUpdate = (id: string, updateId: string) =>
  api<HouseProgress>(`/applications/${id}/construction/updates/${updateId}/withdraw`, {
    method: 'POST',
    body: {},
  });

/** An official moves the house back to a finished stage, on the version the page read. */
export const stepBack = (id: string, etag: string, body: StepBackBody) =>
  api<HouseProgress>(`/applications/${id}/construction/step-back`, {
    method: 'POST',
    body,
    headers: { 'If-Match': etag },
  });

/** An official completes the finished house, which spends its fixed cost once. */
export const completeHouse = (id: string, etag: string) =>
  api<HouseProgress>(`/applications/${id}/construction/complete`, {
    method: 'POST',
    body: {},
    headers: { 'If-Match': etag },
  });

/** The final approver decides who receives a house whose owner died or moved away, or ends it. */
export const decideSuccession = (id: string, etag: string, body: SuccessionBody) =>
  api<HouseProgress>(`/applications/${id}/construction/succession`, {
    method: 'POST',
    body,
    headers: { 'If-Match': etag },
  });

/** Saves a voucher that is no photo under a name that tells which one it is. */
export async function saveVoucher(fileId: string): Promise<void> {
  const blob = await api<Blob>(`/files/${fileId}/content`, { blob: true });
  saveFile(blob, `voucher-${fileId.slice(-8)}.pdf`);
}
