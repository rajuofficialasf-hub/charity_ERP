import {
  type CoverRecordType,
  isCoverRecord,
  type ProjectRecordType,
  UPLOAD_RECORD_KINDS,
} from '@css/shared/files';
import { Prisma } from '../generated/prisma/client.js';
import { WORKING_ASSIGNMENT } from '../access/effective.js';
import { programWhere, projectWhere, type Scope } from '../access/scope.js';
import type { Tx } from '../core/prisma.service.js';

/** What an upload needs of the record a file links to. */
export interface UploadRecord {
  projectId: string;
  programId: string;
  projectCode: string;
  programCode: string;
  projectStatus: string;
  year: number;
  /** The application the record belongs to, which photo keys are grouped under. */
  applicationId: string | null;
  /** The users whose own record this is (SELF): the volunteer owner, the creator, the raiser. */
  owners: string[];
  /**
   * The users the record is given to by name (ASSIGNED): the volunteer holding an animal, and the
   * paid volunteer who sent a tube well's voucher, whose photo follows it.
   */
  assignedTo: string[];
  /** The places of the record (division, district, upazila, union); empty for a project-wide one. */
  locations: string[];
  districtCode: string | null;
  /** The device time the record was made, where the record keeps one (an application). */
  clientCreatedAt: Date | null;
}

interface Row {
  project_id: string;
  application_id: string | null;
  owners: string[];
  locations: string[];
  district_code: string | null;
  client_created_at: Date | null;
}

/** The places of an application: its region, district and union, and the union's upazila. */
const APPLICATION_PLACES = Prisma.sql`
  array_remove(ARRAY[a.region_location_id, a.district_id, a.union_id, u.parent_id], NULL)`;
const APPLICATION_JOIN = Prisma.sql`
  LEFT JOIN applications a ON a.id = t.application_id AND a.deleted_at IS NULL
  LEFT JOIN locations u ON u.id = a.union_id`;

/** One query per record type: its project, the people it belongs to and its places. */
function recordQuery(type: ProjectRecordType, id: string): Prisma.Sql {
  switch (type) {
    case 'application':
      return Prisma.sql`
        SELECT a.project_id, a.id AS application_id,
               -- the creator is an owner only while the owner is their team lead there (or
               -- nobody owns it), as the application scope's creator rule says
               array_remove(ARRAY[v.user_id,
                 CASE WHEN a.owner_volunteer_id IS NULL OR EXISTS (
                   SELECT 1 FROM volunteer_teams vt
                     JOIN volunteers m ON m.id = vt.member_volunteer_id
                    WHERE vt.project_id = a.project_id
                      AND vt.lead_volunteer_id = a.owner_volunteer_id
                      AND vt.removed_at IS NULL AND m.user_id = a.created_by_user_id)
                 THEN a.created_by_user_id END], NULL) AS owners,
               ${APPLICATION_PLACES} AS locations, NULL::text AS district_code,
               a.client_created_at
          FROM applications a
          LEFT JOIN volunteers v ON v.id = a.owner_volunteer_id
          LEFT JOIN locations u ON u.id = a.union_id
         WHERE a.id = ${id}::uuid AND a.deleted_at IS NULL`;
    case 'activity':
      // an activity belongs to whoever wrote it and did it; a distribution row also belongs to the
      // volunteer whose application it is, so a row an official wrote for the volunteer takes the
      // volunteer's photos; a day's group activity is placed in its volunteer's region on the
      // project and in the places of the day's applications, so it is never placeless
      return Prisma.sql`
        SELECT t.project_id, t.application_id,
               array_remove(ARRAY[t.created_by, t.done_by,
                 CASE WHEN t.type = 'distribution' THEN v.user_id END], NULL) AS owners,
               CASE WHEN t.application_id IS NULL THEN coalesce((
                 SELECT array_agg(DISTINCT place) FROM (
                   SELECT pv.region_location_id AS place
                     FROM project_volunteers pv JOIN volunteers gv ON gv.id = pv.volunteer_id
                    WHERE pv.project_id = t.project_id AND gv.user_id = t.done_by
                      AND pv.ended_at IS NULL AND pv.region_location_id IS NOT NULL
                   UNION
                   SELECT unnest(array_remove(ARRAY[da.region_location_id, da.district_id,
                                                    da.union_id, du.parent_id], NULL))
                     FROM distributions d
                     JOIN activities dt ON dt.id = d.activity_id
                     JOIN applications da ON da.id = dt.application_id AND da.deleted_at IS NULL
                     LEFT JOIN locations du ON du.id = da.union_id
                    WHERE d.group_activity_id = t.id) places), '{}')
               ELSE coalesce(${APPLICATION_PLACES}, '{}') END AS locations,
               NULL::text AS district_code, NULL::timestamptz AS client_created_at
          FROM activities t ${APPLICATION_JOIN}
          LEFT JOIN volunteers v ON v.id = a.owner_volunteer_id
         WHERE t.id = ${id}::uuid`;
    case 'issue':
      return Prisma.sql`
        SELECT t.project_id, t.application_id, ARRAY[t.raised_by] AS owners,
               coalesce(${APPLICATION_PLACES}, '{}') AS locations, NULL::text AS district_code,
               NULL::timestamptz AS client_created_at
          FROM issues t ${APPLICATION_JOIN}
         WHERE t.id = ${id}::uuid`;
    case 'followup_evaluation':
      // a follow-up belongs to the official who checked, and is placed where the person's latest
      // application of its project is; a follow-up of no project takes no file
      return Prisma.sql`
        SELECT f.project_id, a.id AS application_id, ARRAY[f.evaluated_by] AS owners,
               coalesce(${APPLICATION_PLACES}, '{}') AS locations, NULL::text AS district_code,
               NULL::timestamptz AS client_created_at
          FROM followup_evaluations f
          LEFT JOIN LATERAL (
            SELECT x.* FROM applications x
             WHERE x.beneficiary_id = f.beneficiary_id AND x.project_id = f.project_id
               AND x.deleted_at IS NULL
             ORDER BY x.created_at DESC LIMIT 1) a ON true
          LEFT JOIN locations u ON u.id = a.union_id
         WHERE f.id = ${id}::uuid AND f.project_id IS NOT NULL`;
    case 'voucher':
      return Prisma.sql`
        SELECT t.project_id, t.application_id, ARRAY[t.submitted_by] AS owners,
               coalesce(${APPLICATION_PLACES}, '{}') AS locations, NULL::text AS district_code,
               NULL::timestamptz AS client_created_at
          FROM vouchers t ${APPLICATION_JOIN}
         WHERE t.id = ${id}::uuid`;
    case 'payment':
      return Prisma.sql`
        SELECT t.project_id, t.application_id, array_remove(ARRAY[t.created_by], NULL) AS owners,
               coalesce(${APPLICATION_PLACES}, '{}') AS locations, NULL::text AS district_code,
               NULL::timestamptz AS client_created_at
          FROM payments t ${APPLICATION_JOIN}
         WHERE t.id = ${id}::uuid`;
    case 'expense_claim':
      // a claim is placed in the region of its volunteer's assignment on the project
      return Prisma.sql`
        SELECT c.project_id, NULL::uuid AS application_id, ARRAY[v.user_id] AS owners,
               array_remove(ARRAY[pv.region_location_id], NULL) AS locations,
               NULL::text AS district_code,
               NULL::timestamptz AS client_created_at
          FROM expense_claims c
          JOIN volunteers v ON v.id = c.volunteer_id
          LEFT JOIN project_volunteers pv
            ON pv.project_id = c.project_id AND pv.volunteer_id = c.volunteer_id AND pv.ended_at IS NULL
         WHERE c.id = ${id}::uuid`;
    case 'animal':
      // an animal is placed in the region of its volunteer's assignment on the project and at its
      // spot, so an official of another area does not reach it
      return Prisma.sql`
        SELECT n.project_id, NULL::uuid AS application_id,
               array_remove(ARRAY[v.user_id], NULL) AS owners,
               array_remove(ARRAY[pv.region_location_id, n.spot_district_id, n.spot_upazila_id,
                                  n.spot_union_id], NULL) AS locations,
               d.code AS district_code,
               NULL::timestamptz AS client_created_at
          FROM animals n
          LEFT JOIN volunteers v ON v.id = n.assigned_volunteer_id
          LEFT JOIN project_volunteers pv
            ON pv.project_id = n.project_id AND pv.volunteer_id = n.assigned_volunteer_id
           AND pv.ended_at IS NULL
          LEFT JOIN locations d ON d.id = n.spot_district_id
         WHERE n.id = ${id}::uuid`;
    case 'document':
      return Prisma.sql`
        SELECT d.project_id, NULL::uuid AS application_id,
               array_remove(ARRAY[d.created_by], NULL) AS owners,
               array_remove(ARRAY[d.district_id, l.parent_id], NULL) AS locations,
               l.code AS district_code, NULL::timestamptz AS client_created_at
          FROM documents d
          LEFT JOIN locations l ON l.id = d.district_id
         WHERE d.id = ${id}::uuid`;
  }
}

/**
 * The project records a file's links point at, in the links' order, each with its link: a cover's
 * record and a record type without files are left out, as is a record that no longer exists.
 */
export async function loadLinkedRecords<L extends { entityType: string; entityId: string }>(
  db: Tx,
  links: readonly L[],
): Promise<{ link: L; record: UploadRecord }[]> {
  const loaded: { link: L; record: UploadRecord }[] = [];
  for (const link of links) {
    if (!Object.hasOwn(UPLOAD_RECORD_KINDS, link.entityType) || isCoverRecord(link.entityType))
      continue;
    const record = await loadUploadRecord(db, link.entityType as ProjectRecordType, link.entityId);
    if (record) loaded.push({ link, record });
  }
  return loaded;
}

/** The record a file is to link to, or null when it does not exist. */
export async function loadUploadRecord(
  db: Tx,
  type: ProjectRecordType,
  id: string,
): Promise<UploadRecord | null> {
  const [row] = await db.$queryRaw<Row[]>(recordQuery(type, id));
  if (!row) return null;
  const project = await db.project.findUnique({
    where: { id: row.project_id },
    select: {
      code: true,
      year: true,
      status: true,
      programId: true,
      program: { select: { code: true } },
    },
  });
  if (!project) return null;
  return {
    projectId: row.project_id,
    programId: project.programId,
    projectCode: project.code,
    programCode: project.program.code,
    projectStatus: project.status,
    year: project.year,
    applicationId: row.application_id,
    owners: row.owners,
    assignedTo: type === 'animal' || type === 'voucher' ? row.owners : [],
    locations: row.locations,
    districtCode: row.district_code,
    clientCreatedAt: row.client_created_at,
  };
}

/**
 * Whether the caller's upload scope reaches the record (docs/security/RBAC.md, "Object-level checks for ASSIGNED and SELF"): a global,
 * program or project grant reaches every record of the project; an area grant reaches the records
 * of its place, and project-wide records; a SELF grant reaches the caller's own records on a
 * project the caller works on (an accepted assignment or a staff place). ASSIGNED reaches nothing
 * until the work assignments exist.
 */
export async function scopeReachesRecord(
  db: Tx,
  scope: Scope,
  record: UploadRecord,
): Promise<boolean> {
  const i = scope.instances;
  // a revoked project is out of reach whichever grant would reach it, and so is a record placed
  // in a revoked location
  if (i.revokedProjectIds.includes(record.projectId)) return false;
  if (record.locations.some((location) => i.revokedLocationIds.includes(location))) return false;
  if (
    i.global ||
    i.programIds.includes(record.programId) ||
    i.projectIds.includes(record.projectId)
  )
    return true;
  if (i.areas.length) {
    const inProject = await db.project.count({
      where: { AND: [{ id: record.projectId }, projectWhere(scope)] },
    });
    if (
      inProject > 0 &&
      (record.locations.length === 0 ||
        i.areas.some(
          (a) =>
            (a.projectId === null || a.projectId === record.projectId) &&
            record.locations.includes(a.locationId),
        ))
    )
      return true;
  }
  // the caller's own record (SELF), or one given to them by name (ASSIGNED), while they work on
  // its project
  const bySelf = i.self && record.owners.includes(scope.actorId);
  const byAssignment = !bySelf && i.assigned === true && record.assignedTo.includes(scope.actorId);
  if (!bySelf && !byAssignment) return false;
  // a record of an application reached by name only while the person still holds that application
  if (byAssignment && record.applicationId) {
    const held = await db.workAssignment.count({
      where: {
        assigneeUserId: scope.actorId,
        targetType: 'application',
        targetId: record.applicationId,
        activeTo: null,
      },
    });
    if (held === 0) return false;
  }
  const [assignment, staff] = await Promise.all([
    db.projectVolunteer.count({
      where: {
        ...WORKING_ASSIGNMENT,
        projectId: record.projectId,
        volunteer: { userId: scope.actorId },
      },
    }),
    db.projectStaff.count({
      where: { projectId: record.projectId, userId: scope.actorId, endedAt: null },
    }),
  ]);
  return assignment + staff > 0;
}

/**
 * The record a cover photo belongs to (docs/architecture/FILES_AND_DOCUMENTS.md, "Cover
 * photos"): a program, or a project series with the program it is stored with. It belongs to no
 * project, so a cover is reached through its program.
 */
export interface CoverRecord {
  type: CoverRecordType;
  id: string;
  programId: string;
}

/** The record a cover is for, or null when it does not exist. */
export async function loadCoverRecord(
  db: Tx,
  type: CoverRecordType,
  id: string,
): Promise<CoverRecord | null> {
  if (type === 'program') {
    const program = await db.program.findUnique({ where: { id }, select: { id: true } });
    return program ? { type, id, programId: program.id } : null;
  }
  const series = await db.projectSeries.findUnique({ where: { id }, select: { programId: true } });
  return series ? { type, id, programId: series.programId } : null;
}

/**
 * The permission that changes a cover, and so uploads one: the program's own for a program, the
 * creation of projects in its program for a project series.
 */
export const coverWritePermission = (type: CoverRecordType): string =>
  type === 'program' ? 'program.update' : 'project.create';

/** The permission whose holders read a cover: the overview of programs and projects. */
export const COVER_VIEW_PERMISSION = 'project.overview.view';

/** Whether a scope of the entity `program` reaches the program of a cover's record. */
export async function scopeReachesCover(
  db: Tx,
  scope: Scope,
  record: CoverRecord,
): Promise<boolean> {
  const reached = await db.program.count({
    where: { AND: [{ id: record.programId }, programWhere(scope)] },
  });
  return reached > 0;
}
