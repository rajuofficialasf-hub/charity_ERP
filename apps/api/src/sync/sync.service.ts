import { constructionUpdateSchema } from '@css/shared/construction';
import { distributionRowBodySchema } from '@css/shared/distribution';
import { issueRaisePayloadSchema } from '@css/shared/issues';
import { visitRecordSchema } from '@css/shared';

import {
  type RowResult,
  rowResultSchema,
  type SyncBatchRequest,
  type SyncBatchResponse,
  type SyncRecord,
} from '@css/shared/sync';
import { createHash } from 'node:crypto';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { AccessService, RequestAccess } from '../access/service.js';
import { splitPendingPhotos, wrongSlot } from '../applications/pending-photos.js';
import type {
  ApplicationRead,
  ApplicationsService,
  ApplicationViewer,
  WriteOptions,
} from '../applications/service.js';
import type { UnlocksService } from '../applications/unlocks.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { SessionService } from '../auth/session.service.js';
import type { Clock } from '../core/clock.js';
import { etagOf } from '../core/etag.js';
import type { PrismaService } from '../core/prisma.service.js';
import type { IdempotencyService } from '../idempotency/idempotency.service.js';
import { PUBLIC_PARAMS } from '../http/errors.js';
import { ApiError } from '../i18n/api-error.js';
import type { DistributionRowsService } from '../services/distribution-rows.js';
import type { ConstructionProgressService } from '../applications/construction-progress.js';
import { PROGRESS_PERMISSION } from '../applications/construction-state.js';
import type { EvidenceService } from '../applications/evidence.js';
import type { VouchersService } from '../services/vouchers.js';
import type { IssuesService } from '../services/issues.js';
import type { ApplicationVisitsService } from '../applications/visits.js';
import type { ProjectViewer } from '../services/projects.js';
import { readDefinition } from '../services/forms.js';
import { clampedOffset, correctedDeviceTime, lateSync, verificationReason } from './rules.js';
import {
  answerValueSchema,
  evidencePlacardPayloadSchema,
  evidenceVoucherPayloadSchema,
} from '@css/shared';
import type { Prisma } from '../generated/prisma/client.js';

/** The phone's answers as the audit keeps them: read through the answer schema, or marked unreadable. */
const clientAnswersSchema = z.array(
  z.object({
    fieldKey: z.string(),
    repeatIndex: z.number().int().min(0).optional(),
    value: answerValueSchema,
  }),
);
const clientAnswersOf = (answers: unknown[]): Prisma.InputJsonValue => {
  const parsed = clientAnswersSchema.safeParse(answers);
  return parsed.success ? (parsed.data as Prisma.InputJsonValue) : { unreadable: true };
};

const answersPayload = z.strictObject({ answers: z.array(z.unknown()).max(2000) });

/** A site visit's payload: the visit as the online request takes it, the client id the record's. */
const visitPayload = visitRecordSchema.omit({ clientUuid: true });

/**
 * A new draft: its answers, and how its person was found without a document: the token of a person
 * picked from the name lookup, or the mark that the lookup was left out for want of network.
 */
const draftPayload = answersPayload.extend({
  pickToken: z.string().min(1).max(512).optional(),
  nameLookupSkipped: z.literal(true).optional(),
});
const emptyPayload = z.strictObject({});
const fillPayload = z.strictObject({
  unlockId: z.uuid(),
  value: z.record(z.string(), z.unknown()),
});

/**
 * What the ordinary services refuse, said the way the sync centre of the phone explains it
 * (docs/architecture/OFFLINE_SYNC.md "Conflict rules at sync"); every other code travels as it is.
 */
const CODE_MAP: Record<string, string> = {
  'permission.not_found': 'sync.not_permitted',
  'permission.denied': 'sync.not_permitted',
  'application.team_lead_missing': 'sync.not_permitted',
  'workflow.guard.limit_not_exceeded': 'sync.limit_exceeded',
  'workflow.guard.deadline_open': 'sync.deadline_passed',
  'workflow.guard.project_active': 'sync.project_closed',
  'workflow.guard.project_not_closed': 'sync.project_closed',
  'application.not_editable': 'conflict.locked_on_server',
  'application.unlock_not_open': 'conflict.locked_on_server',
  // a phone id another caller's row holds: refused like any foreign record, so nothing says it exists
  'distribution.row_taken': 'sync.not_permitted',
  'house.update_taken': 'sync.not_permitted',
};

/**
 * The viewers a volunteer's records are processed with: the project scope of a draft, the
 * application scope of the rest, and the scope of a distribution row.
 */
interface SyncContext {
  principal: Principal;
  access: RequestAccess;
  create: ApplicationViewer;
  view: ApplicationViewer;
  distribute: ApplicationViewer;
  /** The scope of the vouchers of a purchase this volunteer may send. */
  vouchers: ProjectViewer;
  /** The scope of the houses whose progress this volunteer writes. */
  progress: ProjectViewer;
}

/** The values of a refusal's message that the client may show, as the error block sends them. */
function publicParams(error: ApiError): RowResult['params'] {
  if (!error.params || !PUBLIC_PARAMS.has(error.code)) return undefined;
  return Object.fromEntries(Object.entries(error.params).map(([k, v]) => [k, String(v)]));
}

/**
 * The batch a phone sends when the network returns (docs/architecture/OFFLINE_SYNC.md "Batch sync
 * endpoint"): each record goes through the ordinary application service with the volunteer as
 * actor, in its own transaction, so permission, scope, guards, effects, notices and audit are the
 * online ones and one refused record never fails the batch. A distribution row goes through the
 * row service of today's distribution the same way. The batch key is reserved first, so a
 * replay answers the stored results; a record that depends on a failed one fails with it. Only a
 * volunteer's records are processed: an official holds no outbox in this task.
 */
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly applications: ApplicationsService,
    private readonly unlocks: UnlocksService,
    private readonly distributionRows: DistributionRowsService,
    private readonly evidence: EvidenceService,
    private readonly vouchers: VouchersService,
    private readonly construction: ConstructionProgressService,
    private readonly issues: IssuesService,
    private readonly sessions: SessionService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly visits?: ApplicationVisitsService,
  ) {}

  async submit(
    principal: Principal,
    fieldClasses: ReadonlySet<string>,
    key: string | undefined,
    body: SyncBatchRequest,
  ): Promise<{ replay: boolean; response: SyncBatchResponse }> {
    const owner = { userId: principal.userId, deviceSessionId: principal.sessionId };
    const now = this.clock.now();
    const reserved = await this.idempotency.reserveKey(
      key,
      owner,
      body.records.length,
      requestHashOf(body),
      now,
    );
    if (reserved.replay)
      return {
        replay: true,
        response: {
          serverTime: now.toISOString(),
          results: z.array(rowResultSchema).parse(reserved.results),
        },
      };
    // the device clock as the server believes it: learned from the batch, within a day either way
    const offsetMs = clampedOffset(now.getTime() - new Date(body.deviceTime).getTime());
    const results: RowResult[] = [];
    try {
      const context = await this.context(principal, fieldClasses);
      const serverIds = new Map<string, string>();
      const failed = new Set<string>();
      const records = async () => {
        for (const record of body.records) {
          const result = await this.one(context, record, offsetMs, serverIds, failed);
          results.push(result);
          if (result.result === 'failed') failed.add(record.clientUuid);
          else if (result.serverId) serverIds.set(record.clientUuid, result.serverId);
        }
      };
      // the grants read for the batch's scopes stand for every record of it
      if (context) await this.access.holding(principal.userId, context.access, records);
      else await records();
      await this.prisma.$transaction(async (tx) => {
        await this.idempotency.storeResults(tx, reserved.batchId, results);
        if (body.pendingAfter !== undefined)
          await this.sessions.reportPending(tx, principal.sessionId, body.pendingAfter, now);
        await this.audit.record(tx, {
          action: 'sync.batch',
          entityType: 'device_session',
          entityId: principal.sessionId,
          new: {
            records: results.length,
            failed: results.filter((r) => r.result === 'failed').length,
            pendingAfter: body.pendingAfter ?? null,
            deviceTime: body.deviceTime,
            offsetMs,
          },
        });
      });
    } catch (error) {
      // the batch itself broke: the key is given back, so the phone's retry runs it again (every
      // record is idempotent by its client id) instead of waiting on a batch that never ends
      await this.idempotency.releaseKey(reserved.batchId);
      throw error;
    }
    return { replay: false, response: { serverTime: now.toISOString(), results } };
  }

  /** The scopes of a volunteer who may sync; null for an official or a blocked volunteer. */
  private async context(
    principal: Principal,
    fieldClasses: ReadonlySet<string>,
  ): Promise<SyncContext | null> {
    if (principal.kind !== 'volunteer') return null;
    if (await this.applications.isBlocked(principal)) return null;
    const access = await this.access.load(principal.userId);
    const [create, view, distribute, vouchers, progress] = await Promise.all([
      this.access.scopeFor(principal, access, 'application.create', 'project'),
      this.access.scopeFor(principal, access, 'application.view', 'application'),
      this.access.scopeFor(principal, access, 'distribution.update', 'application'),
      this.access.scopeFor(principal, access, 'voucher.submit', 'application'),
      this.access.scopeFor(principal, access, PROGRESS_PERMISSION, 'application'),
    ]);
    return {
      principal,
      access,
      create: { principal, scope: create, fieldClasses },
      view: { principal, scope: view, fieldClasses },
      distribute: { principal, scope: distribute, fieldClasses },
      vouchers: { principal, scope: vouchers },
      progress: { principal, scope: progress },
    };
  }

  private async one(
    context: SyncContext | null,
    record: SyncRecord,
    offsetMs: number,
    serverIds: ReadonlyMap<string, string>,
    failed: ReadonlySet<string>,
  ): Promise<RowResult> {
    const refused = (code: string, params?: RowResult['params']): RowResult => ({
      clientUuid: record.clientUuid,
      result: 'failed',
      code,
      ...(params ? { params } : {}),
    });
    if (!context) return refused('sync.not_permitted');
    if (record.dependencies?.some((d) => failed.has(d))) return refused('sync.dependency_failed');
    try {
      switch (record.kind) {
        case 'application_draft':
          return this.done(record, await this.draft(context, record, offsetMs));
        case 'application_update':
          return await this.update(context, record, offsetMs, serverIds);
        case 'application_submit':
          return this.done(record, await this.send(context, record, offsetMs, serverIds));
        case 'field_update':
          return await this.fill(context, record);
        case 'distribution_row':
          return await this.distribute(context, record);
        case 'evidence_placard':
          return await this.placard(context, record);
        case 'evidence_voucher':
          return await this.voucher(context, record);
        case 'construction_update':
          return await this.progress(context, record);
        case 'issue_raise':
          return await this.issue(context, record);
        case 'site_visit':
          return await this.visit(context, record, offsetMs);
      }
    } catch (error) {
      if (error instanceof ApiError) return refused(codeOf(error), publicParams(error));
      // a database or programming error of one record: on record for the operators, the batch goes on
      this.logger.error(
        { err: error, clientUuid: record.clientUuid, kind: record.kind },
        'sync record failed',
      );
      return refused('server.internal');
    }
  }

  private done(record: SyncRecord, read: ApplicationRead): RowResult {
    const { application } = read;
    const held = application.status === 'needs_verification';
    return {
      clientUuid: record.clientUuid,
      result: held ? 'needs_verification' : 'synced',
      // the reason the office looks at it, for the phone to say
      ...(held ? { code: verificationReason(application.flags) } : {}),
      serverId: application.id,
      status: application.status,
      pendingPhotos: application.pendingPhotos,
    };
  }

  private async draft(
    context: SyncContext,
    record: SyncRecord,
    offsetMs: number,
  ): Promise<ApplicationRead> {
    const payload = parsed(draftPayload, record.payload);
    const formVersionId = versionOf(record);
    const { answers, pending } = splitPendingPhotos(payload.answers);
    await this.assertPhotoSlots(pending, formVersionId);
    // the device time moved onto the server's clock, so the deadline is judged fairly
    const createdAt = correctedDeviceTime(record.clientCreatedAt, offsetMs, this.clock.now());
    const created = await this.applications.create(
      context.create,
      record.projectId,
      {
        clientUuid: record.clientUuid,
        clientCreatedAt: createdAt.toISOString(),
        projectId: record.projectId,
        formVersionId,
        ...(payload.pickToken ? { pickToken: payload.pickToken } : {}),
        ...(payload.nameLookupSkipped ? { nameLookupSkipped: true as const } : {}),
        answers,
      },
      { pendingPhotos: pending, sync: { createdAt } },
    );
    return created.value;
  }

  /**
   * An edit from the phone against the record as it is now: a record waiting for the office stays
   * as it is; a record the caller may no longer edit keeps the server's word; a draft changed on
   * both sides goes to the later change, and the losing one is on record
   * (docs/architecture/OFFLINE_SYNC.md "Conflict rules at sync").
   */
  private async update(
    context: SyncContext,
    record: SyncRecord,
    offsetMs: number,
    serverIds: ReadonlyMap<string, string>,
  ): Promise<RowResult> {
    const id = await this.targetOf(record, serverIds);
    const payload = parsed(answersPayload, record.payload);
    const { answers, pending } = splitPendingPhotos(payload.answers);
    await this.assertPhotoSlots(pending, versionOf(record));
    const current = await this.applications.get(context.view, id);
    const { status } = current.application;
    // the server's own stored answers, already shaped by the answer schema
    const serverAnswers = current.application.answers as Prisma.InputJsonValue;
    if (status === 'needs_verification')
      return {
        clientUuid: record.clientUuid,
        result: 'failed',
        code: 'sync.held_for_verification',
        serverId: id,
        status,
      };
    if (!(await this.applications.mayEdit(context.view, id, status))) {
      // the office decided meanwhile: the server's word stands, the attempt is on record
      await this.onRecord('sync.conflict_server_won', context.principal, id, {
        status,
        serverAnswers,
        clientAnswers: clientAnswersOf(answers),
      });
      return {
        clientUuid: record.clientUuid,
        result: 'failed',
        code: 'conflict.locked_on_server',
        serverId: id,
        status,
        conflict: { kept: 'server', serverValue: serverAnswers },
      };
    }
    const currentEtag = etagOf(current.updatedAt);
    // the version the phone last saw; a record the phone made in this batch (named as the target
    // or a dependency) has none, and nothing changed since; an unknown base on any other record
    // is a conflict the times decide
    const madeInBatch = [record.target, ...(record.dependencies ?? [])].some(
      (key) => typeof key === 'string' && serverIds.has(key),
    );
    const base = record.baseVersion ?? (madeInBatch ? currentEtag : null);
    let conflict: WriteOptions['conflict'];
    if (base !== currentEtag) {
      const clientAt = correctedDeviceTime(record.clientUpdatedAt, offsetMs, this.clock.now());
      const times = {
        clientUpdatedAt: clientAt.toISOString(),
        serverUpdatedAt: current.updatedAt.toISOString(),
      };
      if (clientAt.getTime() <= current.updatedAt.getTime()) {
        await this.onRecord('sync.conflict_last_write', context.principal, id, {
          kept: 'server',
          ...times,
          clientAnswers: clientAnswersOf(answers),
        });
        return {
          ...this.done(record, current),
          conflict: { kept: 'server', serverValue: serverAnswers },
        };
      }
      conflict = { ...times, serverAnswers };
    }
    const read = await this.applications.update(context.view, id, { answers }, currentEtag, {
      pendingPhotos: pending,
      conflict,
    });
    return this.done(record, read);
  }

  /**
   * A send from the phone: a record already waiting for the office stays so; one sent while the
   * window was open that arrives after it closed is held for the office; the rest goes through
   * the engine as online.
   */
  private async send(
    context: SyncContext,
    record: SyncRecord,
    offsetMs: number,
    serverIds: ReadonlyMap<string, string>,
  ): Promise<ApplicationRead> {
    const id = await this.targetOf(record, serverIds);
    parsed(emptyPayload, record.payload);
    const current = await this.applications.get(context.view, id);
    if (current.application.status === 'needs_verification') return current;
    const ifMatch = record.baseVersion ?? etagOf(current.updatedAt);
    const project = await this.prisma.project.findUnique({
      where: { id: current.application.projectId },
      select: { applyTo: true },
    });
    const sentAt = correctedDeviceTime(record.clientCreatedAt, offsetMs, this.clock.now());
    if (project && lateSync(sentAt, this.clock.now(), project.applyTo))
      return this.applications.holdForVerification(
        context.view,
        id,
        ifMatch,
        ['late_sync'],
        sentAt,
      );
    return this.applications.act(context.view, id, 'submit', {}, ifMatch);
  }

  /** An outcome of the sync rules on record, with the actor, outside any record's transaction. */
  private async onRecord(
    action: string,
    principal: Principal,
    applicationId: string,
    facts: Prisma.InputJsonObject,
  ): Promise<void> {
    await this.audit.record(this.prisma, {
      action,
      entityType: 'application',
      entityId: applicationId,
      actorUserId: principal.userId,
      new: facts,
    });
  }

  private async fill(context: SyncContext, record: SyncRecord): Promise<RowResult> {
    const payload = parsed(fillPayload, record.payload);
    let view: Awaited<ReturnType<UnlocksService['fill']>>;
    try {
      view = await this.unlocks.fill(context.principal, payload.unlockId, {
        value: payload.value,
      });
    } catch (error) {
      // the office closed the answer while the phone was away: the server's value wins, on record
      if (error instanceof ApiError && error.code === 'application.unlock_not_open') {
        // the record of the conflict never takes the place of the phone's own answer
        try {
          const unlock = await this.prisma.fieldChange.findUnique({
            where: { id: payload.unlockId },
            select: { entityId: true },
          });
          if (unlock)
            await this.onRecord('sync.conflict_server_won', context.principal, unlock.entityId, {
              unlockId: payload.unlockId,
              clientUuid: record.clientUuid,
            });
        } catch (failed) {
          this.logger.warn({ err: failed }, 'sync: the conflict of a late answer was not recorded');
        }
      }
      throw error;
    }
    return {
      clientUuid: record.clientUuid,
      result: 'synced',
      serverId: view.applicationId,
      status: null,
    };
  }

  /**
   * One row of today's distribution taken on the phone: the record's client id is the row's own,
   * so a row sent again answers what the first one wrote. The answer carries the row's activity,
   * where the phone uploads the row's photos, and the day's group activity for the group photo.
   */
  private async distribute(context: SyncContext, record: SyncRecord): Promise<RowResult> {
    if (!record.target) throw new ApiError('sync.target_unknown', 422);
    const body = parsed(distributionRowBodySchema, {
      ...record.payload,
      clientUuid: record.clientUuid,
    });
    const { row } = await this.distributionRows.record(context.distribute, record.target, body);
    return {
      clientUuid: record.clientUuid,
      result: 'synced',
      serverId: row.id,
      groupActivityId: row.groupActivityId,
      status: row.application.status,
    };
  }

  /**
   * The placard of a self-reliance purchase taken on the phone, under the record's client id; the
   * server id is the purchase's activity, where the placard's photo goes.
   */
  private async placard(context: SyncContext, record: SyncRecord): Promise<RowResult> {
    if (!record.target) throw new ApiError('sync.target_unknown', 422);
    const payload = parsed(evidencePlacardPayloadSchema, record.payload);
    const { value, activityId } = await this.evidence.placard(context.principal, record.target, {
      clientUuid: record.clientUuid,
      ...payload,
    });
    return {
      clientUuid: record.clientUuid,
      result: 'synced',
      serverId: activityId,
      status: value.stage,
    };
  }

  /**
   * A voucher of a self-reliance purchase taken on the phone, under the record's client id; the
   * server id is the voucher, where its photo goes.
   */
  private async voucher(context: SyncContext, record: SyncRecord): Promise<RowResult> {
    if (!record.target) throw new ApiError('sync.target_unknown', 422);
    const { amount } = parsed(evidenceVoucherPayloadSchema, record.payload);
    const { value } = await this.vouchers.submit(context.vouchers, record.projectId, {
      applicationId: record.target,
      kind: 'purchase',
      amount,
      clientUuid: record.clientUuid,
    });
    return {
      clientUuid: record.clientUuid,
      result: 'synced',
      serverId: value.id,
      status: value.status,
    };
  }

  /**
   * One update of a house taken on the phone, under the record's client id: the service of the
   * online screen checks that the house is still the volunteer's and stands at the stage they saw.
   * The server id is the update's activity, where its photos go.
   */
  private async progress(context: SyncContext, record: SyncRecord): Promise<RowResult> {
    if (!record.target) throw new ApiError('sync.target_unknown', 422);
    const body = parsed(constructionUpdateSchema, {
      ...record.payload,
      clientUuid: record.clientUuid,
    });
    const { updateId } = await this.construction.accept(context.progress, record.target, body);
    return { clientUuid: record.clientUuid, result: 'synced', serverId: updateId, status: null };
  }

  /**
   * A problem told on the site, under the record's client id, with the house it is about when it
   * names one: the service of the online log checks the right, the reach and the type. The server
   * id is the issue, where its photos go.
   */
  private async issue(context: SyncContext, record: SyncRecord): Promise<RowResult> {
    const { value } = await this.issues.raise(context.principal, record.projectId, {
      ...parsed(issueRaisePayloadSchema, record.payload),
      clientUuid: record.clientUuid,
      ...(record.target ? { applicationId: record.target } : {}),
    });
    return {
      clientUuid: record.clientUuid,
      result: 'synced',
      serverId: value.id,
      status: value.status,
    };
  }

  /**
   * A site visit recorded on the place, under the record's client id and dated from when it was
   * made: the visit service checks the right and the reach, so a visit queued before the
   * application moved to another volunteer is refused. The server id is the visit's activity,
   * where its photos go.
   */
  private async visit(
    context: SyncContext,
    record: SyncRecord,
    offsetMs: number,
  ): Promise<RowResult> {
    if (!record.target) throw new ApiError('sync.target_unknown', 422);
    if (!this.visits) throw new ApiError('sync.not_permitted', 403);
    const { value } = await this.visits.record(
      context.principal,
      record.target,
      { ...parsed(visitPayload, record.payload), clientUuid: record.clientUuid },
      // the visit dates from when it was made on the site, moved onto the server's clock
      correctedDeviceTime(record.clientCreatedAt, offsetMs, this.clock.now()),
    );
    return {
      clientUuid: record.clientUuid,
      result: 'synced',
      serverId: value.activityId,
      status: null,
    };
  }

  /**
   * A photo still on the phone may only stand for a photo question the volunteer sees: a slot that
   * names anything else (a required text, an official question) is the record's own mistake.
   */
  private async assertPhotoSlots(slots: readonly string[], formVersionId: string): Promise<void> {
    if (!slots.length) return;
    const definition = await readDefinition(this.prisma, formVersionId, 'volunteer');
    const wrong = wrongSlot(slots, definition);
    if (wrong)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: wrong, code: 'application.photo_slot_invalid' },
      ]);
  }

  /**
   * The application a record acts on: its server id, else the id the draft it depends on got in
   * this batch, else the one that draft got in an earlier batch (looked up by its client id; the
   * service still decides whether the caller may touch it).
   */
  private async targetOf(
    record: SyncRecord,
    serverIds: ReadonlyMap<string, string>,
  ): Promise<string> {
    if (record.target) return record.target;
    for (const dependency of record.dependencies ?? []) {
      const known = serverIds.get(dependency);
      if (known) return known;
      const earlier = await this.prisma.application.findUnique({
        where: { clientUuid: dependency },
        select: { id: true },
      });
      if (earlier) return earlier.id;
    }
    throw new ApiError('sync.target_unknown', 422);
  }
}

/**
 * The code a refused record carries. A client id that belongs to another caller's record is
 * refused as not permitted, like every other foreign record, so nothing says it exists.
 */
function codeOf(error: ApiError): string {
  if (error.code === 'validation.failed' && error.details?.some((d) => d.path === 'clientUuid'))
    return 'sync.not_permitted';
  // the office solved the earlier problem meanwhile, so this one has to be told
  if (error.details?.some((d) => d.code === 'house.issue_needed')) return 'house.issue_needed';
  return CODE_MAP[error.code] ?? error.code;
}

/** The hash a key is bound to: the same request in any key order gives the same hash. */
export function requestHashOf(body: unknown): string {
  return createHash('sha256').update(stable(body)).digest('base64url');
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

/** The form version of an application record, which the batch's schema already asked for. */
function versionOf(record: SyncRecord): string {
  if (!record.formVersionId)
    throw new ApiError('validation.failed', 422, undefined, [
      { path: 'formVersionId', code: 'validation.required' },
    ]);
  return record.formVersionId;
}

/** A record's payload against the schema of its kind; a mismatch is the record's own failure. */
function parsed<T extends z.ZodType>(schema: T, payload: unknown): z.infer<T> {
  const result = schema.safeParse(payload);
  if (!result.success)
    throw new ApiError(
      'validation.failed',
      422,
      undefined,
      result.error.issues.map((i) => ({ path: i.path.join('.'), code: 'validation.failed' })),
    );
  return result.data;
}
