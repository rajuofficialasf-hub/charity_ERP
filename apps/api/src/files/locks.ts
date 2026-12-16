import type { Tx } from '../core/prisma.service.js';

/**
 * Makes the files of some records read-only, such as the photos of a verified purchase or of a
 * completed house; a file locked before keeps its time.
 */
export async function lockFilesOf(
  tx: Tx,
  entityTypes: readonly string[],
  entityIds: readonly string[],
  now: Date,
  actor: string,
): Promise<void> {
  const links = await tx.fileLink.findMany({
    where: { entityType: { in: [...entityTypes] }, entityId: { in: [...entityIds] } },
    select: { fileId: true },
  });
  if (!links.length) return;
  await tx.file.updateMany({
    where: { id: { in: links.map((l) => l.fileId) }, lockedAt: null },
    data: { lockedAt: now, updatedBy: actor },
  });
}
