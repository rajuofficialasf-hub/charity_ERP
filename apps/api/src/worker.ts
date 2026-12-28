import { loadEnv } from './config/env.js';
import { closeContainer, createContainer } from './container.js';
import { JobConsumers } from './jobs/consumers.js';
import { createShutdown } from './shutdown.js';

/** Running jobs get this long to finish after SIGTERM (pg-boss drains for up to 30 s). */
const SHUTDOWN_GRACE_MS = 35_000;

/**
 * The worker process (docs/architecture/SYSTEM_ARCHITECTURE.md, "Workers: a separate process
 * (decision)"): job consumers, maintenance, schedules.
 */
async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const container = createContainer(env);
  const { logger } = container;
  await new JobConsumers(container.jobs, logger, {
    registrationCleanup: container.registrationCleanup,
    localKeyCleanup: container.localKeyCleanup,
    rateLimitSweep: container.rateLimitSweep,
    uploadSweep: container.uploadSweep,
    donorImportSweep: container.donorImportSweep,
    storageStats: container.storageStats,
    opsCheck: container.opsCheck,
    fileDimensions: container.fileDimensions,
    mergeCandidates: container.beneficiaryMergeCandidates,
    nameKeys: container.nameKeys,
    helpCounters: container.helpCounters,
    alertScan: container.alertScan,
    fileProcessor: container.fileProcessor,
    photoJobs: { atOnce: env.PHOTO_JOBS_AT_ONCE, pollSeconds: env.PHOTO_JOBS_POLL_SECONDS },
    delivery: container.delivery,
    exportRunner: container.exportRunner,
    exportSweep: container.exportSweep,
  }).register();
  logger.info('worker started');
  // a server whose worker has no API address is not watched: say so where IT reads the logs
  if (!container.opsCheck && env.NODE_ENV === 'production')
    logger.warn('operations check off: OPS_API_URL is not set, so no server problem is reported');

  // SIGTERM stops intake and lets running jobs finish (JobRunner.stop)
  const shutdown = createShutdown({
    closeResources: () => closeContainer(container),
    graceMs: SHUTDOWN_GRACE_MS,
    exit: (code) => process.exit(code),
    log: logger,
  });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

void main().catch((error: unknown) => {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(1);
});
