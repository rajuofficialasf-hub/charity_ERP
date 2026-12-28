import type {
  AnimalFlowState,
  AnimalsQuery,
  AnimalType,
  DonorMessageKind,
  DonorMessageStatus,
} from '@css/shared/qurbani';
import type { AccessService } from '../../access/service.js';
import { boundedRead } from '../../core/bounded-read.js';
import type { PrismaService, Tx } from '../../core/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApiError } from '../../i18n/api-error.js';
import type { ProjectViewer } from '../projects.js';
import { donorSession } from './session.js';

interface Place {
  id: string;
  nameBn: string;
  nameEn: string;
}

/** One animal as the office reads it: its shares by donor, its volunteer and spot, its step. */
export interface AnimalView {
  id: string;
  projectId: string;
  type: AnimalType;
  number: number;
  totalShares: number;
  taken: number;
  free: number;
  full: boolean;
  state: AnimalFlowState;
  volunteer: { id: string; name: string; mobile: string | null } | null;
  spot: { district: Place | null; upazila: Place | null; union: Place | null } | null;
  shares: { donorId: string; name: string; shares: number }[];
  photos: { kind: string; fileId: string }[];
  /** How the messages to its donors stand, counted by kind and status. */
  messages: { kind: DonorMessageKind; status: DonorMessageStatus; count: number }[];
}

const PLACE = { select: { id: true, nameBn: true, nameEn: true } } as const;
export const ANIMAL_SELECT = {
  id: true,
  projectId: true,
  type: true,
  number: true,
  totalShares: true,
  flowState: true,
  spotDistrict: PLACE,
  spotUpazila: PLACE,
  spotUnion: PLACE,
  assignedVolunteer: {
    select: { id: true, user: { select: { displayName: true, mobile: true } } },
  },
  animalSharesAnimal: {
    select: { shares: true, donor: { select: { id: true, name: true, createdAt: true } } },
  },
  animalPhotosAnimal: { select: { kind: true, fileId: true }, orderBy: { kind: 'asc' } },
  donorMessagesAnimal: { select: { kind: true, status: true } },
} satisfies Prisma.AnimalSelect;
type AnimalRow = Prisma.AnimalGetPayload<{ select: typeof ANIMAL_SELECT }>;

/** The animals of a Qurbani session, for the office that places and allocates them. */
export class AnimalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async list(viewer: ProjectViewer, projectId: string, query: AnimalsQuery) {
    return boundedRead(this.prisma, async (tx) => {
      await donorSession(tx, this.access, viewer, projectId, 'read');
      const filter: Prisma.AnimalWhereInput[] = [];
      if (query.type) filter.push({ type: query.type });
      if (query.state) filter.push({ flowState: query.state });
      if (query.allocated)
        filter.push({ assignedVolunteerId: query.allocated === 'yes' ? { not: null } : null });
      if (query.volunteerId) filter.push({ assignedVolunteerId: query.volunteerId });
      if (query.spotId)
        filter.push({
          OR: [
            { spotDistrictId: query.spotId },
            { spotUpazilaId: query.spotId },
            { spotUnionId: query.spotId },
          ],
        });
      if (query.full) {
        // an allocated animal keeps "allocated" as its status, so fullness is counted from its shares
        const full = await fullAnimals(tx, projectId);
        filter.push({ id: query.full === 'yes' ? { in: full } : { notIn: full } });
      }
      const where = { AND: [{ projectId }, ...filter] };
      const total = await tx.animal.count({ where });
      const rows = await tx.animal.findMany({
        where,
        select: ANIMAL_SELECT,
        orderBy: [{ type: 'asc' }, { number: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
      return { rows: rows.map(animalViewOf), total };
    });
  }

  /** One animal, inside the caller's reach of its session. */
  async get(viewer: ProjectViewer, animalId: string): Promise<AnimalView> {
    return boundedRead(this.prisma, async (tx) => {
      const row = await tx.animal.findUnique({ where: { id: animalId }, select: ANIMAL_SELECT });
      if (!row) {
        this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('permission.not_found', 404);
      }
      await donorSession(tx, this.access, viewer, row.projectId, 'read');
      return animalViewOf(row);
    });
  }
}

async function fullAnimals(tx: Tx, projectId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT a.id FROM animals a JOIN animal_shares s ON s.animal_id = a.id
     WHERE a.project_id = ${projectId}::uuid
     GROUP BY a.id, a.total_shares
    HAVING sum(s.shares) = a.total_shares`;
  return rows.map((r) => r.id);
}

// The text columns read here are held to their values by the database's checks, so they are read
// as those values.
export function animalViewOf(row: AnimalRow): AnimalView {
  const shares = [...row.animalSharesAnimal]
    .sort(
      (x, y) =>
        x.donor.createdAt.getTime() - y.donor.createdAt.getTime() ||
        x.donor.id.localeCompare(y.donor.id),
    )
    .map((s) => ({ donorId: s.donor.id, name: s.donor.name, shares: s.shares }));
  const taken = shares.reduce((sum, s) => sum + s.shares, 0);
  const counted = new Map<string, AnimalView['messages'][number]>();
  for (const m of row.donorMessagesAnimal) {
    const key = `${m.kind}:${m.status}`;
    const entry = counted.get(key) ?? {
      kind: m.kind as DonorMessageKind,
      status: m.status as DonorMessageStatus,
      count: 0,
    };
    entry.count += 1;
    counted.set(key, entry);
  }
  const volunteer = row.assignedVolunteer;
  const placed = row.spotDistrict ?? row.spotUpazila ?? row.spotUnion;
  return {
    id: row.id,
    projectId: row.projectId,
    type: row.type as AnimalType,
    number: row.number,
    totalShares: row.totalShares,
    taken,
    free: row.totalShares - taken,
    full: taken === row.totalShares,
    state: row.flowState as AnimalFlowState,
    volunteer: volunteer
      ? { id: volunteer.id, name: volunteer.user.displayName, mobile: volunteer.user.mobile }
      : null,
    spot: placed
      ? { district: row.spotDistrict, upazila: row.spotUpazila, union: row.spotUnion }
      : null,
    shares,
    photos: row.animalPhotosAnimal,
    messages: [...counted.values()],
  };
}
