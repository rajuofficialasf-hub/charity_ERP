import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { AssignedOfficial } from './view.js';

const PERSON = { select: { id: true, displayName: true, mobile: true } } as const;

const asOfficial = (user: { id: string; displayName: string; mobile: string | null }) => ({
  id: user.id,
  name: user.displayName,
  mobile: user.mobile,
});

/**
 * The implementing officer of an application: the project's Project Executive who holds the
 * nearest area around the application's place (its union, upazila, district or division, or a
 * district named inside a wider area), else one who holds the whole project; the earliest
 * assigned among equals. Read from the live assignments, never typed; null when none holds it.
 */
export async function implementingOfficer(
  prisma: PrismaService,
  application: { projectId: string; unionId: string; districtId: string },
): Promise<AssignedOfficial | null> {
  const [union, staff] = await Promise.all([
    prisma.location.findUnique({
      where: { id: application.unionId },
      select: { parent: { select: { id: true, parent: { select: { parentId: true } } } } },
    }),
    prisma.projectStaff.findMany({
      where: { projectId: application.projectId, roleKey: 'project_executive', endedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        areaLocationId: true,
        districts: { where: { endedAt: null }, select: { locationId: true } },
        user: PERSON,
      },
    }),
  ]);
  const upazila = union?.parent?.id;
  const division = union?.parent?.parent?.parentId;
  // the nearer the area, the smaller its rank; a project-wide assignment comes last
  const nearness = [application.unionId, upazila, application.districtId, division];
  const rankOf = (s: (typeof staff)[number]): number | null => {
    if (s.areaLocationId === null) return nearness.length;
    if (s.districts.length)
      return s.districts.some((d) => d.locationId === application.districtId) ? 2 : null;
    const at = nearness.indexOf(s.areaLocationId);
    return at === -1 ? null : at;
  };
  let best: { rank: number; user: (typeof staff)[number]['user'] } | null = null;
  for (const s of staff) {
    const rank = rankOf(s);
    if (rank !== null && (best === null || rank < best.rank)) best = { rank, user: s.user };
  }
  return best ? asOfficial(best.user) : null;
}

/** The approving আলেম: the Official দায়ী who recorded the zakat decision, null before it. */
export const approvingAlem = (
  decider: { id: string; displayName: string; mobile: string | null } | null,
): AssignedOfficial | null => (decider ? asOfficial(decider) : null);

/**
 * Whether the person serves on the project as its Official দায়ী, the approving আলেম and the
 * examiner of the dawah classes.
 */
export async function servesAsOfficialDaee(
  db: Tx | PrismaService,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const staff = await db.projectStaff.findFirst({
    where: { projectId, userId, roleKey: 'official_daee', endedAt: null },
    select: { id: true },
  });
  return staff !== null;
}
