import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import type { PrismaService } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import { alreadyApplied, IdentityAttempts, isSecondApplication } from './attempts.js';

const NOW = new Date('2026-12-06T06:00:00.000Z');
const ENTRY = {
  projectId: 'project-1',
  volunteerId: 'volunteer-1',
  beneficiaryId: 'person-1',
  clientUuid: 'entry-1',
};
const volunteer = { kind: 'volunteer', userId: 'user-1' } as Principal;
const official = { kind: 'staff', userId: 'user-2' } as Principal;

function setup(createMany = vi.fn().mockResolvedValue({ count: 1 })) {
  const findUnique = vi.fn();
  const warn = vi.fn();
  const attempts = new IdentityAttempts(
    { identityAttempt: { createMany }, application: { findUnique } } as unknown as PrismaService,
    { now: () => NOW } as Clock,
    { warn } as unknown as Logger,
  );
  return { attempts, createMany, findUnique, warn };
}

describe('the refusal of a second application', () => {
  it('is told from every other refusal', () => {
    expect(isSecondApplication(alreadyApplied())).toBe(true);
    expect(alreadyApplied().status).toBe(409);
    expect(isSecondApplication(new ApiError('application.number_in_project', 409))).toBe(false);
    expect(isSecondApplication(new Error('beneficiary.already_applied'))).toBe(false);
  });

  it('is also the index of one application of a person per session, and no other index', () => {
    const refusedBy = (index: string) => ({
      code: 'P2002',
      message: `Unique constraint failed on ${index}`,
    });
    expect(isSecondApplication(refusedBy('applications_project_id_beneficiary_id_key'))).toBe(true);
    expect(isSecondApplication(refusedBy('applications_client_uuid_key'))).toBe(false);
    expect(isSecondApplication(refusedBy('application_answers_pkey'))).toBe(false);
  });
});

describe('the record of attempts on a known identity', () => {
  it('writes a volunteer’s attempt once, leaving an entry already on record as it is', async () => {
    const { attempts, createMany } = setup();
    await attempts.record(volunteer, 'refused', ENTRY);
    expect(createMany).toHaveBeenCalledTimes(1);
    const [call] = createMany.mock.calls[0] as [{ data: unknown[]; skipDuplicates: boolean }];
    expect(call.skipDuplicates).toBe(true);
    expect(call.data).toEqual([
      {
        id: expect.any(String),
        projectId: 'project-1',
        volunteerId: 'volunteer-1',
        actorUserId: 'user-1',
        beneficiaryId: 'person-1',
        kind: 'refused',
        clientUuid: 'entry-1',
        createdAt: NOW,
      },
    ]);
  });

  it('writes nothing for an official, or without a volunteer or a person to name', async () => {
    const { attempts, createMany, findUnique } = setup();
    await attempts.record(official, 'refused', ENTRY);
    await attempts.record(volunteer, 'refused', { ...ENTRY, volunteerId: null });
    await attempts.record(volunteer, 'held', { ...ENTRY, beneficiaryId: null });
    await attempts.refusedOn(official, 'application-1', 'person-1');
    expect(createMany).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('names the person the application is bound to when the refused write named none', async () => {
    const { attempts, createMany, findUnique } = setup();
    findUnique.mockResolvedValue({
      projectId: 'project-1',
      ownerVolunteerId: 'volunteer-1',
      beneficiaryId: 'person-2',
      clientUuid: 'entry-2',
    });
    await attempts.refusedOn(volunteer, 'application-1', null);
    const [call] = createMany.mock.calls[0] as [{ data: Record<string, unknown>[] }];
    expect(call.data[0]).toMatchObject({
      beneficiaryId: 'person-2',
      clientUuid: 'entry-2',
      kind: 'refused',
    });
  });

  it('lets the request go on when the write fails, with a log line that names no person', async () => {
    const failed = setup(vi.fn().mockRejectedValue(new Error('connection lost')));
    await expect(failed.attempts.record(volunteer, 'refused', ENTRY)).resolves.toBeUndefined();
    expect(failed.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(failed.warn.mock.calls[0])).not.toContain('person-1');
    const unread = setup();
    unread.findUnique.mockRejectedValue(new Error('connection lost'));
    await expect(
      unread.attempts.refusedOn(volunteer, 'application-1', 'person-1'),
    ).resolves.toBeUndefined();
    expect(unread.warn).toHaveBeenCalledTimes(1);
    expect(unread.createMany).not.toHaveBeenCalled();
  });
});
