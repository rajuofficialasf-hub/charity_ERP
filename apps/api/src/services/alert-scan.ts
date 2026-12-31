import { PACKAGE_ITEM, stockBalance } from '@css/shared/distribution';
import {
  AT_WORK_STATUSES,
  accountOf,
  plannedBudgetPaisa,
  SCAN_CLOSED_KINDS,
  usedAbove,
  usedBucketOf,
  usedPercent,
} from '@css/shared/projects';
import type { SettingValue } from '@css/shared/settings';
import type { Logger } from 'pino';
import { NOT_COUNTED_STATES } from '../applications/limit.js';
import type { Clock } from '../core/clock.js';
import { dhakaDate } from '../core/dhaka-day.js';
import type { PrismaService } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { AlertInput, AlertsService } from './alerts.js';
import { photosOwed } from './distribution-photos.js';
import type { SettingsService } from './settings.js';
import { inHandSql } from './stock-account.js';

/** The alerts the daily scan opens and counts: those it also closes, and the repeated attempts. */
const SCAN_KINDS = [...SCAN_CLOSED_KINDS, 'identity_attempts'] as const;
type ScanKind = (typeof SCAN_KINDS)[number];

const closedBySystem = (kind: ScanKind): boolean =>
  (SCAN_CLOSED_KINDS as readonly string[]).includes(kind);

type Thresholds = SettingValue<'monitoring.thresholds'>;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** What a run found about one subject of a session, as its alert should stand. */
interface Found {
  projectId: string;
  subject: AlertInput['subject'];
  /** The area the subject lies in; none for the session itself. */
  locationId?: string;
  details: Record<string, unknown>;
}

/** What a run found about one volunteer of a session, before the volunteer's area is known. */
interface FoundOfVolunteer {
  projectId: string;
  volunteerId: string;
  details: Record<string, unknown>;
}

/** What a run wrote. */
export interface ScanResult {
  opened: number;
  refreshed: number;
  resolved: number;
}

const AT_WORK = [...AT_WORK_STATUSES];

/**
 * The areas of its session a row lies in, as a lateral join: the session's areas among the
 * places the row names. A row no area of its session holds gives one row without a place, which
 * the query then counts in the row's own region.
 */
const areasAmong = (projectId: Prisma.Sql, places: Prisma.Sql): Prisma.Sql => Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT DISTINCT pa.location_id FROM project_areas pa
     WHERE pa.project_id = ${projectId} AND pa.location_id IN (${places})
  ) ar ON true`;

/**
 * The daily scan of the monitoring alerts on the sessions at work. Each kind is one query that
 * answers the subjects its alert is about, with what the alert should say; one step then opens
 * the alerts that are missing (each with its notice), brings the open ones up to date and closes
 * those the system closes whose subject no longer appears, which covers a session that stopped
 * work. A run on unchanged data writes nothing. Every alert is written on its own, so one that
 * fails leaves the others standing; the run then fails as a whole and the job is tried again.
 */
export class AlertScanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly alerts: AlertsService,
    private readonly logger: Logger,
  ) {}

  async run(): Promise<ScanResult> {
    const now = this.clock.now();
    const limits = await this.settings.get('monitoring.thresholds');
    const result: ScanResult = { opened: 0, refreshed: 0, resolved: 0 };
    let failed = 0;
    for (const kind of SCAN_KINDS) {
      let found: Found[];
      try {
        found = await this.find(kind, now, limits);
      } catch (error) {
        // without its findings a kind's alerts are left as they stand, never closed
        this.logger.error({ err: error, kind }, 'alert scan: the query of a kind failed');
        failed += 1;
        continue;
      }
      failed += await this.reconcile(kind, found, now, result);
    }
    if (failed) throw new Error(`alert scan: ${failed} failed`);
    this.logger.info(result, 'alert scan done');
    return result;
  }

  private find(kind: ScanKind, now: Date, limits: Thresholds): Promise<Found[]> {
    switch (kind) {
      case 'review_waiting':
        return this.waiting(
          ['submitted', 'under_review'],
          Prisma.sql`a.submitted_at`,
          limits.reviewPendingDays,
          now,
        );
      case 'approval_waiting':
        return this.waiting(
          ['reviewed'],
          Prisma.sql`a.reviewed_at`,
          limits.approvalPendingDays,
          now,
        );
      case 'inactive_volunteers':
        return this.inactiveVolunteers(limits.inactiveVolunteerDays, now);
      case 'photos_missing':
        return this.photosMissing(limits.photoGraceHours, now);
      case 'stock_difference':
        return this.stockDifferences();
      case 'identity_attempts':
        return this.identityAttempts(limits.identityAttemptCount);
      case 'budget_use':
        return this.budgetUse(limits.budgetAlertPercent);
    }
  }

  /**
   * Opens, refreshes and closes the alerts of one kind against what the run found, and answers
   * how many of them could not be written.
   */
  private async reconcile(
    kind: ScanKind,
    found: readonly Found[],
    now: Date,
    result: ScanResult,
  ): Promise<number> {
    const keyOf = (projectId: string, type: string, id: string) => `${projectId}:${type}:${id}`;
    const open = await this.prisma.$queryRaw<
      { id: string; project_id: string; subject_type: string; subject_id: string }[]
    >`
      SELECT id, project_id, subject_type, subject_id FROM alerts
       WHERE kind = ${kind} AND status <> 'resolved' AND project_id IS NOT NULL`;
    const standing = new Map(
      open.map((a) => [keyOf(a.project_id, a.subject_type, a.subject_id), a.id]),
    );
    let failed = 0;
    for (const item of found) {
      const key = keyOf(item.projectId, item.subject.type, item.subject.id);
      const alertId = standing.get(key);
      standing.delete(key);
      try {
        if (alertId) {
          if (await this.alerts.refresh(this.prisma, alertId, item)) result.refreshed += 1;
        } else if (
          // the alert and its notice together, or neither
          await this.prisma.$transaction((tx) => this.alerts.raise(tx, { kind, ...item }))
        )
          result.opened += 1;
      } catch (error) {
        this.logger.error(
          { err: error, kind, projectId: item.projectId, subject: item.subject },
          'alert scan: an alert could not be written',
        );
        failed += 1;
      }
    }
    if (!closedBySystem(kind)) return failed;
    for (const alertId of standing.values())
      try {
        if (await this.alerts.resolveBySystem(this.prisma, alertId, now)) result.resolved += 1;
      } catch (error) {
        this.logger.error(
          { err: error, kind, alertId },
          'alert scan: an alert could not be closed',
        );
        failed += 1;
      }
    return failed;
  }

  /**
   * The applications that stand in these states since before the threshold, counted per session
   * and area: an application counts in every area of its session around its union, and in its
   * own division where the session names none.
   */
  private async waiting(
    statuses: string[],
    since: Prisma.Sql,
    days: number,
    now: Date,
  ): Promise<Found[]> {
    const rows = await this.prisma.$queryRaw<
      { project_id: string; location_id: string; n: number }[]
    >`
      SELECT a.project_id, COALESCE(ar.location_id, a.region_location_id) AS location_id,
             count(*)::int AS n
        FROM applications a
        JOIN projects p ON p.id = a.project_id
        JOIN locations un ON un.id = a.union_id
        ${areasAmong(Prisma.sql`a.project_id`, Prisma.sql`a.region_location_id, a.district_id, a.union_id, un.parent_id`)}
       WHERE p.status = ANY(${AT_WORK}::text[]) AND a.status = ANY(${statuses}::text[])
         AND a.deleted_at IS NULL AND ${since} < ${new Date(now.getTime() - days * DAY_MS)}
       GROUP BY a.project_id, COALESCE(ar.location_id, a.region_location_id)`;
    return rows.map((r) => ({
      projectId: r.project_id,
      subject: { type: 'area', id: r.location_id },
      locationId: r.location_id,
      details: { count: r.n, days },
    }));
  }

  /**
   * The volunteers with work before them who did none for the threshold's days, counted per
   * session and area. Either the session takes applications today and the volunteer, on it with
   * the rules accepted and room under the limit, has brought none since the assignment, the start
   * of the window or their last one; or the volunteer holds packages and has recorded no
   * distribution row since the last receipt or the last row. Between the end of the window and
   * the first receipt nobody has work, and an account that is not active has none either.
   */
  private async inactiveVolunteers(days: number, now: Date): Promise<Found[]> {
    const cutoff = new Date(now.getTime() - days * DAY_MS);
    const rows = await this.prisma.$queryRaw<
      { project_id: string; location_id: string; n: number }[]
    >`
      WITH assigned AS (
        SELECT pv.project_id, pv.volunteer_id, pv.region_location_id, pv.consent_status,
               COALESCE(pv.consent_at, pv.created_at) AS since,
               p.status, p.apply_from, p.apply_to, p.per_volunteer_limit
          FROM project_volunteers pv
          JOIN projects p ON p.id = pv.project_id
          JOIN volunteers v ON v.id = pv.volunteer_id
          JOIN users u ON u.id = v.user_id
         WHERE p.status = ANY(${AT_WORK}::text[]) AND pv.ended_at IS NULL AND u.state = 'active'
      ), idle AS (
        SELECT s.project_id, s.volunteer_id, s.region_location_id
          FROM assigned s
         WHERE (s.status = 'active' AND s.consent_status = 'accepted'
                AND s.apply_from <= ${dhakaDate(now)}::date AND s.apply_to >= ${dhakaDate(now)}::date
                AND GREATEST(s.since, s.apply_from::timestamp AT TIME ZONE 'Asia/Dhaka',
                      (SELECT max(x.created_at) FROM applications x
                        WHERE x.project_id = s.project_id AND x.owner_volunteer_id = s.volunteer_id)
                    ) < ${cutoff}
                AND (s.per_volunteer_limit IS NULL OR s.per_volunteer_limit >
                      (SELECT count(*) FROM applications x
                        WHERE x.project_id = s.project_id AND x.owner_volunteer_id = s.volunteer_id
                          AND x.status <> ALL(${NOT_COUNTED_STATES}::text[]))))
            OR (${inHandSql(Prisma.sql`s.project_id`, Prisma.sql`s.volunteer_id`)} > 0
                AND GREATEST(
                      (SELECT max(m.created_at) FROM stock_movements m
                        WHERE m.project_id = s.project_id AND m.volunteer_id = s.volunteer_id
                          AND m.item = ${PACKAGE_ITEM} AND m.kind = 'received'),
                      (SELECT max(t.done_at) FROM activities t
                         JOIN applications x ON x.id = t.application_id
                        WHERE t.project_id = s.project_id AND t.type = 'distribution'
                          AND x.owner_volunteer_id = s.volunteer_id)
                    ) < ${cutoff})
      )
      SELECT i.project_id, COALESCE(ar.location_id, i.region_location_id) AS location_id,
             count(*)::int AS n
        FROM idle i
        JOIN locations rg ON rg.id = i.region_location_id
        ${areasAmong(Prisma.sql`i.project_id`, Prisma.sql`i.region_location_id, rg.parent_id`)}
       GROUP BY i.project_id, COALESCE(ar.location_id, i.region_location_id)`;
    return rows.map((r) => ({
      projectId: r.project_id,
      subject: { type: 'area', id: r.location_id },
      locationId: r.location_id,
      details: { count: r.n, days },
    }));
  }

  /** The volunteers whose handed-over packages still lack a photo after the hours of grace. */
  private async photosMissing(graceHours: number, now: Date): Promise<Found[]> {
    const owed = await photosOwed(
      this.prisma,
      AT_WORK,
      new Date(now.getTime() - graceHours * HOUR_MS),
    );
    return this.inOwnArea(owed.map((o) => ({ ...o, details: { count: o.count } })));
  }

  /**
   * The volunteers who gave their remaining figure and whose account still shows a difference.
   * An account without the figure says nothing yet: the packages may simply be in hand.
   */
  private async stockDifferences(): Promise<Found[]> {
    const rows = await this.prisma.$queryRaw<
      {
        project_id: string;
        volunteer_id: string;
        sent: number;
        distributed: number;
        remaining: number;
        damaged: number;
      }[]
    >`
      SELECT b.project_id, b.volunteer_id, b.sent::int AS sent, b.distributed::int AS distributed,
             b.remaining::int AS remaining, b.damaged::int AS damaged
        FROM stock_balances b
        JOIN projects p ON p.id = b.project_id
       WHERE p.status = ANY(${AT_WORK}::text[]) AND b.item = ${PACKAGE_ITEM} AND NOT b.balanced
         AND EXISTS (SELECT 1 FROM stock_remainders r
                      WHERE r.project_id = b.project_id AND r.volunteer_id = b.volunteer_id)`;
    return this.inOwnArea(
      rows.map((r) => ({
        projectId: r.project_id,
        volunteerId: r.volunteer_id,
        details: { difference: stockBalance(r).difference },
      })),
    );
  }

  /**
   * The volunteers who reached the threshold of attempts on a known identity in a session, with
   * the profiles concerned (their ids, never a name or a number). After a person closed such an
   * alert only the attempts since that close count, so what was dealt with does not open again.
   */
  private async identityAttempts(threshold: number): Promise<Found[]> {
    const rows = await this.prisma.$queryRaw<
      { project_id: string; volunteer_id: string; n: number; people: string[] }[]
    >`
      SELECT t.project_id, t.volunteer_id, count(*)::int AS n,
             array_agg(DISTINCT t.beneficiary_id ORDER BY t.beneficiary_id) AS people
        FROM identity_attempts t
        JOIN projects p ON p.id = t.project_id
       WHERE p.status = ANY(${AT_WORK}::text[])
         AND t.created_at > COALESCE(
               (SELECT max(a.resolved_at) FROM alerts a
                 WHERE a.kind = 'identity_attempts' AND a.status = 'resolved'
                   AND a.project_id = t.project_id AND a.subject_type = 'volunteer'
                   AND a.subject_id = t.volunteer_id),
               '-infinity')
       GROUP BY t.project_id, t.volunteer_id
      HAVING count(*) >= ${threshold}`;
    return this.inOwnArea(
      rows.map((r) => ({
        projectId: r.project_id,
        volunteerId: r.volunteer_id,
        details: { count: r.n, beneficiaryIds: r.people },
      })),
    );
  }

  /**
   * The sessions whose money used, as the budget card counts it by the session's workflow, is above
   * the percentage of the planned budget. The alert carries the share and no amount.
   */
  private async budgetUse(percent: number): Promise<Found[]> {
    const rows = await this.prisma.$queryRaw<
      { id: string; cost: string; target: number; money: unknown; spent: string; actual: string }[]
    >`
      SELECT p.id, p.cost_per_beneficiary::text AS cost, p.target_beneficiaries AS target,
             w.definition->'money' AS money,
             COALESCE((SELECT sum(l.amount) FROM budget_ledger l
                        WHERE l.project_id = p.id AND l.bucket = 'spent'), 0)::text AS spent,
             COALESCE((SELECT sum(l.amount) FROM budget_ledger l
                        WHERE l.project_id = p.id AND l.bucket = 'actual_expense'), 0)::text AS actual
        FROM projects p
        JOIN workflow_definitions w ON w.id = p.workflow_definition_id
       WHERE p.status = ANY(${AT_WORK}::text[])
         AND p.cost_per_beneficiary IS NOT NULL AND p.target_beneficiaries IS NOT NULL`;
    return rows.flatMap((r) => {
      const planned = plannedBudgetPaisa(r.cost, r.target);
      const used = accountOf(
        [
          { bucket: 'spent', amount: r.spent },
          { bucket: 'actual_expense', amount: r.actual },
        ],
        usedBucketOf(r.money),
      ).used;
      if (!usedAbove(planned, used, percent)) return [];
      return [
        {
          projectId: r.id,
          subject: { type: 'project' as const, id: r.id },
          details: { percent: usedPercent(planned, used) },
        },
      ];
    });
  }

  /**
   * An alert about a volunteer lies in the region the volunteer holds on the session: of the
   * assignment that stands, or of the last one where every one has ended.
   */
  private async inOwnArea(found: readonly FoundOfVolunteer[]): Promise<Found[]> {
    if (!found.length) return [];
    const rows = await this.prisma.$queryRaw<
      { project_id: string; volunteer_id: string; region_location_id: string }[]
    >`
      SELECT DISTINCT ON (pv.project_id, pv.volunteer_id)
             pv.project_id, pv.volunteer_id, pv.region_location_id
        FROM project_volunteers pv
        JOIN unnest(${found.map((f) => f.projectId)}::uuid[], ${found.map((f) => f.volunteerId)}::uuid[])
             AS want(project_id, volunteer_id)
          ON want.project_id = pv.project_id AND want.volunteer_id = pv.volunteer_id
       ORDER BY pv.project_id, pv.volunteer_id, (pv.ended_at IS NULL) DESC, pv.created_at DESC`;
    const regions = new Map(
      rows.map((r) => [`${r.project_id}:${r.volunteer_id}`, r.region_location_id]),
    );
    const placed: Found[] = [];
    const unplaced: FoundOfVolunteer[] = [];
    for (const f of found) {
      const locationId = regions.get(`${f.projectId}:${f.volunteerId}`);
      if (locationId)
        placed.push({
          projectId: f.projectId,
          subject: { type: 'volunteer' as const, id: f.volunteerId },
          locationId,
          details: f.details,
        });
      else unplaced.push(f);
    }
    // stock or an attempt of someone never assigned to the session: nowhere to place it
    if (unplaced.length)
      this.logger.warn(
        {
          count: unplaced.length,
          first: unplaced
            .slice(0, 5)
            .map((f) => ({ projectId: f.projectId, volunteerId: f.volunteerId })),
        },
        'alert scan: volunteers without an assignment on the session are left out',
      );
    return placed;
  }
}
