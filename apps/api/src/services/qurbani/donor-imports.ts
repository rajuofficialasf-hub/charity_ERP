import { createHash } from 'node:crypto';
import { componentSettingsSchemas, uuidv7 } from '@css/shared';
import {
  type ColumnChoice,
  DONOR_FIELDS,
  type DonorField,
  type DonorImportConfirm,
  type DonorImportKind,
  donorImportKindSchema,
  donorCounts,
  matchColumns,
  readSheetRow,
  type RowRefusal,
  type SessionPrices,
  type SheetDonor,
} from '@css/shared/qurbani';
import { z } from 'zod';
import type { AccessService } from '../../access/service.js';
import { projectWhere } from '../../access/scope.js';
import type { AuditWriter } from '../../audit/audit-writer.js';
import type { Clock } from '../../core/clock.js';
import type { PrismaService, Tx } from '../../core/prisma.service.js';
import { readSheetFile } from '../../files/sheet-body.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ApiError } from '../../i18n/api-error.js';
import type { IdempotencyService } from '../../idempotency/idempotency.service.js';
import type { ProjectViewer } from '../projects.js';

/** How long a preview waits for its confirm before the nightly sweep clears it. */
const PREVIEW_DAYS = 7;
/** A session takes donors while it is a draft or at work; a closing or closed one is read-only. */
const TAKING_DONORS = new Set(['draft', 'active']);

export type RowStatus = 'taken' | 'refused' | 'already' | 'probably';

/** One row of the sheet as the preview shows it. */
export interface PreviewRow {
  line: number;
  status: RowStatus;
  reason: RowRefusal | null;
  name: string | null;
  transactionId: string | null;
  mobile: string | null;
  mobileUnreadable: boolean;
  email: string | null;
  emailUnreadable: boolean;
  amount: string | null;
  approvalStatus: 'approved' | 'rejected' | null;
  cowShares: number;
  goats: number;
  proposed: boolean;
  mismatch: boolean;
  needsCount: boolean;
}

export interface ImportSummary {
  taken: number;
  refused: number;
  already: number;
  probably: number;
  needsCount: number;
  mismatch: number;
  cowShares: number;
  goats: number;
}

export interface ImportPreview {
  id: string;
  projectId: string;
  kind: DonorImportKind;
  fileName: string;
  expiresAt: string;
  headers: string[];
  columns: ColumnChoice;
  missing: DonorField[];
  unmatched: DonorField[];
  prices: SessionPrices;
  summary: ImportSummary;
  rows: PreviewRow[];
}

export interface ImportResult {
  id: string;
  projectId: string;
  taken: number;
  takenAsNew: number;
  already: number;
  probablySkipped: number;
  refused: number;
  donorIds: string[];
}

const storedRows = z.object({
  headers: z.array(z.string()),
  rows: z.array(z.object({ line: z.number().int(), cells: z.array(z.string()) })),
});
const storedChoice = z.partialRecord(z.enum(DONOR_FIELDS), z.number().int());
/** The prices a preview was read with; a confirm at other prices would save other counts. */
const storedReport = z.object({
  prices: z.object({ cowShare: z.string().nullable(), goat: z.string().nullable() }).optional(),
});

interface ImportRow {
  id: string;
  projectId: string;
  kind: string;
  fileName: string;
  state: string;
  rows: unknown;
  columnChoice: unknown;
  report: unknown;
  expiresAt: Date;
}

const IMPORT_SELECT = {
  id: true,
  projectId: true,
  kind: true,
  fileName: true,
  state: true,
  rows: true,
  columnChoice: true,
  report: true,
  expiresAt: true,
} as const;

/** A row compared with what the session already has, as two cash donations of one person look. */
const cashKey = (d: {
  name: string;
  mobile: string | null;
  email: string | null;
  amount: string;
}) =>
  JSON.stringify([d.name.trim().toLowerCase(), d.mobile ?? '', d.email ?? '', Number(d.amount)]);

/**
 * The donor sheets of a Qurbani session: an official uploads the website's SSL sheet or
 * the cash form's export, sees what each row would bring, chooses a column the import did not find,
 * and confirms. The file is read in memory and never kept; its parsed rows wait in `donor_imports`
 * until the confirm or the expiry, which clear them.
 */
export class DonorImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly idempotency: IdempotencyService,
    private readonly clock: Clock,
  ) {}

  /** Reads an uploaded sheet and keeps its rows for the preview the answer carries. */
  async upload(
    viewer: ProjectViewer,
    projectId: string,
    kind: DonorImportKind,
    fileName: string,
    body: unknown,
    type: string | undefined,
  ): Promise<ImportPreview> {
    const sheet = await readSheetFile(body, type);
    const sha = createHash('sha256')
      .update(body as Buffer)
      .digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await this.reach(tx, viewer, projectId);
      const id = uuidv7();
      const actor = viewer.principal.userId;
      await tx.donorImport.create({
        data: {
          id,
          projectId,
          kind,
          fileName,
          fileSha256: sha,
          rows: sheet as unknown as Prisma.InputJsonValue,
          report: { prices: { ...(await this.prices(tx, projectId)) } },
          expiresAt: new Date(this.clock.now().getTime() + PREVIEW_DAYS * 86_400_000),
          createdBy: actor,
          updatedBy: actor,
        },
      });
      await this.audit.record(tx, {
        action: 'donor.import_uploaded',
        entityType: 'donor_import',
        entityId: id,
        new: { projectId, kind, fileSha256: sha, rows: sheet.rows.length },
      });
      const row = await tx.donorImport.findUniqueOrThrow({ where: { id }, select: IMPORT_SELECT });
      return this.preview(tx, row);
    });
  }

  /** The official's choice of the columns the import did not find by name; answers a new preview. */
  async chooseColumns(
    viewer: ProjectViewer,
    importId: string,
    columns: ColumnChoice,
  ): Promise<ImportPreview> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.waiting(tx, viewer, importId);
      const { headers } = storedRows.parse(row.rows);
      for (const [field, index] of Object.entries(columns))
        if (index >= headers.length)
          throw new ApiError('validation.failed', 422, undefined, [
            { path: `columns.${field}`, code: 'validation.out_of_range' },
          ]);
      const choice = { ...storedChoice.parse(row.columnChoice), ...columns };
      await tx.donorImport.update({
        where: { id: importId },
        data: {
          columnChoice: choice,
          report: { prices: { ...(await this.prices(tx, row.projectId)) } },
          updatedBy: viewer.principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'donor.import_columns_chosen',
        entityType: 'donor_import',
        entityId: importId,
        new: { columns },
      });
      return this.preview(tx, { ...row, columnChoice: choice });
    });
  }

  /**
   * Writes the donors of a preview once per Idempotency-Key: every row taken, and the rows shown as
   * probably already in that the official marks as new. The parsed rows are cleared in the same
   * transaction, so the import keeps only its counts, the file's hash and the donors it made.
   */
  async confirm(
    viewer: ProjectViewer,
    importId: string,
    key: string | undefined,
    body: DonorImportConfirm,
  ): Promise<{ replay: boolean; result: ImportResult }> {
    const actor = viewer.principal.userId;
    const outcome = await this.idempotency.runWithKey<ImportResult & Prisma.JsonObject>(
      key,
      { userId: actor, deviceSessionId: viewer.principal.sessionId },
      1,
      async (tx) => {
        const row = await this.waiting(tx, viewer, importId);
        // one import at a time per session, so two confirms never take one transaction id
        await tx.$queryRaw`SELECT 1 AS held FROM pg_advisory_xact_lock(hashtextextended(${`donors:${row.projectId}`}, 0))`;
        const preview = await this.preview(tx, row);
        if (preview.missing.length) throw new ApiError('donor.import_columns_missing', 422);
        const shown = storedReport.parse(row.report).prices;
        if (JSON.stringify(shown) !== JSON.stringify(preview.prices))
          throw new ApiError('donor.import_prices_changed', 409);
        const asNew = new Set(body.newLines);
        const take = preview.rows.filter(
          (r) => r.status === 'taken' || (r.status === 'probably' && asNew.has(r.line)),
        );
        const read = this.donorsOf(row);
        const now = this.clock.now();
        const data = take.map((r) => {
          const d = read.get(r.line)!;
          return {
            id: uuidv7(),
            projectId: row.projectId,
            source: row.kind,
            transactionId: d.transactionId,
            name: d.name,
            mobile: d.mobile,
            mobileUnreadable: d.mobileUnreadable,
            email: d.email,
            emailUnreadable: d.emailUnreadable,
            amount: d.amount,
            purpose: d.purpose,
            cowShares: r.cowShares,
            goatCount: r.goats,
            sharesProposed: r.proposed,
            approvalStatus: d.approvalStatus,
            approvedByName: d.approvedByName,
            comment: d.comment,
            importBatch: row.id,
            createdAt: now,
            createdBy: actor,
            updatedBy: actor,
          };
        });
        if (data.length) await tx.donor.createMany({ data });
        const result: ImportResult = {
          id: row.id,
          projectId: row.projectId,
          taken: preview.summary.taken,
          takenAsNew: take.length - preview.summary.taken,
          already: preview.summary.already,
          probablySkipped: preview.summary.probably - (take.length - preview.summary.taken),
          refused: preview.summary.refused,
          donorIds: data.map((d) => d.id),
        };
        await tx.donorImport.update({
          where: { id: row.id },
          data: {
            state: 'confirmed',
            rows: Prisma.DbNull,
            report: { ...result } as Prisma.InputJsonValue,
            confirmedAt: now,
            confirmedBy: actor,
            updatedBy: actor,
          },
        });
        const { donorIds: _ids, ...counts } = result;
        await this.audit.record(tx, {
          action: 'donor.imported',
          entityType: 'donor_import',
          entityId: row.id,
          new: { ...counts, kind: row.kind },
        });
        return [result as ImportResult & Prisma.JsonObject];
      },
      // a sheet at the row limit writes thousands of donors in this one transaction
      { requestHash: JSON.stringify([importId, body]), timeout: 60_000 },
    );
    return { replay: outcome.replay, result: outcome.results[0]! };
  }

  /** Clears the rows of the previews whose week has passed and marks them expired. */
  async sweep(): Promise<number> {
    const { count } = await this.prisma.donorImport.updateMany({
      where: { state: 'preview', expiresAt: { lte: this.clock.now() } },
      data: { state: 'expired', rows: Prisma.DbNull },
    });
    return count;
  }

  /** A session the caller reaches that takes donors: 404 outside the reach, 409 otherwise. */
  private async reach(tx: Tx, viewer: ProjectViewer, projectId: string) {
    const project = await tx.project.findFirst({
      where: { AND: [{ id: projectId }, projectWhere(viewer.scope)] },
      select: { id: true, status: true },
    });
    if (!project) {
      this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
      throw new ApiError('permission.not_found', 404);
    }
    const component = await tx.projectComponent.findFirst({
      where: { projectId, componentKey: 'donors_animals', enabled: true },
      select: { id: true },
    });
    if (!component) throw new ApiError('donor.not_donor_project', 409);
    if (!TAKING_DONORS.has(project.status)) throw new ApiError('project.read_only', 409);
    return project;
  }

  /** An import of a session the caller reaches, locked, whose preview still waits. */
  private async waiting(tx: Tx, viewer: ProjectViewer, importId: string): Promise<ImportRow> {
    await tx.$queryRaw`SELECT id FROM donor_imports WHERE id = ${importId}::uuid FOR UPDATE`;
    const row = await tx.donorImport.findUnique({ where: { id: importId }, select: IMPORT_SELECT });
    if (!row) throw new ApiError('permission.not_found', 404);
    await this.reach(tx, viewer, row.projectId);
    if (row.state === 'confirmed') throw new ApiError('donor.import_confirmed', 409);
    if (row.state !== 'preview' || row.expiresAt <= this.clock.now())
      throw new ApiError('donor.import_expired', 410);
    return row;
  }

  private async prices(tx: Tx, projectId: string): Promise<SessionPrices> {
    const component = await tx.projectComponent.findFirst({
      where: { projectId, componentKey: 'donors_animals', enabled: true },
      select: { settings: true },
    });
    const parsed = componentSettingsSchemas.donors_animals.safeParse(component?.settings ?? {});
    return {
      cowShare: parsed.success ? (parsed.data.cow_share_price ?? null) : null,
      goat: parsed.success ? (parsed.data.goat_price ?? null) : null,
    };
  }

  /** The rows of a stored sheet read by its column choice, by line. */
  private donorsOf(row: ImportRow): Map<number, SheetDonor> {
    const sheet = storedRows.parse(row.rows);
    const { columns } = matchColumns(
      donorImportKindSchema.parse(row.kind),
      sheet.headers,
      storedChoice.parse(row.columnChoice),
    );
    const out = new Map<number, SheetDonor>();
    for (const r of sheet.rows) {
      const read = readSheetRow(donorImportKindSchema.parse(row.kind), r.cells, columns, r.line);
      if (read.ok === true) out.set(r.line, read.donor);
    }
    return out;
  }

  /** What each row of an import would bring, against the donors the session already has. */
  private async preview(tx: Tx, row: ImportRow): Promise<ImportPreview> {
    const kind = donorImportKindSchema.parse(row.kind);
    const sheet = storedRows.parse(row.rows);
    const { columns, missing, unmatched } = matchColumns(
      kind,
      sheet.headers,
      storedChoice.parse(row.columnChoice),
    );
    const prices = await this.prices(tx, row.projectId);
    const summary: ImportSummary = {
      taken: 0,
      refused: 0,
      already: 0,
      probably: 0,
      needsCount: 0,
      mismatch: 0,
      cowShares: 0,
      goats: 0,
    };
    const base = {
      id: row.id,
      projectId: row.projectId,
      kind,
      fileName: row.fileName,
      expiresAt: row.expiresAt.toISOString(),
      headers: sheet.headers,
      columns,
      missing,
      unmatched,
      prices,
      summary,
    };
    if (missing.length) return { ...base, rows: [] };
    const kept = await tx.donor.findMany({
      where: { projectId: row.projectId },
      select: {
        transactionId: true,
        source: true,
        name: true,
        mobile: true,
        email: true,
        amount: true,
      },
    });
    const ids = new Set(kept.flatMap((d) => (d.transactionId ? [d.transactionId] : [])));
    const cash = new Set(
      kept
        .filter((d) => d.source !== 'ssl_sheet')
        .map((d) => cashKey({ ...d, amount: d.amount.toFixed(2) })),
    );
    const rows: PreviewRow[] = [];
    for (const r of sheet.rows) {
      const read = readSheetRow(kind, r.cells, columns, r.line);
      if (read.ok === 'empty') continue;
      if (read.ok === false) {
        const nameAt = columns.name;
        const name = nameAt === undefined ? '' : (r.cells.at(nameAt) ?? '').trim();
        rows.push({ ...blank(r.line), status: 'refused', reason: read.reason, name: name || null });
        summary.refused += 1;
        continue;
      }
      const d = read.donor;
      const counts =
        d.approvalStatus === 'rejected'
          ? { cowShares: 0, goats: 0, proposed: false, mismatch: false, needsCount: false }
          : donorCounts(d, prices);
      let status: RowStatus = 'taken';
      if (d.transactionId !== null && ids.has(d.transactionId)) status = 'already';
      else if (kind === 'cash_form' && cash.has(cashKey(d))) status = 'probably';
      if (d.transactionId !== null) ids.add(d.transactionId);
      rows.push({
        line: d.line,
        status,
        reason: null,
        name: d.name,
        transactionId: d.transactionId,
        mobile: d.mobile,
        mobileUnreadable: d.mobileUnreadable,
        email: d.email,
        emailUnreadable: d.emailUnreadable,
        amount: d.amount,
        approvalStatus: d.approvalStatus,
        ...counts,
      });
      if (status === 'already') summary.already += 1;
      else if (status === 'probably') summary.probably += 1;
      else {
        summary.taken += 1;
        summary.cowShares += counts.cowShares;
        summary.goats += counts.goats;
        if (counts.needsCount) summary.needsCount += 1;
        if (counts.mismatch) summary.mismatch += 1;
      }
    }
    return { ...base, rows };
  }
}

const blank = (line: number): PreviewRow => ({
  line,
  status: 'refused',
  reason: null,
  name: null,
  transactionId: null,
  mobile: null,
  mobileUnreadable: false,
  email: null,
  emailUnreadable: false,
  amount: null,
  approvalStatus: null,
  cowShares: 0,
  goats: 0,
  proposed: false,
  mismatch: false,
  needsCount: false,
});
