import type { Receipt, Remainder } from '@css/shared/distribution';
import { api } from '../../api/client';
import type { Dispatch, VolunteerStock } from '../../api/schemas';

export type { Dispatch, VolunteerStock };

export const dispatchesKey = (projectId: string) => ['me', 'projects', projectId, 'dispatches'];
export const stockKey = (projectId: string) => ['me', 'projects', projectId, 'stock'];

/** The volunteer's own dispatches on a project, newest first. */
export const ownDispatches = (projectId: string) =>
  api<Dispatch[]>(`/me/projects/${projectId}/dispatches`);

/** Confirms one dispatch received; the key makes a second press answer the first one. */
export const receiveDispatch = (dispatchId: string, key: string, body: Receipt) =>
  api<Dispatch>(`/dispatches/${dispatchId}/receive`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });

/** The own stock account with the version of its remaining figure, once there is one. */
export const ownStock = (projectId: string) =>
  api<{ data: VolunteerStock; meta: { etag?: string } }>(`/me/projects/${projectId}/stock`, {
    envelope: true,
  });

/** Writes the remaining figure; a change carries the version it was read at. */
export const reportRemaining = (projectId: string, body: Remainder, etag?: string) =>
  api<{ data: VolunteerStock; meta: { etag?: string } }>(`/me/projects/${projectId}/remaining`, {
    method: 'PUT',
    body,
    envelope: true,
    ...(etag ? { headers: { 'If-Match': etag } } : {}),
  });
