import { SelectField } from '@/ui';
import { useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { AreaFilter, type AreaFilterValues } from '../../AreaFilter';
import type { ProjectSeries } from '../cards-api';
import './dashboard.css';

/**
 * The filters of a session's dashboard: the session among the sessions of its permanent project,
 * which opens the chosen session's summary, and for a reader of the dashboard the area, kept in
 * the address by the page. A session the reader may not open is not offered.
 */
export function DashboardFilters({
  projectId,
  sessions,
  area,
  onArea,
}: {
  projectId: string;
  sessions: ProjectSeries['sessions'];
  /** The chosen area, or nothing for a reader who does not read the dashboard. */
  area?: AreaFilterValues;
  onArea: (next: AreaFilterValues) => void;
}) {
  const t = useTranslations('admin.projects.summary');
  const navigate = useNavigate();
  const offered = sessions.filter((s) => s.canOpen || s.id === projectId);
  if (!offered.length && !area) return null;
  return (
    <div className="dash-filters">
      {offered.length ? (
        <SelectField
          label={t('session')}
          value={projectId}
          options={offered.map((s) => ({ value: s.id, label: s.sessionLabel }))}
          onChange={(id) => {
            if (id && id !== projectId) void navigate(`/admin/projects/${id}`);
          }}
        />
      ) : null}
      {area ? (
        <AreaFilter
          legend={t('area')}
          filters={area}
          change={(next) =>
            onArea(
              Object.fromEntries(Object.entries(next).filter(([, id]) => id)) as AreaFilterValues,
            )
          }
        />
      ) : null}
    </div>
  );
}
