import { componentSettingsSchemas } from '@css/shared';
import type { SessionPrices } from '@css/shared/qurbani';
import type { AccessService } from '../../access/service.js';
import { projectWhere } from '../../access/scope.js';
import type { Tx } from '../../core/prisma.service.js';
import { ApiError } from '../../i18n/api-error.js';
import type { ProjectViewer } from '../projects.js';

/** A session takes donors while it is a draft or at work; a closing or closed one is read-only. */
const TAKING_DONORS = new Set(['draft', 'active']);
/**
 * The work that finishes a session goes on while it closes: the donors' photo emails and a failed
 * message sent again, so the close can wait for them; a closed session takes none.
 */
const FINISHING = new Set([...TAKING_DONORS, 'closing']);

/**
 * A Qurbani session inside the caller's reach that takes donors, with its prices: one outside the
 * reach answers 404 (logged as a denial), one without the donors and animals component 409, and,
 * for a write, one that is no longer a draft or at work 409; for the work that finishes the
 * session, one that is closed 409.
 */
export async function donorSession(
  tx: Tx,
  access: AccessService,
  viewer: ProjectViewer,
  projectId: string,
  use: 'read' | 'write' | 'finish',
) {
  const project = await tx.project.findFirst({
    where: { AND: [{ id: projectId }, projectWhere(viewer.scope)] },
    select: { id: true, status: true },
  });
  if (!project) {
    access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
    throw new ApiError('permission.not_found', 404);
  }
  const component = await tx.projectComponent.findFirst({
    where: { projectId, componentKey: 'donors_animals', enabled: true },
    select: { settings: true },
  });
  if (!component) throw new ApiError('donor.not_donor_project', 409);
  if (use !== 'read' && !(use === 'finish' ? FINISHING : TAKING_DONORS).has(project.status))
    throw new ApiError('project.read_only', 409);
  return { ...project, prices: pricesOf(component.settings) };
}

function pricesOf(settings: unknown): SessionPrices {
  const parsed = componentSettingsSchemas.donors_animals.safeParse(settings ?? {});
  return {
    cowShare: parsed.success ? (parsed.data.cow_share_price ?? null) : null,
    goat: parsed.success ? (parsed.data.goat_price ?? null) : null,
  };
}

/** The prices of one cow share and of one goat the session's PM set, or null where none is set. */
export async function sessionPrices(tx: Tx, projectId: string): Promise<SessionPrices> {
  const component = await tx.projectComponent.findFirst({
    where: { projectId, componentKey: 'donors_animals', enabled: true },
    select: { settings: true },
  });
  return pricesOf(component?.settings);
}
