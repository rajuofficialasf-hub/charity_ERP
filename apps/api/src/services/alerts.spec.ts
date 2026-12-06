import { describe, expect, it } from 'vitest';
import { readWorkflowTemplates } from '../workflow/templates.js';
import { ALERT_KINDS, MOVE_ALERT_KINDS } from './alerts.js';

describe('the alerts a workflow move may raise', () => {
  it('are kinds of alert', () => {
    for (const kind of MOVE_ALERT_KINDS) expect(ALERT_KINDS).toContain(kind);
  });

  it('are the only ones the shipped workflow templates name', () => {
    const named = [...JSON.stringify(readWorkflowTemplates()).matchAll(/alert\.raise:(\w+)/g)].map(
      (match) => match[1],
    );
    expect(named.length).toBeGreaterThan(0);
    for (const kind of named) expect(MOVE_ALERT_KINDS, kind).toContain(kind);
  });
});
