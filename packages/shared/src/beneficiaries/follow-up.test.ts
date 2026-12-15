import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_QUESTIONS, followUpAnswersSchema, followUpRecordSchema } from './follow-up.js';

const clientUuid = '0193b8e2-7c1a-7d3e-9f00-000000000001';

describe('the follow-up of a beneficiary', () => {
  it('is a comment in words, trimmed', () => {
    expect(followUpRecordSchema.parse({ clientUuid, remarks: ' দোকান ভালো চলছে ' })).toEqual({
      clientUuid,
      remarks: 'দোকান ভালো চলছে',
    });
  });

  it('refuses an empty or too long comment, and anything the server sets itself', () => {
    for (const body of [
      {},
      { remarks: '   ' },
      { remarks: 'ক'.repeat(2001) },
      { remarks: 'ভালো', evaluatedOn: '2026-12-10' },
      { remarks: 'ভালো', projectId: clientUuid },
      { remarks: 'ভালো', answers: {} },
    ])
      expect(
        followUpRecordSchema.safeParse({ clientUuid, ...body }).success,
        JSON.stringify(body).slice(0, 60),
      ).toBe(false);
  });

  it('still names every answer an earlier follow-up may hold', () => {
    expect(Object.keys(followUpAnswersSchema.shape).sort()).toEqual(
      FOLLOW_UP_QUESTIONS.map((q) => q.code).sort(),
    );
  });
});
