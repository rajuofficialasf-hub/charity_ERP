import type { Me } from '@css/shared/auth';
import { Alert } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { InstallHint } from '../sync/InstallHint';
import { SyncReminder } from '../sync/SyncReminder';
import { AttentionList } from './AttentionList';
import { DummyOtpBanner } from './DummyOtpBanner';
import { ATTENTION_KEY, attention, attentionItems } from './home-api';
import { LiveWidgetCard, ProjectStates } from './HomeWidgets';
import { TodayBanner } from './TodayBanner';
import './home.css';
import { isLater, type LiveWidget, widgetsFor } from './widgets';

/** The widgets that are the day's field work: a volunteer's home opens with them. */
const TODAY: readonly LiveWidget[] = ['today_distribution', 'today_construction'];
/** The widgets that show the person's projects as cards, beside the tasks. */
const PROJECTS: readonly LiveWidget[] = ['my_projects', 'official_projects'];

/**
 * The My Work home of every account (docs/ui/SCREENS.md, "My Work home per role"): the welcome
 * band, a volunteer's work of the day, then what needs the person now with the person's projects
 * as cards beside it, a Program Manager's project counts, and the other widgets of the person's
 * roles in a fixed order. A widget whose module comes later shows nothing until it is built.
 */
export function MyWorkPage() {
  const th = useTranslations('home.page');
  const tn = useTranslations('nav');
  const tc = useTranslations('common.app');
  return (
    <AccountPage
      // the page is named for what it holds; it greets no one
      title={() => tn('my_work')}
      eyebrow={th('eyebrow')}
      description={th('description')}
      wide
    >
      {(me) => {
        const widgets = widgetsFor(me);
        const live = widgets.filter((w): w is LiveWidget => !isLater(w));
        const today = live.filter((w) => TODAY.includes(w));
        const projects = live.filter((w) => PROJECTS.includes(w));
        const rest = live.filter(
          (w) => !TODAY.includes(w) && !PROJECTS.includes(w) && w !== 'project_states',
        );
        return (
          <>
            <DocumentTitle title={tc('name')} />
            {me.state === 'pending' && <PendingBanner me={me} />}
            {me.kind === 'staff' && <DummyOtpBanner />}
            {me.kind === 'volunteer' && <InstallHint />}
            <SyncReminder withLink />
            <TodayBanner />
            {today.map((widget) => (
              <LiveWidgetCard key={widget} widget={widget} me={me} />
            ))}
            <div className={projects.length > 0 ? 'my-work my-work-split' : 'my-work'}>
              <AttentionList />
              {projects.length > 0 && (
                <div className="my-work-side">
                  {projects.map((widget) => (
                    <LiveWidgetCard key={widget} widget={widget} me={me} />
                  ))}
                </div>
              )}
              {/* on a wide screen these stay under the tasks, beside the projects */}
              {widgets.includes('project_states') && <ProjectStates />}
              {rest.length > 0 && (
                <div className="my-work-main">
                  {rest.map((widget) => (
                    <LiveWidgetCard key={widget} widget={widget} me={me} />
                  ))}
                </div>
              )}
            </div>
          </>
        );
      }}
    </AccountPage>
  );
}

/**
 * The banner of an account that waits for approval: while the office asks for corrections it says
 * the person's turn has come, not that the office decides.
 */
function PendingBanner({ me }: { me: Me }) {
  const t = useTranslations('auth');
  // the same read as the attention list beside it
  const items = useQuery({
    queryKey: ATTENTION_KEY,
    queryFn: attention,
    select: attentionItems,
    enabled: me.kind === 'volunteer',
  });
  const correcting = items.data?.some((i) => i.kind === 'corrections' && i.count > 0) ?? false;
  return (
    <Alert tone={correcting ? 'warning' : 'info'}>
      {t(correcting ? 'account.correcting' : 'account.pending')}
    </Alert>
  );
}
