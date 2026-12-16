import type { EffectiveAccess } from '../access/effective.js';
import { HOUSE_CONSTRUCTION_WORKFLOW } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Principal } from '../auth/principal.js';
import type { Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import { isBlockedVolunteer, reachesApplication } from './callers.js';
import {
  CONSTRUCTION_ACTIVITY,
  CONSTRUCTION_PHOTO,
  PROGRESS_PERMISSION,
} from './construction-state.js';

/**
 * Who reads the vouchers officials attach to a house: those who review its application or view the
 * budget, never a volunteer, not even the one whose application it is.
 */
export const HOUSE_VOUCHER_READERS = ['application.review', 'budget.view'] as const;

/** Whether a file is a voucher of a house: one on an application of a construction project. */
export async function isHouseVoucher(
  db: Tx,
  kind: string,
  link: { entityType: string; entityId: string } | undefined,
): Promise<boolean> {
  return (
    kind === 'voucher' &&
    link?.entityType === 'application' &&
    (await db.application.count({
      where: {
        id: link.entityId,
        project: { workflowDefinition: { key: HOUSE_CONSTRUCTION_WORKFLOW } },
      },
    })) > 0
  );
}

/**
 * Whether the caller was given the house to work on, or an official holds it in their area: the
 * people who may write its progress, and so may add its photos.
 */
export async function worksOnHouse(
  access: AccessService,
  principal: Principal,
  applicationId: string | null,
): Promise<boolean> {
  return (
    applicationId !== null &&
    reachesApplication(
      access,
      principal,
      await access.load(principal.userId),
      PROGRESS_PERMISSION,
      applicationId,
    )
  );
}

/**
 * A house's photos are read as its progress is: by whoever may open the application, so the
 * house's paid volunteer and its দায়ী read them too, whose reach is the house itself.
 */
export async function readsHousePhotos(
  db: Tx,
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  applicationId: string | null,
): Promise<boolean> {
  return (
    applicationId !== null &&
    (await reachesApplication(access, principal, effective, 'application.view', applicationId)) &&
    !(principal.kind === 'volunteer' && (await isBlockedVolunteer(db, principal.userId)))
  );
}

/**
 * An update of a house takes its own photos alone, from the volunteer who wrote it or an official
 * who may write the house's progress, while the update counts and the house is at work.
 */
export async function assertHousePhoto(
  db: Tx,
  access: AccessService,
  principal: Principal,
  upload: { kind: string; entityType: string; entityId: string; slot: string },
): Promise<void> {
  if (upload.entityType !== 'activity') return;
  const update = await db.activity.findUnique({
    where: { id: upload.entityId },
    select: {
      type: true,
      doneBy: true,
      withdrawnAt: true,
      applicationId: true,
      application: { select: { status: true } },
    },
  });
  if (update?.type !== CONSTRUCTION_ACTIVITY) return;
  // its photos are listed by their own slot, so no other slot is taken
  if (upload.kind !== CONSTRUCTION_PHOTO || upload.slot !== CONSTRUCTION_PHOTO)
    throw new ApiError('file.kind_not_allowed', 422);
  const adds =
    principal.kind === 'staff'
      ? await worksOnHouse(access, principal, update.applicationId)
      : update.doneBy === principal.userId;
  if (!adds) throw new ApiError('permission.denied', 403);
  if (update.withdrawnAt) throw new ApiError('house.update_withdrawn', 409);
  if (update.application?.status !== 'implementation') throw new ApiError('house.not_in_work', 409);
}
