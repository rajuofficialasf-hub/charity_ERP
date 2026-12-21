import { formatCount, formatDate } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Button, Chip, Icon } from '@/ui';
import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { useAuth } from '../../lib/auth';
import { canSeeApplications } from '../roles';
import {
  ALERT_ICON,
  daysOpen,
  sessionAlertsHref,
  SEVERITY_TONE,
  waitingListOf,
} from './alert-look';
import type { Alert } from './alerts-api';
import './alerts.css';

const AddPhotoDialog = lazy(() =>
  import('./AddPhotoDialog').then((m) => ({ default: m.AddPhotoDialog })),
);

/** The words of an alert: its kind, what it found as a sentence, and since when it stands. */
export function useAlertTexts() {
  const t = useTranslations('admin.alerts');
  const locale = useLocale() as Locale;
  const number = (n: number | undefined) => formatCount(n ?? 0, locale);
  const sentence = (alert: Alert): string => {
    const { count, days, difference, percent } = alert.figures;
    const counted = { n: count ?? 0, count: number(count), days: number(days) };
    switch (alert.kind) {
      case 'review_waiting':
      case 'approval_waiting':
      case 'inactive_volunteers':
      case 'photos_missing':
      case 'identity_attempts':
      case 'return_outstanding':
        return t(`sentence.${alert.kind}`, counted);
      case 'stock_unbalanced':
      case 'stock_difference':
        return difference === undefined
          ? t(`sentence.${alert.kind}`)
          : t(`sentence.${alert.kind}_by`, { difference: number(difference) });
      case 'budget_use':
        return t('sentence.budget_use', { percent: number(percent) });
      case 'damaged_goods':
      case 'stock_shortage':
      case 'distribution_without_photo':
        return t(`sentence.${alert.kind}`);
    }
  };
  return {
    kind: (alert: Alert) => t(`kind.${alert.kind}`),
    sentence,
    since: (alert: Alert) => {
      const days = daysOpen(alert);
      return days === 0 ? t('since_today') : t('since', { n: days, count: number(days) });
    },
    /** How a closed alert was closed: by whom or by the system, and when. */
    closing: (alert: Alert) =>
      !alert.resolvedAt
        ? null
        : alert.resolvedBy
          ? t('closed_by', { name: alert.resolvedBy.name, date: formatDate(alert.resolvedAt) })
          : t('closed_by_system', { date: formatDate(alert.resolvedAt) }),
  };
}

/** The kind of an alert with its icon, in the colour of its severity. */
export function AlertKind({ alert }: { alert: Alert }) {
  const texts = useAlertTexts();
  return (
    <Chip tone={SEVERITY_TONE[alert.severity]}>
      <span className="alert-kind">
        <Icon name={ALERT_ICON[alert.kind]} size={16} />
        {texts.kind(alert)}
      </span>
    </Chip>
  );
}

/**
 * What an alert found, as a sentence. An alert about waiting applications leads to the list of
 * those applications, for a reader who may open it. The people of repeated attempts follow, for a
 * reader the server names them to, and the comment of a close by hand.
 */
export function AlertWhat({ alert }: { alert: Alert }) {
  const { me } = useAuth();
  const t = useTranslations('admin.alerts');
  const texts = useAlertTexts();
  const waiting = me && canSeeApplications(me) ? waitingListOf(alert) : null;
  return (
    <div className="alert-what">
      {waiting ? (
        <Link className="alert-link" to={waiting}>
          {texts.sentence(alert)}
        </Link>
      ) : (
        <span>{texts.sentence(alert)}</span>
      )}
      {alert.people?.length ? (
        <ul className="alert-people" aria-label={t('people')}>
          {alert.people.map((p) => (
            <li key={p.beneficiaryId}>
              <Link className="alert-link" to={`/admin/beneficiaries/${p.beneficiaryId}`}>
                {p.benNo} · {p.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <AlertPhotos alert={alert} />
      {alert.resolutionNote ? (
        <span className="alert-quiet">{t('note', { note: alert.resolutionNote })}</span>
      ) : null}
    </div>
  );
}

/**
 * The photo of damaged goods: whether it has come, and the button that adds it for a reader the
 * server lets upload to the row.
 */
function AlertPhotos({ alert }: { alert: Alert }) {
  const t = useTranslations('admin.alerts.photos');
  const [adding, setAdding] = useState(false);
  if (!alert.photos) return null;
  const { activityId, in: arrived, mayAdd } = alert.photos;
  return (
    <span className="alert-photos">
      <Chip tone={arrived ? 'success' : 'warning'}>
        <span className="alert-kind">
          <Icon name={arrived ? 'check' : 'camera'} size={16} />
          {arrived ? t('in') : t('missing')}
        </span>
      </Chip>
      {mayAdd && !arrived && (
        <Button variant="secondary" size="small" startIcon="camera" onClick={() => setAdding(true)}>
          {t('add')}
        </Button>
      )}
      {adding && (
        <Suspense fallback={null}>
          <AddPhotoDialog activityId={activityId} onClose={() => setAdding(false)} />
        </Suspense>
      )}
    </span>
  );
}

/** Where an alert lies: its session (on the list across the sessions), its area, its volunteer. */
export function AlertWhere({ alert, withProject }: { alert: Alert; withProject: boolean }) {
  const t = useTranslations('admin.alerts');
  const locale = useLocale() as Locale;
  return (
    <div className="alert-where">
      {withProject && (
        <Link className="alert-link" to={sessionAlertsHref(alert.project.id)}>
          {localized(alert.project.name, locale)}
        </Link>
      )}
      {alert.area && <span>{t('area', { name: localized(alert.area.name, locale) })}</span>}
      {alert.volunteer && <span>{t('volunteer', { name: alert.volunteer.name })}</span>}
      {!alert.area && !alert.volunteer && <span>{t('whole_session')}</span>}
    </div>
  );
}

/** Since when an open alert stands, or how a closed one was closed. */
export function AlertWhen({ alert }: { alert: Alert }) {
  const texts = useAlertTexts();
  return <span className="alert-quiet">{texts.closing(alert) ?? texts.since(alert)}</span>;
}

/** The close of an alert by hand, for a reader the server lets close it. */
export function AlertCloseButton({
  alert,
  onClose,
}: {
  alert: Alert;
  onClose: (alert: Alert) => void;
}) {
  const t = useTranslations('admin.alerts');
  if (!alert.mayClose) return null;
  return (
    <Button variant="secondary" size="small" onClick={() => onClose(alert)}>
      {t('close')}
    </Button>
  );
}

/** Alerts one under the other, as a session's summary lists them. */
export function AlertList({
  label,
  alerts,
  withProject,
  onClose,
}: {
  /** The accessible name of the list. */
  label: string;
  alerts: readonly Alert[];
  withProject: boolean;
  onClose: (alert: Alert) => void;
}) {
  return (
    <ul className="alert-list" aria-label={label}>
      {alerts.map((alert) => (
        <li key={alert.id}>
          <AlertCard alert={alert} withProject={withProject} onClose={onClose} />
        </li>
      ))}
    </ul>
  );
}

/** One alert as a block: on a session's summary, and as a card of the list on a phone. */
export function AlertCard({
  alert,
  withProject,
  onClose,
}: {
  alert: Alert;
  /** The list across the sessions names each alert's session. */
  withProject: boolean;
  /** Given where the block carries its own close; the list's table has it at the row's end. */
  onClose?: (alert: Alert) => void;
}) {
  return (
    <div className="alert-card">
      <div className="alert-card-head">
        <AlertKind alert={alert} />
        <AlertWhen alert={alert} />
      </div>
      <AlertWhat alert={alert} />
      <AlertWhere alert={alert} withProject={withProject} />
      {onClose && <AlertCloseButton alert={alert} onClose={onClose} />}
    </div>
  );
}
