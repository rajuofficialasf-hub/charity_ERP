import { describe, expect, it } from 'vitest';
import {
  canMoveReport,
  PROBLEM_REPORT_LIMITS,
  problemReportCreateSchema,
  problemReportStatusSchema,
  problemReportsQuerySchema,
} from './rules.js';

describe('a problem report', () => {
  it('takes a description from one character up to the limit, and refuses an empty one', () => {
    const at = (description: string) =>
      problemReportCreateSchema.safeParse({ description, language: 'bn' }).success;
    expect(at('ক')).toBe(true);
    expect(at('ক'.repeat(PROBLEM_REPORT_LIMITS.description))).toBe(true);
    expect(at('ক'.repeat(PROBLEM_REPORT_LIMITS.description + 1))).toBe(false);
    expect(at('   ')).toBe(false);
    expect(at('')).toBe(false);
  });

  it('keeps the page as a path only, never its query or fragment', () => {
    const page = (pagePath: string) =>
      problemReportCreateSchema.safeParse({ description: 'x', language: 'en', pagePath }).success;
    expect(page('/my-projects/01900000-0000-7000-8000-0000000000c1/distribution')).toBe(true);
    expect(page('/admin/volunteers?q=01712345678')).toBe(false);
    expect(page('/sync#photos')).toBe(false);
    expect(page('admin')).toBe(false);
    expect(page('/')).toBe(true);
    // never a path that leads to another site, or one with a backslash or a line break
    expect(page('//evil.example/login')).toBe(false);
    expect(page('/\\evil.example')).toBe(false);
    expect(page('/sync\nx')).toBe(false);
    expect(page(`/${'a'.repeat(PROBLEM_REPORT_LIMITS.pagePath)}`)).toBe(false);
  });

  it('takes an app version of letters, digits and dots, and a known language only', () => {
    const body = (extra: object) =>
      problemReportCreateSchema.safeParse({ description: 'x', language: 'bn', ...extra }).success;
    expect(body({ appVersion: '1.4.0+a3cc5e0' })).toBe(true);
    expect(body({ appVersion: '<script>' })).toBe(false);
    expect(body({ appVersion: '1'.repeat(41) })).toBe(false);
    expect(body({ language: 'fr' })).toBe(false);
    // what the server records itself is not taken from the body
    expect(body({ userAgent: 'x' })).toBe(false);
  });

  it('moves new to in progress or resolved, in progress to resolved, and never back', () => {
    expect(canMoveReport('new', 'in_progress')).toBe(true);
    expect(canMoveReport('new', 'resolved')).toBe(true);
    expect(canMoveReport('in_progress', 'resolved')).toBe(true);
    expect(canMoveReport('in_progress', 'new')).toBe(false);
    expect(canMoveReport('resolved', 'in_progress')).toBe(false);
    expect(canMoveReport('resolved', 'resolved')).toBe(false);
    expect(canMoveReport('new', 'new')).toBe(false);
  });

  it('resolves only with a comment up to the limit', () => {
    const resolve = (comment?: string) =>
      problemReportStatusSchema.safeParse({ status: 'resolved', comment }).success;
    expect(resolve('ঠিক করা হয়েছে')).toBe(true);
    expect(resolve('ক'.repeat(PROBLEM_REPORT_LIMITS.comment))).toBe(true);
    expect(resolve('ক'.repeat(PROBLEM_REPORT_LIMITS.comment + 1))).toBe(false);
    expect(resolve('  ')).toBe(false);
    expect(resolve()).toBe(false);
    expect(problemReportStatusSchema.safeParse({ status: 'in_progress' }).success).toBe(true);
    expect(problemReportStatusSchema.safeParse({ status: 'new' }).success).toBe(false);
  });

  it('reads the list page by page, with the first page by default', () => {
    expect(problemReportsQuerySchema.parse({})).toEqual({ page: 1, limit: 25 });
    expect(problemReportsQuerySchema.parse({ status: 'new', page: '2' })).toMatchObject({
      status: 'new',
      page: 2,
    });
    expect(problemReportsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });
});
