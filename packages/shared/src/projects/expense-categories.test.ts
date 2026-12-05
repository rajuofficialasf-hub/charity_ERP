import { describe, expect, it } from 'vitest';
import { projectExpenseCategories } from './expense-categories.js';

const ACTIVE = ['decoration', 'vehicle_hire', 'food', 'photocopy', 'banner'];

describe('the expense categories of a project', () => {
  it('offers every active category when the project ticked none', () => {
    expect(projectExpenseCategories(undefined, ACTIVE)).toEqual(ACTIVE);
    expect(projectExpenseCategories({}, ACTIVE)).toEqual(ACTIVE);
    expect(projectExpenseCategories({ categories: [] }, ACTIVE)).toEqual(ACTIVE);
  });

  it('keeps the ticked ones in the order of the admin list', () => {
    expect(projectExpenseCategories({ categories: ['banner', 'food'] }, ACTIVE)).toEqual([
      'food',
      'banner',
    ]);
  });

  it('drops a code the admin list no longer holds active', () => {
    expect(projectExpenseCategories({ categories: ['food', 'tea_stall'] }, ACTIVE)).toEqual([
      'food',
    ]);
    // nothing ticked is still on the list, so the project offers the whole list again
    expect(projectExpenseCategories({ categories: ['tea_stall'] }, ACTIVE)).toEqual(ACTIVE);
  });

  it('reads settings it cannot understand as no choice', () => {
    expect(projectExpenseCategories({ categories: 'food' }, ACTIVE)).toEqual(ACTIVE);
    expect(projectExpenseCategories(null, ACTIVE)).toEqual(ACTIVE);
  });
});
