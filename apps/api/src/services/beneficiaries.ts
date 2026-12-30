import {
  type BeneficiaryFilter,
  type BeneficiarySort,
  type HelpKind,
  parseBenNo,
} from '@css/shared/beneficiaries';
import type { AccessService } from '../access/service.js';
import {
  beneficiaryListWhere,
  beneficiaryRowsProjectWhere,
  beneficiaryWhere,
  type Scope,
} from '../access/scope.js';
import type { Principal } from '../auth/principal.js';
import type { Env } from '../config/env.js';
import { boundedRead } from '../core/bounded-read.js';
import { dhakaYear } from '../core/dhaka-day.js';
import { isNumberTerm, literalContains, mobileOf } from '../core/search.js';
import type { Clock } from '../core/clock.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  type PageNumberQuery,
  pageOffset,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { familySection } from './family-profile.js';
import { publishedWorksOf } from './media-home.js';
import { STAGED_WORKFLOWS } from '@css/shared/construction';
import { KEPT_PURCHASE } from '../applications/evidence.js';
import { examResultsOf } from '../applications/exams.js';
import type { BeneficiaryIdentityService } from './beneficiary-identity.js';
import {
  HELPED_WHERE,
  helpView,
  personApplications,
  personApplicationsWhere,
  visibleProjects,
} from './help-history.js';

/** Newest first by id (UUID v7 follows the time of creation and pages without gaps). */
const NEWEST = [{ field: 'id', direction: 'desc' }] as const;
const SORT = parseSort(undefined, ['id'], [...NEWEST]);
/** The most rows a section of the 360° profile carries. */
const SECTION_ROWS = 20;
/** The payment that is a beneficiary's support. */
const SUPPORT_PAYMENT = 'beneficiary_support';

/** One kind of help the person was given, as the profile lists it. */
interface HelpRow {
  id: string;
  kind: HelpKind;
  applicationId: string | null;
  projectId: string;
  status: string;
  doneAt: Date;
  outcome: string | null;
  volunteerName: string | null;
}
/** The field classes of the limited beneficiary view (docs/security/permissions.yaml). */
const CONTACT = 'beneficiary.contact';
/** The contact changes that are of the contact class; every other one is the address. */
const CONTACT_LOG_FIELDS = ['mobile', 'mobile_owner_code', 'mobile_owner_name'];
const ADDRESS = 'beneficiary.address_detail';
const CARE = 'beneficiary.care';
const DETAIL = 'beneficiary.profile_detail';
const HISTORY = 'beneficiary.application_history';
/**
 * The audited steps the profile's history tells, of the person and of their applications: who did
 * what and when, never the before and after of the entry or its reason.
 */
export const TRAIL_ACTIONS = [
  'beneficiary.create',
  'beneficiary.contact_updated',
  'beneficiary.correction_requested',
  'beneficiary.correction_decided',
  'beneficiary.identity_added',
  'beneficiary.merge',
  'beneficiary.merge_reverted',
  'blocklist.set',
  'blocklist.lift',
  'application.submit',
  'application.public_submitted',
  'application.reviewed',
  'application.approve',
  'application.reject',
  'application.waitlisted',
  'application.pull_from_waitlist',
  'application.reopened',
  'application.transferred',
  'application.unlock_decided',
] as const;

export interface BeneficiaryViewer {
  principal: Principal;
  /** The route's scope (`beneficiary.view_all` for the entity `beneficiary`). */
  scope: Scope;
  fieldClasses: ReadonlySet<string>;
}

/**
 * The nationwide beneficiary tab and the 360° profile shell (docs/MASTER_SPEC.md, "Beneficiary 360°
 * profile and beneficiary tab"). Everyone the caller's scope reaches, filtered, searched and
 * counted with one shared filter; a filter or a search on a field the caller may not see is refused
 * or never matches. Inside a profile a project-scoped caller (the Procurement Team) sees only the
 * rows of its own projects.
 */
export class BeneficiariesService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly identity: BeneficiaryIdentityService,
  ) {}

  private refuse(viewer: BeneficiaryViewer, cls: string): never {
    this.access.denied(viewer.principal.userId, cls, 'beneficiary');
    throw new ApiError('permission.denied', 403);
  }

  /**
   * The filter of the list and of its counts, inside the caller's scope. For a screen (`listed`)
   * the people reached through the places of projects are read first, under the time limit of a
   * list read, and given as ids; otherwise the reach stays a condition (an export, which keeps
   * the filter with its job).
   */
  async where(
    filter: BeneficiaryFilter,
    viewer: BeneficiaryViewer,
    { listed = false }: { listed?: boolean } = {},
  ): Promise<Prisma.BeneficiaryWhereInput> {
    const sees = (cls: string) => viewer.fieldClasses.has(cls);
    if (filter.unionId && !sees(ADDRESS)) this.refuse(viewer, ADDRESS);
    if (filter.blocked && !sees(CARE)) this.refuse(viewer, CARE);
    if (filter.type && !sees(DETAIL)) this.refuse(viewer, DETAIL);
    // the gender is a profile detail too, so its filter would tell what the caller may not see
    if (filter.gender && !sees(DETAIL)) this.refuse(viewer, DETAIL);
    // the times helped are the application history's: neither the filter nor the order may tell
    // them to a caller without it
    if (filter.helpedMoreThanOnceInYear && !sees(HISTORY)) this.refuse(viewer, HISTORY);
    const and: Prisma.BeneficiaryWhereInput[] = [
      listed
        ? await boundedRead(this.prisma, (tx) => beneficiaryListWhere(tx, viewer.scope))
        : beneficiaryWhere(viewer.scope),
      { mergedIntoId: null },
    ];
    for (const column of ['divisionId', 'districtId', 'upazilaId', 'unionId'] as const) {
      // eslint-disable-next-line security/detect-object-injection -- a fixed list of column names
      const value = filter[column];
      if (value) and.push({ [column]: value });
    }
    if (filter.type) and.push({ classCode: filter.type });
    if (filter.gender) and.push({ genderCode: filter.gender });
    if (filter.blocked) and.push({ isBlocked: filter.blocked === 'true' });
    // the kept counter (docs/database/DATABASE_SCHEMA.md, "beneficiaries")
    if (filter.helpedMoreThanOnceInYear) and.push({ maxHelpsInYear: { gt: 1 } });
    if (filter.projectId || filter.year) {
      // a project-scoped caller filters only among its own projects, so the filter never tells it
      // who applied to another project
      const own = beneficiaryRowsProjectWhere(viewer.scope);
      and.push({
        applicationsBeneficiary: {
          some: {
            ...(filter.projectId ? { projectId: filter.projectId } : {}),
            project: { AND: [filter.year ? { year: filter.year } : {}, own ?? {}] },
          },
        },
      });
    }
    if (filter.q) and.push(await this.searchWhere(filter.q, viewer));
    return { AND: and };
  }

  /**
   * A BEN number matches its profile; letters match the name; digits match the exact mobile for
   * callers who see it, and the exact NID or birth-registration number only inside the caller's
   * `beneficiary.view_nid` scope. A retired profile's numbers lead to the kept profile, which the
   * list's own scope then filters like any other.
   */
  private async searchWhere(
    q: string,
    viewer: BeneficiaryViewer,
  ): Promise<Prisma.BeneficiaryWhereInput> {
    const term = q.trim();
    if (parseBenNo(term) !== null)
      return { id: { in: (await this.identity.idsByIdentity(term, null)) ?? [] } };
    if (!isNumberTerm(term))
      // LIKE wildcards in the term are letters, not patterns
      return { name: { contains: literalContains(term), mode: 'insensitive' } };
    const digits = term.replace(/\D/g, '');
    const or: Prisma.BeneficiaryWhereInput[] = [];
    const mobile = mobileOf(digits);
    if (mobile && viewer.fieldClasses.has(CONTACT)) or.push({ mobile });
    if ([10, 13, 17].includes(digits.length)) {
      const scope = await this.nidScope(viewer);
      const ids = scope ? await this.identity.idsByIdentity(digits, scope) : null;
      if (ids?.length) or.push({ id: { in: ids } });
    }
    return or.length ? { OR: or } : { id: { in: [] } };
  }

  private async nidScope(viewer: BeneficiaryViewer): Promise<Scope | null> {
    if (!viewer.fieldClasses.has('beneficiary.nid')) return null;
    const access = await this.access.load(viewer.principal.userId);
    return this.access.sensitiveScope(
      viewer.principal,
      access,
      'beneficiary.view_nid',
      'beneficiary',
    );
  }

  async list(
    query: BeneficiaryFilter &
      Omit<PageQuery, 'sort'> &
      PageNumberQuery & { sort?: BeneficiarySort },
    viewer: BeneficiaryViewer,
  ) {
    if (query.sort && !viewer.fieldClasses.has(HISTORY)) this.refuse(viewer, HISTORY);
    // by the times helped, the newest first among equals; else the newest first
    const sort = query.sort ? parseSort(query.sort, ['helpCount'], [...NEWEST]) : SORT;
    // a cursor belongs to the order it was made in, so one order never reads another's cursor
    const binding = query.sort
      ? `beneficiaries.list|${viewer.principal.userId}|${query.sort}`
      : `beneficiaries.list|${viewer.principal.userId}`;
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const offset = pageOffset(query);
    const filter = await this.where(query, viewer, { listed: true });
    const { fetched, total } = await boundedRead(this.prisma, async (tx) => ({
      fetched: await tx.beneficiary.findMany({
        where: cursor ? { AND: [filter, keysetWhere(sort, cursor)] } : filter,
        orderBy: orderBy(sort, direction),
        skip: offset,
        take: query.limit + 1,
        select: {
          id: true,
          benNo: true,
          name: true,
          fatherOrHusbandName: true,
          classCode: true,
          status: true,
          divisionId: true,
          districtId: true,
          upazilaId: true,
          unionId: true,
          village: true,
          mobile: true,
          isBlocked: true,
          photoFileId: true,
          // the kept count, with the application history class (the response mask)
          helpCount: true,
          // read only to say whether a document is on file; the numbers never leave the list
          nid: true,
          birthReg: true,
        },
      }),
      total: query.include === 'total' ? await tx.beneficiary.count({ where: filter }) : undefined,
    }));
    const listed = fetched.map(({ nid, birthReg, ...row }) => ({
      ...row,
      hasDocument: nid !== null || birthReg !== null,
    }));
    const { rows, meta } = buildPage(listed, {
      limit: query.limit,
      sort,
      direction,
      // a page past the first has a page before it, as a cursor does
      hadCursor: Boolean(cursor) || Boolean(offset),
      secret: this.env.CURSOR_SECRET,
      binding,
      total,
    });
    return { rows, meta };
  }

  /**
   * The counts for the filters in use: everyone, those assisted this year, the blocked, the men
   * and the women; one read, so the counts share a snapshot and a connection. The response mask
   * leaves out the counts of a class the caller does not see.
   */
  async statistics(filter: BeneficiaryFilter, viewer: BeneficiaryViewer) {
    const where = await this.where(filter, viewer, { listed: true });
    const year = dhakaYear(this.clock.now());
    const rowsProjects = beneficiaryRowsProjectWhere(viewer.scope);
    // the two reads run side by side, each under its own time limit: figures of a moment, which
    // need not share one snapshot
    const [groups, assistedThisYear] = await Promise.all([
      // the total, the blocked and the two genders in one pass over the live rows' index
      boundedRead(this.prisma, (tx) =>
        tx.beneficiary.groupBy({ by: ['isBlocked', 'genderCode'], where, _count: { _all: true } }),
      ),
      boundedRead(this.prisma, (tx) =>
        tx.beneficiary.count({
          where: {
            AND: [
              where,
              {
                applicationsBeneficiary: {
                  some: {
                    AND: [HELPED_WHERE, { project: { AND: [{ year }, rowsProjects ?? {}] } }],
                  },
                },
              },
            ],
          },
        }),
      ),
    ]);
    const sum = (pick: (g: (typeof groups)[number]) => boolean) =>
      groups.filter(pick).reduce((n, g) => n + g._count._all, 0);
    return {
      total: sum(() => true),
      assistedThisYear,
      blocked: sum((g) => g.isBlocked),
      male: sum((g) => g.genderCode === 'male'),
      female: sum((g) => g.genderCode === 'female'),
    };
  }

  /** The 360° profile of one beneficiary in the caller's scope, or 404. */
  async profile(viewer: BeneficiaryViewer, beneficiaryId: string) {
    const rows = beneficiaryRowsProjectWhere(viewer.scope);
    const inProjects = rows ? { project: rows } : {};
    const access = await this.access.load(viewer.principal.userId);
    const nidScope = viewer.fieldClasses.has('beneficiary.nid')
      ? await this.access.sensitiveScope(
          viewer.principal,
          access,
          'beneficiary.view_nid',
          'beneficiary',
        )
      : null;
    // the profile and its history share one snapshot and one time limit
    const found = await boundedRead(this.prisma, async (tx) => {
      const read = await this.read(tx, viewer, beneficiaryId, inProjects);
      if (!read) return null;
      const seesNid =
        !!nidScope && (await this.access.reaches(nidScope, { beneficiaryId: read.b.id }, tx));
      return {
        ...read,
        seesNid,
        history: await this.history(tx, viewer, access, read.b.id, seesNid),
        // the audited steps, of the person and of the applications the caller sees
        trail: viewer.fieldClasses.has(CARE)
          ? await trailOf(
              tx,
              read.b.id,
              read.all.filter((a) => read.visible.has(a.project.id)),
            )
          : null,
        media: await publishedWorksOf(tx, read.b.id, rows ?? undefined),
        // the person's exams, in the projects the caller sees
        exams: viewer.fieldClasses.has(HISTORY)
          ? await examResultsOf(tx, read.b.id, [...read.visible])
          : [],
        // the household, its links and what it received: with the contact class, which holds
        // the members, and the help only with the application history class too
        family: viewer.fieldClasses.has(CONTACT)
          ? await familySection(tx, {
              headId: read.b.id,
              members: read.b.beneficiaryFamilyMembersBeneficiary,
              scope: viewer.scope,
              seesHelp: viewer.fieldClasses.has(HISTORY),
              own: read.all,
              rows,
              thisYear: dhakaYear(this.clock.now()),
            })
          : null,
      };
    });
    if (!found) {
      this.access.denied(viewer.principal.userId, viewer.scope.permission, 'beneficiary');
      throw new ApiError('permission.not_found', 404);
    }
    const {
      b,
      applications,
      activities,
      distributions,
      seesNid,
      history,
      media,
      exams,
      all,
      visible,
      family,
      trail,
    } = found;
    // the projects the caller sees in the profile, each with the state of the person's latest
    // application there (the list is newest first)
    const years = new Map<number, { year: number; projects: Map<string, ProjectOfYear> }>();
    for (const a of all) {
      if (!visible.has(a.project.id)) continue;
      const year = years.get(a.project.year) ?? { year: a.project.year, projects: new Map() };
      if (!year.projects.has(a.project.id))
        year.projects.set(a.project.id, {
          id: a.project.id,
          code: a.project.code,
          nameBn: a.project.nameBn,
          nameEn: a.project.nameEn,
          status: a.status,
        });
      years.set(a.project.year, year);
    }
    return {
      id: b.id,
      benNo: b.benNo,
      createdAt: b.createdAt.toISOString(),
      /** The version of the profile for the ETag; not part of the answer's data. */
      updatedAt: b.updatedAt,
      mergedInto: b.mergedInto,
      ...history,
      name: b.name,
      fatherOrHusbandName: b.fatherOrHusbandName,
      // whether that name is the father's or the husband's, with the same class as the name
      guardianRelationCode: b.guardianRelationCode,
      motherName: b.motherName,
      genderCode: b.genderCode,
      ageYears: b.ageYears,
      classCode: b.classCode,
      classOtherText: b.classOtherText,
      occupationCode: b.occupationCode,
      status: b.status,
      photoFileId: b.photoFileId,
      divisionId: b.divisionId,
      districtId: b.districtId,
      upazilaId: b.upazilaId,
      unionId: b.unionId,
      village: b.village,
      postOffice: b.postOffice,
      postCode: b.postCode,
      landmark: b.landmark,
      mobile: b.mobile,
      // whose number it is, with the contact class like the number
      mobileOwnerCode: b.mobileOwnerCode,
      mobileOwnerName: b.mobileOwnerName,
      // told with the identity class, wherever the profile lives: it says a document is on
      // file, never its number
      hasDocument: b.nid !== null || b.birthReg !== null,
      // the members of the household now: the list of the latest application that carried one,
      // each with the profile it probably is where the viewer reaches that profile
      familyMembers: b.beneficiaryFamilyMembersBeneficiary
        .filter((m) => family?.memberIds.has(m.id))
        .map((m) => ({
          id: m.id,
          name: m.name,
          relationshipCode: m.relationshipCode,
          relationship: m.relationship
            ? { bn: m.relationship.labelBn, en: m.relationship.labelEn }
            : null,
          ageYears: m.ageYears,
          occupationCode: m.occupationCode,
          monthlyIncome: m.monthlyIncome === null ? null : m.monthlyIncome.toNumber(),
          profile: family?.links.get(m.id) ?? null,
        })),
      // the families that probably hold the person as a member, each head the viewer reaches
      memberOf: family?.memberOf ?? [],
      // what the family received: the person and the members' profiles the viewer reaches, the
      // others a number of people
      familyHelp: family?.help ?? null,
      ...(seesNid ? { nid: b.nid ?? null, birthReg: b.birthReg ?? null } : {}),
      isBlocked: b.isBlocked,
      projectsByYear: [...years.values()]
        .sort((x, y) => y.year - x.year)
        .map((y) => ({ year: y.year, projects: [...y.projects.values()] })),
      // how often the person was helped, with the application history class: every counted
      // application, a project the caller does not see counted but not named
      ...(viewer.fieldClasses.has(HISTORY)
        ? { help: helpView(all, visible, dhakaYear(this.clock.now())) }
        : {}),
      applications: applications.map((a) => ({
        id: a.id,
        appNo: a.appNo,
        projectId: a.project.id,
        status: a.status,
        submittedAt: a.submittedAt?.toISOString() ?? null,
        reviewedAt: a.reviewedAt?.toISOString() ?? null,
        approvedAt: a.approvedAt?.toISOString() ?? null,
        throughMerge: a.beneficiaryId !== b.id,
      })),
      distributions: distributions.map((a) => ({ ...a, doneAt: a.doneAt.toISOString() })),
      dawah: {
        attendance: b.classAttendanceBeneficiary.map((r) => ({
          id: r.id,
          present: r.present,
          at: r.createdAt.toISOString(),
        })),
        progress: b.learningProgressBeneficiary.map((r) => ({
          id: r.id,
          status: r.status,
          at: r.createdAt.toISOString(),
        })),
        exams: b.examResultsBeneficiary.map((r) => ({
          id: r.id,
          passed: r.passed,
          score: r.score === null ? null : Number(r.score),
          at: r.createdAt.toISOString(),
        })),
      },
      followUps: {
        calls: b.callLogsBeneficiary.map((r) => ({
          id: r.id,
          projectId: r.projectId,
          at: r.calledAt.toISOString(),
        })),
        evaluations: b.followupEvaluationsBeneficiary.map((r) => ({
          id: r.id,
          projectId: r.projectId,
          result: r.result,
          at: r.evaluatedAt.toISOString(),
        })),
      },
      activities: activities.map((a) => ({
        id: a.id,
        applicationId: a.applicationId,
        projectId: a.projectId,
        type: a.type,
        stage: a.stage,
        status: a.status,
        doneAt: a.doneAt.toISOString(),
      })),
      exams,
      // the published works about the person, for everyone who reads the profile
      media,
      ...(trail ? { trail } : {}),
    };
  }

  /**
   * The history sections of the 360° profile and what the caller may do:
   * - the contact changes: a mobile and whose it is with the contact class, an address with the
   *   address class;
   * - the correction requests, to every caller who holds either correction permission on the
   *   person; identity values only inside the NID scope;
   * - the block history (the route masks it to officials);
   * - the merges, naming the other profile's id only where the caller's scope reaches it;
   * - the files, an NID photo only inside the NID scope;
   * - the actions, each true only where its permission and scope reach the person and the
   *   person's state allows it (a live profile, blocked or not, a merge to revert, a profile
   *   without a document for a caller who sees identity numbers).
   */
  private async history(
    tx: Tx,
    viewer: BeneficiaryViewer,
    access: Awaited<ReturnType<AccessService['load']>>,
    id: string,
    seesNid: boolean,
  ) {
    const sees = (cls: string) => viewer.fieldClasses.has(cls);
    const entity = 'beneficiary' as const;
    const allowed = await this.access.allowedOn(
      viewer.principal,
      access,
      {
        block: { permission: 'beneficiary.block', entity },
        unblock: { permission: 'beneficiary.unblock', entity },
        editContact: { permission: 'beneficiary.contact.edit', entity },
        requestCorrection: { permission: 'beneficiary.correction.request', entity },
        decideCorrection: { permission: 'beneficiary.correction.approve', entity },
        proposeMerge: { permission: 'beneficiary.merge.propose', entity },
        merge: { permission: 'beneficiary.merge', entity },
        revertMerge: { permission: 'beneficiary.merge.revert', entity },
        recordFollowUp: { permission: 'followup.record', entity },
      },
      { beneficiaryId: id },
    );
    const latest = { take: SECTION_ROWS };
    const identity = (field: string) => field === 'nid' || field === 'birth_reg';
    const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
    const state = await tx.beneficiary.findUniqueOrThrow({
      where: { id },
      select: { isBlocked: true, mergedIntoId: true, nid: true, birthReg: true },
    });
    const contactLog =
      sees(CONTACT) || sees(ADDRESS)
        ? await tx.fieldChange.findMany({
            where: {
              entityType: 'beneficiary',
              entityId: id,
              kind: 'contact_update',
              // a mobile and whose it is are contact data, every other change is the address
              ...(sees(CONTACT) && sees(ADDRESS)
                ? {}
                : sees(CONTACT)
                  ? { field: { in: CONTACT_LOG_FIELDS } }
                  : { field: { notIn: CONTACT_LOG_FIELDS } }),
            },
            orderBy: { createdAt: 'desc' },
            ...latest,
            select: {
              field: true,
              oldValue: true,
              newValue: true,
              createdBy: true,
              createdAt: true,
            },
          })
        : [];
    const corrections =
      allowed.requestCorrection || allowed.decideCorrection
        ? await tx.profileCorrectionRequest.findMany({
            where: { beneficiaryId: id },
            orderBy: { createdAt: 'desc' },
            ...latest,
            select: {
              id: true,
              beneficiaryId: true,
              field: true,
              oldValue: true,
              newValue: true,
              reason: true,
              status: true,
              requestedBy: true,
              createdAt: true,
              decidedBy: true,
              decidedAt: true,
            },
          })
        : [];
    const blocks = sees('blocklist.reason')
      ? await tx.blocklist.findMany({
          where: { subjectType: 'beneficiary', subjectId: id },
          orderBy: { blockedAt: 'desc' },
          ...latest,
          select: {
            id: true,
            reason: true,
            active: true,
            blockedBy: true,
            blockedAt: true,
            releasedBy: true,
            releasedAt: true,
            releaseReason: true,
          },
        })
      : [];
    const merges = await tx.profileMerge.findMany({
      where: { OR: [{ keptId: id }, { mergedId: id }], status: { not: 'proposed' } },
      orderBy: { proposedAt: 'desc' },
      ...latest,
      select: {
        id: true,
        keptId: true,
        mergedId: true,
        status: true,
        mergedAt: true,
        revertedAt: true,
        snapshot: true,
        kept: { select: { benNo: true } },
        merged: { select: { benNo: true } },
      },
    });
    const others = merges.map((m) => (m.keptId === id ? m.mergedId : m.keptId));
    const reachable = new Set(
      (
        await tx.beneficiary.findMany({
          where: { AND: [{ id: { in: others } }, beneficiaryWhere(viewer.scope)] },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
    const files = sees(DETAIL)
      ? await tx.fileLink.findMany({
          where: { entityType: 'beneficiary', entityId: id },
          orderBy: { createdAt: 'desc' },
          ...latest,
          select: { fileId: true, slot: true, file: { select: { kind: true } } },
        })
      : [];
    // who did each step, by name: a person the system stands for has none
    const nameOf = await peopleNames(tx, [
      ...contactLog.map((c) => c.createdBy),
      ...corrections.flatMap((c) => [c.requestedBy, c.decidedBy]),
      ...blocks.flatMap((b) => [b.blockedBy, b.releasedBy]),
    ]);
    const live = !state.mergedIntoId;
    const revertible = merges.some((m) => m.status === 'merged');
    return {
      actions: {
        block: allowed.block && live && !state.isBlocked,
        unblock: allowed.unblock && live && state.isBlocked,
        editContact: allowed.editContact && live,
        requestCorrection: allowed.requestCorrection && live,
        decideCorrection:
          allowed.decideCorrection && live && corrections.some((c) => c.status === 'submitted'),
        // the one who may approve a correction adds the document a profile lacks, seeing numbers
        addIdentity:
          allowed.decideCorrection &&
          live &&
          seesNid &&
          state.nid === null &&
          state.birthReg === null,
        proposeMerge: allowed.proposeMerge && live,
        merge: allowed.merge && live,
        revertMerge: allowed.revertMerge && revertible,
        // a follow-up is recorded only by an official, also after the project closed
        recordFollowUp: allowed.recordFollowUp && live && viewer.principal.kind === 'staff',
      },
      contactLog: contactLog.map((c) => ({
        field: c.field,
        oldValue: text(c.oldValue),
        newValue: text(c.newValue),
        by: c.createdBy,
        byName: nameOf(c.createdBy),
        at: c.createdAt.toISOString(),
      })),
      corrections: corrections.map((c) => ({
        id: c.id,
        beneficiaryId: c.beneficiaryId,
        field: c.field,
        oldValue: identity(c.field) && !seesNid ? null : c.oldValue,
        newValue: identity(c.field) && !seesNid ? null : c.newValue,
        reason: c.reason,
        status: c.status,
        requestedBy: c.requestedBy,
        requestedByName: nameOf(c.requestedBy),
        requestedAt: c.createdAt.toISOString(),
        decidedBy: c.decidedBy,
        decidedByName: nameOf(c.decidedBy),
        decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
      })),
      blocks: blocks.map((b) => ({
        id: b.id,
        reason: b.reason,
        active: b.active,
        blockedByName: nameOf(b.blockedBy),
        blockedAt: b.blockedAt.toISOString(),
        releasedByName: nameOf(b.releasedBy),
        releasedAt: b.releasedAt ? b.releasedAt.toISOString() : null,
        releaseReason: b.releaseReason,
      })),
      merges: merges.map((m) => {
        const kept = m.keptId === id;
        const otherId = kept ? m.mergedId : m.keptId;
        const snapshot = m.snapshot as { leftBehind?: unknown[] } | null;
        return {
          id: m.id,
          role: kept ? ('kept' as const) : ('merged' as const),
          otherId: reachable.has(otherId) ? otherId : null,
          otherBenNo: kept ? m.merged.benNo : m.kept.benNo,
          status: m.status,
          mergedAt: m.mergedAt ? m.mergedAt.toISOString() : null,
          revertedAt: m.revertedAt ? m.revertedAt.toISOString() : null,
          leftBehind: Array.isArray(snapshot?.leftBehind) ? snapshot.leftBehind.length : 0,
        };
      }),
      files: files
        .filter((f) => seesNid || f.file.kind !== 'nid_photo')
        .map((f) => ({ fileId: f.fileId, slot: f.slot, kind: f.file.kind })),
    };
  }

  /** The profile's reads, inside one time-limited transaction. */
  private async read(
    tx: Tx,
    viewer: BeneficiaryViewer,
    beneficiaryId: string,
    inProjects: { project?: Prisma.ProjectWhereInput },
  ) {
    // a section the caller may not see is not read at all (the field mask would only drop it)
    const sees = (cls: string) => viewer.fieldClasses.has(cls);
    const care = sees(CARE);
    const none = { take: 0 };
    const latest = { orderBy: { createdAt: 'desc' as const }, take: SECTION_ROWS };
    const projectRows = inProjects.project ? { OR: [{ projectId: null }, inProjects] } : {};
    const b = await tx.beneficiary.findFirst({
      // a retired profile answers too, with the kept profile it leads to
      where: { AND: [{ id: beneficiaryId }, beneficiaryWhere(viewer.scope)] },
      select: {
        id: true,
        benNo: true,
        createdAt: true,
        updatedAt: true,
        mergedInto: { select: { id: true, benNo: true } },
        // the numbers themselves leave only inside the caller's identity scope
        nid: true,
        birthReg: true,
        name: true,
        fatherOrHusbandName: true,
        guardianRelationCode: true,
        motherName: true,
        genderCode: true,
        ageYears: true,
        classCode: true,
        classOtherText: true,
        occupationCode: true,
        status: true,
        photoFileId: true,
        divisionId: true,
        districtId: true,
        upazilaId: true,
        unionId: true,
        village: true,
        postOffice: true,
        postCode: true,
        landmark: true,
        mobile: true,
        mobileOwnerCode: true,
        mobileOwnerName: true,
        isBlocked: true,
        // the household's members, with the contact class (their income among them): every
        // active member, never a cut list; the active rows are one application's family group,
        // whose rows the form engine caps
        beneficiaryFamilyMembersBeneficiary: {
          where: { active: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          ...(sees(CONTACT) ? {} : none),
          select: {
            id: true,
            sourceApplicationId: true,
            createdAt: true,
            name: true,
            relationshipCode: true,
            relationship: { select: { labelBn: true, labelEn: true } },
            ageYears: true,
            occupationCode: true,
            monthlyIncome: true,
          },
        },
        classAttendanceBeneficiary: {
          ...latest,
          ...(care ? {} : none),
          select: { id: true, present: true, createdAt: true },
        },
        learningProgressBeneficiary: {
          ...latest,
          ...(care ? {} : none),
          select: { id: true, status: true, createdAt: true },
        },
        examResultsBeneficiary: {
          ...latest,
          ...(care ? {} : none),
          select: { id: true, passed: true, score: true, createdAt: true },
        },
        callLogsBeneficiary: {
          where: projectRows,
          orderBy: { calledAt: 'desc' },
          take: care ? SECTION_ROWS : 0,
          select: { id: true, projectId: true, calledAt: true },
        },
        followupEvaluationsBeneficiary: {
          where: projectRows,
          orderBy: { evaluatedAt: 'desc' },
          take: care ? SECTION_ROWS : 0,
          select: { id: true, projectId: true, result: true, evaluatedAt: true },
        },
      },
    });
    if (!b) return null;
    // every application of the person, never cut to a page: their own and the ones a merge left
    // on a profile retired into them, for the projects by year and the help
    const all = await personApplications(tx, await personApplicationsWhere(tx, b.id));
    const visible = await visibleProjects(tx, all, inProjects.project ?? null);
    // the page of the newest the caller sees, from the same read in the same order
    const applications = all.filter((a) => visible.has(a.project.id)).slice(0, SECTION_ROWS);
    const activitySelect = {
      id: true,
      applicationId: true,
      projectId: true,
      type: true,
      stage: true,
      status: true,
      doneAt: true,
    } as const;
    const ofThisPerson = { application: { beneficiaryId: b.id }, ...inProjects };
    const activities = care
      ? await tx.activity.findMany({
          where: ofThisPerson,
          orderBy: { doneAt: 'desc' },
          take: SECTION_ROWS,
          select: activitySelect,
        })
      : [];
    // the help of every application of the person, the ones a merge left on a retired profile
    // too, as the applications and the times helped count them
    const helpedIds = all.map((a) => a.id);
    const helped = { applicationId: { in: helpedIds }, ...inProjects };
    const owner = {
      select: { ownerVolunteer: { select: { user: { select: { displayName: true } } } } },
    } as const;
    // the help given on its own, so other activities never push it off the page: each
    // distribution with its outcome, each purchase the office kept, each support paid, and each
    // house or tube well completed, every one naming the volunteer whose
    // application it was
    const given = await tx.activity.findMany({
      where: {
        ...helped,
        OR: [{ distributionsActivity: { isNot: null } }, KEPT_PURCHASE],
      },
      orderBy: { doneAt: 'desc' },
      take: SECTION_ROWS,
      select: { ...activitySelect, outcome: true, application: owner },
    });
    const supports = await tx.payment.findMany({
      where: {
        type: SUPPORT_PAYMENT,
        ...helped,
      },
      orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
      take: SECTION_ROWS,
      select: { id: true, applicationId: true, projectId: true, paidOn: true, application: owner },
    });
    const built = await tx.application.findMany({
      where: {
        id: { in: helpedIds },
        completedAt: { not: null },
        project: {
          AND: [
            { workflowDefinition: { key: { in: [...STAGED_WORKFLOWS] } } },
            ...(inProjects.project ? [inProjects.project] : []),
          ],
        },
      },
      orderBy: { completedAt: 'desc' },
      take: SECTION_ROWS,
      select: {
        id: true,
        projectId: true,
        status: true,
        completedAt: true,
        ownerVolunteer: owner.select.ownerVolunteer,
      },
    });
    const nameOf = (a: { ownerVolunteer: { user: { displayName: string } } | null } | null) =>
      a?.ownerVolunteer?.user.displayName ?? null;
    const distributions: HelpRow[] = [
      ...given.map((a) => ({
        id: a.id,
        kind: a.type === KEPT_PURCHASE.type ? ('purchase' as const) : ('distribution' as const),
        applicationId: a.applicationId,
        projectId: a.projectId,
        status: a.status,
        doneAt: a.doneAt,
        outcome: a.outcome,
        volunteerName: nameOf(a.application),
      })),
      ...supports.map((p) => ({
        id: p.id,
        kind: 'support' as const,
        applicationId: p.applicationId,
        projectId: p.projectId,
        status: 'done',
        doneAt: p.paidOn,
        outcome: null,
        volunteerName: nameOf(p.application),
      })),
      ...built.map((a) => ({
        id: a.id,
        kind: 'construction' as const,
        applicationId: a.id,
        projectId: a.projectId,
        status: a.status,
        doneAt: a.completedAt!,
        outcome: null,
        volunteerName: nameOf(a),
      })),
    ]
      .sort((x, y) => y.doneAt.getTime() - x.doneAt.getTime())
      .slice(0, SECTION_ROWS);
    return { b, applications, activities, distributions, all, visible };
  }
}

interface ProjectOfYear {
  id: string;
  code: string;
  nameBn: string;
  nameEn: string;
  status: string;
}

/** The names of the people who took steps; a person the system stands for, or nobody, has none. */
async function peopleNames(
  tx: Tx,
  ids: readonly (string | null)[],
): Promise<(id: string | null) => string | null> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  const names = new Map(
    wanted.length
      ? (
          await tx.user.findMany({
            where: { id: { in: wanted }, kind: { not: 'system' } },
            select: { id: true, displayName: true },
          })
        ).map((u) => [u.id, u.displayName])
      : [],
  );
  return (id) => (id ? (names.get(id) ?? null) : null);
}

/**
 * The audited steps of a person and of the given applications of theirs, newest first: what was
 * done, by whom (by name), when, and on which application. The entry's before and after values and
 * its reason stay in the audit log.
 */
async function trailOf(
  tx: Tx,
  beneficiaryId: string,
  applications: readonly { id: string; appNo: string | null }[],
) {
  const appNos = new Map(applications.map((a) => [a.id, a.appNo]));
  const rows = await tx.auditLog.findMany({
    where: {
      action: { in: [...TRAIL_ACTIONS] },
      OR: [
        { entityType: 'beneficiary', entityId: beneficiaryId },
        ...(appNos.size
          ? [{ entityType: 'application', entityId: { in: [...appNos.keys()] } }]
          : []),
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: SECTION_ROWS,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      actorUserId: true,
      createdAt: true,
    },
  });
  const nameOf = await peopleNames(
    tx,
    rows.map((r) => r.actorUserId),
  );
  return rows.map((r) => {
    const application = r.entityType === 'application' ? r.entityId : null;
    return {
      id: r.id,
      action: r.action,
      at: r.createdAt.toISOString(),
      byName: nameOf(r.actorUserId),
      applicationId: application,
      appNo: application ? (appNos.get(application) ?? null) : null,
    };
  });
}
