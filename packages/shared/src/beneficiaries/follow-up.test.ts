import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_QUESTIONS, followUpAnswersSchema, followUpRecordSchema } from './follow-up.js';

const base = {
  clientUuid: '0193b8e2-7c1a-7d3e-9f00-000000000001',
  method: 'phone',
  evaluatedOn: '2026-12-10',
};

describe('the follow-up of a beneficiary', () => {
  it('asks the five questions in order, and every answer schema knows them all', () => {
    expect(FOLLOW_UP_QUESTIONS.map((q) => q.code)).toEqual([
      'business_started',
      'current_income',
      'business_running',
      'profit',
      'main_problem',
    ]);
    expect(Object.keys(followUpAnswersSchema.shape).sort()).toEqual(
      FOLLOW_UP_QUESTIONS.map((q) => q.code).sort(),
    );
  });

  it('takes any part of the answers, a loss as a profit below zero, and a remark alone', () => {
    expect(followUpRecordSchema.safeParse({ ...base, answers: { profit: -500.5 } }).success).toBe(
      true,
    );
    expect(
      followUpRecordSchema.safeParse({ ...base, answers: {}, remarks: 'ফোনে পাওয়া যায়নি' })
        .success,
    ).toBe(true);
  });

  it('refuses a follow-up that says nothing, an unknown answer, a negative income or a wrong type', () => {
    for (const answers of [
      {},
      { mood: 'ভালো' },
      { current_income: -1 },
      { current_income: 10.555 },
      { business_started: 'yes' },
      { main_problem: '   ' },
    ])
      expect(
        followUpRecordSchema.safeParse({ ...base, answers }).success,
        JSON.stringify(answers),
      ).toBe(false);
    expect(followUpRecordSchema.safeParse({ ...base, answers: {}, remarks: '  ' }).success).toBe(
      false,
    );
    expect(
      followUpRecordSchema.safeParse({ ...base, method: 'sms', answers: { profit: 1 } }).success,
    ).toBe(false);
  });
});
