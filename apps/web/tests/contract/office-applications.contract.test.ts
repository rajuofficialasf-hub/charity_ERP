import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  applicationExamResultRecordSchema,
  applicationVisitRecordSchema,
  approvalRoomSchema,
  bulkReviewSchema,
  daeeCandidateSchema,
  fieldChangeSchema,
  myProjectSchema,
  officeApplicationPageSchema,
  officeApplicationRecordSchema,
  officeTimelineEntrySchema,
  publicSubmissionSchema,
  nextWaitlistedSchema,
  pulledApplicationSchema,
  quotaSchema,
  unlockSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { approvedVolunteer } from './support/people';
import { at, type Caller, call, contractBase, signIn } from './support/session';
import {
  type ActiveProject,
  activeProject,
  answers,
  day,
  approvedApplication,
  assign,
  consent,
  HEAD,
  identityRulesOn,
  must,
  newPerson,
  PM_HUM,
  RPM_DHAKA,
  sentApplication,
  unread,
  volunteerIdOf,
  withId,
} from './support/world';

// The office's side of the applications: the list with its filters, the review page with its
// timeline, change log, score and quotas, the decisions, an answer opened for correction and
// accepted or cancelled, the waitlist pull, the verification of a public entry and one bulk
// review. The applications are made on a scored project of this run by a volunteer of this run.
const REASON = 'চুক্তি পরীক্ষার কারণ';
const DAEE = 'CSS-302';
/** The Dhaka দাঈ-স্বেচ্ছাসেবক of the demo, who teaches a self-reliance family. */
const DAEE_VOLUNTEER = '01700000117';

describe.skipIf(!contractBase())('the office’s applications', () => {
  let project: ActiveProject;
  let volunteer: Caller;
  let office: Caller;

  beforeAll(async () => {
    project = await activeProject({ scoring: true });
    const person = await approvedVolunteer();
    volunteer = await assign(project.projectId, person.mobile);
    must(await consent(volunteer, project.projectId), 200, 'consent', myProjectSchema);
    office = await signIn(RPM_DHAKA);
  });

  /** The record as the office reads it, with its version. */
  const read = async (id: string) =>
    expectEnvelope(
      await call(office, 'GET', `/applications/${id}`),
      200,
      officeApplicationRecordSchema,
    );

  /** One decision of the office with the version it read last. */
  const decide = async (id: string, action: string, body: object = {}) =>
    expectEnvelope(
      await call(office, 'POST', at`/applications/${id}/actions/${action}`, body, {
        'If-Match': (await read(id)).meta.etag ?? '',
      }),
      200,
      officeApplicationRecordSchema,
    ).data;

  it('lists the applications with filters and reviews one through to approval', async () => {
    // a relative applied for before: the same father's name and mobile, so a family match
    const person = newPerson();
    await sentApplication(project, volunteer, { ...person, name: newPerson().name });
    const { id } = await sentApplication(project, volunteer, person);
    const page = expectEnvelope(
      await call(
        office,
        'GET',
        `/projects/${project.projectId}/applications?status=submitted&districtId=${project.places.district}&sort=-score&limit=25&include=total`,
      ),
      200,
      officeApplicationPageSchema,
    );
    expect(page.data.map((a) => a.id)).toContain(id);
    // an edit is logged in the change log while the application is under review
    await decide(id, 'review');
    const record = await read(id);
    expect(record.data.familyDuplicateWarnings.length).toBeGreaterThan(0);
    // the office's edit of the answers is the global roles' (a Project Executive with edit access
    // on the project does it in the field)
    const head = await signIn(HEAD);
    const edited = expectEnvelope(
      await call(
        head,
        'PATCH',
        `/applications/${id}`,
        {
          answers: record.data.answers.map((a) =>
            a.fieldKey === 'q_village' ? { ...a, value: { t: 'short_text', v: 'নতুন পাড়া' } } : a,
          ),
        },
        { 'If-Match': record.meta.etag ?? '' },
      ),
      200,
      officeApplicationRecordSchema,
    );
    expect(edited.data.id).toBe(id);
    const changes = expectContract(
      await call(office, 'GET', `/applications/${id}/changes?limit=50`),
      200,
      z.array(fieldChangeSchema),
    );
    expect(changes.length).toBeGreaterThan(0);
    // one item of the project's starting review checklist, answered while the review runs
    const checked = expectEnvelope(
      await call(
        office,
        'PUT',
        at`/applications/${id}/review-checks/${'identity'}`,
        { result: 'ok' },
        { 'If-Match': (await read(id)).meta.etag ?? '' },
      ),
      200,
      officeApplicationRecordSchema,
    );
    expect(checked.data.reviewChecklist?.items.find((i) => i.code === 'identity')?.result).toBe(
      'ok',
    );
    // a distribution project only tells of a family seen before; held, its approval asks a reason
    await identityRulesOn(project.projectId, { repeat_family: 'hold' });
    const reviewed = await decide(id, 'send_for_approval');
    // the family match asks for a comment; the project sets no quota and every person scores the same
    expect(reviewed.decisionHints.approve).toEqual(['family_match']);
    const approved = await decide(id, 'approve', { comment: REASON });
    expect(approved.status).toBe('implementation');
    expect(approved.scoreItems?.length).toBeGreaterThan(0);
    const timeline = expectContract(
      await call(office, 'GET', `/applications/${id}/timeline`),
      200,
      z.array(officeTimelineEntrySchema),
    );
    expect(timeline.map((t) => t.to)).toContain(approved.status);
    expectContract(
      await call(office, 'GET', `/projects/${project.projectId}/quotas`),
      200,
      z.array(quotaSchema),
    );
    expectContract(
      await call(office, 'GET', `/projects/${project.projectId}/approval-room?count=2`),
      200,
      approvalRoomSchema,
    );
  });

  it('records a field visit and the আলেম’s zakat decision under review', async () => {
    const { id } = await sentApplication(project, volunteer, newPerson());
    await decide(id, 'review');
    const visit = expectEnvelope(
      await call(office, 'POST', at`/applications/${id}/visits`, {
        clientUuid: randomUUID(),
        comment: 'ঘর ভাঙা, আয়ের উৎস নেই',
        recommendation: 'approve',
      }),
      201,
      applicationVisitRecordSchema,
    );
    expect(visit.data.applicationId).toBe(id);
    // the project's own Official দায়ী of the area decides, against a nisab in force
    const head = await signIn(HEAD);
    const inForce = await call(head, 'GET', `/nisab-versions/in-force?date=${day(0)}`);
    if (inForce.status !== 200)
      must(
        await call(head, 'POST', '/nisab-versions', { value: '60000', effectiveFrom: day(0) }),
        201,
        'nisab',
        unread,
      );
    const [area] = must(
      await call(head, 'GET', `/projects/${project.projectId}/areas`),
      200,
      'areas',
      z.array(z.object({ locationId: z.uuid() })),
    ).data;
    const [user] = must(
      await call(head, 'GET', `/users?q=${encodeURIComponent('daee@example.org')}`),
      200,
      'users',
      z.array(withId),
    ).data;
    must(
      await call(head, 'POST', `/projects/${project.projectId}/staff`, {
        userId: user!.id,
        roleKey: 'official_daee',
        areaLocationId: area!.locationId,
        canView: true,
      }),
      201,
      'staff',
      unread,
    );
    const daee = await signIn(DAEE);
    const seen = expectEnvelope(
      await call(daee, 'GET', `/applications/${id}`),
      200,
      officeApplicationRecordSchema,
    );
    const decided = expectEnvelope(
      await call(
        daee,
        'PUT',
        at`/applications/${id}/zakat-decision`,
        { decision: 'eligible' },
        { 'If-Match': seen.meta.etag ?? '' },
      ),
      200,
      officeApplicationRecordSchema,
    );
    expect(decided.data.zakat?.decision).toBe('eligible');
  });

  it('gives a self-reliance family its দায়ী and records an exam result', async () => {
    // a project of the self-reliance workflow, with the Dhaka দাঈ-স্বেচ্ছাসেবক on it for the
    // dawah and the Official দায়ী on its staff
    const reliance = await activeProject({ workflow: 'implementation_evidence' });
    const head = await signIn(HEAD);
    const teacherId = await volunteerIdOf(head, DAEE_VOLUNTEER);
    must(
      await call(head, 'PUT', at`/volunteers/${teacherId}/gender`, { gender: 'female' }),
      200,
      'gender',
      unread,
    );
    must(
      await call(head, 'POST', `/projects/${reliance.projectId}/volunteers`, {
        volunteers: [{ volunteerId: teacherId, permissionSet: 'application_distribution_dawah' }],
      }),
      201,
      'assign the দায়ী',
      unread,
    );
    must(
      await consent(await signIn(DAEE_VOLUNTEER), reliance.projectId),
      200,
      'consent',
      myProjectSchema,
    );
    const bringer = await assign(reliance.projectId, (await approvedVolunteer()).mobile);
    must(await consent(bringer, reliance.projectId), 200, 'consent', myProjectSchema);
    const id = await approvedApplication(reliance, bringer);
    const candidates = expectContract(
      await call(
        office,
        'GET',
        `/projects/${reliance.projectId}/daee-candidates?applicationId=${id}`,
      ),
      200,
      z.array(daeeCandidateSchema),
    );
    const teacher = candidates.find((c) => c.allowed);
    expect(teacher, JSON.stringify(candidates)).toBeDefined();
    const seen = expectEnvelope(
      await call(office, 'GET', `/applications/${id}`),
      200,
      officeApplicationRecordSchema,
    );
    const given = expectEnvelope(
      await call(
        office,
        'PUT',
        at`/applications/${id}/daee`,
        { volunteerUserId: teacher!.userId },
        { 'If-Match': seen.meta.etag ?? '' },
      ),
      200,
      officeApplicationRecordSchema,
    );
    expect(given.data.daee?.userId).toBe(teacher!.userId);
    const [area] = must(
      await call(head, 'GET', `/projects/${reliance.projectId}/areas`),
      200,
      'areas',
      z.array(z.object({ locationId: z.uuid() })),
    ).data;
    const [user] = must(
      await call(head, 'GET', `/users?q=${encodeURIComponent('daee@example.org')}`),
      200,
      'users',
      z.array(withId),
    ).data;
    must(
      await call(head, 'POST', `/projects/${reliance.projectId}/staff`, {
        userId: user!.id,
        roleKey: 'official_daee',
        areaLocationId: area!.locationId,
        canView: true,
      }),
      201,
      'staff',
      unread,
    );
    const recorded = expectEnvelope(
      await call(await signIn(DAEE), 'POST', at`/applications/${id}/exam-results`, {
        clientUuid: randomUUID(),
        type: 'initial',
        heldOn: day(0),
        passed: true,
      }),
      201,
      applicationExamResultRecordSchema,
    );
    expect(recorded.data).toMatchObject({ type: 'initial', passed: true, familyMember: null });
  });

  it('opens two answers for correction, accepts the one filled and cancels the other', async () => {
    const id = await approvedApplication(project, volunteer);
    const open = async (fieldKey: string) =>
      expectContract(
        await call(office, 'POST', `/applications/${id}/unlocks`, { fieldKey, reason: REASON }),
        201,
        unlockSchema,
      );
    const village = await open('q_village');
    const note = await open('q_note');
    must(
      await call(volunteer, 'PUT', `/application-unlocks/${village.id}/value`, {
        value: { t: 'short_text', v: 'উত্তরপাড়া' },
      }),
      200,
      'fill',
      unlockSchema,
    );
    expect(
      expectContract(
        await call(office, 'POST', `/application-unlocks/${village.id}/decision`, {
          decision: 'accept',
        }),
        200,
        unlockSchema,
      ).decision,
    ).toBe('accepted');
    expect(
      expectContract(
        await call(office, 'POST', `/application-unlocks/${note.id}/cancel`, { reason: REASON }),
        200,
        unlockSchema,
      ).decision,
    ).toBe('cancelled');
  });

  it('waitlists an application and pulls the next one back with one click', async () => {
    const { id } = await sentApplication(project, volunteer);
    await decide(id, 'review');
    await decide(id, 'send_for_approval');
    expect((await decide(id, 'waitlist', { reason: REASON })).status).toBe('waitlisted');
    // the dialog names who comes next before the pull is pressed
    const next = expectEnvelope(
      await call(office, 'GET', `/projects/${project.projectId}/waitlist/next`),
      200,
      nextWaitlistedSchema,
    );
    expect(next.data?.id).toBe(id);
    const pulled = expectEnvelope(
      await call(
        office,
        'POST',
        `/projects/${project.projectId}/waitlist/pull-next`,
        { comment: REASON },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      pulledApplicationSchema,
    );
    // the one waitlisted application of the project is the next one
    expect(pulled.data.id).toBe(id);
    expect((await read(id)).data.status).toBe('implementation');
  });

  it('verifies an entry that came through the public link', async () => {
    const pm = await signIn(PM_HUM);
    const { url } = must(
      await call(pm, 'PATCH', `/projects/${project.projectId}/public-link`, {
        enabled: true,
        formId: project.formId,
      }),
      200,
      'public link',
      z.object({ url: z.string() }),
    ).data;
    const token = url.split('/apply/')[1]!;
    const entry = expectContract(
      await call(null, 'POST', at`/public/forms/${token}/applications`, {
        clientUuid: randomUUID(),
        clientCreatedAt: new Date().toISOString(),
        answers: answers(project.places),
      }),
      201,
      publicSubmissionSchema,
    );
    expect((await read(entry.id)).data.status).toBe('needs_verification');
    expect((await decide(entry.id, 'verify_create')).status).not.toBe('needs_verification');
  });

  it('reviews two applications in one bulk action', async () => {
    const sent = [
      await sentApplication(project, volunteer),
      await sentApplication(project, volunteer),
    ];
    const rows = await Promise.all(
      sent.map(async ({ id }) => ({
        clientUuid: randomUUID(),
        applicationId: id,
        ifMatch: (await read(id)).meta.etag ?? '',
      })),
    );
    const done = expectContract(
      await call(
        office,
        'POST',
        `/projects/${project.projectId}/bulk/review`,
        { action: 'send_for_approval', rows },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      bulkReviewSchema,
    );
    expect(done.results.map((r) => r.result)).toEqual(['done', 'done']);
  });
});
