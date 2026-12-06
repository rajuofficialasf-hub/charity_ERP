import { NOTIFICATION_TEMPLATES, notificationLink } from '@css/shared';
import { describe, expect, it } from 'vitest';
import { ALERT_KINDS } from '../services/alerts.js';
import { NOTIFICATION_CATALOGUE } from './catalogue.js';

// The catalogue of Phase 1 events against the seeded templates and the channel rules
// (docs/architecture/NOTIFICATIONS.md).
describe('the notification catalogue', () => {
  it('has a seeded template in bn and en for every channel it uses', () => {
    for (const [key, entry] of Object.entries(NOTIFICATION_CATALOGUE)) {
      const template = NOTIFICATION_TEMPLATES.find((t) => t.key === key);
      expect(template, key).toBeDefined();
      for (const locale of ['bn', 'en'] as const) {
        if (entry.inApp)
          expect(template!.channels.in_app?.[locale], `${key} in-app ${locale}`).toBeDefined();
        if (entry.email)
          expect(template!.channels.email?.[locale], `${key} email ${locale}`).toBeDefined();
      }
    }
  });

  it('has an in-app alert entry, a text and a link to the session’s alerts for every kind of alert', () => {
    const projectId = '01900000-0000-7000-8000-000000000001';
    for (const kind of ALERT_KINDS) {
      expect(NOTIFICATION_CATALOGUE[kind], kind).toMatchObject({
        inApp: true,
        email: false,
        category: 'alert',
      });
      const template = NOTIFICATION_TEMPLATES.find((t) => t.key === kind);
      expect(template?.variables, kind).toContain('project_name');
      expect(notificationLink(kind, { projectId }, 'staff'), kind).toBe(
        `/admin/projects/${projectId}#alerts`,
      );
    }
  });

  it('never sends SMS through the catalogue: SMS is for OTP alone', () => {
    for (const key of Object.keys(NOTIFICATION_CATALOGUE))
      expect(NOTIFICATION_TEMPLATES.find((t) => t.key === key)?.channels.sms, key).toBeUndefined();
  });
});
