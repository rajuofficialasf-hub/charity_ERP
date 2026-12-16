import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  bulkReviewSchema,
  housePageSchema,
  houseProgressSchema,
  houseSummarySchema,
  houseWorkerCandidatesSchema,
  issueAssigneesSchema,
  issueDetailSchema,
  issuePageSchema,
  issueSummarySchema,
  myProjectSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { approvedVolunteer } from './support/people';
import { at, type Caller, call, contractBase, signIn } from './support/session';
import {
  act,
  type ActiveProject,
  activeProject,
  assign,
  consent,
  day,
  HEAD,
  must,
  RPM_DHAKA,
  sentApplication,
  unread,
  uploadPhoto,
  volunteerIdOf,
} from './support/world';

// The construction tab: the houses with their counts, the people who may be given and the giving;
// the issue tab: an issue of a house told, given, solved and opened again; and the progress of the
// house to its completion.
/** The Dhaka দাঈ-স্বেচ্ছাসেবক of the demo. */
const DAEE_VOLUNTEER = '01700000117';

describe.skipIf(!contractBase())('the houses of a construction project', () => {
  let project: ActiveProject;
  let rpm: Caller;
  let id: string;

  beforeAll(async () => {
    project = await activeProject({ workflow: 'construction' });
    const { projectId } = project;
    const head = await signIn(HEAD);
    rpm = await signIn(RPM_DHAKA);
    const teacherId = await volunteerIdOf(head, DAEE_VOLUNTEER);
    // the beneficiary is a woman, who takes only a female দায়ী
    must(
      await call(head, 'PUT', at`/volunteers/${teacherId}/gender`, { gender: 'female' }),
      200,
      'gender',
      unread,
    );
    const paid = await approvedVolunteer();
    must(
      await call(head, 'POST', `/projects/${projectId}/volunteers`, {
        volunteers: [
          { volunteerId: await volunteerIdOf(head, paid.mobile), isPaid: true },
          {
            volunteerId: teacherId,
            permissionSet: 'application_distribution_dawah',
          },
        ],
      }),
      201,
      'assign the people',
      unread,
    );
    for (const mobile of [paid.mobile, DAEE_VOLUNTEER])
      must(await consent(await signIn(mobile), projectId), 200, 'consent', myProjectSchema);
    const bringer = await assign(projectId, (await approvedVolunteer()).mobile);
    must(await consent(bringer, projectId), 200, 'consent', myProjectSchema);
    ({ id } = await sentApplication(project, bringer));
    for (const action of ['review', 'send_for_approval', 'approve']) await act(head, id, action);
  }, 120_000);

  it('lists the houses with their counts, and gives one its two people', async () => {
    const { projectId } = project;
    expectContract(
      await call(rpm, 'GET', `/projects/${projectId}/houses/summary`),
      200,
      houseSummarySchema,
    );
    const people = must(
      await call(rpm, 'GET', `/projects/${projectId}/house-worker-candidates?houseId=${id}`),
      200,
      'candidates',
      houseWorkerCandidatesSchema,
    ).data;
    const { data: houses } = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/houses?limit=10&include=total`),
      200,
      housePageSchema,
    );
    const given = must(
      await call(
        rpm,
        'PUT',
        `/projects/${projectId}/house-workers`,
        {
          houses: [{ clientUuid: randomUUID(), applicationId: id, ifMatch: houses[0]!.etag }],
          paidVolunteerUserId: people.paidVolunteers[0]!.userId,
          daeeUserId: people.daees[0]!.userId,
        },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      'house workers',
      bulkReviewSchema,
    ).data;
    expect(given.results[0]!.result).toBe('done');
  });

  it('tells an issue of a house, gives it to a person, solves it and opens it again', async () => {
    const { projectId } = project;
    const raised = must(
      await call(rpm, 'POST', `/projects/${projectId}/issues`, {
        clientUuid: randomUUID(),
        typeCode: 'material_shortage',
        description: 'ইট এখনো আসেনি।',
        applicationId: id,
      }),
      201,
      'raise',
      issueDetailSchema,
    ).data;
    expect(
      expectContract(
        await call(rpm, 'GET', `/projects/${projectId}/issues/summary`),
        200,
        issueSummarySchema,
      ).counts.new,
    ).toBe(1);
    const list = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/issues?status=open&page=1`),
      200,
      issuePageSchema,
    );
    expect(list.data.map((i) => i.id)).toContain(raised.id);
    const [person] = expectContract(
      await call(rpm, 'GET', at`/issues/${raised.id}/assignees`),
      200,
      issueAssigneesSchema,
    );
    let issue = raised;
    for (const [step, body] of [
      ['assign', { assigneeUserId: person!.userId }],
      ['resolve', { resolution: 'ইট পৌঁছেছে।' }],
      ['reopen', { reason: 'অর্ধেক এসেছে।' }],
    ] as const)
      issue = must(
        await call(rpm, 'POST', at`/issues/${raised.id}/${step}`, body, {
          'If-Match': issue.version,
        }),
        200,
        step,
        issueDetailSchema,
      ).data;
    expect(issue.history.map((h) => h.action)).toEqual([
      'raised',
      'assigned',
      'resolved',
      'reopened',
    ]);
    expectContract(await call(rpm, 'GET', at`/issues/${raised.id}`), 200, issueDetailSchema);
  });

  it('follows the house from its first update to its completion', async () => {
    const { projectId } = project;
    const read = async () =>
      expectContract(
        await call(rpm, 'GET', `/applications/${id}/construction`),
        200,
        houseProgressSchema,
      );
    const record = async () => {
      const stage = (await read()).currentStage!;
      const house = expectContract(
        await call(rpm, 'PUT', `/applications/${id}/construction`, {
          clientUuid: randomUUID(),
          stage,
          outcome: 'stage_done',
          on: day(0),
          photoCount: 1,
        }),
        200,
        houseProgressSchema,
      );
      const update = house.updates[0]!;
      await uploadPhoto(rpm, {
        kind: 'construction_proof',
        entityType: 'activity',
        entityId: update.id,
        slot: 'construction_proof',
      });
      return update;
    };
    const move = async (caller: Caller, step: string, body: object) =>
      expectContract(
        await call(caller, 'POST', `/applications/${id}/construction/${step}`, body, {
          'If-Match': (await read()).etag,
        }),
        200,
        houseProgressSchema,
      );

    const first = await record();
    expectContract(
      await call(
        rpm,
        'POST',
        at`/applications/${id}/construction/updates/${first.id}/withdraw`,
        {},
      ),
      200,
      houseProgressSchema,
    );
    while ((await read()).currentStage) await record();
    const last = (await read()).stages.at(-1)!.key;
    expect((await move(rpm, 'step-back', { stage: last, reason: 'ছবি ঝাপসা।' })).currentStage).toBe(
      last,
    );
    await record();
    await move(await signIn(HEAD), 'succession', {
      status: 'deceased',
      outcome: 'family_member',
      name: 'রহিমা খাতুন',
      relationshipCode: 'daughter',
      reason: 'পরিবারের সবাই একমত।',
    });
    // the issue opened again above holds the completion back until it is solved
    const open = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/issues?status=open&page=1`),
      200,
      issuePageSchema,
    ).data[0]!;
    must(
      await call(
        rpm,
        'POST',
        at`/issues/${open.id}/resolve`,
        { resolution: 'সব ইট এসেছে।' },
        { 'If-Match': open.version },
      ),
      200,
      'resolve',
      issueDetailSchema,
    );
    expect((await move(rpm, 'complete', {})).status).toBe('completed');
  }, 120_000);
});
