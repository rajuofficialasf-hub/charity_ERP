import { describe, expect, it } from 'vitest';
import { readWorkflowTemplates } from '../workflow/templates.js';
import { ALERT_KINDS, MOVE_ALERT_KINDS, SYSTEM_CLOSED_KINDS } from './alerts.js';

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

describe('the alerts the system closes', () => {
  it('are kinds of alert, and never one a workflow move raises', () => {
    for (const kind of SYSTEM_CLOSED_KINDS) {
      expect(ALERT_KINDS).toContain(kind);
      expect(MOVE_ALERT_KINDS as readonly string[], kind).not.toContain(kind);
    }
  });

  it('leave the repeated attempts to a person', () => {
    expect(SYSTEM_CLOSED_KINDS as readonly string[]).not.toContain('identity_attempts');
  });
});
