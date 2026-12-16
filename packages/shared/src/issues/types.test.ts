import { describe, expect, it } from 'vitest';
import { issueTypeOf, projectIssueTypes } from './types.js';

const weather = { code: 'weather', label: { bn: 'আবহাওয়া', en: 'Weather' } };
const own = { code: 'own', label: { bn: 'নিজস্ব', en: 'Own' } };
const old = { code: 'old', label: { bn: 'পুরনো', en: 'Old' }, active: false };

describe('the issue types of a project', () => {
  it('are the admin’s list until the project lists its own', () => {
    for (const settings of [undefined, {}, { issue_types: [] }, { issue_types: 'x' }])
      expect(projectIssueTypes(settings, [weather])).toEqual([weather]);
    expect(projectIssueTypes({ issue_types: [own, old] }, [weather])).toEqual([own]);
    expect(projectIssueTypes({ issue_types: [old] }, [weather])).toEqual([weather]);
  });

  it('keep the name of a type that is no longer in use', () => {
    const settings = { issue_types: [own, old] };
    expect(issueTypeOf('old', settings, [weather])).toEqual({ code: 'old', label: old.label });
    expect(issueTypeOf('weather', settings, [weather])).toEqual(weather);
    expect(issueTypeOf('gone', settings, [weather]).label).toEqual({ bn: 'gone', en: 'gone' });
  });
});
