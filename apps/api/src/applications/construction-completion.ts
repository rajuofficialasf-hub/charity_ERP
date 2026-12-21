import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError, type ApiErrorDetail } from '../i18n/api-error.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import type {
  ConstructionProgressService,
  HouseProgressView,
  ProgressCaller,
} from './construction-progress.js';
import { houseState, openIssuesOf } from './construction-state.js';

const COMPLETION = {
  name: 'complete',
  from: ['implementation'],
  to: 'completed',
  texts: 'none',
} as const;

/**
 * The completion of a house (docs/BUSINESS_RULES.md, "House construction"): an official of its
 * area confirms it once every stage is done with its photo and no issue of the house is open. The
 * template's own move checks that, spends the project's fixed cost of a house once, locks the
 * photos and tells the volunteer whose application it is; a refusal says what is still missing.
 */
export class ConstructionCompletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: WorkflowEngine,
    private readonly progress: ConstructionProgressService,
  ) {}

  async complete(
    caller: ProgressCaller,
    applicationId: string,
    ifMatch: string | undefined,
  ): Promise<HouseProgressView> {
    await this.prisma.$transaction(async (tx) => {
      const house = await this.progress.lockedHouse(tx, caller, applicationId);
      this.progress.assertInWork(house);
      assertIfMatch(ifMatch, house.updatedAt);
      try {
        await this.engine.move(tx, caller.principal, applicationId, COMPLETION);
      } catch (error) {
        if (!(error instanceof ApiError) || error.details) throw error;
        const missing = await missingOf(tx, error.code, applicationId, house.projectId);
        throw new ApiError(error.code, error.status, error.params, missing);
      }
    });
    return this.progress.readBack(caller.principal, applicationId);
  }
}

/** What a refused condition of the completion still waits for, in words. */
async function missingOf(
  tx: Tx,
  code: string,
  applicationId: string,
  projectId: string,
): Promise<ApiErrorDetail[] | undefined> {
  switch (code) {
    case 'workflow.guard.issues_all_resolved':
      return [
        {
          path: 'issues',
          code: 'house.issues_open',
          params: { count: await openIssuesOf(tx, applicationId) },
        },
      ];
    case 'workflow.guard.evidence_photo_present': {
      const { withoutPhoto } = await houseState(tx, { id: applicationId, projectId });
      return withoutPhoto.map((stage) => ({ path: stage, code: 'house.photo_missing' }));
    }
    case 'workflow.guard.photos_not_pending_sync': {
      const { waiting } = await houseState(tx, { id: applicationId, projectId });
      return [{ path: 'photos', code: 'house.photos_waiting', params: { count: waiting } }];
    }
    default:
      return undefined;
  }
}
