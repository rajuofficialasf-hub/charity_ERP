import { describe, expect, it } from 'vitest';
import { examResultRequestSchema, latestFinal } from './exams.js';

const PROJECT = '0190a8a0-0000-7000-8000-000000000001';
const OTHER = '0190a8a0-0000-7000-8000-000000000002';
const MEMBER = '0190a8a0-0000-7000-8000-000000000003';
const CLIENT = '0190a8a0-0000-7000-8000-000000000004';

const result = (
  over: Partial<{
    id: string;
    type: 'initial' | 'final';
    heldOn: string;
    recordedAt: string;
    passed: boolean;
    projectId: string;
    familyMemberId: string | null;
  }>,
) => ({
  id: 'r',
  type: 'final' as const,
  heldOn: '2026-12-01',
  recordedAt: '2026-12-01T10:00:00.000Z',
  passed: false,
  projectId: PROJECT,
  familyMemberId: null,
  ...over,
});

describe('the latest final result of a beneficiary', () => {
  it('is none before any final exam of the person', () => {
    expect(latestFinal([], PROJECT)).toBeNull();
    expect(latestFinal([result({ type: 'initial', passed: true })], PROJECT)).toBeNull();
  });

  it('takes the latest exam date, so a passed retake decides after a failed final', () => {
    const failed = result({ id: 'failed', heldOn: '2026-12-01' });
    const passed = result({ id: 'passed', heldOn: '2026-12-08', passed: true });
    expect(latestFinal([passed, failed], PROJECT)?.id).toBe('passed');
    // a later failure decides too: every result stays, the newest counts
    const again = result({ id: 'again', heldOn: '2026-12-10' });
    expect(latestFinal([failed, passed, again], PROJECT)?.id).toBe('again');
  });

  it('takes the later entry of the same date', () => {
    const first = result({ id: 'first', recordedAt: '2026-12-01T09:00:00.000Z' });
    const second = result({ id: 'second', recordedAt: '2026-12-01T11:00:00.000Z', passed: true });
    expect(latestFinal([second, first], PROJECT)?.id).toBe('second');
  });

  it('leaves out the family members and the other projects’ exams', () => {
    const own = result({ id: 'own', heldOn: '2026-12-01' });
    const member = result({ id: 'member', heldOn: '2026-12-09', familyMemberId: MEMBER });
    const elsewhere = result({ id: 'elsewhere', heldOn: '2026-12-09', projectId: OTHER });
    expect(latestFinal([member, elsewhere, own], PROJECT)?.id).toBe('own');
  });
});

describe('an exam result sent by a দায়ী', () => {
  it('takes the type, the date, an optional score and family member, and the client id', () => {
    const body = { type: 'final', heldOn: '2026-12-01', passed: true, clientUuid: CLIENT };
    expect(examResultRequestSchema.parse(body)).toEqual(body);
    expect(
      examResultRequestSchema.parse({ ...body, score: 72.5, familyMemberId: MEMBER }),
    ).toMatchObject({ score: 72.5, familyMemberId: MEMBER });
  });

  it('refuses another type, a score out of 0 to 100, a bad date and an extra key', () => {
    const body = { type: 'final', heldOn: '2026-12-01', passed: true, clientUuid: CLIENT };
    for (const wrong of [
      { ...body, type: 'midterm' },
      { ...body, score: 101 },
      { ...body, score: -1 },
      { ...body, score: 50.123 },
      { ...body, heldOn: '01/12/2026' },
      { ...body, passed: 'yes' },
      { ...body, decidedBy: 'me' },
    ])
      expect(examResultRequestSchema.safeParse(wrong).success).toBe(false);
  });
});
