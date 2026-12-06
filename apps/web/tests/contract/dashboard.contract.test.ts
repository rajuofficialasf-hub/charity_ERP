import { beforeAll, describe, expect, it } from 'vitest';
import {
  dashboardAreaPageSchema,
  dashboardFiguresSchema,
  dashboardVolunteerPageSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { call, contractBase, signIn } from './support/session';
import { activeProject, type ActiveProject, assign, PM_HUM, RPM_DHAKA } from './support/world';

// The dashboard of a session on its summary tab: the figures, the table per area and the table of
// volunteers, as the program's PM reads them for the whole session and the RPM of its area for
// that area.
/** A volunteer of the Dhaka division, assigned here and changed by no case. */
const VOLUNTEER = '01700000109';

describe.skipIf(!contractBase())('the dashboard of a session', () => {
  let project: ActiveProject;

  beforeAll(async () => {
    project = await activeProject();
    await assign(project.projectId, VOLUNTEER);
  });

  it('reads the figures, whole for the PM and of the own area for the RPM', async () => {
    const at = `/projects/${project.projectId}/dashboard`;
    const whole = expectContract(
      await call(await signIn(PM_HUM), 'GET', at),
      200,
      dashboardFiguresSchema,
    );
    expect(whole.reach).toBe('whole');
    expect(whole.projectId).toBe(project.projectId);
    expect(whole.volunteers.active).toBe(1);
    const rpm = await signIn(RPM_DHAKA);
    expect(expectContract(await call(rpm, 'GET', at), 200, dashboardFiguresSchema).reach).toBe(
      'area',
    );
    // narrowed to an area, as the page asks with its filter
    expectContract(
      await call(rpm, 'GET', `${at}?divisionId=${project.places.division}`),
      200,
      dashboardFiguresSchema,
    );
  });

  it('reads the table per area and the table of volunteers a page at a time', async () => {
    for (const who of [PM_HUM, RPM_DHAKA]) {
      const caller = await signIn(who);
      const areas = expectEnvelope(
        await call(caller, 'GET', `/projects/${project.projectId}/dashboard/areas?page=1&limit=25`),
        200,
        dashboardAreaPageSchema,
      );
      expect(areas.meta.total).toBeGreaterThan(0);
      expect(areas.data.length).toBeGreaterThan(0);
      const volunteers = expectEnvelope(
        await call(
          caller,
          'GET',
          `/projects/${project.projectId}/dashboard/volunteers?page=1&limit=25`,
        ),
        200,
        dashboardVolunteerPageSchema,
      );
      expect(volunteers.meta.total).toBe(1);
      expect(volunteers.data[0]!.lastWorkAt).toBeNull();
    }
  });
});
