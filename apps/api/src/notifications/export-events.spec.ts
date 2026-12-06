import { EXPORT_KINDS } from '@css/shared/exports';
import { describe, expect, it } from 'vitest';
import type { Tx } from '../core/prisma.service.js';
import { ExportEvents } from './export-events.js';
import type { NotificationService } from './service.js';

/** A notification service that keeps what it was asked to publish. */
function recording() {
  const published: { key: string; params: Record<string, unknown> }[] = [];
  const notifications = {
    publish: (_tx: Tx, event: { key: string; params: Record<string, unknown> }) => {
      published.push(event);
      return Promise.resolve();
    },
  } as unknown as NotificationService;
  return { events: new ExportEvents(notifications), published };
}

describe('the export notices', () => {
  it('name the list of every export kind in both languages, the money lists included', async () => {
    const { events, published } = recording();
    for (const kind of EXPORT_KINDS)
      await events.ready({} as Tx, { id: `job-${kind}`, kind, requestedBy: 'user' });
    expect(published).toHaveLength(EXPORT_KINDS.length);
    for (const notice of published) {
      expect(notice.key).toBe('export_ready');
      expect(notice.params.list_name).toEqual({
        bn: expect.stringMatching(/\S/),
        en: expect.stringMatching(/\S/),
      });
    }
    expect(published.find((n) => n.params.jobId === 'job-payments')?.params.list_name).toEqual({
      bn: 'পরিশোধ',
      en: 'Payments',
    });
  });

  it('leave out the name of a kind they do not know', async () => {
    const { events, published } = recording();
    await events.failed({} as Tx, { id: 'job', kind: 'unknown', requestedBy: 'user' });
    expect(published[0]?.params).toEqual({ jobId: 'job' });
  });
});
