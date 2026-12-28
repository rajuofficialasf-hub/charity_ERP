import type { Logger } from 'pino';
import type { DonorImportsService } from '../services/qurbani/donor-imports.js';

/** Daily at 03:50 Dhaka time on the maintenance queue, after the upload sweep. */
export const DONOR_IMPORT_SWEEP_CRON = '50 3 * * *';

/**
 * Clears the parsed rows of the donor sheet previews no one confirmed within their week and marks
 * them expired, so a donor's name, mobile and email never wait in an import longer than that.
 * Idempotent: a second run finds nothing.
 */
export class DonorImportSweep {
  constructor(
    private readonly imports: Pick<DonorImportsService, 'sweep'>,
    private readonly logger: Logger,
  ) {}

  async run(): Promise<{ expired: number }> {
    const expired = await this.imports.sweep();
    this.logger.info({ expired }, 'expired donor imports swept');
    return { expired };
  }
}
